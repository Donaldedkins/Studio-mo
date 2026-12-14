// CPU skinning. The object stays an ordinary mesh whose vertices are moved, so picking, export and
// Filament snapshots see the posed shape without knowing anything about bones.
import * as THREE from '../../lib/three.module.js';
import { autoWeights, pointKey, restMatrix } from './core.js';

// Low-poly meshes get extra points while rigged, so they paint and bend like dense ones.
// The shape is unchanged: each triangle is split in four, and the original geometry comes back on release.
export function detailLevel(rig, triangles) {
  let level = rig.detail ?? 0;
  if (rig.detail === undefined) while (triangles * 4 ** level < 1500 && level < 4) level++;
  while (level > 0 && triangles * 4 ** level > 24000) level--;
  return level;
}
export function densify(geometry, level) {
  if (!level) return geometry;
  let flat = geometry.index ? geometry.toNonIndexed() : geometry.clone();
  for (let l = 0; l < level; l++) {
    const next = new THREE.BufferGeometry();
    for (const [name, a] of Object.entries(flat.attributes)) {
      const n = a.itemSize, out = [];
      for (let t = 0; t + 2 < a.count; t += 3) {
        const v = [0, 1, 2].map(k => Array.from({ length: n }, (_, c) => a.getComponent(t + k, c)));
        const mid = (p, q) => p.map((x, c) => (x + q[c]) / 2);
        const ab = mid(v[0], v[1]), bc = mid(v[1], v[2]), ca = mid(v[2], v[0]);
        for (const p of [v[0], ab, ca, ab, v[1], bc, ca, bc, v[2], ab, bc, ca]) out.push(...p);
      }
      next.setAttribute(name, new THREE.Float32BufferAttribute(out, n));
    }
    for (const g of flat.groups) next.addGroup(g.start * 4, g.count * 4, g.materialIndex);
    flat = next;
  }
  return flat;
}
export function thicken(root, rig) {
  root.traverse(node => {
    if (!node.isMesh || node.isSkinnedMesh || node.userData?.helper || !node.geometry.attributes.position) return;
    const g = node.geometry, level = detailLevel(rig, (g.index?.count || g.attributes.position.count) / 3);
    if (!level) return;
    node.geometry = densify(g, level);
    node.userData.rigBase = { base: g, dense: node.geometry };
  });
}
export function thin(root) {
  root.traverse(node => {
    const kept = node.userData?.rigBase;
    if (!kept) return;
    if (node.geometry === kept.dense) { node.geometry = kept.base; kept.dense.dispose(); }
    delete node.userData.rigBase;
  });
}

// Rest copy of every plain mesh under `root`, with points expressed in root space.
export function bindMeshes(root) {
  root.updateMatrixWorld(true);
  const inverse = root.matrixWorld.clone().invert();
  const meshes = [];
  const own = (node, fn) => { fn(node); for (const child of node.children) if (!child.userData?.anoraRoot) own(child, fn); };
  own(root, node => {   // objects parented to this one keep their own shape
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
  const m = new Float64Array(16), full = new THREE.Matrix4(), local = new THREE.Matrix4();
  for (const mesh of meshes) {
    const position = mesh.node.geometry.attributes.position, normal = mesh.node.geometry.attributes.normal;
    // One matrix per unique point, kept in a flat buffer that is reused on every drag step.
    if (!mesh.slots) {
      const index = new Map();
      mesh.slots = Uint32Array.from(mesh.keys, k => (index.has(k) ? index.get(k) : (index.set(k, index.size), index.size - 1)));
      mesh.cache = new Float64Array(index.size * 16);
      mesh.done = new Uint8Array(index.size);
    }
    mesh.done.fill(0);
    for (let i = 0; i < mesh.keys.length; i++) {
      const slot = mesh.slots[i];
      if (!mesh.done[slot]) {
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
        local.multiplyMatrices(mesh.fromRoot, full).multiply(mesh.toRoot).toArray(mesh.cache, slot * 16);
        mesh.done[slot] = 1;
      }
      const c = mesh.cache, o = slot * 16, x = mesh.rest[i * 3], y = mesh.rest[i * 3 + 1], z = mesh.rest[i * 3 + 2];
      position.setXYZ(i, c[o] * x + c[o + 4] * y + c[o + 8] * z + c[o + 12], c[o + 1] * x + c[o + 5] * y + c[o + 9] * z + c[o + 13], c[o + 2] * x + c[o + 6] * y + c[o + 10] * z + c[o + 14]);
      if (normal && mesh.restNormal) {
        const nx = mesh.restNormal[i * 3], ny = mesh.restNormal[i * 3 + 1], nz = mesh.restNormal[i * 3 + 2];
        const a = c[o] * nx + c[o + 4] * ny + c[o + 8] * nz, b = c[o + 1] * nx + c[o + 5] * ny + c[o + 9] * nz, d = c[o + 2] * nx + c[o + 6] * ny + c[o + 10] * nz;
        const len = Math.hypot(a, b, d) || 1;
        normal.setXYZ(i, a / len, b / len, d / len);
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
