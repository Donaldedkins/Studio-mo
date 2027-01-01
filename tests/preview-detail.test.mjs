import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../app/src/main/assets/www/lib/three.module.js';
import { guidedFilter, addDetail } from '../app/src/main/assets/www/modules/image-mesh/detail.js';
import { generate } from '../app/src/main/assets/www/modules/image-mesh/generate.js';
import { fileUrl, thumbUrl, mimeOf, mediaKind } from '../app/src/main/assets/www/modules/files/browser.js';
import { screenPoint } from '../app/src/main/assets/www/modules/objects/origin-dot.js';

test('media files are recognised and addressed', () => {
  assert.equal(mediaKind('a.MP4'), 'video'); assert.equal(mediaKind('a.jpg'), 'image'); assert.equal(mediaKind('a.glb'), null);
  assert.equal(mimeOf('clip.mov'), 'video/quicktime');
  assert.equal(fileUrl('/x/a b#.mp4'), 'https://app.local/_file/x/a%20b%23.mp4');
  assert.equal(thumbUrl('/x/a.png', 96), 'https://app.local/_thumb/x/a.png?s=96');
});

test('guided filter sharpens a soft depth step onto the picture edge', () => {
  const w = 64, h = 16, guide = new Float32Array(w * h), soft = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { guide[y * w + x] = x < 32 ? 0.1 : 0.9; soft[y * w + x] = Math.min(1, Math.max(0, (x - 24) / 16)); }
  const out = guidedFilter(guide, soft, w, h, 8, 1e-4), jump = f => f[8 * w + 32] - f[8 * w + 31];
  assert.ok(jump(out) > jump(soft) * 3);
});

test('detail raises bright lines, and zero leaves depth alone', () => {
  const w = 40, h = 40, lum = new Float32Array(w * h).fill(0.4), depth = new Float32Array(w * h).fill(0.5);
  for (let y = 0; y < h; y++) lum[y * w + 20] = 0.8;
  assert.equal(addDetail(depth, lum, w, h, 0), depth);
  assert.ok(addDetail(depth, lum, w, h, 1)[20 * w + 20] > 0.51);
});

test('detail adds polygons and the maps are larger than the working size', async () => {
  const w = 600, h = 400, rgba = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let i = 0; i < w * h; i++) { const v = (Math.floor(i % w / 40) + Math.floor(i / w / 40)) % 2 ? 200 : 60; rgba.set([v, v, v], i * 4); }
  const input = detail => ({ rgba, w, h, depth: { data: new Float32Array(100).fill(0.5), w: 10, h: 10 }, options: { res: 200, detail, mirror: false, cutout: false } });
  const flat = await generate(input(0)), fine = await generate(input(1));
  assert.ok(fine.stats.triangles > flat.stats.triangles * 2);
  assert.deepEqual([fine.maps.w, fine.maps.h], [600, 400]);
});

test('the origin dot lands where the point is on screen', () => {
  const camera = new THREE.PerspectiveCamera(50, 2, 0.1, 100); camera.position.set(0, 0, 5); camera.updateMatrixWorld(true);
  const rect = { left: 10, top: 20, width: 800, height: 400 };
  assert.deepEqual(screenPoint(new THREE.Vector3(), camera, rect), { x: 410, y: 220 });
  assert.equal(screenPoint(new THREE.Vector3(0, 0, 10), camera, rect), null);
});
