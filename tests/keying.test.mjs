import test from 'node:test';
import assert from 'node:assert/strict';
import { KEY_DEFAULTS, keyPixel, estimateKeyColor, autoHint, rawAlpha } from '../app/src/main/assets/www/modules/keying/keyer.js';

const P = { ...KEY_DEFAULTS, on: true };
test('green screen becomes transparent, skin stays opaque', () => {
  assert.ok(keyPixel([0.12, 0.78, 0.24], P).alpha < 0.02);
  assert.ok(keyPixel([0.78, 0.47, 0.31], P).alpha > 0.98);
});
test('despill removes green cast without touching neutral colours', () => {
  const spilled = keyPixel([0.7, 0.85, 0.6], { ...P, tolerance: 0, softness: 0.001 }).fg;
  assert.ok(spilled[1] <= Math.max(spilled[0], spilled[2]) + 0.05, 'green still dominant');
  const grey = keyPixel([0.5, 0.5, 0.5], P).fg;
  assert.ok(grey.every(v => Math.abs(v - 0.5) < 0.02));
  const none = keyPixel([0.7, 0.85, 0.6], { ...P, despill: 0, tolerance: 0, softness: 0.001 }).fg;
  assert.ok(none[1] > spilled[1]);
});
test('clip black/white and gamma shape the matte', () => {
  const mid = rawAlpha([0.3, 0.7, 0.3], P);
  assert.ok(mid > 0 && mid < 1);
  assert.equal(keyPixel([0.3, 0.7, 0.3], { ...P, clipBlack: mid + 0.01 }).alpha, 0);
  assert.ok(keyPixel([0.3, 0.7, 0.3], { ...P, matteGamma: 2 }).alpha > mid);
});
test('hint overrides the raw key where it is sure', () => {
  const c = [0.15, 0.72, 0.3];
  assert.ok(keyPixel(c, P, 1).alpha > keyPixel(c, P).alpha + 0.5);
  assert.ok(keyPixel([0.78, 0.47, 0.31], P, 0).alpha < 0.3);
});
test('key colour is learned from frames and an auto hint finds the subject', () => {
  const w = 40, h = 40, rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) rgba.set((x > 12 && x < 28 && y > 12 && y < 28) ? [200, 120, 80, 255] : [30, 200, 60, 255], (y * w + x) * 4);
  const k = estimateKeyColor([{ rgba, w, h }], 'green');
  assert.ok(Math.abs(k[1] - 200 / 255) < 0.02 && k[0] < 0.2);
  const hint = autoHint(rgba, w, h, { ...P, key: k });
  assert.equal(hint[20 * w + 20], 1); assert.equal(hint[2 * w + 2], 0);
});
