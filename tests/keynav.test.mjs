import test from 'node:test';
import assert from 'node:assert/strict';
import { keyTimes, nextKey, prevKey, firstKey } from '../app/src/main/assets/www/modules/anim/keynav.js';

const tracks = { 1: { px: [{ t: 0.5 }, { t: 2 }], py: [{ t: 0.5 }, { t: 1 }] }, camera: { px: [{ t: 3 }] } };

test('key times are merged across channels, sorted and unique', () => {
  assert.deepEqual(keyTimes(tracks, '1'), [0.5, 1, 2]);
  assert.deepEqual(keyTimes(tracks, 'nobody'), []);
  assert.deepEqual(keyTimes(tracks), [0.5, 1, 2, 3]);
});

test('next and previous skip the key you are standing on', () => {
  const t = [0.5, 1, 2];
  assert.equal(nextKey(t, 1, 24), 2);
  assert.equal(prevKey(t, 1, 24), 0.5);
  assert.equal(nextKey(t, 0.9, 24), 1);
  assert.equal(nextKey(t, 2, 24), null);
  assert.equal(prevKey(t, 0.5, 24), null);
  assert.equal(prevKey(t, 0, 24), null);
});

test('first key is the earliest, or null with no keys', () => {
  assert.equal(firstKey([0.5, 1]), 0.5);
  assert.equal(firstKey([]), null);
});
