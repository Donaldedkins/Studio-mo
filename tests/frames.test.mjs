import test from 'node:test';
import assert from 'node:assert/strict';
import { bytesToBase64, flipRows, rgbaToBottomUpBase64 } from '../app/src/main/assets/www/modules/frames.js';

test('bytesToBase64 matches Buffer for small and very large inputs', () => {
  for (const n of [0, 1, 2, 3, 100, 0x8000, 0x8000 + 1, 300000]) {
    const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 7) & 255);
    assert.equal(bytesToBase64(bytes), Buffer.from(bytes).toString('base64'));
  }
});

test('flipRows reverses whole rows without touching pixel order inside a row', () => {
  const rgba = Uint8Array.from([1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 6, 6, 6, 6]); // 2 wide x 3 tall
  assert.deepEqual([...flipRows(rgba, 2, 3)], [5, 5, 5, 5, 6, 6, 6, 6, 3, 3, 3, 3, 4, 4, 4, 4, 1, 1, 1, 1, 2, 2, 2, 2]);
  assert.deepEqual([...flipRows(flipRows(rgba, 2, 3), 2, 3)], [...rgba]);
  assert.ok(flipRows(new Uint8ClampedArray(8), 1, 2) instanceof Uint8ClampedArray);
});

test('rgbaToBottomUpBase64 accepts canvas-style clamped arrays', () => {
  const top = new Uint8ClampedArray([10, 20, 30, 255, 40, 50, 60, 255]); // 1 wide x 2 tall
  const decoded = Buffer.from(rgbaToBottomUpBase64(top, 1, 2), 'base64');
  assert.deepEqual([...decoded], [40, 50, 60, 255, 10, 20, 30, 255]);
});
