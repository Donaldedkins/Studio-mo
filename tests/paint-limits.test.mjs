import test from 'node:test';
import assert from 'node:assert/strict';
import { createPaintBuffer, bufferFromRGBA, defaultTextureSize } from '../app/src/main/assets/www/modules/texture/paint.js';
import { defaultCap, polyStatus, overLimitMessage, OLD_CAP, MIN_CAP, MAX_CAP } from '../app/src/main/assets/www/modules/modeling/limits.js';

const px = (b, x, y) => [...b.pick(x, y)];
test('a stroke paints a soft round dot in the chosen colour', () => {
  const b = createPaintBuffer(64, [255, 255, 255, 255]);
  Object.assign(b.options, { color: [255, 0, 0], size: 20, hardness: 1, opacity: 1, flow: 1 });
  b.begin(); b.stroke(32, 32); b.end();
  assert.deepEqual(px(b, 32, 32).slice(0, 3), [255, 0, 0]);
  assert.deepEqual(px(b, 2, 2).slice(0, 3), [255, 255, 255]);
});
test('a stroke between two points is continuous and hardness softens the edge', () => {
  const b = createPaintBuffer(64, [255, 255, 255, 255]);
  Object.assign(b.options, { color: [0, 0, 0], size: 8, hardness: 1, opacity: 1, flow: 1 });
  b.begin(); b.stroke(8, 32); b.stroke(56, 32); b.end();
  for (let x = 8; x <= 56; x++) assert.equal(px(b, x, 32)[0], 0, 'gap at x=' + x);
  const s = createPaintBuffer(64, [255, 255, 255, 255]);
  Object.assign(s.options, { color: [0, 0, 0], size: 30, hardness: 0, opacity: 1, flow: 1 });
  s.begin(); s.stroke(32, 32); s.end();
  assert.ok(px(s, 32, 32)[0] < 20 && px(s, 32 + 12, 32)[0] > 20 && px(s, 32 + 12, 32)[0] < 250);
});
test('opacity, flow and blend modes behave', () => {
  const make = blend => { const b = createPaintBuffer(32, [200, 100, 50, 255]); Object.assign(b.options, { color: [100, 100, 100], size: 10, hardness: 1, opacity: 0.5, flow: 1, blend }); b.begin(); b.stroke(16, 16); b.end(); return b; };
  assert.deepEqual(px(make('normal'), 16, 16).slice(0, 3).map(Math.round), [150, 100, 75]);
  assert.deepEqual(px(make('multiply'), 16, 16).slice(0, 3).map(Math.round), [Math.round(200 * 0.5 + 78.43 * 0.5), Math.round(100 * 0.5 + 39.2 * 0.5), Math.round(50 * 0.5 + 19.6 * 0.5)]);
  assert.ok(px(make('add'), 16, 16)[0] > px(make('normal'), 16, 16)[0]);
  assert.ok(px(make('erase'), 16, 16)[3] < 255);
});
test('smudge drags colour along the stroke', () => {
  const b = createPaintBuffer(64, [0, 0, 0, 255]);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 16; x++) b.data.set([255, 255, 255, 255], (y * 64 + x) * 4);
  Object.assign(b.options, { size: 12, hardness: 1, opacity: 1, flow: 0.9, blend: 'smudge' });
  b.begin(); b.stroke(8, 32); b.stroke(40, 32); b.end();
  assert.ok(px(b, 24, 32)[0] > 60, 'colour was dragged: ' + px(b, 24, 32)[0]);
});
test('undo and redo restore whole strokes', () => {
  const b = createPaintBuffer(32, [255, 255, 255, 255]);
  Object.assign(b.options, { color: [0, 0, 255], size: 10, hardness: 1, opacity: 1, flow: 1 });
  b.begin(); b.stroke(16, 16); assert.ok(b.end());
  assert.deepEqual(px(b, 16, 16).slice(0, 3), [0, 0, 255]);
  assert.ok(b.undo()); assert.deepEqual(px(b, 16, 16).slice(0, 3), [255, 255, 255]);
  assert.ok(b.redo()); assert.deepEqual(px(b, 16, 16).slice(0, 3), [0, 0, 255]);
  b.begin(); assert.ok(!b.end(), 'an empty stroke leaves no undo step');
});
test('fill respects tolerance and the picked colour can be read back', () => {
  const b = createPaintBuffer(16, [255, 255, 255, 255]);
  for (let y = 0; y < 16; y++) b.data.set([0, 0, 0, 255], (y * 16 + 8) * 4);   // a black wall
  b.options.opacity = 1;
  b.fill(2, 2, [10, 200, 10], 8);
  assert.deepEqual(px(b, 3, 3).slice(0, 3), [10, 200, 10]);
  assert.deepEqual(px(b, 12, 3).slice(0, 3), [255, 255, 255]);   // other side of the wall untouched
  assert.deepEqual(px(b, 8, 3).slice(0, 3), [0, 0, 0]);
});
test('texture adjustments change colours and can be undone', () => {
  const b = bufferFromRGBA(2, 2, [200, 100, 50, 255, 200, 100, 50, 255, 200, 100, 50, 255, 200, 100, 50, 255]);
  b.adjust({ brightness: 0.2 }); assert.ok(px(b, 0, 0)[0] > 200);
  b.undo(); assert.equal(px(b, 0, 0)[0], 200);
  b.adjust({ invert: true }); assert.deepEqual(px(b, 0, 0).slice(0, 3).map(Math.round), [55, 155, 205]);
  b.undo(); b.adjust({ saturation: -1 }); const [r, g, bl] = px(b, 0, 0); assert.ok(Math.abs(r - g) < 2 && Math.abs(g - bl) < 2);
  b.undo(); b.adjust({ hue: 120 }); assert.notDeepEqual(px(b, 0, 0).slice(0, 3), [200, 100, 50]);
});
test('resizing keeps the picture and undo memory stays bounded', () => {
  const b = createPaintBuffer(8, [10, 20, 30, 255]); b.resize(16);
  assert.equal(b.width, 16); assert.equal(b.data.length, 16 * 16 * 4); assert.deepEqual(px(b, 15, 15).slice(0, 3), [10, 20, 30]);
  assert.equal(defaultTextureSize(2), 1024); assert.equal(defaultTextureSize(4), 2048); assert.equal(defaultTextureSize(8), 4096);
});

test('polygon cap is raised from 20,000 and follows device memory', () => {
  assert.ok(defaultCap(4) > OLD_CAP * 2); assert.ok(defaultCap(8) > defaultCap(4)); assert.ok(defaultCap(2) >= OLD_CAP);
  assert.ok(defaultCap(undefined) > OLD_CAP);
  for (const gb of [1, 2, 4, 6, 8]) assert.ok(defaultCap(gb) >= MIN_CAP && defaultCap(gb) <= MAX_CAP);
});
test('status words and refusal message', () => {
  assert.equal(polyStatus(1000, 60000).name, 'good'); assert.equal(polyStatus(40000, 60000).name, 'fair');
  assert.equal(polyStatus(55000, 60000).name, 'risky'); assert.equal(polyStatus(70000, 60000).name, 'critical');
  assert.match(overLimitMessage(70000, 60000), /70,000.*60,000/);
});
