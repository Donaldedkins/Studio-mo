import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../app/src/main/assets/www/lib/three.module.js';
import { buildPieces, bakeClip, thin } from '../app/src/main/assets/www/modules/import/convert.js';
import * as R from '../app/src/main/assets/www/modules/rig/core.js';
import * as S from '../app/src/main/assets/www/modules/rig/skin.js';
import * as H from '../app/src/main/assets/www/modules/hierarchy.js';
import { packMeshes, unpackMeshes, textureLibrary } from '../app/src/main/assets/www/modules/model-data.js';
import { evaluate } from '../app/src/main/assets/www/anim.js';

const Z = new THREE.Vector3(0, 0, 1);
const quat = (axis, angle) => new THREE.Quaternion().setFromAxisAngle(axis, angle).toArray();

// A skinned arm the way exporters often write it: centimetres under a turned, scaled armature, plus a rigid hat on a bone.
function arm() {
  const geometry = new THREE.CylinderGeometry(20, 20, 200, 6, 8).translate(0, 100, 0);
  const position = geometry.attributes.position, index = [], weight = [];
  for (let i = 0; i < position.count; i++) {
    const w = Math.min(1, Math.max(0, (position.getY(i) - 70) / 60));
    index.push(0, 1, 0, 0); weight.push(1 - w, w, 0, 0);
  }
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(index, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weight, 4));
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshStandardMaterial());
  mesh.name = 'Arm';
  const lower = new THREE.Bone(), upper = new THREE.Bone();
  lower.name = 'Lower'; upper.name = 'Upper'; upper.position.y = 100; lower.add(upper);
  const hat = new THREE.Mesh(new THREE.BoxGeometry(50, 20, 50), new THREE.MeshStandardMaterial());
  hat.position.y = 110; upper.add(hat);
  const armature = new THREE.Group();
  armature.name = 'Armature'; armature.scale.setScalar(0.01); armature.rotation.x = -Math.PI / 2;
  armature.add(lower, mesh);
  const model = new THREE.Group();
  model.add(armature);
  model.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton([lower, upper]));
  const clip = new THREE.AnimationClip('Bend', 1, [
    new THREE.QuaternionKeyframeTrack('Upper.quaternion', [0, 0.5, 1], [...quat(Z, 0), ...quat(Z, 1.2), ...quat(Z, 0.3)]),
    new THREE.QuaternionKeyframeTrack('Lower.quaternion', [0, 1], [...quat(Z, 0), ...quat(new THREE.Vector3(1, 0, 0), 0.5)]),
  ]);
  return { model, mesh, clip };
}

function object(piece) {
  const root = H.markRoot(new THREE.Group());
  root.position.copy(piece.position); root.quaternion.copy(piece.quaternion); root.scale.copy(piece.scale);
  root.add(...piece.meshes);
  return root;
}

test('a skinned model becomes an editable Anora rig that deforms like the original', () => {
  const { model, mesh, clip } = arm();
  const built = buildPieces(model, { name: 'arm' });
  assert.equal(built.pieces.length, 1);
  const rig = built.rigPiece.rig;
  assert.deepEqual(rig.bones.map(b => b.name), ['Lower', 'Upper']);
  assert.equal(rig.bones[1].parent, rig.bones[0].id);
  assert.ok(rig.painted && Object.keys(rig.weights).length > 20, 'keeps the model\'s own weights');

  const baked = bakeClip(model, clip, built, 24);
  assert.equal(baked.frames, 24);
  rig.keys = baked.rigKeys;
  const root = object(built.rigPiece);
  const meshes = S.bindMeshes(root);
  const mixer = new THREE.AnimationMixer(model);
  mixer.clipAction(clip).play();
  for (const time of [0, 0.25, 0.5, 0.75]) {
    mixer.setTime(time); model.updateMatrixWorld(true);
    R.applyKeys(rig, time);
    S.deform(rig, meshes, R.solveRig(rig).matrices, rig.weights);
    const got = meshes.find(m => m.node.name === "Arm").node.geometry.attributes.position, want = new THREE.Vector3();
    for (let i = 0; i < got.count; i += 7) {
      mesh.getVertexPosition(i, want).applyMatrix4(mesh.matrixWorld).applyMatrix4(built.fit.world);
      const error = want.distanceTo(new THREE.Vector3().fromBufferAttribute(got, i));
      assert.ok(error < 0.02, `vertex ${i} at ${time}s is off by ${error}`);
    }
    const source = model.getObjectByName('Upper').children.find(c => c.isMesh);
    const rigid = meshes.find(m => m.node.name !== 'Arm').node.geometry.attributes.position;
    want.fromBufferAttribute(source.geometry.attributes.position, 0).applyMatrix4(source.matrixWorld).applyMatrix4(built.fit.world);
    assert.ok(want.distanceTo(new THREE.Vector3().fromBufferAttribute(rigid, 0)) < 0.02, 'the rigid hat follows its bone');
  }
});

// Chassis > two wheels, each with a rim: the hierarchy an imported car must keep.
function car() {
  const box = () => new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial());
  const model = new THREE.Group(), chassis = box();
  chassis.name = 'Chassis'; chassis.position.y = 1; model.add(chassis);
  for (const [name, x] of [['WheelF', 1.5], ['WheelR', -1.5]]) {
    const wheel = box(); wheel.name = name; wheel.position.set(x, -0.5, 0.6); chassis.add(wheel);
    const rim = box(); rim.name = name + 'Rim'; rim.position.z = 0.6; wheel.add(rim);
  }
  return model;
}

test('parts stay separate and keep their hierarchy, positions and animation', () => {
  const model = car();
  const clip = new THREE.AnimationClip('Spin', 1, [new THREE.QuaternionKeyframeTrack('WheelF.quaternion', [0, 1], [...quat(Z, 0), ...quat(Z, 2)])]);
  const built = buildPieces(model, { name: 'car', animated: new Set(['WheelF']) });
  const names = built.pieces.map(p => p.name);
  assert.deepEqual(names, ['Chassis', 'WheelF', 'WheelFRim', 'WheelR', 'WheelRRim']);
  assert.deepEqual(built.pieces.map(p => p.parent), [null, 0, 1, 0, 3]);
  const roots = built.pieces.map(object);
  built.pieces.forEach((p, i) => { if (p.parent !== null) roots[p.parent].add(roots[i]); });
  roots[0].updateMatrixWorld(true);
  const want = model.getObjectByName('WheelRRim').getWorldPosition(new THREE.Vector3()).applyMatrix4(built.fit.world);
  assert.ok(roots[4].getWorldPosition(new THREE.Vector3()).distanceTo(want) < 1e-6);
  const { tracks } = bakeClip(model, clip, built, 24);
  assert.deepEqual([...tracks.keys()], [1], 'only the moving wheel gets keys');
  assert.ok(Math.abs(evaluate(tracks.get(1).rz, 0.5) - 1) < 0.01);
});

test('parenting keeps objects in place, follows bones and refuses loops', () => {
  const scene = new THREE.Scene();
  const make = (id, x) => { const root = H.markRoot(new THREE.Group()); root.position.x = x; scene.add(root); return { id, root }; };
  const a = make(1, 2), b = make(2, 5), objects = [a, b];
  a.root.rotation.z = 1;
  const at = () => b.root.getWorldPosition(new THREE.Vector3());
  scene.updateMatrixWorld(true);
  H.link(b, a, { scene, objects });
  assert.ok(at().distanceTo(new THREE.Vector3(5, 0, 0)) < 1e-9);
  assert.equal(H.parentOf(b, objects), a);
  assert.throws(() => H.link(a, b, { scene, objects }), /own child/);
  H.link(b, a, { scene, objects, bone: 'b1' });
  assert.equal(H.boneOf(b), 'b1');
  H.poseSockets(a.root, () => new THREE.Matrix4().makeTranslation(0, 1, 0));
  scene.updateMatrixWorld(true);
  const moved = at().distanceTo(new THREE.Vector3(5, 0, 0));
  assert.ok(Math.abs(moved - 1) < 1e-9, 'the child rides with the bone');
  assert.deepEqual(H.treeOrder(objects).map(x => [x.o.id, x.depth]), [[1, 0], [2, 1]]);
  a.root.visible = false;
  assert.equal(H.shown(b.root), false);
});

test('keys keep the same motion after reparenting', () => {
  const change = new THREE.Matrix4().makeTranslation(-3, 0, 0);
  const now = { position: new THREE.Vector3(), rotation: new THREE.Euler(), scale: new THREE.Vector3(1, 1, 1) };
  const set = H.rebaseTracks({ px: [{ t: 0, v: 4 }, { t: 1, v: 6 }] }, change, now);
  assert.deepEqual(set.px.map(k => k.v), [1, 3]);
});

test('posing a parent never deforms the objects parented to it', () => {
  const parent = H.markRoot(new THREE.Group()), child = H.markRoot(new THREE.Group());
  parent.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()), child);
  child.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()));
  assert.equal(S.bindMeshes(parent).length, 1);
  assert.equal(packMeshes(parent, textureLibrary(), () => null).length, 1);
});

test('imported meshes survive saving, saved at rest even while posed', () => {
  const { model } = arm();
  const built = buildPieces(model, { name: 'arm' });
  const root = object(built.rigPiece), mesh = built.rigPiece.meshes[0];
  mesh.material.color.setHex(0x336699);
  const before = Array.from(mesh.geometry.attributes.position.array);
  packMeshes(root, textureLibrary(), () => null);              // remembers the rest shape
  mesh.geometry.attributes.position.setX(0, 99);               // then the rig moves it
  const saved = JSON.parse(JSON.stringify(packMeshes(root, textureLibrary(), () => null)));
  const [again] = unpackMeshes(saved);
  assert.deepEqual(Array.from(again.geometry.attributes.position.array), before);
  assert.deepEqual(Array.from(again.geometry.index.array), Array.from(mesh.geometry.index.array));
  assert.equal(again.material.color.getHex(), 0x336699);
});

test('redundant animation samples are dropped', () => {
  assert.deepEqual(thin([[0], [1], [2], [3], [3], [3]]), [0, 3, 5]);
});
