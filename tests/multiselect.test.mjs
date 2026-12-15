import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../app/src/main/assets/www/lib/three.module.js';
import { applyPivotDelta } from '../app/src/main/assets/www/modules/multiselect.js';
import { stepSize, applyStyle, arcGeometry, defaults, LIMITS } from '../app/src/main/assets/www/modules/gizmo-style.js';
import { planeDelta, translateWorld } from '../app/src/main/assets/www/modules/free-drag.js';

test('moving the shared pivot moves every member by the same amount', () => {
  const a = new THREE.Object3D(), b = new THREE.Object3D();
  a.position.set(1, 0, 0); b.position.set(-1, 2, 0);
  const before = new THREE.Matrix4(), after = new THREE.Matrix4().makeTranslation(0, 0, 3);
  applyPivotDelta([a, b], before, after);
  assert.deepEqual(a.position.toArray(), [1, 0, 3]);
  assert.deepEqual(b.position.toArray(), [-1, 2, 3]);
});

test('turning the pivot orbits members around it and keeps parented members correct', () => {
  const parent = new THREE.Object3D(); parent.position.set(10, 0, 0);
  const child = new THREE.Object3D(); child.position.set(1, 0, 0); parent.add(child);
  parent.updateMatrixWorld(true);
  const pivotAt = new THREE.Matrix4().makeTranslation(10, 0, 0);
  const turned = pivotAt.clone().multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2));
  applyPivotDelta([child], pivotAt, turned);
  child.updateWorldMatrix(true, false);
  const w = new THREE.Vector3().setFromMatrixPosition(child.matrixWorld);
  assert.ok(Math.abs(w.x - 10) < 1e-6 && Math.abs(w.z + 1) < 1e-6, w.toArray().join());
});

test('scaling the pivot scales member distances and sizes', () => {
  const a = new THREE.Object3D(); a.position.set(2, 0, 0);
  applyPivotDelta([a], new THREE.Matrix4(), new THREE.Matrix4().makeScale(2, 2, 2));
  assert.deepEqual(a.position.toArray(), [4, 0, 0]);
  assert.deepEqual(a.scale.toArray(), [2, 2, 2]);
});

test('gizmo size steps stay inside limits', () => {
  let s = 1;
  for (let i = 0; i < 500; i++) s = stepSize(s, 1);
  assert.equal(s, LIMITS.size[1]);
  for (let i = 0; i < 500; i++) s = stepSize(s, -1);
  assert.equal(s, LIMITS.size[0]);
});

function standIn() {
  const mk = (geo, mat, name, pos) => { const m = new THREE.Mesh(geo, mat); m.name = name; if (pos) m.position.set(...pos); return m; };
  const shaftGeo = () => new THREE.CylinderGeometry(0.0075, 0.0075, 0.5, 3);
  const red = new THREE.MeshBasicMaterial({ color: 0xff0000 }); red._color = red.color.clone();
  const translate = new THREE.Group(), scale = new THREE.Group(), rotate = new THREE.Group(), pt = new THREE.Group(), ps = new THREE.Group();
  const arrow = mk(new THREE.CylinderGeometry(0, 0.04, 0.1, 12), red, 'X', [0.5, 0, 0]);
  translate.add(arrow, mk(shaftGeo(), red, 'X'));
  const endA = mk(new THREE.BoxGeometry(0.08, 0.08, 0.08), red, 'X', [0.5, 0, 0]), endB = mk(new THREE.BoxGeometry(0.08, 0.08, 0.08), red, 'X', [-0.5, 0, 0]);
  const sShaft = mk(shaftGeo(), red, 'X'), centre = mk(new THREE.BoxGeometry(0.1, 0.1, 0.1), red, 'XYZ');
  scale.add(endA, sShaft, endB, centre);
  const arc = mk(new THREE.TorusGeometry(0.5, 0.0075, 3, 64, Math.PI), red, 'X'); rotate.add(arc);
  const picker = mk(new THREE.CylinderGeometry(0.2, 0, 0.6, 4), new THREE.MeshBasicMaterial(), 'X', [0.6, 0, 0]); pt.add(picker);
  const inner = new THREE.Group(); inner.gizmo = { translate, rotate, scale }; inner.picker = { translate: pt, scale: ps };
  inner.add(translate, rotate, scale, pt, ps);
  const helper = new THREE.Group(); helper.add(inner);
  let size = 0;
  return { gizmo: { setSize: v => size = v, getHelper: () => helper }, helper, size: () => size, red, arrow, endA, endB, sShaft, centre, arc, picker, translate };
}

test('gizmo style: colour, thickness, and length reach arrows, scale ends, shafts and rotate arcs', () => {
  const g = standIn(), cache = new WeakMap(), geometries = new Map();
  applyStyle(g.gizmo, { size: 2, saturation: 0.5, width: 3, length: 1.5 }, { cache, geometries });
  assert.equal(g.size(), 2);
  assert.ok(Math.abs(g.red.color.getHSL({}).s - 0.5) < 1e-3);
  assert.ok(Math.abs(g.red._color.getHSL({}).s - 0.5) < 1e-3, 'stored base colour follows so it is not reset next frame');
  assert.deepEqual(g.arrow.position.toArray(), [0.75, 0, 0], 'arrow tip moves out with length');
  assert.deepEqual([g.endA.position.x, g.endB.position.x], [0.75, -0.75], 'scale ends move out with length');
  assert.ok(Math.abs(g.picker.position.x - 0.9) < 1e-9, 'touch pickers follow');
  assert.ok(Math.abs(g.sShaft.geometry.parameters.height - 1.5) < 1e-9, 'scale shaft spans both ends');
  assert.ok(Math.abs(g.sShaft.geometry.parameters.radiusTop - 0.0225) < 1e-9);
  assert.ok(g.endA.geometry.parameters.width > 0.08, 'scale end handles are bigger');
  assert.ok(g.centre.geometry.parameters.width > 0.1, 'uniform scale handle is bigger');
  assert.ok(Math.abs(g.arc.geometry.parameters.arc - Math.PI * 1.5) < 1e-9, 'rotate arc is longer');
  assert.equal(g.arrow.geometry.parameters.radiusTop, 0, 'arrow head shape is kept');
  applyStyle(g.gizmo, defaults(), { cache, geometries });
  assert.deepEqual(g.arrow.position.toArray(), [0.5, 0, 0]);
  assert.ok(Math.abs(g.arc.geometry.parameters.arc - Math.PI) < 1e-9);
  assert.ok(Math.abs(g.red.color.getHSL({}).s - 1) < 1e-3);
});

test('a longer rotate arc grows from its middle', () => {
  const mid = (len) => { const g = arcGeometry(THREE.TorusGeometry, len, 0.0075); g.computeBoundingBox(); return g.boundingBox.getCenter(new THREE.Vector3()); };
  const a = mid(1), b = mid(1.5);
  // the arc's centre direction (from the ring centre) is unchanged, only its span changes
  assert.ok(a.clone().normalize().distanceTo(b.clone().normalize()) < 1e-6);
  const full = arcGeometry(THREE.TorusGeometry, 3, 0.0075);
  assert.ok(Math.abs(full.parameters.arc - Math.PI * 2) < 1e-9, 'capped at a full ring');
});

test('free drag: the shift follows the finger on the plane facing the camera, even under a parent', () => {
  const cam = new THREE.PerspectiveCamera(50, 1, 0.1, 100); cam.position.set(0, 0, 10); cam.updateMatrixWorld(true);
  const d = planeDelta(cam, new THREE.Vector3(), [0, 0], [0.2, 0.1]);
  assert.ok(d.x > 0 && d.y > 0 && Math.abs(d.z) < 1e-9);
  const farther = planeDelta(cam, new THREE.Vector3(0, 0, -10), [0, 0], [0.2, 0.1]);
  assert.ok(farther.x > d.x, 'the same finger move carries a farther object further (parallax)');
  const parent = new THREE.Object3D(); parent.position.set(5, 0, 0); parent.scale.set(2, 2, 2); parent.updateMatrixWorld(true);
  const child = new THREE.Object3D(); parent.add(child);
  translateWorld(child, new THREE.Vector3(2, 0, 0), new THREE.Vector3(5, 0, 0));
  child.updateWorldMatrix(true, false);
  assert.ok(Math.abs(new THREE.Vector3().setFromMatrixPosition(child.matrixWorld).x - 7) < 1e-9);
});
