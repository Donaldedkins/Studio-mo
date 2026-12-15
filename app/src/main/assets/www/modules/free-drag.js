// Move mode: press on the selected object (on it, or on it where the gizmo overlaps, but not on a gizmo handle) and drag
// to carry it through 3D space on the plane facing the camera, so it follows the finger with true parallax.
import * as THREE from '../lib/three.module.js';

/** World-space shift of a point at `origin` when the finger goes from ndcStart to ndcNow, on the plane facing the camera. */
export function planeDelta(camera, origin, ndcStart, ndcNow) {
  camera.updateMatrixWorld(true);
  const normal = camera.getWorldDirection(new THREE.Vector3());
  const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, origin);
  const ray = new THREE.Raycaster(), a = new THREE.Vector3(), b = new THREE.Vector3();
  ray.setFromCamera(new THREE.Vector2(...ndcStart), camera); if (!ray.ray.intersectPlane(plane, a)) return null;
  ray.setFromCamera(new THREE.Vector2(...ndcNow), camera); if (!ray.ray.intersectPlane(plane, b)) return null;
  return b.sub(a);
}

/** Moves `root` by a world-space vector, whatever its parent's transform. */
export function translateWorld(root, delta, from) {
  const world = from.clone().add(delta);
  root.parent?.updateWorldMatrix(true, false);
  root.position.copy(root.parent ? root.parent.worldToLocal(world) : world);
  root.updateMatrix();
}

export function createFreeDrag({ dom, camera, orbit, gizmo, targets, canStart, history, onEnd = () => {}, slop = 5 }) {
  let drag = null;
  const ndc = e => { const r = dom.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2]; };
  const finish = () => {
    if (!drag) return;
    const d = drag; drag = null; orbit.enabled = true;
    if (!d.moved) return;
    const end = d.items.map(i => i.root.position.clone());
    const set = list => () => d.items.forEach((i, n) => { i.root.position.copy(list[n]); i.root.updateMatrix(); });
    const start = d.items.map(i => i.startLocal);
    history.push(set(start), set(end));
    onEnd();
  };
  dom.addEventListener('pointerdown', e => {
    if (drag && !e.isPrimary) { finish(); return; }
    if (!e.isPrimary || gizmo.axis || gizmo.dragging || gizmo.mode !== 'translate' || !canStart()) return;
    const roots = targets(); if (!roots.length) return;
    const ray = new THREE.Raycaster(), start = ndc(e);
    ray.setFromCamera(new THREE.Vector2(...start), camera);
    if (!ray.intersectObjects(roots, true).some(h => h.object.visible)) return;
    roots.forEach(r => r.updateWorldMatrix(true, false));
    const centre = new THREE.Box3(); roots.forEach(r => centre.expandByObject(r));
    drag = { start, px: [e.clientX, e.clientY], moved: false, origin: centre.getCenter(new THREE.Vector3()),
      items: roots.map(root => ({ root, startLocal: root.position.clone(), startWorld: root.getWorldPosition(new THREE.Vector3()) })) };
    orbit.enabled = false;
  });
  dom.addEventListener('pointermove', e => {
    if (!drag || !e.isPrimary) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.px[0], e.clientY - drag.px[1]) < slop) return;
    const delta = planeDelta(camera, drag.origin, drag.start, ndc(e));
    if (!delta) return;
    drag.moved = true;
    for (const i of drag.items) translateWorld(i.root, delta, i.startWorld);
    gizmo.updateMatrixWorld?.(true);
  });
  for (const ev of ['pointerup', 'pointercancel']) dom.addEventListener(ev, finish);
  return { active: () => !!drag, cancel: finish };
}
