import test from 'node:test';
import assert from 'node:assert/strict';
import { fastConfig } from '../app/src/main/assets/www/modules/video-fast.js';

test('fast export is only chosen when the phone supports it', async () => {
  globalThis.VideoFrame = class {};
  const saver = { startChunkVideo() {} };
  const yes = { isConfigSupported: async () => ({ supported: true }) };
  const no = { isConfigSupported: async () => ({ supported: false }) };
  assert.equal((await fastConfig(1280, 720, 30, 4e6, saver, yes)).avc.format, 'annexb');
  assert.equal(await fastConfig(1280, 720, 30, 4e6, saver, no), null);
  assert.equal(await fastConfig(1280, 720, 30, 4e6, {}, yes), null);
});
