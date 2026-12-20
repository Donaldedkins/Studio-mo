import test from 'node:test';
import assert from 'node:assert/strict';
import { createCameraJump, JUMP_MS } from '../app/src/main/assets/www/modules/camera-jump.js';

const harness = (inViewId = null) => {
  const log = { made: [], removed: 0, entered: [], timers: [] };
  const jump = createCameraJump({
    enter: o => log.entered.push(o.id), inView: o => o.id === inViewId,
    make: (o, tap) => { const p = { o, tap, remove() { log.removed++; } }; log.made.push(p); return p; },
    schedule: (fn, ms) => { log.timers.push({ fn, ms, live: true }); return log.timers.length - 1; },
    cancel: id => { log.timers[id].live = false; }
  });
  return { jump, log };
};
const cam = { id: 1, kind: 'camera', name: 'Camera' };

test('selecting a camera shows the pill for three seconds, then it disappears', () => {
  const { jump, log } = harness();
  jump.onSelect(cam);
  assert.ok(jump.isShowing()); assert.equal(log.timers[0].ms, 3000); assert.equal(JUMP_MS, 3000);
  log.timers[0].fn();
  assert.ok(!jump.isShowing()); assert.equal(log.removed, 1);
});
test('tapping the pill enters that camera view and hides it', () => {
  const { jump, log } = harness();
  jump.onSelect(cam); log.made[0].tap();
  assert.deepEqual(log.entered, [1]); assert.ok(!jump.isShowing()); assert.equal(log.timers[0].live, false);
});
test('selecting something else or nothing removes it at once', () => {
  const { jump, log } = harness();
  jump.onSelect(cam); jump.onSelect({ id: 2, kind: 'prim' });
  assert.ok(!jump.isShowing()); assert.equal(log.removed, 1);
  jump.onSelect(cam); jump.onSelect(null); assert.ok(!jump.isShowing());
});
test('no pill for non-cameras or when already looking through that camera', () => {
  const a = harness(); a.jump.onSelect({ id: 5, kind: 'light' }); assert.equal(a.log.made.length, 0);
  const b = harness(1); b.jump.onSelect(cam); assert.equal(b.log.made.length, 0);
});
test('selecting a second camera replaces the pill and restarts the timer', () => {
  const { jump, log } = harness();
  jump.onSelect(cam); jump.onSelect({ id: 3, kind: 'camera', name: 'B' });
  assert.equal(log.made.length, 2); assert.equal(log.timers[0].live, false); assert.equal(log.timers[1].live, true);
  log.made[1].tap(); assert.deepEqual(log.entered, [3]);
});
