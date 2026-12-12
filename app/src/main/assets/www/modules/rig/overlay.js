// Non-renderable objects (NROs): bones, bone shapes, IK targets and the weight heat map.
// They live in their own scene that only the live viewport draws, so they can never reach
// a still, a video, a GLB export or the Filament snapshot.
import * as THREE from '../../lib/three.module.js';
import { createControllerGeometry } from '../rigging/controllers/geometry.js';
import { boneById, boneLength, ikChain } from './core.js';

export const BONE_TYPES = [['octahedral', 'Octahedral'], ['stick', 'Stick'], ['box', 'Box'], ['shape', 'Bone shapes']];
export const SHAPES = ['circle', 'square', 'cube', 'sphere', 'diamond', 'arrow', 'cross'];

const COLOURS = { normal: 0x9aa4b5, selected: 0xffa21a, ik: 0x57d957, constrained: 0x5aa7ff, target: 0xff4fa0, pole: 0xffe14a };

function octahedron(width) {
  const w = width, m = 0.15;
  const p = [[0, 0, 0], [w, m, 0], [0, m, w], [-w, m, 0], [0, m, -w], [0, 1, 0]];
  const faces = [[0, 1, 2], [0, 2, 3], [0, 3, 4], [0, 4, 1], [5, 2, 1], [5, 3, 2], [5, 4, 3], [5, 1, 4]];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(faces.flatMap(f => f.flatMap(i => p[i])), 3));
  g.computeVertexNormals();
  return g;
}

// A thick version of a wire path, so shapes read as solids on a phone screen.
function tubes(paths, radius) {
  return paths.flatMap(path => path.slice(1).map((b, i) => {
    const a = new THREE.Vector3(...path[i]), to = new THREE.Vector3(...b), dir = to.clone().sub(a);
    const g = new THREE.CylinderGeometry(radius, radius, dir.length(), 5, 1, true);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
    g.translate(...a.add(to).multiplyScalar(0.5).toArray());
    return g;
  }));
}

function lines(paths, material) {
  const points = paths.flatMap(path => path.slice(1).flatMap((b, i) => [new THREE.Vector3(...path[i]), new THREE.Vector3(...b)]));
  return new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(points), material);
}

// Geometry for one bone, in bone space (head at origin, +Y to the tail).
function boneParts(bone, display, material, lineMaterial) {
  const length = boneLength(bone), solid = display.draw === 'solid';
  const parts = [];
  const add = (geometry, wire = !solid) => {
    if (wire) { parts.push(new THREE.LineSegments(new THREE.EdgesGeometry(geometry), lineMaterial)); geometry.dispose(); }
    else parts.push(new THREE.Mesh(geometry, material));
  };
  if (display.type === 'octahedral') add(octahedron(0.1).scale(length, length, length));
  else if (display.type === 'box') add(new THREE.BoxGeometry(length * 0.16, length, length * 0.16).translate(0, length / 2, 0));
  else if (display.type === 'stick') {
    add(new THREE.CylinderGeometry(length * 0.015, length * 0.015, length, 6).translate(0, length / 2, 0));
    add(new THREE.SphereGeometry(length * 0.05, 8, 6));
  } else {
    // Bone shapes sit across the middle of the bone, facing along it.
    const size = length * 0.32 * (bone.size || 1);
    const flat = bone.shape === 'circle' || bone.shape === 'square' || bone.shape === 'diamond';
    const paths = createControllerGeometry(bone.shape, { size }).map(path => path.map(([x, y, z]) =>
      flat ? [x, z + length / 2, y] : [x, y + length / 2, z]));
    if (solid) for (const g of tubes(paths, size * 0.07)) parts.push(new THREE.Mesh(g, material));
    else parts.push(lines(paths, lineMaterial));
    parts.push(lines([[[0, 0, 0], [0, length, 0]]], lineMaterial));
  }
  return parts;
}

export function createOverlay() {
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x4a5060, 2.4));
  const base = new THREE.Group(), bones = new THREE.Group(), handles = new THREE.Group(), heat = new THREE.Group();
  base.matrixAutoUpdate = false;
  base.add(heat, bones, handles);
  scene.add(base);
  let signature = '';
  const materials = {};
  const material = (name, xray) => materials[name] || (materials[name] = {
    solid: new THREE.MeshStandardMaterial({ color: COLOURS[name], roughness: 0.6, side: THREE.DoubleSide }),
    line: new THREE.LineBasicMaterial({ color: COLOURS[name] }),
  });
  const clear = group => {
    group.traverse(n => n.geometry?.dispose());
    group.clear();
  };

  function update(rig, matrices, { selected, joints, restBones }) {
    const state = id => id === selected ? 'selected'
      : rig.ik.some(i => i.influence > 0 && ikChain(rig, i).some(b => b.id === id)) && rig.linked ? 'ik'
      : rig.linked && rig.constraints.some(c => c.bone === id && c.enabled !== false) ? 'constrained' : 'normal';
    const next = JSON.stringify([rig.display, joints, selected, rig.bones.map(b => [b.id, boneLength(b), b.shape, b.size, state(b.id)]), rig.ik.map(i => [i.id, i.usePole, i.influence > 0]), rig.linked]);
    if (next !== signature) {
      signature = next;
      clear(bones); clear(handles);
      for (const bone of rig.bones) {
        const m = material(state(bone.id));
        const group = new THREE.Group();
        group.userData.bone = bone.id;
        group.matrixAutoUpdate = false;
        group.add(...boneParts(bone, rig.display, m.solid, m.line));
        bones.add(group);
      }
      const handle = (data, colour, radius, solid) => {
        const m = material(colour);
        const geometry = new THREE.OctahedronGeometry(radius);
        const mesh = solid ? new THREE.Mesh(geometry, m.solid) : new THREE.LineSegments(new THREE.EdgesGeometry(geometry), m.line);
        mesh.userData = { ...data, radius };
        handles.add(mesh);
      };
      const solid = rig.display.draw === 'solid';
      if (rig.linked) for (const ik of rig.ik) if (ik.influence > 0) {
        const radius = boneLength(boneById(rig, ik.bone)) * 0.16;
        handle({ ik: ik.id, part: 'target' }, 'target', radius, solid);
        if (ik.usePole) handle({ ik: ik.id, part: 'pole' }, 'pole', radius * 0.8, solid);
      }
      if (joints) for (const bone of rig.bones) {
        const radius = boneLength(bone) * 0.09;
        handle({ joint: bone.id, part: 'head' }, bone.id === selected ? 'selected' : 'normal', radius, true);
        handle({ joint: bone.id, part: 'tail' }, bone.id === selected ? 'selected' : 'normal', radius, true);
      }
    }
    for (const group of bones.children) {
      group.matrix.copy(matrices.get(group.userData.bone));
      group.matrixWorldNeedsUpdate = true;
    }
    for (const h of handles.children) {
      const d = h.userData;
      if (d.ik) h.position.fromArray(rig.ik.find(i => i.id === d.ik)[d.part]);
      else h.position.fromArray(boneById(rig, d.joint)[d.part]);
    }
  }

  // Heat map drawn over the mesh, sharing its posed vertices.
  const heatMaterial = new THREE.MeshBasicMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, transparent: true, opacity: 0.92, side: THREE.DoubleSide });
  const ramp = [[0.05, 0.1, 0.75], [0, 0.8, 0.9], [0.1, 0.85, 0.15], [1, 0.85, 0], [0.95, 0.05, 0.02]];
  function showHeat(meshes, weights, bone, version) {
    const key = meshes ? meshes.map(m => m.node.geometry.uuid).join() + bone : '';
    if (heat.userData.key !== key) {
      for (const h of heat.children) h.geometry.dispose();
      heat.clear();
      heat.userData = { key };
      for (const m of meshes || []) {
        const g = new THREE.BufferGeometry();
        g.setIndex(m.node.geometry.index);
        g.setAttribute('position', m.node.geometry.attributes.position);
        g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(m.keys.length * 3), 3));
        const mesh = new THREE.Mesh(g, heatMaterial);
        mesh.userData.source = m;
        mesh.matrixAutoUpdate = false;
        mesh.matrix.copy(m.toRoot);
        mesh.frustumCulled = false;
        heat.add(mesh);
      }
    }
    if (heat.userData.version === version) return;
    heat.userData.version = version;
    for (const mesh of heat.children) {
      const colour = mesh.geometry.attributes.color;
      mesh.userData.source.keys.forEach((k, i) => {
        const w = weights[k]?.[bone] || 0, x = w * (ramp.length - 1), a = Math.min(ramp.length - 2, Math.floor(x));
        const c = ramp[a].map((v, j) => v + (ramp[a + 1][j] - v) * (x - a));
        colour.setXYZ(i, ...c);
      });
      colour.needsUpdate = true;
    }
  }

  function draw(renderer, camera, rig, gizmoHelper) {
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    // Heat map first (it respects the model's depth), then bones on top when X-ray is on.
    heat.visible = true;
    bones.visible = handles.visible = false;
    renderer.render(scene, camera);
    if (rig.display.xray) renderer.clearDepth();
    heat.visible = false;
    bones.visible = handles.visible = rig.display.visible;
    renderer.render(scene, camera);
    if (gizmoHelper) { renderer.clearDepth(); bones.visible = handles.visible = false; scene.add(gizmoHelper); renderer.render(scene, camera); scene.remove(gizmoHelper); }
    bones.visible = handles.visible = rig.display.visible;
    heat.visible = true;
    renderer.autoClear = auto;
  }

  return { scene, base, bones, handles, update, showHeat, draw };
}
