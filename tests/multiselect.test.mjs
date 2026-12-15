import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../app/src/main/assets/www/lib/three.module.js';
import { applyPivotDelta } from '../app/src/main/assets/www/modules/multiselect.js';
import { stepSize, applyStyle, shafts, defaults, LIMITS } from '../app/src/main/assets/www/modules/gizmo-style.js';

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

test('gizmo style changes saturation, line width and length, and resets', () => {
  const helper = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.0075, 0.0075, 0.5, 3), new THREE.MeshBasicMaterial({ color: 0xff0000 }));
  shaft.material._color = shaft.material.color.clone();
  const tip = new THREE.Mesh(new THREE.CylinderGeometry(0, 0.04, 0.1, 12, 1), new THREE.MeshBasicMaterial({ color: 0xff0000 }));
  helper.add(shaft, tip);
  let size = 0;
  const gizmo = { setSize: v => size = v, getHelper: () => helper };
  assert.equal(shafts(helper).length, 1);
  const cache = new WeakMap();
  applyStyle(gizmo, { size: 2, saturation: 0.5, width: 3, length: 1.5 }, { cache });
  const hsl = {}; shaft.material.color.getHSL(hsl);
  assert.equal(size, 2);
  assert.ok(Math.abs(hsl.s - 0.5) < 1e-3);
  assert.ok(Math.abs(shaft.geometry.parameters.radiusTop - 0.0225) < 1e-9);
  assert.ok(Math.abs(shaft.geometry.parameters.height - 0.75) < 1e-9);
  assert.ok(Math.abs(shaft.material._color.getHSL({}).s - 0.5) < 1e-3, 'stored base colour follows, so it is not reset next frame');
  assert.equal(tip.geometry.parameters.radiusTop, 0, 'arrow tips are untouched');
  applyStyle(gizmo, defaults(), { cache });
  assert.ok(Math.abs(shaft.geometry.parameters.radiusTop - 0.0075) < 1e-9);
  shaft.material.color.getHSL(hsl); assert.ok(Math.abs(hsl.s - 1) < 1e-3);
});
