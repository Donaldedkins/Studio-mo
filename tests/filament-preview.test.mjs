import test from 'node:test';
import assert from 'node:assert/strict';
import { createFilamentPreview } from '../app/src/main/assets/www/modules/filament-preview.js';
import { reachingRadius } from '../app/src/main/assets/www/modules/rig/core.js';

test('a posed mesh is drawn live until Filament has the final shape', () => {
  let posing = true, current = false;
  const o = {}, preview = createFilamentPreview({ posing: () => posing, current: () => current });
  preview.update([o]);
  assert.equal(preview.hides(o), true);
  posing = false; preview.update([o]);
  assert.deepEqual(preview.objects(), [o]);
  assert.equal(preview.hides(o), false);
  current = true; preview.update([o]);
  assert.deepEqual(preview.objects(), []);
});

test('the brush grows only when it would touch no vertex', () => {
  const corners = [[1, 0, 0], [0, 1, 0], [-1, 0, 0]];
  assert.ok(reachingRadius(0.2, [0, 0, 0], corners) > 1);
  assert.equal(reachingRadius(1.5, [0, 0, 0], corners), 1.5);
});
