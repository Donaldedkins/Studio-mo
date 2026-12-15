// Auto multiselect: tapping a second object soon after the first starts it; while it is on, taps add or remove
// objects and one gizmo moves, turns or sizes them all together. A tiny exit button sits on the right edge.
import * as THREE from '../lib/three.module.js';

const AUTO_MS = 1200;

/** Applies the world-space change from `before` to `after` (both THREE.Matrix4 of the pivot) to every member. */
export function applyPivotDelta(members, before, after) {
  const delta = new THREE.Matrix4().copy(after).multiply(before.clone().invert());
  const parentInv = new THREE.Matrix4(), world = new THREE.Matrix4();
  for (const root of members) {
    root.updateWorldMatrix(true, false);
    world.multiplyMatrices(delta, root.matrixWorld);
    if (root.parent) { root.parent.updateWorldMatrix(true, false); parentInv.copy(root.parent.matrixWorld).invert(); world.premultiply(parentInv); }
    world.decompose(root.position, root.quaternion, root.scale);
    root.updateMatrix();
  }
}

export function createMultiSelect({ scene, gizmo, state, select, history, say, ui, canJoin = () => true, now = () => performance.now(), host = document.body }) {
  const picked = new Set();               // scene objects (the app's `o`, with `.root`)
  const pivot = new THREE.Object3D();
  let active = false, lastTap = null, before = null, grabbed = null;

  const button = document.createElement('button');
  button.id = 'multiExit'; button.hidden = true; button.textContent = '✕ Multi';
  button.title = 'Leave multiselect';
  button.style.cssText = 'position:fixed;right:6px;top:50%;transform:translateY(-50%);z-index:13;padding:4px 7px;font-size:10px;' +
    'border-radius:12px;background:#202833e6;border:1px solid #b4f06a;color:#b4f06a;opacity:.92';
  button.onclick = () => exit(true);
  host.append(button);

  const roots = () => [...picked].map(o => o.root);
  const grab = () => roots().map(r => [r, r.position.clone(), r.quaternion.clone(), r.scale.clone()]);

  function centre() {
    const box = new THREE.Box3();
    for (const r of roots()) box.expandByObject(r);
    pivot.position.copy(box.isEmpty() ? new THREE.Vector3() : box.getCenter(new THREE.Vector3()));
    pivot.quaternion.identity(); pivot.scale.set(1, 1, 1); pivot.updateMatrixWorld(true);
    before = pivot.matrixWorld.clone();
  }
  function refresh() {
    button.hidden = !active;
    if (!active) return;
    button.textContent = '✕ Multi · ' + picked.size;
    if (pivot.parent !== scene) scene.add(pivot);
    centre();
    gizmo.detach(); gizmo.attach(pivot);
  }
  function enter(a, b) {
    active = true; picked.clear(); picked.add(a); picked.add(b);
    say('Multiselect: tap objects to add or remove, ✕ on the right to leave');
    refresh(); ui();
  }
  function exit(reselect = true) {
    if (!active) return false;
    active = false; lastTap = null;
    const keep = [...picked].pop() || null;
    picked.clear(); gizmo.detach(); pivot.removeFromParent(); button.hidden = true;
    if (!reselect) return true;
    if (keep) select(keep); else ui();
    return true;
  }
  /** Called for every object tap. Returns true when multiselect handled it (the caller then does nothing). */
  function tap(o) {
    if (!o) return false;
    const t = now();
    if (active) {
      if (picked.has(o)) picked.delete(o); else if (canJoin(o)) picked.add(o);
      if (picked.size < 2) { if (picked.size === 1) state.selected = [...picked][0]; exit(); return true; }
      refresh(); ui(); return true;
    }
    const prev = lastTap;
    lastTap = { o, t };
    if (prev && prev.o !== o && t - prev.t < AUTO_MS && canJoin(o) && canJoin(prev.o)) { enter(prev.o, o); return true; }
    return false;
  }

  // One undo step per drag of the shared gizmo.
  gizmo.addEventListener('dragging-changed', e => {
    if (!active || gizmo.object !== pivot) return;
    if (e.value) grabbed = grab();
    else if (grabbed) {
      const start = grabbed, end = grab(); grabbed = null;
      const set = list => () => { for (const [r, p, q, s] of list) { r.position.copy(p); r.quaternion.copy(q); r.scale.copy(s); } if (active) centre(); };
      history.push(set(start), set(end));
    }
  });
  gizmo.addEventListener('objectChange', () => {
    if (!active || gizmo.object !== pivot) return;
    pivot.updateMatrixWorld(true);
    const after = pivot.matrixWorld.clone();
    applyPivotDelta(roots(), before, after);
    before = after;
  });

  return { tap, exit, enter, refresh, isActive: () => active, has: o => picked.has(o), members: () => [...picked], button, pivot };
}
