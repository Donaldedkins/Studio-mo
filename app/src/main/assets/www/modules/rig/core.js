// Anora rig core: bones, FK, IK, constraints and skin weights. No DOM; runs in node tests.
// All rig coordinates are in the rigged object's local space.
import * as THREE from '../../lib/three.module.js';
import { applyConstraintStack } from '../rigging/constraints/evaluator.js';
import { assignWidget } from './widgets.js';

const Y = new THREE.Vector3(0, 1, 0);
const V = a => new THREE.Vector3().fromArray(a);
export const clone = data => JSON.parse(JSON.stringify(data));

export function createRig() {
  return {
    version: 1, seq: 1, bones: [], pose: {}, poseTarget: null, widgetPoseMode: 'trs1', ik: [], constraints: [], linked: true,
    weights: null, keys: [], widgets: [],
    display: { type: 'octahedral', draw: 'solid', xray: true, visible: true, widgets: true },
  };
}

export const boneById = (rig, id) => rig.bones.find(b => b.id === id) || null;

export function addBone(rig, { name, parent = null, head, tail, shape = 'circle', size = 1 }) {
  if (parent && !boneById(rig, parent)) throw new Error('Parent bone not found');
  if (V(head).distanceTo(V(tail)) < 1e-5) throw new Error('A bone needs some length');
  const id = 'b' + rig.seq++;
  const bone = { id, name: uniqueName(rig, name || 'Bone'), parent, head: [...head], tail: [...tail], shape, size };
  rig.bones.push(bone);
  return bone;
}

function uniqueName(rig, base) {
  const taken = new Set(rig.bones.map(b => b.name));
  if (!taken.has(base)) return base;
  const side = /\.[LR]$/.exec(base)?.[0] || '';
  const stem = base.slice(0, base.length - side.length).replace(/\.\d+$/, '');
  let n = 1;
  while (taken.has(`${stem}.${String(n).padStart(3, '0')}${side}`)) n++;
  return `${stem}.${String(n).padStart(3, '0')}${side}`;
}

// Deleting a bone hands its children to its parent and removes everything that pointed at it.
export function removeBone(rig, id) {
  const bone = boneById(rig, id);
  if (!bone) return;
  const rest = new Map(rig.bones.map(b => [b.id, restMatrix(b)]));
  for (const w of rig.widgets || []) if (w.bone === id) assignWidget(rig, w, null, rest);
  for (const b of rig.bones) if (b.parent === id) b.parent = bone.parent;
  rig.bones = rig.bones.filter(b => b.id !== id);
  delete rig.pose[id];
  rig.ik = rig.ik.filter(i => i.bone !== id && i.driver !== id);
  rig.constraints = rig.constraints.filter(c => c.bone !== id && c.target !== id);
  if (rig.weights) for (const [key, w] of Object.entries(rig.weights)) { delete w[id]; normalize(w); rig.weights[key] = w; }
}

export function mirrorBone(rig, id) {
  const bone = boneById(rig, id);
  if (!bone) return null;
  const flip = p => [-p[0], p[1], p[2]];
  const swap = n => n.endsWith('.L') ? n.slice(0, -2) + '.R' : n.endsWith('.R') ? n.slice(0, -2) + '.L' : null;
  if (!swap(bone.name)) bone.name = uniqueName(rig, bone.name + (bone.head[0] + bone.tail[0] >= 0 ? '.L' : '.R'));
  const parent = boneById(rig, bone.parent);
  const twin = parent && swap(parent.name) && rig.bones.find(b => b.name === swap(parent.name));
  const made = addBone(rig, { name: swap(bone.name), parent: twin?.id || bone.parent, head: flip(bone.head), tail: flip(bone.tail), shape: bone.shape, size: bone.size });
  made.roll = -(bone.roll || 0);
  made.thickness = bone.thickness;
  return made;
}

export function poseOf(rig, id) { return rig.pose[id] || (rig.pose[id] = { t: [0, 0, 0], r: [0, 0, 0], s: [1, 1, 1], stretch: 1 }); }

export function restMatrix(bone) {
  const head = V(bone.head), dir = V(bone.tail).sub(head).normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(Y, dir);
  if (bone.roll) q.multiply(new THREE.Quaternion().setFromAxisAngle(Y, bone.roll));
  return new THREE.Matrix4().compose(head, q, new THREE.Vector3(1, 1, 1));
}

// Move a bone's two ends in the rest pose; joints it shares with other bones travel with it.
export function setBoneEnds(rig, id, head, tail) {
  const bone = boneById(rig, id), next = [[bone.head, head], [bone.tail, tail]].map(([a, b]) => [[...a], [...b]]);
  if (V(head).distanceTo(V(tail)) < 1e-3) return;
  const same = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-5);
  for (const other of rig.bones) for (const end of ['head', 'tail']) {
    const hit = next.find(([from]) => same(other[end], from));
    if (hit) other[end] = [...hit[1]];
  }
  bone.head = [...head]; bone.tail = [...tail];
}

// Pose scale is always the same on all axes, so a bone grows or shrinks but never stretches.
export const uniform = s => { const v = Math.max(0.05, Math.abs(s)); return [v, v, v]; };
export const boneLength = bone => V(bone.head).distanceTo(V(bone.tail));

/**
 * Evaluate the whole skeleton.
 * resolveObject(id) returns a scene object's position in rig space, or null.
 * Returns { matrices: Map(id -> posed Matrix4), warnings: [] }.
 */
export function solveRig(rig, resolveObject = () => null) {
  const rest = new Map(rig.bones.map(b => [b.id, restMatrix(b)]));
  const matrices = new Map(), channels = new Map(), busy = new Set(), warnings = [];
  const constraintsFor = id => rig.linked ? rig.constraints.filter(c => c.bone === id && c.enabled !== false && c.influence > 0) : [];

  const solveBone = id => {
    if (matrices.has(id)) return matrices.get(id);
    const bone = boneById(rig, id);
    if (busy.has(id)) { warnings.push(`Dependency loop at ${bone.name}; one constraint was skipped`); return null; }
    busy.add(id);
    const parent = bone.parent && boneById(rig, bone.parent) ? solveBone(bone.parent) : null;
    const base = parent
      ? parent.clone().multiply(rest.get(bone.parent).clone().invert()).multiply(rest.get(id))
      : rest.get(id).clone();
    const p = rig.pose[id] || { t: [0, 0, 0], r: [0, 0, 0], s: [1, 1, 1], stretch: 1 };
    // A child bone is joined to its parent, so it only ever turns about its base.
    let local = { location: bone.parent && !rig.imported ? [0, 0, 0] : [...p.t], rotation: [...p.r], scale: [...p.s] };
    const aims = [];
    for (const c of constraintsFor(id)) {
      let source = null;
      if (c.target && boneById(rig, c.target)) {
        if (solveBone(c.target)) source = channels.get(c.target);
        else continue;
      } else if (c.target) {
        const at = resolveObject(c.target);
        if (at) source = { location: at.toArray(), rotation: [0, 0, 0], scale: [1, 1, 1] };
      }
      if (c.type === 'damped-track') { aims.push(c); continue; }
      const needsTarget = c.type.startsWith('copy-');
      if (needsTarget && !source) { warnings.push(`${bone.name}: ${c.type} has no target`); continue; }
      local = applyConstraintStack(local, [{ ...c, targetId: needsTarget ? c.target : null, order: 0 }], () => source);
    }
    local.scale = uniform(local.scale[0] === local.scale[1] ? local.scale[0] : Math.cbrt(Math.abs(local.scale[0] * local.scale[1] * local.scale[2])));
    channels.set(id, local);
    const matrix = base.multiply(new THREE.Matrix4().compose(
      V(local.location), new THREE.Quaternion().setFromEuler(new THREE.Euler().fromArray(local.rotation)), V(local.scale)));
    for (const c of aims) {
      let at = null;
      if (c.target && boneById(rig, c.target)) {
        const m = solveBone(c.target);
        if (m) at = new THREE.Vector3().setFromMatrixPosition(m);
      } else if (c.target) at = resolveObject(c.target);
      if (!at) { warnings.push(`${bone.name}: damped-track has no target`); continue; }
      const head = new THREE.Vector3().setFromMatrixPosition(matrix);
      const now = Y.clone().transformDirection(matrix), want = at.clone().sub(head).normalize();
      if (want.lengthSq() < 0.5) continue;
      rotateAbout(matrix, head, new THREE.Quaternion().setFromUnitVectors(now, want), c.influence);
    }
    busy.delete(id);
    matrices.set(id, matrix);
    return matrix;
  };
  for (const b of rig.bones) solveBone(b.id);
  if (rig.linked) for (const ik of rig.ik) {
    const followed = ik.follow && resolveObject(ik.follow);
    if (followed) ik.target = followed.toArray();
    solveIK(rig, ik, matrices);
  }
  return { matrices, warnings };
}

function aboutPoint(point, q) {
  return new THREE.Matrix4().makeTranslation(point.x, point.y, point.z)
    .multiply(new THREE.Matrix4().makeRotationFromQuaternion(q))
    .multiply(new THREE.Matrix4().makeTranslation(-point.x, -point.y, -point.z));
}
function rotateAbout(matrix, point, q, influence = 1) {
  matrix.premultiply(aboutPoint(point, new THREE.Quaternion().slerp(q, influence)));
}
function descendants(rig, id) {
  const out = [id];
  for (let i = 0; i < out.length; i++) for (const b of rig.bones) if (b.parent === out[i] && !out.includes(b.id)) out.push(b.id);
  return out;
}
export function ikChain(rig, ik) {
  const chain = [];
  for (let b = boneById(rig, ik.bone); b && chain.length < ik.chain; b = boneById(rig, b.parent)) chain.unshift(b);
  return chain;
}
export function tipOf(rig, id, matrices) {
  return new THREE.Vector3(0, boneLength(boneById(rig, id)), 0).applyMatrix4(matrices.get(id));
}

// FABRIK on the joint positions, then the bones are swung onto the solved joints.
function solveIK(rig, ik, matrices) {
  if (ik.enabled === false || !(ik.influence > 0)) return;
  const chain = ikChain(rig, ik);
  if (!chain.length) return;
  const p = chain.map(b => new THREE.Vector3().setFromMatrixPosition(matrices.get(b.id)));
  p.push(tipOf(rig, chain.at(-1).id, matrices));
  const len = chain.map((_, i) => p[i].distanceTo(p[i + 1]));
  const root = p[0].clone(), target = V(ik.target), pole = ik.usePole ? V(ik.pole) : null;
  const reach = len.reduce((a, b) => a + b, 0);
  const toward = target.clone().sub(root);
  if (toward.length() >= reach - 1e-5) {
    toward.normalize();
    for (let i = 1; i < p.length; i++) p[i].copy(p[i - 1]).addScaledVector(toward, len[i - 1]);
  } else {
    // A perfectly straight chain cannot decide which way to fold, so nudge it toward the pole.
    const hint = pole ? pole.clone().sub(root) : new THREE.Vector3(0.31, 0.11, 0.94);
    for (let i = 1; i < p.length - 1; i++) p[i].addScaledVector(hint.clone().normalize(), reach * 0.02);
    for (let it = 0; it < 32; it++) {
      p[p.length - 1].copy(target);
      for (let i = p.length - 2; i >= 0; i--) p[i].sub(p[i + 1]).setLength(len[i]).add(p[i + 1]);
      p[0].copy(root);
      for (let i = 1; i < p.length; i++) p[i].sub(p[i - 1]).setLength(len[i - 1]).add(p[i - 1]);
      if (p.at(-1).distanceTo(target) < 1e-5) break;
    }
  }
  if (pole && p.length > 2) {
    const axis = p.at(-1).clone().sub(root).normalize();
    const flat = v => v.clone().sub(root).addScaledVector(axis, -v.clone().sub(root).dot(axis));
    const a = flat(p[1]), b = flat(pole);
    if (a.lengthSq() > 1e-10 && b.lengthSq() > 1e-10) {
      a.normalize(); b.normalize();
      const angle = Math.atan2(a.clone().cross(b).dot(axis), a.dot(b));
      const q = new THREE.Quaternion().setFromAxisAngle(axis, angle);
      for (let i = 1; i < p.length - 1; i++) p[i].sub(root).applyQuaternion(q).add(root);
    }
  }
  chain.forEach((bone, i) => {
    const m = matrices.get(bone.id);
    const head = new THREE.Vector3().setFromMatrixPosition(m);
    const now = Y.clone().transformDirection(m), want = p[i + 1].clone().sub(head).normalize();
    const q = new THREE.Quaternion().slerp(new THREE.Quaternion().setFromUnitVectors(now, want), ik.influence);
    const turn = aboutPoint(head, q);
    for (const id of descendants(rig, bone.id)) matrices.get(id)?.premultiply(turn);
  });
  placeDriver(rig, ik, chain.at(-1), matrices);
}

// The driver sits outside the solve: it rides the end of the chain, keeps its own orientation,
// and its roll twists the last solved bone.
function placeDriver(rig, ik, end, matrices) {
  const driver = ik.driver && boneById(rig, ik.driver);
  if (!driver) return;
  const own = new THREE.Quaternion().setFromEuler(new THREE.Euler().fromArray(rig.pose[driver.id]?.r || [0, 0, 0]));
  const roll = 2 * Math.atan2(own.y, own.w) * ik.influence;
  const m = matrices.get(end.id);
  const twist = aboutPoint(new THREE.Vector3().setFromMatrixPosition(m),
    new THREE.Quaternion().setFromAxisAngle(Y.clone().transformDirection(m), roll));
  for (const id of descendants(rig, end.id)) matrices.get(id)?.premultiply(twist);
  const old = matrices.get(driver.id), scale = new THREE.Vector3().setFromMatrixScale(old);
  const desired = new THREE.Matrix4().compose(tipOf(rig, end.id, matrices), restQuaternion(driver).multiply(own), scale);
  const delta = desired.multiply(old.clone().invert());
  for (const id of descendants(rig, driver.id)) matrices.get(id)?.premultiply(delta);
}
const restQuaternion = bone => new THREE.Quaternion().setFromRotationMatrix(restMatrix(bone));

// ---------- extrude, per-bone FK / IK, and posing ----------
/** A new bone grown from this bone's tip or base. Repeats fan out so branches never hide each other. */
export function extrudeBone(rig, id, from = 'tip') {
  const bone = boneById(rig, id);
  const head = from === 'tip' ? bone.tail : bone.head;
  const parent = from === 'tip' ? bone.id : bone.parent || bone.id;
  const length = boneLength(bone);
  const along = V(bone.tail).sub(V(bone.head)).normalize();
  let side = new THREE.Vector3(0, 0, 1).cross(along);
  if (side.lengthSq() < 1e-4) side.set(1, 0, 0);
  side.normalize();
  const used = rig.bones.filter(b => V(b.head).distanceTo(V(head)) < 1e-4).map(b => V(b.tail).sub(V(b.head)).normalize());
  const normal = along.clone().cross(side);
  const options = [along];
  for (const tilt of [Math.PI / 4, Math.PI / 2]) for (const s of [side, side.clone().negate(), normal, normal.clone().negate()]) {
    options.push(along.clone().multiplyScalar(Math.cos(tilt)).addScaledVector(s, Math.sin(tilt)));
  }
  const dir = options.find(d => used.every(u => u.angleTo(d) > 0.3)) || side;
  return addBone(rig, { name: bone.name, parent, head, tail: dir.clone().multiplyScalar(length).add(V(head)).toArray(), shape: bone.shape });
}

export const ikOf = (rig, id) => rig.ik.find(i => ikChain(rig, i).some(b => b.id === id)) || null;
export const driverIK = (rig, id) => rig.ik.find(i => i.driver === id) || null;
export const boneMode = (rig, id) => (ikOf(rig, id)?.influence > 0 ? 'ik' : 'fk');

/** IK from `rootId` down to a driver. Without a driver, one is added at the tip of `tipId`. */
export function addDriverIK(rig, rootId, driverId, tipId) {
  let driver = driverId && boneById(rig, driverId);
  const end = driver ? boneById(rig, driver.parent) : boneById(rig, tipId);
  const path = [];
  for (let b = end; b; b = boneById(rig, b.parent)) { path.unshift(b); if (b.id === rootId) break; }
  if (path[0]?.id !== rootId) throw new Error('The driver must be further down the chain than the IK root');
  if (!driver) {
    const along = V(end.tail).sub(V(end.head)).multiplyScalar(0.5);
    driver = addBone(rig, { name: end.name.replace(/(\.\d+)?$/, '') + ' IK', parent: end.id, head: end.tail, tail: along.add(V(end.tail)).toArray() });
  }
  const ids = new Set(path.map(b => b.id));
  rig.ik = rig.ik.filter(i => !ikChain(rig, i).some(b => ids.has(b.id)));
  const ik = addIK(rig, end.id, path.length);
  ik.driver = driver.id;
  return ik;
}

/** The FK / IK switch of one bone. IK always runs unbroken up to the end of its chain. */
export function setBoneMode(rig, id, mode, resolveObject) {
  const ik = ikOf(rig, id);
  if (mode === 'fk') {
    if (!ik) return;
    const chain = ikChain(rig, ik), at = chain.findIndex(b => b.id === id);
    const { matrices } = solveRig(rig, resolveObject);
    for (const b of chain) setPoseFromMatrix(rig, b.id, matrices.get(b.id), matrices, ['r']);
    ik.chain = chain.length - 1 - at;
    if (!ik.chain) rig.ik = rig.ik.filter(i => i !== ik);
    return;
  }
  rig.linked = true;
  if (ik) { if (!(ik.influence > 0)) { snapIK(rig, ik, resolveObject); ik.influence = 1; } return ik; }
  if (driverIK(rig, id)) throw new Error('This bone is an IK driver');
  for (const other of rig.ik) {
    let steps = 0;
    for (let b = ikChain(rig, other)[0]; b; b = boneById(rig, b.parent), steps++) if (b.id === id) {
      other.chain += steps; snapIK(rig, other, resolveObject); other.influence = 1; return other;
    }
  }
  let leaf = boneById(rig, id);
  for (let next; (next = rig.bones.filter(b => b.parent === leaf.id)).length === 1 && !driverIK(rig, next[0].id);) leaf = next[0];
  return addDriverIK(rig, id, null, leaf.id);
}

/**
 * Pose a bone so it ends up as `desired` (rig space). `move` is how far it was dragged.
 * Joints never break: a child bone turns about its base, an IK bone or driver moves the IK target.
 */
export function poseBone(rig, id, { matrices, start, move, desired, target }) {
  const bone = boneById(rig, id), driver = driverIK(rig, id), ik = driver || ikOf(rig, id);
  if (move && ik && ik.influence > 0) { ik.target = V(target?.[ik.id] || ik.target).add(move).toArray(); return; }
  if (driver && driver.influence > 0) {
    const q = new THREE.Quaternion(); desired.decompose(new THREE.Vector3(), q, new THREE.Vector3());
    poseOf(rig, id).r = new THREE.Euler().setFromQuaternion(restQuaternion(bone).invert().multiply(q)).toArray().slice(0, 3);
    return;
  }
  if (!move) return setPoseFromMatrix(rig, id, desired, matrices, ['r']);
  if (!bone.parent || rig.imported) return setPoseFromMatrix(rig, id, start.clone().setPosition(new THREE.Vector3().setFromMatrixPosition(start).add(move)), matrices, ['t']);
  const head = new THREE.Vector3().setFromMatrixPosition(start);
  const arm = new THREE.Vector3(0, boneLength(bone), 0).applyMatrix4(start).sub(head);
  swingBone(rig, id, matrices, start, arm, arm.clone().add(move));
}

/** Turn a bone about its base by whatever rotation carries the arm `from` onto `to`. */
export function swingBone(rig, id, matrices, start, from, to) {
  if (from.lengthSq() < 1e-8 || to.lengthSq() < 1e-8) return;
  const head = new THREE.Vector3().setFromMatrixPosition(start);
  const q = new THREE.Quaternion().setFromUnitVectors(from.clone().normalize(), to.clone().normalize());
  poseBone(rig, id, { matrices, start, desired: aboutPoint(head, q).multiply(start) });
}
export function turnAbout(start, q) { return aboutPoint(new THREE.Vector3().setFromMatrixPosition(start), q).multiply(start); }

export function addIK(rig, boneId, chain = 2) {
  if (!boneById(rig, boneId)) throw new Error('Select a bone first');
  rig.ik = rig.ik.filter(i => i.bone !== boneId);
  const ik = { id: 'ik' + rig.seq++, bone: boneId, chain: 1, target: [0, 0, 0], pole: [0, 0, 0], usePole: true, influence: 1, enabled: true };
  let count = 0;
  for (let b = boneById(rig, boneId); b && count < chain; b = boneById(rig, b.parent)) count++;
  ik.chain = count;
  rig.ik.push(ik);
  snapIK(rig, ik);
  return ik;
}

// Put the IK target (and pole) where the current pose already is, so switching to IK does not jump.
export function snapIK(rig, ik, resolveObject) {
  const was = ik.enabled;
  ik.enabled = false;
  const { matrices } = solveRig(rig, resolveObject);
  ik.enabled = was;
  const chain = ikChain(rig, ik);
  const root = new THREE.Vector3().setFromMatrixPosition(matrices.get(chain[0].id));
  const tip = tipOf(rig, chain.at(-1).id, matrices);
  ik.target = tip.toArray();
  const mid = chain.length > 1 ? new THREE.Vector3().setFromMatrixPosition(matrices.get(chain[1].id)) : root.clone().lerp(tip, 0.5);
  const out = mid.clone().sub(root.clone().lerp(tip, 0.5));
  if (out.length() < 1e-4) out.set(0, 0, 1);
  ik.pole = mid.clone().addScaledVector(out.normalize(), root.distanceTo(tip) * 0.6 + 0.2).toArray();
}

// Turn the solved IK pose back into ordinary bone rotations, so FK continues from where IK left off.
export function bakeToFK(rig, resolveObject) {
  const { matrices } = solveRig(rig, resolveObject);
  const ids = new Set(rig.ik.flatMap(ik => ikChain(rig, ik).map(b => b.id)));
  for (const bone of rig.bones) if (ids.has(bone.id)) setPoseFromMatrix(rig, bone.id, matrices.get(bone.id), matrices, ['r']);
  for (const ik of rig.ik) ik.influence = 0;
}

// Write the pose channels that would put a bone at `world` (rig space), given its parent's matrix.
export function setPoseFromMatrix(rig, id, world, matrices, parts = ['t', 'r', 's']) {
  const bone = boneById(rig, id), parent = boneById(rig, bone.parent);
  const base = parent
    ? matrices.get(parent.id).clone().multiply(restMatrix(parent).invert()).multiply(restMatrix(bone))
    : restMatrix(bone);
  const t = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  base.invert().multiply(world).decompose(t, q, s);
  const pose = poseOf(rig, id);
  if (parts.includes('t')) pose.t = t.toArray();
  if (parts.includes('r')) pose.r = new THREE.Euler().setFromQuaternion(q).toArray().slice(0, 3);
  if (parts.includes('s')) pose.s = uniform(Math.cbrt(Math.abs(s.x * s.y * s.z)));
}

export function resetPose(rig) {
  const { matrices } = solveRig({ ...rig, pose: {}, ik: [], constraints: [] });
  rig.pose = {};
  for (const ik of rig.ik) {
    const chain = ikChain(rig, ik);
    ik.target = tipOf(rig, chain.at(-1).id, matrices).toArray();
  }
}

// ---------- keyframes ----------
const snapshot = rig => clone({ pose: rig.pose, ik: rig.ik.map(i => ({ id: i.id, target: i.target, pole: i.pole, influence: i.influence })) });
export function setPoseKey(rig, t) {
  rig.keys = rig.keys.filter(k => Math.abs(k.t - t) > 1e-4);
  rig.keys.push({ t, ...snapshot(rig) });
  rig.keys.sort((a, b) => a.t - b.t);
}
export function applyKeys(rig, t) {
  const keys = rig.keys;
  if (!keys.length) return;
  let a = keys[0], b = keys[0];
  if (t >= keys.at(-1).t) a = b = keys.at(-1);
  else if (t > keys[0].t) { let i = 0; while (keys[i + 1].t <= t) i++; a = keys[i]; b = keys[i + 1]; }
  const u = a === b ? 0 : (t - a.t) / (b.t - a.t);
  const mix = (x, y) => x.map((v, i) => v + (y[i] - v) * u);
  const rest = { t: [0, 0, 0], r: [0, 0, 0], s: [1, 1, 1] };
  const quat = r => new THREE.Quaternion().setFromEuler(new THREE.Euler().fromArray(r));
  for (const bone of rig.bones) {
    const pa = a.pose[bone.id] || rest, pb = b.pose[bone.id] || rest;
    const q = quat(pa.r).slerp(quat(pb.r), u);
    rig.pose[bone.id] = { t: mix(pa.t, pb.t), r: new THREE.Euler().setFromQuaternion(q).toArray().slice(0, 3), s: mix(pa.s, pb.s) };
  }
  for (const ik of rig.ik) {
    const ia = a.ik.find(i => i.id === ik.id), ib = b.ik.find(i => i.id === ik.id) || ia;
    if (!ia) continue;
    ik.target = mix(ia.target, ib.target);
    ik.pole = mix(ia.pole, ib.pole);
    ik.influence = ia.influence + (ib.influence - ia.influence) * u;
  }
}

// ---------- weights ----------
export const pointKey = p => `${Math.round(p[0] * 1e4)},${Math.round(p[1] * 1e4)},${Math.round(p[2] * 1e4)}`;

export function normalize(w) {
  let total = 0;
  for (const v of Object.values(w)) total += v;
  if (total > 0) for (const id of Object.keys(w)) { w[id] /= total; if (w[id] < 1e-4) delete w[id]; }
  return w;
}

function segmentDistance(p, a, b) {
  const ab = b.clone().sub(a);
  const t = Math.max(0, Math.min(1, p.clone().sub(a).dot(ab) / (ab.lengthSq() || 1)));
  return p.distanceTo(a.clone().addScaledVector(ab, t));
}

// Closest-bone weighting with a soft blend where bones are about equally near.
export function autoWeights(rig, points) {
  const segments = rig.bones.map(b => [b.id, V(b.head), V(b.tail)]);
  const out = {};
  for (const point of points) {
    if (!segments.length) break;
    const p = V(point);
    const near = segments.map(([id, a, b]) => [id, segmentDistance(p, a, b) + 1e-4]).sort((x, y) => x[1] - y[1]).slice(0, 4);
    const w = {};
    for (const [id, d] of near) w[id] = (near[0][1] / d) ** 6;
    out[pointKey(point)] = normalize(w);
  }
  return out;
}

/** A brush smaller than the triangle under it would touch no vertex at all (low-poly meshes), so it grows to reach its corners. */
export function reachingRadius(radius, center, corners) {
  const c = V(center), far = corners.map(p => V(p).distanceTo(c));
  return Math.min(...far) <= radius ? radius : Math.max(...far) * 1.15;
}

/** Changes whenever bones are added, removed or refitted, so automatic weights know to rebuild. */
export const boneSignature = rig => JSON.stringify(rig.bones.map(b => [b.id, b.head, b.tail]));

/** One brush dab. mode: add | subtract | smooth. Returns how many points changed. */
export function paintWeights(weights, points, { bone, center, radius, strength, mode }) {
  const c = center.isVector3 ? center : V(center);
  const inside = [];
  for (let i = 0; i < points.length; i++) {
    const d = V(points[i].at).distanceTo(c);
    if (d <= radius) inside.push({ key: points[i].key, fall: 1 - (d / radius) ** 2 });
  }
  if (!inside.length) return 0;
  const average = inside.reduce((s, p) => s + (weights[p.key]?.[bone] || 0), 0) / inside.length;
  for (const { key, fall } of inside) {
    const w = weights[key] || (weights[key] = {});
    const now = w[bone] || 0, k = strength * Math.max(0.15, fall);
    let next = mode === 'add' ? now + k : mode === 'subtract' ? now - k : now + (average - now) * k;
    next = Math.max(0, Math.min(1, next));
    const others = Object.keys(w).filter(id => id !== bone);
    const total = others.reduce((s, id) => s + w[id], 0);
    // With no other bone to take up the slack the point stays fully on this one.
    if (!others.length || total <= 0) { if (next > 0) w[bone] = 1; continue; }
    for (const id of others) w[id] *= (1 - next) / total;
    if (next > 0) w[bone] = next; else delete w[bone];
    for (const id of others) if (w[id] < 1e-4) delete w[id];
  }
  return inside.length;
}

// ---------- ready-made skeletons, fitted to a bounding box ----------
export function addPreset(rig, kind, box) {
  const size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
  const lo = box.min, hi = box.max;
  if (kind === 'chain') {
    const axis = size.x > size.y && size.x > size.z ? 0 : size.z > size.y ? 2 : 1;
    let parent = null;
    for (let i = 0; i < 3; i++) {
      const at = f => { const p = c.toArray(); p[axis] = lo.getComponent(axis) + size.getComponent(axis) * f; return p; };
      parent = addBone(rig, { name: 'Chain', parent: parent?.id, head: at(i / 3), tail: at((i + 1) / 3) });
    }
    return parent;
  }
  const at = (x, y, z = 0) => [c.x + x * size.x / 2, lo.y + y * size.y, c.z + z * size.z / 2];
  const make = (name, parent, head, tail, shape) => addBone(rig, { name, parent: parent?.id, head, tail, shape });
  const hips = make('Hips', null, at(0, 0.46), at(0, 0.56), 'cube');
  const spine = make('Spine', hips, at(0, 0.56), at(0, 0.68), 'circle');
  const chest = make('Chest', spine, at(0, 0.68), at(0, 0.82), 'circle');
  const neck = make('Neck', chest, at(0, 0.82), at(0, 0.87), 'circle');
  make('Head', neck, at(0, 0.87), [c.x, hi.y, c.z], 'sphere');
  for (const [side, s] of [['L', 1], ['R', -1]]) {
    const upper = make('UpperArm.' + side, chest, at(0.2 * s, 0.79), at(0.55 * s, 0.77), 'circle');
    const fore = make('ForeArm.' + side, upper, at(0.55 * s, 0.77), at(0.84 * s, 0.75), 'circle');
    make('Hand.' + side, fore, at(0.84 * s, 0.75), at(1 * s, 0.74), 'square');
    const thigh = make('Thigh.' + side, hips, at(0.22 * s, 0.48), at(0.23 * s, 0.26, 0.06), 'circle');
    const shin = make('Shin.' + side, thigh, at(0.23 * s, 0.26, 0.06), at(0.24 * s, 0.05), 'circle');
    make('Foot.' + side, shin, at(0.24 * s, 0.05), at(0.24 * s, 0.02, 0.8), 'square');
  }
  return hips;
}
