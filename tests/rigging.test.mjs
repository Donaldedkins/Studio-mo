import test from 'node:test';
import assert from 'node:assert/strict';

import { createBone, validateBoneHierarchy, mirrorBones, hierarchyOrder } from '../app/src/main/assets/www/modules/rigging/core/armature.js';
import { createControllerGeometry } from '../app/src/main/assets/www/modules/rigging/controllers/geometry.js';
import { applyConstraintStack, getConstraintImplementationStatus } from '../app/src/main/assets/www/modules/rigging/constraints/evaluator.js';
import { compileDriverExpression, evaluateDriverExpression } from '../app/src/main/assets/www/modules/rigging/drivers/expression.js';
import { DependencyGraph, DependencyCycleError } from '../app/src/main/assets/www/modules/rigging/core/dependency-graph.js';
import { createRiggingModule, RigProfile, ControllerShape } from '../app/src/main/assets/www/modules/rigging/index.js';

test('armature hierarchy validates parent ordering and rejects cycles', () => {
  const root = createBone({ name: 'Root' });
  const child = createBone({ name: 'Child', parentId: root.id, head: root.tail, tail: [0, 2, 0] });
  const map = new Map([[root.id, root], [child.id, child]]);
  assert.deepEqual(validateBoneHierarchy(map), [root.id, child.id]);
  root.parentId = child.id;
  assert.throws(() => validateBoneHierarchy(map), /cycle/i);
});

test('mirroring duplicates bones across X and preserves parent relationships', () => {
  const root = createBone({ name: 'Arm.L', head: [1, 0, 0], tail: [2, 0, 0] });
  const child = createBone({ name: 'Forearm.L', parentId: root.id, head: root.tail, tail: [3, 0, 0], connected: true });
  const map = new Map([[root.id, root], [child.id, child]]);
  const mirrored = mirrorBones(map, [root.id, child.id], 'x');
  assert.equal(mirrored[0].name, 'Arm.R');
  assert.equal(mirrored[0].head[0], -1);
  assert.equal(mirrored[1].parentId, mirrored[0].id);
  assert.deepEqual(hierarchyOrder(map).slice(-2).map(b => b.id), mirrored.map(b => b.id));
});

test('controller geometry returns independent viewport line paths', () => {
  assert.equal(createControllerGeometry('cube').length, 4);
  assert.equal(createControllerGeometry('circle', { size: 2 })[0].length, 41);
  assert.throws(() => createControllerGeometry('unknown'), /Unknown controller shape/);
});

test('copy and limit constraints evaluate in stack order', () => {
  const result = applyConstraintStack(
    { location: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
    [
      { id: 'copy', type: 'copy-location', ownerId: 'a', targetId: 'b', order: 0, influence: 1, settings: {} },
      { id: 'limit', type: 'limit-location', ownerId: 'a', order: 1, influence: 1, settings: { min: [-1,-1,-1], max: [2,2,2] } },
    ],
    () => ({ location: [5, 1, 0], rotation: [0, 0, 0], scale: [1, 1, 1] })
  );
  assert.deepEqual(result.location, [2, 1, 0]);
  assert.ok(getConstraintImplementationStatus().implemented.includes('copy-location'));
  assert.ok(getConstraintImplementationStatus().planned.includes('inverse-kinematics'));
});

test('driver parser evaluates arithmetic and allow-listed functions without JavaScript', () => {
  const expression = compileDriverExpression('clamp(distance / radius, 0, pi) + sin(angle)');
  const value = evaluateDriverExpression(expression, { distance: 4, radius: 2, angle: 0 });
  assert.equal(value, 2);
  assert.throws(() => compileDriverExpression('globalThis.process.exit()'), /Unsupported character|Unsupported driver function/);
  assert.throws(() => evaluateDriverExpression('missing + 1', {}), /Unknown driver variable/);
});

test('dependency graph evaluates in order, caches and detects cycles', () => {
  const graph = new DependencyGraph();
  let calls = 0;
  graph.add('distance', [], () => { calls++; return 4; });
  graph.add('wheel', ['distance'], ({ get }) => get('distance') / 2);
  assert.equal(graph.evaluate().get('wheel'), 2);
  graph.evaluate();
  assert.equal(calls, 1);
  graph.markDirty('distance');
  assert.equal(graph.evaluate().get('wheel'), 2);
  graph.add('a', ['b'], () => 1);
  graph.add('b', ['a'], () => 2);
  assert.throws(() => graph.order(), DependencyCycleError);
});

test('public Rigging API creates mechanical rigs, controllers and animated wheel response', () => {
  const api = createRiggingModule();
  const rig = api.createRig('Car Rig', RigProfile.MECHANICAL);
  const axle = api.addBone(rig.id, { name: 'Axle', head: [0,0,0], tail: [0,1,0], role: 'helper' });
  const controller = api.addController(rig.id, { boneId: axle.id, shape: ControllerShape.CIRCLE });
  assert.equal(api.getControllerGeometry(rig.id, controller.id)[0].length, 41);
  const wheel = api.addWheelRollDriver(rig.id, { target: { objectId: 'wheel', property: 'rotationX' }, wheelRadius: 0.5 });
  api.keyframeDriverControl(rig.id, wheel.id, 'influence', 1, 1);
  api.keyframeDriverControl(rig.id, wheel.id, 'influence', 10, 0);
  assert.equal(api.evaluateWheelRollDriver(rig.id, wheel.id, 2, 10), 0);
  assert.equal(api.evaluateWheelRollDriver(rig.id, wheel.id, 2, 1), 4);
  assert.equal(api.readyForEditorIntegration, false);
});

test('constraint stacks can target scene objects and be edited or reordered', () => {
  const api = createRiggingModule();
  const rig = api.createRig('Vehicle', RigProfile.MECHANICAL);
  const first = api.addConstraint(rig.id, { type: 'copy-location', ownerId: 'car-body', targetId: 'path-root' });
  const second = api.addConstraint(rig.id, { type: 'limit-rotation', ownerId: 'car-body', settings: { max: [0, 0, 1] } });
  assert.equal(first.ownerType, 'object');
  api.updateConstraint(rig.id, first.id, { enabled: false, influence: 0.25, order: 1 });
  assert.equal(first.enabled, false);
  assert.equal(first.influence, 0.25);
  assert.equal(first.order, 1);
  assert.equal(second.order, 0);
});
