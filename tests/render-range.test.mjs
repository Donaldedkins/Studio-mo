import test from 'node:test';
import assert from 'node:assert/strict';
const { resolveRange, outputTime } = await import('../app/src/main/assets/www/modules/render-range.js');
const { exportFrameCount } = await import('../app/src/main/assets/www/anim.js');

test('no range means the whole animation, as before', () => {
  assert.deepEqual(resolveRange({ from: null, to: null }, 120), { from: 0, to: 119, frames: 120 });
});

test('a chosen range is inclusive, ordered and kept on the timeline', () => {
  assert.deepEqual(resolveRange({ from: 10, to: 40 }, 120), { from: 10, to: 40, frames: 31 });
  assert.deepEqual(resolveRange({ from: 40, to: 10 }, 120), { from: 10, to: 40, frames: 31 });
  assert.deepEqual(resolveRange({ from: -5, to: 999 }, 120), { from: 0, to: 120, frames: 121 });
  assert.deepEqual(resolveRange({ from: 7, to: 7 }, 120), { from: 7, to: 7, frames: 1 });
});

test('output frames start at the first frame and never pass the last', () => {
  const range = resolveRange({ from: 24, to: 47 }, 120);
  const count = exportFrameCount(range.frames, 24, 30);
  assert.equal(count, 30);
  assert.equal(outputTime(range, 0, 24, 30), 1);
  assert.ok(outputTime(range, count - 1, 24, 30) <= 47 / 24);
});
