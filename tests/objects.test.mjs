import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../app/src/main/assets/www/lib/three.module.js';
import { zipSync, strToU8 } from '../app/src/main/assets/www/lib/jsm/libs/fflate.module.js';
import { expandFiles, mainModel } from '../app/src/main/assets/www/modules/import/zip.js';
import { chooseTextures } from '../app/src/main/assets/www/modules/import/textures.js';
import { moveOrigin, originIsOff, offsetOrigin } from '../app/src/main/assets/www/modules/objects/origin.js';
import { pickTarget } from '../app/src/main/assets/www/modules/objects/pick.js';
import { companions, fileUrl } from '../app/src/main/assets/www/modules/files/browser.js';

test('a zip is unpacked and the best model chosen', async () => {
  const bytes = zipSync({ 'car/car.obj': strToU8('o a'), 'car/textures/body_diffuse.png': strToU8('x'), '__MACOSX/._car.obj': strToU8('junk') });
  const files = await expandFiles([new File([bytes], 'car.zip')]);
  assert.deepEqual(files.map(f => f.name).sort(), ['body_diffuse.png', 'car.obj']);
  assert.equal(mainModel(files).name, 'car.obj');
  await assert.rejects(expandFiles([new File([bytes], 'car.zip')], 2), /too large/);
});

test('textures are matched by material name and kind', () => {
  const names = ['Body_BaseColor.png', 'Body_Normal.png', 'glass_albedo.jpg', 'readme.txt'];
  assert.deepEqual(chooseTextures('Body', names, false), { map: 'Body_BaseColor.png', normalMap: 'Body_Normal.png' });
  assert.deepEqual(chooseTextures('Seat', names, false), {});
});

test('moving an origin leaves the mesh where it was, including with keyframes', () => {
  const root = new THREE.Group(), mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
  mesh.position.x = 3; root.add(mesh);
  assert.equal(originIsOff(root), true);
  root.rotation.y = 0.7; root.scale.setScalar(2); root.updateMatrixWorld(true);
  const before = mesh.getWorldPosition(new THREE.Vector3());
  moveOrigin({ id: 1, root }, new THREE.Vector3(3, 0, 0));
  assert.ok(mesh.getWorldPosition(new THREE.Vector3()).distanceTo(before) < 1e-6);
  assert.equal(originIsOff(root), false);
  const moved = offsetOrigin({ ry: [{ t: 0, v: Math.PI }] }, new THREE.Vector3(1, 0, 0), new THREE.Group());
  assert.ok(Math.abs(moved.px[0].v + 1) < 1e-6);
});

test('the first pick is the whole model, the next goes one part deeper', () => {
  const make = id => ({ id, root: new THREE.Group() });
  const car = make(1), door = make(2), mirror = make(3), wheel = make(4);
  car.root.add(door.root, wheel.root); door.root.add(mirror.root);
  const all = [car, door, mirror, wheel];
  assert.equal(pickTarget(mirror, null, all), car);
  assert.equal(pickTarget(mirror, car, all), door);
  assert.equal(pickTarget(mirror, door, all), mirror);
  assert.equal(pickTarget(wheel, door, all), wheel);
});

test('a loose model brings its textures along', () => {
  const tree = { '/s': [{ name: 'a.fbx' }, { name: 'textures', dir: true }, { name: 'song.mp3' }], '/s/textures': [{ name: 'a.png' }] };
  assert.deepEqual(companions({ name: 'a.fbx' }, '/s', p => tree[p] || []).map(f => f.path), ['/s/textures/a.png']);
  assert.equal(fileUrl('/storage/emulated/0/My Car#1.zip'), 'https://app.local/_file/storage/emulated/0/My%20Car%231.zip');
});
