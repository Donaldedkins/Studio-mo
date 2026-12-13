import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../app/src/main/assets/www/lib/three.module.js';
import * as R from '../app/src/main/assets/www/modules/rig/core.js';
import * as S from '../app/src/main/assets/www/modules/rig/skin.js';
import * as W from '../app/src/main/assets/www/modules/rig/widgets.js';

const close = (a, b, eps = 1e-3) => assert.ok(a.distanceTo(b) < eps, `${a.toArray()} != ${b.toArray()}`);
function chain() {
  const rig = R.createRig();
  const a = R.addBone(rig, { name: 'A', head: [0, 0, 0], tail: [0, 1, 0] });
  const b = R.addBone(rig, { name: 'B', parent: a.id, head: [0, 1, 0], tail: [0, 2, 0] });
  return { rig, a, b };
}
const tip = (rig, id) => R.tipOf(rig, id, R.solveRig(rig).matrices);

test('new rigs default to TRS1 and persist an explicit widget pose target', () => {
  const rig = R.createRig();
  assert.equal(rig.widgetPoseMode, 'trs1');
  assert.equal(rig.poseTarget, null);
  rig.widgetPoseMode = 'trs2';
  rig.poseTarget = { type: 'widget', id: 'w1' };
  const saved = R.clone(rig);
  assert.equal(saved.widgetPoseMode, 'trs2');
  assert.deepEqual(saved.poseTarget, { type: 'widget', id: 'w1' });
});

test('limited widget motion defaults on and its ON/OFF state is keyframed', () => {
  const { rig, a } = chain();
  assert.equal(rig.widgetLimitedMotion, true);
  R.setPoseKey(rig, 0);
  rig.widgetLimitedMotion = false;
  R.setPoseKey(rig, 10);
  R.applyKeys(rig, 5);
  assert.equal(rig.widgetLimitedMotion, true);
  R.applyKeys(rig, 10);
  assert.equal(rig.widgetLimitedMotion, false);
  rig.widgetLimitedMotion = true;
  const cloned = R.clone(rig);
  assert.equal(cloned.widgetLimitedMotion, true);
});

test('facing widget preserves its authored offset and swings around the bone root', () => {
  const start = [0.6, 0.8, 0], head = [0, 0, 0], axis = [0, 1, 0];
  const side = R.constrainWidgetBoneMotion(start, [0.8, 0.8, 0], head, axis, 1, 1);
  assert.ok(Math.abs(side.radius - 1) < 1e-10);
  assert.ok(Math.abs(Math.hypot(...side.position) - 1) < 1e-10);
  assert.ok(side.position[0] > start[0]);
  assert.ok(side.position[1] > 0);
  assert.ok(Math.abs(side.length - 1) < 1e-10);

  const axial = R.constrainWidgetBoneMotion(start, [0.6, 1.1, 0], head, axis, 1, 1);
  assert.ok(Math.abs(axial.radius - 1.3) < 1e-10);
  assert.ok(Math.abs(axial.length - 1.3) < 1e-10);
  assert.ok(Math.abs(Math.hypot(...axial.position) - 1.3) < 1e-10);

  const lower = R.constrainWidgetBoneMotion(start, [0.6, -1, 0], head, axis, 1, 1);
  assert.ok(lower.direction[1] >= 0);
});

test('widget assignment distinguishes an enclosing controller from an offset facing controller', () => {
  assert.equal(W.classifyWidgetControlMode([0, 1, 0], [0, 0, 0], [0, 2, 0]), 'surround');
  assert.equal(W.classifyWidgetControlMode([0.5, 1, 0], [0, 0, 0], [0, 2, 0]), 'facing');
  assert.equal(W.classifyWidgetControlMode([0, 2.2, 0], [0, 0, 0], [0, 2, 0]), 'facing');
});

test('limited widget axial stretch deforms only along the bone length axis', () => {
  const { rig, a } = chain();
  R.poseOf(rig, a.id).stretch = 1.5;
  const matrix = R.solveRig(rig).matrices.get(a.id);
  const head = new THREE.Vector3().setFromMatrixPosition(matrix);
  const x = new THREE.Vector3(1, 0, 0).applyMatrix4(matrix).sub(head);
  const y = new THREE.Vector3(0, 1, 0).applyMatrix4(matrix).sub(head);
  const tip = R.tipOf(rig, a.id, R.solveRig(rig).matrices);
  assert.ok(Math.abs(tip.distanceTo(head) - 1.5) < 1e-6);
  assert.ok(Math.abs(x.length() - 1) < 1e-6);
  assert.ok(Math.abs(y.length() - 1.5) < 1e-6);
  assert.equal(rig.pose[a.id].stretch, 1.5);
});

test('FK rotation carries child bones', () => {
  const { rig, a, b } = chain();
  R.poseOf(rig, a.id).r = [0, 0, Math.PI / 2];
  close(tip(rig, b.id), new THREE.Vector3(-2, 0, 0));
});

test('IK reaches a target, follows the pole and bakes to FK without jumping', () => {
  const { rig, b } = chain();
  const ik = R.addIK(rig, b.id, 2);
  close(tip(rig, b.id), new THREE.Vector3(0, 2, 0));
  ik.target = [1, 1, 0]; ik.pole = [0, 2, 0];
  close(tip(rig, b.id), new THREE.Vector3(1, 1, 0));
  const knee = new THREE.Vector3().setFromMatrixPosition(R.solveRig(rig).matrices.get(b.id));
  close(knee, new THREE.Vector3(0, 1, 0), 0.02);
  R.bakeToFK(rig);
  close(tip(rig, b.id), new THREE.Vector3(1, 1, 0));
});

test('unlinking the constraint engine leaves plain FK', () => {
  const { rig, a, b } = chain();
  R.poseOf(rig, a.id).r = [0, 0, 0.5];
  rig.constraints.push({ id: 'c1', bone: b.id, type: 'copy-rotation', target: a.id, influence: 1, enabled: true, settings: {} });
  const linked = tip(rig, b.id);
  rig.linked = false;
  assert.ok(linked.distanceTo(tip(rig, b.id)) > 0.1);
});

test('a constraint loop is reported instead of recursing forever', () => {
  const { rig, a, b } = chain();
  rig.constraints.push({ id: 'c1', bone: a.id, type: 'copy-rotation', target: b.id, influence: 1, enabled: true, settings: {} });
  assert.match(R.solveRig(rig).warnings.join(), /loop/);
});

test('binding, posing, painting and resting a mesh', () => {
  const { rig, a, b } = chain();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.4, 2, 0.4, 1, 4, 1).translate(0, 1, 0), new THREE.MeshBasicMaterial());
  const meshes = S.bindMeshes(mesh);
  rig.weights = S.fillWeights(rig, {}, meshes);
  for (const w of Object.values(rig.weights)) assert.ok(Math.abs(Object.values(w).reduce((x, y) => x + y, 0) - 1) < 1e-6);
  const before = Array.from(mesh.geometry.attributes.position.array);
  R.poseOf(rig, b.id).r = [0, 0, 1];
  S.deform(rig, meshes, R.solveRig(rig).matrices, rig.weights);
  assert.notDeepEqual(Array.from(mesh.geometry.attributes.position.array), before);
  S.restore(meshes);
  assert.deepEqual(Array.from(mesh.geometry.attributes.position.array), before);
  const points = [...S.uniquePoints(meshes)].map(([key, at]) => ({ key, at }));
  assert.ok(R.paintWeights(rig.weights, points, { bone: b.id, center: [0.2, 0, 0.2], radius: 0.3, strength: 1, mode: 'add' }) > 0);
  const painted = rig.weights[R.pointKey([0.2, 0, 0.2])];
  assert.ok(painted[b.id] > 0.9 && (painted[a.id] || 0) < 0.1);
});

test('pose keys interpolate', () => {
  const { rig, a } = chain();
  R.setPoseKey(rig, 0);
  R.poseOf(rig, a.id).r = [0, 0, 1];
  R.setPoseKey(rig, 1);
  R.applyKeys(rig, 0.5);
  assert.ok(Math.abs(rig.pose[a.id].r[2] - 0.5) < 1e-6);
});

test('removing and mirroring bones keeps the hierarchy valid', () => {
  const rig = R.createRig();
  R.addPreset(rig, 'humanoid', new THREE.Box3(new THREE.Vector3(-1, 0, -0.3), new THREE.Vector3(1, 2, 0.3)));
  const fore = rig.bones.find(x => x.name === 'ForeArm.L');
  R.removeBone(rig, fore.id);
  assert.equal(rig.bones.find(x => x.name === 'Hand.L').parent, rig.bones.find(x => x.name === 'UpperArm.L').id);
  const root = R.addBone(rig, { name: 'Tail', head: [0.5, 1, 0], tail: [0.8, 1, 0] });
  const twin = R.mirrorBone(rig, root.id);
  assert.equal(twin.name, 'Tail.R');
  assert.equal(twin.head[0], -0.5);
  assert.equal(R.solveRig(rig).matrices.size, rig.bones.length);
});

test('assigning and unassigning a widget never moves it, and one bone has one widget', () => {
  const { rig, a, b } = chain();
  R.poseOf(rig, a.id).r = [0.3, 0, 0.6];
  const { matrices } = R.solveRig(rig);
  const make = id => ({ id, bone: null, shape: 'circle', pos: [1, 2, 3], rot: [0.2, 0.4, 0], scale: [0.5, 0.5, 0.5] });
  const first = make('w1'), second = make('w2');
  rig.widgets.push(first, second);
  const where = W.widgetMatrix(first, matrices).elements;
  const same = () => W.widgetMatrix(first, matrices).elements.forEach((v, i) => assert.ok(Math.abs(v - where[i]) < 1e-6));
  W.assignWidget(rig, first, b.id, matrices); same();
  W.assignWidget(rig, second, b.id, matrices); same();
  assert.equal(first.bone, null);
  assert.equal(second.bone, b.id);
});

test('pose scale is uniform, and shared joints move with a resized bone', () => {
  const { rig, a, b } = chain();
  R.setPoseFromMatrix(rig, a.id, new THREE.Matrix4().makeScale(1, 8, 1), R.solveRig(rig).matrices, ['s']);
  const [x, y, z] = rig.pose[a.id].s;
  assert.ok(Math.abs(x - 2) < 1e-6 && x === y && y === z);
  R.setBoneEnds(rig, a.id, [0, 0, 0], [0, 1.5, 0]);
  assert.deepEqual(b.head, [0, 1.5, 0]);
});

test('drawn strokes are tidied, mirrored and turned into 3D paths', () => {
  const raw = Array.from({ length: 21 }, (_, i) => [0.02 + i * 0.03, 0.5 + (i % 2) * 0.005]);
  const stroke = { ...W.tidyStroke(raw, { mirrorX: true }), view: 'top' };
  assert.equal(stroke.points.length, 2);
  assert.equal(stroke.points[0][0], 0);
  assert.equal(stroke.points[0][1], stroke.points[1][1]);
  const paths = W.widgetPaths({ shape: 'custom', strokes: [stroke] });
  assert.equal(paths.length, 2);
  assert.equal(paths[0].at(-1)[0], -paths[1].at(-1)[0]);
  assert.equal(paths[0][0][1], 0);
  for (const [shape] of W.WIDGET_SHAPES) assert.ok(W.widgetPaths({ shape }).length);
});
