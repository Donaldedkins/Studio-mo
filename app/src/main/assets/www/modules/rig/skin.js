// CPU skinning. The object stays an ordinary mesh whose vertices are moved, so picking, export and
// Filament snapshots see the posed shape without knowing anything about bones.
import * as THREE from '../../lib/three.module.js';
import { autoWeights, pointKey, restMatrix } from './core.js';

// Rest copy of every plain mesh under `root`, with points expressed in root space.
export function bindMeshes(root) {
  root.updateMatrixWorld(true);
  const inverse = root.matrixWorld.clone().invert();
  const meshes = [];
  root.traverse(node => {
    if (!node.isMesh || node.isSkinnedMesh || node.userData?.helper) return;
    const position = node.geometry.attributes.position, normal = node.geometry.attributes.normal;
    if (!position) return;
    const toRoot = inverse.clone().multiply(node.matrixWorld);
    const rest = Float32Array.from({ length: position.count * 3 }, (_, i) => position.getComponent(Math.floor(i / 3), i % 3));
    const restNormal = normal && Float32Array.from({ length: normal.count * 3 }, (_, i) => normal.getComponent(Math.floor(i / 3), i % 3));
    const points = [], keys = [], p = new THREE.Vector3();
    for (let i = 0; i < position.count; i++) {
      p.fromArray(rest, i * 3).applyMatrix4(toRoot);
      points.push(p.toArray()); keys.push(pointKey(points[i]));
    }
    meshes.push({ node, geometry: node.geometry, rest, restNormal, toRoot, fromRoot: toRoot.clone().invert(), points, keys });
  });
  return meshes;
}

export function uniquePoints(meshes) {
  const seen = new Map();
  for (const m of meshes) m.keys.forEach((k, i) => { if (!seen.has(k)) seen.set(k, m.points[i]); });
  return seen;
}

// New vertices (after modelling edits) get automatic weights; painted ones are kept.
export function fillWeights(rig, weights, meshes) {
  const missing = [...uniquePoints(meshes)].filter(([k]) => !weights[k] || !Object.keys(weights[k]).length).map(([, p]) => p);
  Object.assign(weights, autoWeights(rig, missing));
  return weights;
}

export function deform(rig, meshes, matrices, weights) {
  const delta = new Map(rig.bones.map(b => [b.id, matrices.get(b.id).clone().multiply(restMatrix(b).invert()).elements]));
  const m = new Float64Array(16);
  for (const mesh of meshes) {
    const position = mesh.node.geometry.attributes.position, normal = mesh.node.geometry.attributes.normal;
    const full = new THREE.Matrix4(), v = new THREE.Vector3(), n = new THREE.Vector3(), cache = new Map();
    for (let i = 0; i < mesh.keys.length; i++) {
      let local = cache.get(mesh.keys[i]);
      if (!local) {
        m.fill(0);
        let total = 0;
        const w = weights?.[mesh.keys[i]];
        for (const id in w) {
          const d = delta.get(id);
          if (!d) continue;
          total += w[id];
          for (let e = 0; e < 16; e++) m[e] += d[e] * w[id];
        }
        if (total > 0) { for (let e = 0; e < 16; e++) m[e] /= total; full.fromArray(m); } else full.identity();
        local = mesh.fromRoot.clone().multiply(full).multiply(mesh.toRoot);
        cache.set(mesh.keys[i], local);
      }
      v.fromArray(mesh.rest, i * 3).applyMatrix4(local);
      position.setXYZ(i, v.x, v.y, v.z);
      if (normal && mesh.restNormal) {
        n.fromArray(mesh.restNormal, i * 3).transformDirection(local);
        normal.setXYZ(i, n.x, n.y, n.z);
      }
    }
    finish(mesh.node.geometry);
  }
}

export function restore(meshes) {
  for (const mesh of meshes) {
    if (mesh.node.geometry !== mesh.geometry) continue;   // rebuilt by modelling: already at rest
    const position = mesh.geometry.attributes.position, normal = mesh.geometry.attributes.normal;
    for (let i = 0; i < position.count; i++) {
      position.setXYZ(i, mesh.rest[i * 3], mesh.rest[i * 3 + 1], mesh.rest[i * 3 + 2]);
      if (normal && mesh.restNormal) normal.setXYZ(i, mesh.restNormal[i * 3], mesh.restNormal[i * 3 + 1], mesh.restNormal[i * 3 + 2]);
    }
    finish(mesh.geometry);
  }
}

function finish(geometry) {
  geometry.attributes.position.needsUpdate = true;
  if (geometry.attributes.normal) geometry.attributes.normal.needsUpdate = true;
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
}
