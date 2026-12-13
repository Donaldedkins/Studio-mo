// Object hierarchy for Anora 3D: parenting, parent-to-bone and groups.
// The three.js tree is the hierarchy itself: a child object's root sits under its parent's root,
// or under a "socket" group inside it that follows one bone of the parent's rig. No DOM here.
import * as THREE from '../lib/three.module.js';
import { evaluate, closestEuler } from '../anim.js';

export const markRoot = root => { root.userData.anoraRoot = true; return root; };

/** Visits an object's own nodes only, never the nodes of objects parented to it. */
export function eachOwn(root, fn) {
  fn(root);
  for (const child of [...root.children]) if (!child.userData?.anoraRoot) eachOwn(child, fn);
}

export function parentOf(o, objects) {
  for (let node = o.root.parent; node; node = node.parent) {
    const hit = objects.find(x => x.root === node);
    if (hit) return hit;
  }
  return null;
}
export const childrenOf = (o, objects) => objects.filter(x => parentOf(x, objects) === o);
export const boneOf = o => o.root.parent?.userData?.socket || null;

export function isUnder(o, ancestor, objects) {
  for (let p = parentOf(o, objects); p; p = parentOf(p, objects)) if (p === ancestor) return true;
  return false;
}

/** Hidden parents hide their children, so picking and Filament must ask the whole chain. */
export function shown(root) {
  for (let node = root; node; node = node.parent) if (node.visible === false) return false;
  return true;
}

export function socketFor(root, boneId) {
  let socket = root.children.find(c => c.userData.socket === boneId);
  if (!socket) {
    socket = new THREE.Group();
    socket.name = 'BoneSocket';
    socket.userData.socket = boneId;
    socket.matrixAutoUpdate = false;
    root.add(socket);
  }
  return socket;
}

/** Moves every socket under `root` with its bone. `deltaOf(boneId)` returns posed * rest^-1, or null. */
export function poseSockets(root, deltaOf) {
  for (const child of root.children) {
    if (!child.userData?.socket) continue;
    child.matrix.copy(deltaOf(child.userData.socket) || new THREE.Matrix4());
    child.matrixWorldNeedsUpdate = true;
  }
}

/**
 * Puts `o` under `parent` (or back into the scene), optionally following one of the parent's bones.
 * The object stays where it is on screen.
 */
export function link(o, parent, { scene, objects, bone = null }) {
  if (parent && (parent === o || isUnder(parent, o, objects))) throw new Error('An object cannot be parented to itself or to its own child');
  const target = !parent ? scene : bone ? socketFor(parent.root, bone) : parent.root;
  target.updateWorldMatrix(true, false);
  target.attach(o.root);
  o.root.updateMatrixWorld(true);
}

/** Parents before children, with a depth for indenting. Children of collapsed objects are left out. */
export function treeOrder(objects, collapsed = new Set()) {
  const kids = new Map();
  for (const o of objects) {
    const p = parentOf(o, objects);
    if (!kids.has(p)) kids.set(p, []);
    kids.get(p).push(o);
  }
  const out = [];
  const walk = (parent, depth) => {
    for (const o of kids.get(parent) || []) {
      const children = kids.get(o)?.length || 0;
      out.push({ o, depth, children });
      if (!collapsed.has(o.id)) walk(o, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

const CHANNELS = ['px', 'py', 'pz', 'rx', 'ry', 'rz', 'sx', 'sy', 'sz'];

/**
 * Object keys are local to the parent. After reparenting, rewrite them so the motion stays where it was.
 * `change` is newParentWorld^-1 * oldParentWorld; `now` holds the object's local values from before the move.
 */
export function rebaseTracks(set, change, now) {
  const times = [...new Set(CHANNELS.flatMap(c => (set[c] || []).map(k => k.t)))].sort((a, b) => a - b);
  if (!times.length) return set;
  const base = [...now.position.toArray(), now.rotation.x, now.rotation.y, now.rotation.z, ...now.scale.toArray()];
  let previous = null;
  const rows = times.map(t => {
    const v = CHANNELS.map((c, i) => (set[c]?.length ? evaluate(set[c], t) : base[i]));
    const m = new THREE.Matrix4().compose(new THREE.Vector3(v[0], v[1], v[2]),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(v[3], v[4], v[5], now.rotation.order)), new THREE.Vector3(v[6], v[7], v[8]));
    const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    change.clone().multiply(m).decompose(p, q, s);
    const e = new THREE.Euler().setFromQuaternion(q, now.rotation.order);
    let r = [e.x, e.y, e.z];
    if (previous && now.rotation.order === 'XYZ') r = closestEuler(previous, r);
    previous = r;
    return [...p.toArray(), ...r, ...s.toArray()];
  });
  const out = { ...set };
  CHANNELS.forEach((c, i) => {
    out[c] = times.map((t, k) => {
      const old = set[c]?.find(key => Math.abs(key.t - t) < 1e-4);
      return { t, mode: old?.mode || 'linear', h: old?.h?.slice() || [0.42, 0, 0.58, 1], id: old?.id || `${c}:${t}`, v: rows[k][i] };
    });
  });
  return out;
}
