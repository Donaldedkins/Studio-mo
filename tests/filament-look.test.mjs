import test from 'node:test';
import assert from 'node:assert/strict';
import { LOOK_PRESETS, applyPreset, normalizeLook, lookArgs, hdriArgs, presetForDevice } from '../app/src/main/assets/www/modules/filament-look.js';

test('applyPreset fills every look value', () => {
  const o = applyPreset({}, 'realistic');
  assert.equal(o.look, 'realistic');
  assert.equal(o.msaa, 4);
  assert.equal(o.soft, true);
  assert.equal(o.ao, true);
});

test('changing a value turns a preset into custom', () => {
  const o = applyPreset({}, 'balanced');
  assert.equal(normalizeLook(o).look, 'balanced');
  o.bloom = 0.2;
  assert.equal(normalizeLook(o).look, 'custom');
});

test('lookArgs clamps and defaults', () => {
  assert.deepEqual(lookArgs({ tone: 'bogus', bloom: 9, msaa: 3, fxaa: 1, aoQuality: 'x', soft: 0, dynres: 1 }),
    ['aces', 1, 2, true, 'medium', false, true]);
  assert.deepEqual(lookArgs(LOOK_PRESETS.max), ['aces', 0.12, 4, false, 'ultra', true, false]);
});

test('hdriArgs keeps HDRI on by default and clamps the fallback', () => {
  assert.deepEqual(hdriArgs({}), [true, 0.08]);
  assert.deepEqual(hdriArgs({ hdriLight: false, fallbackAmbient: 5 }), [false, 1]);
});

test('older phones start on the fast preset', () => {
  assert.equal(presetForDevice(4), 'fast');
  assert.equal(presetForDevice(6), 'balanced');
  assert.equal(presetForDevice(12), 'realistic');
});
