// Moves an object's origin (pivot) without moving anything on screen, keyframes included.
import * as THREE from '../../lib/three.module.js';
import { evaluate } from '../../anim.js';
import { eachOwn } from '../hierarchy.js';

const CHANNELS = ['px', 'py', 'pz', 'rx', 'ry', 'rz', 'sx', 'sy', 'sz'];

/** Bounds of the object's own meshes in its local space, or of everything under it if it has none. */
export function localBounds(root) {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3(), inverse = root.matrixWorld.clone().invert(), point = new THREE.Vector3();
  const measure = node => {
    if (!node.isMesh || node.userData.helper) return;
    const m = inverse.clone().multiply(node.matrixWorld), p = node.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) box.expandByPoint(point.fromBufferAttribute(p, i).applyMatrix4(m));
  };
  eachOwn(root, measure);
  if (box.isEmpty()) root.traverse(measure);
  return box;
}

/** True when the pivot is clearly away from the part it belongs to. A hinge on an edge counts as inside. */
export function originIsOff(root) {
  const box = localBounds(root);
  if (box.isEmpty()) return false;
  const size = box.getSize(new THREE.Vector3());
  return !box.expandByScalar(Math.max(size.x, size.y, size.z) * 0.08 + 1e-4).containsPoint(new THREE.Vector3());
}

const shiftKeys = (set, times, values) => {
  const out = { ...set };
  ['px', 'py', 'pz'].forEach((c, i) => {
    out[c] = times.map((t, k) => {
      const old = set[c]?.find(key => Math.abs(key.t - t) < 1e-4);
      return { mode: 'linear', h: [0.42, 0, 0.58, 1], id: `${c}:${t}`, ...old, t, v: values[k][i] };
    });
  });
  return out;
};

/** Position keys after the origin moved by `d` (object space): p' = p + R S d at each key. */
export function offsetOrigin(set, d, base) {
  const times = [...new Set(CHANNELS.flatMap(c => (set[c] || []).map(k => k.t)))].sort((a, b) => a - b);
  if (!times.length) return set;
  const at = [...base.position.toArray(), base.rotation.x, base.rotation.y, base.rotation.z, ...base.scale.toArray()];
  return shiftKeys(set, times, times.map(t => {
    const v = CHANNELS.map((c, i) => (set[c]?.length ? evaluate(set[c], t) : at[i]));
    return d.clone().multiply(new THREE.Vector3(v[6], v[7], v[8]))
      .applyEuler(new THREE.Euler(v[3], v[4], v[5], base.rotation.order))
      .add(new THREE.Vector3(v[0], v[1], v[2])).toArray();
  }));
}

/**
 * Puts the origin at local point `d`. Meshes and child objects are shifted back so nothing moves.
 * `tracks` is the keyframe table, `childObjects` the objects parented to `o`.
 */
export function moveOrigin(o, d, { tracks = {}, childObjects = [], shiftMesh } = {}) {
  const back = d.clone().negate();
  if (tracks[o.id]) tracks[o.id] = offsetOrigin(tracks[o.id], d, o.root);
  o.root.position.add(d.clone().multiply(o.root.scale).applyQuaternion(o.root.quaternion));
  if (o.mesh) shiftMesh(o, back);   // editable shapes: the vertices themselves move
  for (const child of o.root.children) {
    if (child.userData.helper) continue;
    if (child.matrixAutoUpdate) child.position.add(back);
    else { child.matrix.premultiply(new THREE.Matrix4().makeTranslation(back.x, back.y, back.z)); child.matrixWorldNeedsUpdate = true; }
  }
  for (const child of childObjects) {
    const set = tracks[child.id];
    if (!set) continue;
    const next = { ...set };
    ['px', 'py', 'pz'].forEach((c, i) => { if (set[c]) next[c] = set[c].map(k => ({ ...k, v: k.v + back.getComponent(i) })); });
    tracks[child.id] = next;
  }
  o.root.updateMatrixWorld(true);
}
