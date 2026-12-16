import test from 'node:test';
import assert from 'node:assert/strict';
import { forwardFromQuaternion, lampPayload, createLampSync } from '../app/src/main/assets/www/modules/filament-lamps.js';

const lamp = extra => ({ id: 3, type: 'spot', color: 0xff8000, intensity: 80, distance: 0, angle: 35, position: [1, 2, 3], quaternion: [0, 0, 0, 1], ...extra });

test('an unturned lamp shines down its local -Z axis', () => {
  const [x, y, z] = forwardFromQuaternion([0, 0, 0, 1]);
  assert.deepEqual([x, y, z].map(Math.abs), [0, 0, 1]); assert.equal(z, -1);
});

test('turning 90 degrees about Y makes the lamp shine along -X', () => {
  const s = Math.SQRT1_2;
  const [x, y, z] = forwardFromQuaternion([0, s, 0, s]);
  assert.ok(Math.abs(x + 1) < 1e-9 && Math.abs(y) < 1e-9 && Math.abs(z) < 1e-9);
});

test('turning -90 degrees about X makes the lamp shine straight down', () => {
  const s = Math.SQRT1_2;
  const [x, y, z] = forwardFromQuaternion([-s, 0, 0, s]);
  assert.ok(Math.abs(x) < 1e-9 && Math.abs(y + 1) < 1e-9 && Math.abs(z) < 1e-9);
});

test('payload carries position, direction, colour and settings, and skips hidden lamps', () => {
  const [a] = lampPayload([lamp(), lamp({ id: 4, visible: false })]);
  assert.equal(lampPayload([lamp(), lamp({ id: 4, visible: false })]).length, 1);
  assert.deepEqual([a.id, a.type, a.x, a.y, a.z], ['3', 'spot', 1, 2, 3]);
  assert.deepEqual([a.r, a.g, a.b], [1, 0.502, 0]);
  assert.equal(a.intensity, 80); assert.equal(a.angle, 35);
});

test('payload is capped so a phone is never asked for dozens of lights', () => {
  const many = Array.from({ length: 20 }, (_, i) => lamp({ id: i }));
  assert.equal(lampPayload(many).length, 8);
});

test('sync sends only when a lamp changed', () => {
  const sent = [];
  const sync = createLampSync(json => sent.push(json));
  assert.equal(sync.update([lamp()]), true);
  assert.equal(sync.update([lamp()]), false);
  assert.equal(sync.update([lamp({ intensity: 90 })]), true);
  assert.equal(sync.update([]), true);
  assert.equal(sent.length, 3); assert.equal(sent[2], '[]');
  sync.reset(); assert.equal(sync.update([]), true);
});
