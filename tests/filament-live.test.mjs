import test from 'node:test';
import assert from 'node:assert/strict';
import { liveName, changedTransforms, sceneSignature, createQuietTimer } from '../app/src/main/assets/www/modules/filament-live.js';

const identity = () => [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1];
const moved = x => { const m = identity(); m[12] = x; return m; };

test('liveName gives each editor object a stable glTF node name', () => {
  assert.equal(liveName(7), 'anora_7');
});

test('changedTransforms sends only objects that really moved', () => {
  const cache = new Map();
  const first = changedTransforms([{ name: 'a', elements: identity() }, { name: 'b', elements: moved(2) }], cache);
  assert.equal(first.length, 2, 'first call sends everything');
  const second = changedTransforms([{ name: 'a', elements: identity() }, { name: 'b', elements: moved(2) }], cache);
  assert.equal(second.length, 0, 'nothing moved, nothing sent');
  const third = changedTransforms([{ name: 'a', elements: identity() }, { name: 'b', elements: moved(2.5) }], cache);
  assert.deepEqual(third.map(t => t[0]), ['b']);
  assert.equal(third[0][1][12], 2.5);
});

test('changedTransforms ignores float noise below 1e-6', () => {
  const cache = new Map();
  changedTransforms([{ name: 'a', elements: moved(1) }], cache);
  assert.equal(changedTransforms([{ name: 'a', elements: moved(1 + 1e-8) }], cache).length, 0);
});

const mesh = (geoId, version, material) => ({
  isMesh: true,
  geometry: { id: geoId, attributes: { position: { version, count: 24 } }, index: { version: 1 } },
  material,
  traverse(fn) { fn(this); },
});
const mat = (extra = {}) => ({ id: 1, version: 0, color: { getHex: () => 0xc8c8c8 }, roughness: 0.35, metalness: 0, opacity: 1, ...extra });

test('sceneSignature changes for edits Filament must see, not for movement', () => {
  const base = sceneSignature([{ id: 1, visible: true, object: mesh(10, 1, mat()) }]);
  assert.equal(base, sceneSignature([{ id: 1, visible: true, object: mesh(10, 1, mat()) }]));
  assert.notEqual(base, sceneSignature([{ id: 1, visible: true, object: mesh(10, 2, mat()) }]), 'mesh edit');
  assert.notEqual(base, sceneSignature([{ id: 1, visible: true, object: mesh(10, 1, mat({ roughness: 0.8 })) }]), 'roughness slider');
  assert.notEqual(base, sceneSignature([{ id: 1, visible: true, object: mesh(10, 1, mat({ color: { getHex: () => 0xff0000 } })) }]), 'colour');
  assert.notEqual(base, sceneSignature([{ id: 1, visible: false, object: mesh(10, 1, mat()) }]), 'hidden');
  assert.notEqual(base, sceneSignature([]), 'object removed');
});

test('createQuietTimer fires only after the changes stop', () => {
  const t = createQuietTimer(300);
  assert.equal(t.ready(0), false);
  t.poke(100);
  assert.equal(t.ready(200), false);
  t.poke(250);
  assert.equal(t.ready(500), false);
  assert.equal(t.ready(560), true);
  assert.equal(t.ready(900), false, 'fires once');
});
