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

test('two-bone IK solves a reachable target and clamps an unreachable target', async () => {
  const { solveTwoBoneIK } = await import('../app/src/main/assets/www/modules/rigging/pose/ik.js');
  const solved = solveTwoBoneIK([0,0,0],[0,1,0],[0,2,0],[1,1,0],[0,0,1]);
  assert.equal(solved.reachable, true);
  assert.ok(Math.abs(Math.hypot(...solved.joint)-1)<1e-6);
  assert.ok(Math.abs(Math.hypot(...solved.end)-Math.sqrt(2))<1e-6);
  const far = solveTwoBoneIK([0,0,0],[0,1,0],[0,2,0],[10,0,0],[0,0,1]);
  assert.equal(far.reachable, false);
  assert.ok(far.solvedDistance<2);
});

test('automatic skin weights normalize and weight painting preserves vertex sums', async () => {
  const { computeAutomaticWeights, paintWeights, normalizeWeightMap } = await import('../app/src/main/assets/www/modules/rigging/skinning/weights.js');
  const bones = [
    { id:'upper', head:[0,0,0], tail:[0,1,0] },
    { id:'lower', head:[0,1,0], tail:[0,2,0] },
  ];
  const weights = computeAutomaticWeights([0,.25,0, 0,1.75,0], bones, { maxInfluences:2 });
  for(let vertex=0;vertex<2;vertex++){
    const sum=[...weights.values()].reduce((total,array)=>total+array[vertex],0);
    assert.ok(Math.abs(sum-1)<1e-6);
  }
  paintWeights(weights,'upper',[0],.5,'replace');
  assert.ok(Math.abs(weights.get('upper')[0]+weights.get('lower')[0]-1)<1e-6);
  normalizeWeightMap(weights,2);
  assert.ok(Math.abs(weights.get('upper')[1]+weights.get('lower')[1]-1)<1e-6);
});

test('Rigging API binds, paints, normalizes and serializes mesh weight groups', () => {
  const api=createRiggingModule();
  const rig=api.createRig('Character');
  const upper=api.addBone(rig.id,{name:'upper',head:[0,0,0],tail:[0,1,0]});
  const lower=api.addBone(rig.id,{name:'lower',parentId:upper.id,head:[0,1,0],tail:[0,2,0]});
  const binding=api.bindMeshWeights(rig.id,'mesh-1',[0,.25,0,0,1.75,0],{maxInfluences:2});
  assert.equal(binding.vertexCount,2);
  api.paintMeshWeights(rig.id,'mesh-1',upper.id,[0],.7);
  api.normalizeMeshWeights(rig.id,'mesh-1');
  const weights=api.getMeshWeights(rig.id,'mesh-1');
  assert.ok(weights.has(lower.id));
  const serialized=api.serialize(rig.id);
  assert.equal(serialized.skinBindings[0].meshId,'mesh-1');
  assert.equal(serialized.skinBindings[0].weights.length,2);
  assert.equal(api.readyForEditorIntegration,false);
});

test('bone viewport TRS math translates, rotates and scales selected endpoints', async () => {
 const {transformBoneEndpoints}=await import('../app/src/main/assets/www/modules/rigging/viewport/adapter.js');
 const T=await import('../app/src/main/assets/www/lib/three.module.js');
 const before={position:new T.Vector3(),quaternion:new T.Quaternion(),scale:new T.Vector3(1,1,1)};
 const moved=transformBoneEndpoints(T,[0,0,0],[0,1,0],'translate',before,{position:new T.Vector3(2,0,0),quaternion:new T.Quaternion(),scale:new T.Vector3(1,1,1)});
 assert.deepEqual(moved,{head:[2,0,0],tail:[2,1,0]});
 const rotated=transformBoneEndpoints(T,[0,0,0],[0,1,0],'rotate',before,{position:new T.Vector3(),quaternion:new T.Quaternion().setFromAxisAngle(new T.Vector3(0,0,1),Math.PI/2),scale:new T.Vector3(1,1,1)});
 assert.ok(Math.abs(rotated.tail[0]+1)<1e-6&&Math.abs(rotated.tail[1])<1e-6);
 const scaled=transformBoneEndpoints(T,[0,0,0],[0,1,0],'scale',before,{position:new T.Vector3(),quaternion:new T.Quaternion(),scale:new T.Vector3(1,2,1)});
 assert.deepEqual(scaled.tail,[0,2,0]);
});


test('basic character rig generation creates an octahedral-bone skeleton with separate controls', () => {
  const api = createRiggingModule();
  const rig = api.createRig('Generated');
  api.generateBasicCharacterRig(rig.id, { height: 2, width: 1, depth: .4 });
  assert.ok(rig.bones.size >= 10);
  assert.equal(rig.controllers.size, rig.bones.size);
  for (const controller of rig.controllers.values()) {
    assert.ok(rig.bones.has(controller.boneId));
    assert.equal(controller.shape, 'circle');
    assert.ok(controller.keyframes);
  }
});

test('controller animation keys evaluate location, rotation and widget scale independently', () => {
  const api = createRiggingModule();
  const rig = api.createRig('Animated controls');
  const bone = api.addBone(rig.id, { name: 'Hand', head: [0,0,0], tail: [0,1,0] });
  const controller = api.addController(rig.id, { boneId: bone.id, shape: ControllerShape.CIRCLE, size: .2 });
  controller.offset = [0,0,0];
  api.keyframeController(rig.id, controller.id, 1);
  controller.offset = [2,0,0];
  controller.rotation = [0,0,Math.PI];
  controller.size = .4;
  api.keyframeController(rig.id, controller.id, 11);
  api.evaluateRigAnimation(rig.id, 6);
  assert.deepEqual(controller.offset, [1,0,0]);
  assert.ok(Math.abs(controller.rotation[2] - Math.PI/2) < 1e-8);
  assert.ok(Math.abs(controller.size - .3) < 1e-8);
  api.evaluateRigAnimation(rig.id, 1);
  assert.deepEqual(controller.offset, [0,0,0]);
  assert.equal(api.serialize(rig.id).controllers[0].keyframes.location.length, 2);
});


test('skin binding exposes a defensive rest-position snapshot', () => {
  const api=createRiggingModule();
  const rig=api.createRig('Skin snapshot');
  api.addBone(rig.id,{name:'Root',head:[0,0,0],tail:[0,1,0]});
  api.bindMeshWeights(rig.id,'mesh-a',[0,0,0,1,0,0]);
  const snapshot=api.getSkinBinding(rig.id,'mesh-a');
  assert.equal(snapshot.vertexCount,2);
  snapshot.positions[0]=99;
  assert.equal(api.getSkinBinding(rig.id,'mesh-a').positions[0],0);
});

test('linear blend skinning applies weighted bone transforms and preserves unweighted vertices', async () => {
  const {blendSkinVertex}=await import('../app/src/main/assets/www/modules/rigging/viewport/adapter.js');
  const T=await import('../app/src/main/assets/www/lib/three.module.js');
  const translate=new T.Matrix4().makeTranslation(2,0,0);
  assert.deepEqual(blendSkinVertex(T,[1,2,3],[['arm',1]],new Map([['arm',translate]])),[3,2,3]);
  assert.deepEqual(blendSkinVertex(T,[1,2,3],[['arm',0]],new Map([['arm',translate]])),[1,2,3]);
  const half=blendSkinVertex(T,[0,0,0],[['arm',.5],['leg',.5]],new Map([
    ['arm',new T.Matrix4().makeTranslation(2,0,0)],
    ['leg',new T.Matrix4().makeTranslation(0,2,0)]
  ]));
  assert.deepEqual(half,[1,1,0]);
});


test('serialized rigs restore bones, controller channels and skin bindings', () => {
  const source=createRiggingModule(),rig=source.createRig('Persisted');
  const root=source.addBone(rig.id,{name:'Root',head:[0,0,0],tail:[0,1,0]});
  const control=source.addController(rig.id,{boneId:root.id,shape:ControllerShape.CIRCLE});
  control.offset=[1,0,0];source.keyframeController(rig.id,control.id,12);
  source.bindMeshWeights(rig.id,'old-owner:old-mesh',[0,0,0,0,1,0]);
  const serialized=source.serialize(rig.id);
  const restored=createRiggingModule();
  const rig2=restored.restoreSerialized(serialized,new Map([['old-owner:old-mesh','new-owner:new-mesh']]));
  assert.equal(rig2.name,'Persisted');
  assert.equal(rig2.bones.size,1);
  assert.equal(rig2.controllers.get(control.id).keyframes.location[0].frame,12);
  assert.equal(restored.getSkinBinding(rig2.id,'new-owner:new-mesh').vertexCount,2);
});
