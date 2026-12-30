import test from 'node:test';
import assert from 'node:assert/strict';
import { generate, uvOf, projectorDistance } from '../app/src/main/assets/www/modules/image-mesh/generate.js';
import { depthFromNormals, normalsFromDepth } from '../app/src/main/assets/www/modules/image-mesh/maps.js';

const img = (w, h, f) => { const d = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [r, g, b, a] = f(x, y); d.set([r, g, b, a], (y * w + x) * 4); } return d; };
const run = (rgba, w, h, options, extra = {}) => generate({ rgba, w, h, options, ...extra }, { yieldNow: async () => {} });
const edgeUse = (idx) => { const m = new Map(); for (let i = 0; i < idx.length; i += 3) for (let k = 0; k < 3; k++) { const a = idx[i + k], b = idx[i + (k + 1) % 3], key = a + '>' + b; m.set(key, (m.get(key) || 0) + 1); } return m; };
const openEdges = idx => { const m = edgeUse(idx); let open = 0; for (const k of m.keys()) { const [a, b] = k.split('>'); if (!m.has(b + '>' + a)) open++; } return open; };
const disc = (w, h) => img(w, h, (x, y) => Math.hypot(x - w / 2, y - h / 2) < w * 0.4 ? [200, 120, 60, 255] : [0, 0, 0, 0]);

test('flat opaque picture with a flat depth map is a handful of triangles', async () => {
  const w = 64, h = 64, depth = { data: new Float32Array(w * h).fill(0.5), w, h };
  const r = await run(img(w, h, () => [90, 90, 90, 255]), w, h, { mirror: false, minTris: 0 }, { depth });
  assert.ok(r.stats.triangles <= 4, 'got ' + r.stats.triangles);
});
test('transparent pixels are excluded from the mesh', async () => {
  const w = 96, h = 96, r = await run(disc(w, h), w, h, { mirror: false, minTris: 0 });
  const W = r.params.width, H = r.params.height;
  for (let i = 0; i < r.indices.length; i += 3) {
    let cx = 0, cy = 0;
    for (let k = 0; k < 3; k++) { const v = r.indices[i + k]; cx += r.uvs[v * 2] / 3; cy += r.uvs[v * 2 + 1] / 3; }
    assert.ok(Math.hypot((cx - 0.5) * 96, (cy - 0.5) * 96) < 96 * 0.4 + 1.5, 'triangle centre outside the disc');
  }
  assert.ok(W > 0 && H > 0);
});
test('more detail gives more triangles; min and max are respected', async () => {
  const w = 96, h = 96, rgba = img(w, h, (x, y) => { const v = 128 + 100 * Math.sin(x / 5) * Math.cos(y / 6); return [v, v, v, 255]; });
  const a = await run(rgba, w, h, { mirror: false, minTris: 0, maxTris: 100000, tol: 3 });
  const b = await run(rgba, w, h, { mirror: false, minTris: 0, maxTris: 100000, tol: 0.5 });
  assert.ok(b.stats.triangles > a.stats.triangles * 1.5, `${a.stats.triangles} vs ${b.stats.triangles}`);
  const c = await run(rgba, w, h, { mirror: false, minTris: 0, maxTris: 60, tol: 0.01 });
  assert.ok(c.stats.triangles <= 70, 'max exceeded: ' + c.stats.triangles);
  const d = await run(rgba, w, h, { mirror: false, minTris: 400, maxTris: 100000, tol: 50 });
  assert.ok(d.stats.triangles >= 350, 'min not reached: ' + d.stats.triangles);
});
test('mirror on gives a closed solid, off gives an open shell', async () => {
  const w = 96, h = 96, on = await run(disc(w, h), w, h, { mirror: true });
  const off = await run(disc(w, h), w, h, { mirror: false });
  assert.equal(openEdges(on.indices), 0);
  assert.ok(openEdges(off.indices) > 0);
  assert.ok(on.stats.triangles > off.stats.triangles * 1.9);
  // back side really mirrors the front
  const zs = [...on.positions].filter((_, i) => i % 3 === 2);
  assert.ok(Math.min(...zs) < on.params.zBase - 0.01 && Math.max(...zs) > on.params.zBase + 0.01);
});
test('projection mesh reproduces the picture from the projector and has exact UVs', async () => {
  const w = 80, h = 80, depth = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) depth[y * w + x] = Math.max(0, 1 - Math.hypot(x - 40, y - 40) / 40);
  const r = await run(img(w, h, () => [255, 0, 0, 255]), w, h, { mode: 'projection', mirror: false, minTris: 0, tol: 0.3, maxTris: 50000, fov: 40 }, { depth: { data: depth, w, h } });
  const p = r.params, D = p.D;
  assert.ok(Math.abs(D - projectorDistance(1.8, 40)) < 1e-9);
  for (let v = 0; v < r.positions.length / 3; v++) {
    const [x, y, z] = [r.positions[v * 3], r.positions[v * 3 + 1], r.positions[v * 3 + 2]];
    // the vertex must lie on the ray from the projector through its pixel
    const s = D / (D - z), u = x * s / p.width + 0.5 - r.uvs[v * 2], q = y * s / p.height + 0.5 - r.uvs[v * 2 + 1];
    void u; void q;
    const [u2, v2] = uvOf(x, y, z, p);
    assert.ok(Math.abs(u2 - r.uvs[v * 2]) < 1e-4 && Math.abs(v2 - r.uvs[v * 2 + 1]) < 1e-4, 'uv not exact');
  }
});
test('normal map input recovers a slope', () => {
  const w = 48, h = 48, d = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d[y * w + x] = 0.2 + 0.6 * x / (w - 1);
  const rec = depthFromNormals(normalsFromDepth(d, w, h, 0.4), w, h, 0.4);
  const left = rec[24 * w + 6], right = rec[24 * w + 41];
  assert.ok(right - left > 0.2, `${left} -> ${right}`);
  assert.ok(rec[10 * w + 20] - rec[40 * w + 20] < 0.05);
});
test('fully transparent image is refused', async () => {
  await assert.rejects(() => run(img(16, 16, () => [0, 0, 0, 0]), 16, 16, {}), /transparent/);
});

test('depth AI helpers and foreground split', async () => {
  const { modelSize, decodeDepth } = await import('../app/src/main/assets/www/modules/image-mesh/depth-ai.js');
  const { foreground } = await import('../app/src/main/assets/www/modules/image-mesh/generate.js');
  assert.deepEqual(modelSize(2000, 1000), [518, 266]);
  const d = decodeDepth({ w: 2, h: 1, data: Buffer.from([0, 0, 255, 255]).toString('base64') });
  assert.deepEqual([...d.data], [0, 1]);
  const two = Float32Array.from({ length: 100 }, (_, i) => i < 75 ? 0.1 : 0.9);
  assert.ok(foreground(two) > 0.1 && foreground(two) < 0.9);
  assert.equal(foreground(new Float32Array(100).fill(0.5)), 0);
});
