import test from 'node:test';
import assert from 'node:assert/strict';
import { overlapArea, overlapCentre, sharesSpace, createGestureTracker, TIMING } from '../app/src/main/assets/www/modules/dock-tray.js';

const r = (left, top, right, bottom) => ({ left, top, right, bottom });

test('overlapArea is zero for rects that only touch or miss', () => {
  assert.equal(overlapArea(r(0, 0, 10, 10), r(10, 0, 20, 10)), 0);
  assert.equal(overlapArea(r(0, 0, 10, 10), r(20, 20, 30, 30)), 0);
  assert.equal(overlapArea(r(0, 0, 10, 10), r(5, 5, 15, 15)), 25);
});

test('overlapCentre is the middle of the shared area', () => {
  assert.deepEqual(overlapCentre(r(0, 0, 10, 10), r(5, 5, 15, 15)), [7.5, 7.5]);
});

test('a button counts as covered only when a real part of it is under the floating control', () => {
  const bar = r(300, 400, 400, 440);
  assert.equal(sharesSpace(bar, r(310, 405, 390, 435)), true);          // fully under
  assert.equal(sharesSpace(bar, r(398, 405, 480, 435)), false);         // 2px sliver
  assert.equal(sharesSpace(bar, r(0, 0, 50, 30)), false);               // far away
  assert.equal(sharesSpace(bar, r(395, 400, 495, 440)), false);         // 5% of a wide button
});

test('tiny buttons fully covered still count', () => {
  assert.equal(sharesSpace(r(0, 0, 100, 100), r(10, 10, 20, 20)), true);
});

test('double tap needs the same control, close in time and place', () => {
  const g = createGestureTracker();
  assert.equal(g.tap('gizmoBar', 100, 100, 1000), false);
  assert.equal(g.tap('gizmoBar', 104, 102, 1000 + TIMING.doubleTapMs - 1), true);
  assert.equal(g.tap('gizmoBar', 100, 100, 5000), false);               // consumed: a third tap starts over
  assert.equal(g.tap('tsr', 100, 100, 5100), false);                    // different control
  assert.equal(g.tap('tsr', 100, 100, 5000 + 9999), false);             // too slow
  assert.equal(g.tap('tsr', 300, 100, 5000 + 9999 + 100), false);       // too far apart
});
