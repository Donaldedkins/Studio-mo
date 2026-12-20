import test from 'node:test';
import assert from 'node:assert/strict';
import { retopologize, pairQuads, triangulateAll } from '../app/src/main/assets/www/modules/texture/retopo.js';
import { smartUnwrap, boxUnwrap, findIslands, distortion, packIslands } from '../app/src/main/assets/www/modules/texture/uv.js';

const cube = () => ({
  v: [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]],
  f: [[3, 2, 1, 0], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]
});
const sphere = (lat = 14, lon = 20) => {
  const v = [[0, 1, 0]], f = [];
  for (let i = 1; i < lat; i++) for (let j = 0; j < lon; j++) { const a = Math.PI * i / lat, b = 2 * Math.PI * j / lon; v.push([Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b)]); }
  v.push([0, -1, 0]);
  const at = (i, j) => 1 + (i - 1) * lon + (j % lon);
  for (let j = 0; j < lon; j++) f.push([0, at(1, j + 1), at(1, j)]);
  for (let i = 1; i < lat - 1; i++) for (let j = 0; j < lon; j++) f.push([at(i, j), at(i, j + 1), at(i + 1, j + 1), at(i + 1, j)]);
  for (let j = 0; j < lon; j++) f.push([v.length - 1, at(lat - 1, j), at(lat - 1, j + 1)]);
  return { v, f };
};
const grid = (n = 6) => { const v = [], f = []; for (let y = 0; y <= n; y++) for (let x = 0; x <= n; x++) v.push([x / n * 2 - 1, 0, y / n * 2 - 1]);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const a = y * (n + 1) + x; f.push([a, a + n + 1, a + n + 2, a + 1]); } return { v, f }; };
const edgeUse = m => { const e = new Map(); for (const f of m.f) f.forEach((a, i) => { const b = f[(i + 1) % f.length], k = a < b ? a + '_' + b : b + '_' + a; e.set(k, (e.get(k) || 0) + 1); }); return e; };
const manifoldClosed = m => { const d = new Map(); for (const f of m.f) f.forEach((a, i) => { const k = a + '>' + f[(i + 1) % f.length]; d.set(k, (d.get(k) || 0) + 1); });
  return [...d].every(([k, n]) => { const [a, b] = k.split('>'); return n === 1 && d.get(b + '>' + a) === 1; }); };
const volume = m => { let vol = 0; for (const f of triangulateAll(m).f) { const T = triangulateAll(m); const a = T.v[f[0]], b = T.v[f[1]], c = T.v[f[2]];
  vol += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6; } return vol; };
const bbox = m => [0, 1, 2].map(k => [Math.min(...m.v.map(p => p[k])), Math.max(...m.v.map(p => p[k]))]);

test('retopologize a cube keeps its sharp edges and closed shape', () => {
  const r = retopologize(cube(), { faces: 300 });
  assert.ok(manifoldClosed(r), 'open or non-manifold');
  assert.ok(r.f.length > 150 && r.f.length < 450, 'faces ' + r.f.length);
  for (const [lo, hi] of bbox(r)) { assert.ok(Math.abs(lo + 1) < 1e-6 && Math.abs(hi - 1) < 1e-6); }
  const vol = volume(r); assert.ok(vol > 7.9 && vol < 8.01, 'volume ' + vol);
  // Every point stays on the surface of the cube.
  assert.ok(r.v.every(p => p.some(c => Math.abs(Math.abs(c) - 1) < 1e-6)));
});
test('retopologize a sphere makes even triangles near the target count on the surface', () => {
  const r = retopologize(sphere(), { faces: 500 });
  assert.ok(manifoldClosed(r)); assert.ok(r.f.length > 300 && r.f.length < 750, 'faces ' + r.f.length);
  for (const p of r.v) assert.ok(Math.abs(Math.hypot(...p) - 1) < 0.03, 'off surface ' + Math.hypot(...p));
  const L = []; for (const f of r.f) for (let i = 0; i < 3; i++) { const a = r.v[f[i]], b = r.v[f[(i + 1) % 3]]; L.push(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])); }
  const mean = L.reduce((s, x) => s + x, 0) / L.length, dev = Math.sqrt(L.reduce((s, x) => s + (x - mean) ** 2, 0) / L.length) / mean;
  assert.ok(dev < 0.3, 'edge length spread ' + dev);
});
test('a bigger target gives more polygons, a smaller one fewer', () => {
  const a = retopologize(sphere(), { faces: 200 }), b = retopologize(sphere(), { faces: 1200 });
  assert.ok(b.f.length > a.f.length * 2, a.f.length + ' vs ' + b.f.length);
});
test('open borders stay put on a flat grid', () => {
  const r = retopologize(grid(4), { faces: 120 });
  for (const [lo, hi] of bbox(r).filter((_, k) => k !== 1)) assert.ok(Math.abs(lo + 1) < 1e-6 && Math.abs(hi - 1) < 1e-6);
  assert.ok(r.v.every(p => Math.abs(p[1]) < 1e-9));
  const open = [...edgeUse(r)].filter(([, n]) => n === 1).length; assert.ok(open >= 8);
});
test('quad option pairs flat triangles into quads and keeps the area', () => {
  const t = retopologize(grid(4), { faces: 200 }), q = retopologize(grid(4), { faces: 100, quads: true });
  const quads = q.f.filter(f => f.length === 4).length;
  assert.ok(quads > q.f.length * 0.5, `quads ${quads} of ${q.f.length}`);
  assert.ok(t.f.length > 0);
  let area = 0; const T = triangulateAll(q); for (const f of T.f) { const a = T.v[f[0]], b = T.v[f[1]], c = T.v[f[2]]; const u = [b[0]-a[0], b[1]-a[1], b[2]-a[2]], w = [c[0]-a[0], c[1]-a[1], c[2]-a[2]];
    area += Math.hypot(u[1]*w[2]-u[2]*w[1], u[2]*w[0]-u[0]*w[2], u[0]*w[1]-u[1]*w[0]) / 2; }
  assert.ok(Math.abs(area - 4) < 1e-6, 'area ' + area);
});
test('retopologize can be cancelled and never changes its input', () => {
  const m = sphere(), copy = JSON.stringify(m);
  assert.throws(() => retopologize(m, { faces: 400, shouldStop: () => true }), /Cancelled/);
  retopologize(m, { faces: 300 }); assert.equal(JSON.stringify(m), copy);
});

const inUnit = uv => uv.every(f => f.every(([u, v]) => u >= -1e-9 && u <= 1 + 1e-9 && v >= -1e-9 && v <= 1 + 1e-9));
test('unwrapping a cube makes six islands, inside 0..1, at an even texel density', () => {
  const m = cube(), r = smartUnwrap(m);
  assert.equal(r.islands.length, 6); assert.ok(inUnit(r.uv));
  const d = distortion(m, r.uv); assert.ok(d.max / d.min < 1.01, JSON.stringify(d));
  assert.ok(r.coverage > 0.3, 'coverage ' + r.coverage);
});
test('islands never overlap', () => {
  const m = sphere(), r = smartUnwrap(m, { angle: 50 });
  const boxes = r.islands.map(faces => { let x0 = 9, y0 = 9, x1 = -9, y1 = -9; for (const fi of faces) for (const [u, v] of r.uv[fi]) { x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, v); y1 = Math.max(y1, v); } return { x0, y0, x1, y1 }; });
  // Rotated islands are packed by their own bounding boxes, so boxes must be disjoint.
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j];
    assert.ok(a.x1 <= b.x0 + 1e-9 || b.x1 <= a.x0 + 1e-9 || a.y1 <= b.y0 + 1e-9 || b.y1 <= a.y0 + 1e-9, `islands ${i} and ${j} overlap`);
  }
  assert.ok(inUnit(r.uv));
});
test('a bigger angle limit makes fewer islands; seams split them', () => {
  const m = sphere();
  assert.ok(findIslands(m, { angle: 85 }).length < findIslands(m, { angle: 30 }).length);
  assert.ok(findIslands(cube(), { angle: 120 }).length < 6);
  const seams = new Set([[0, 1], [1, 2], [2, 3], [3, 0]].map(([a, b]) => a < b ? a + '_' + b : b + '_' + a));
  assert.ok(findIslands(cube(), { angle: 120, seams }).length >= 2);
});
test('curved surfaces stay reasonably undistorted and every corner has a UV', () => {
  const m = sphere(), r = smartUnwrap(m, { angle: 60 });
  const d = distortion(m, r.uv); assert.ok(d.max / d.min < 8, JSON.stringify(d));
  // No folded faces: every corner loop keeps the same winding as the first island.
  const signed = f => { let s = 0; f.forEach((p, i) => { const q = f[(i + 1) % f.length]; s += p[0] * q[1] - q[0] * p[1]; }); return s; };
  const sign = Math.sign(signed(r.uv[0]));
  r.uv.forEach((f, i) => assert.ok(Math.sign(signed(f)) === sign || Math.abs(signed(f)) < 1e-12, 'folded face ' + i));
  assert.equal(r.uv.length, m.f.length); r.uv.forEach((f, i) => assert.equal(f.length, m.f[i].length));
});
test('box projection and packing helpers behave', () => {
  assert.equal(boxUnwrap(cube()).uv.length, 6);
  const p = packIslands([{ w: 1, h: 1 }, { w: 2, h: 1 }, { w: 1, h: 3 }], 0.01);
  assert.ok(p.scale > 0 && p.placed.length === 3);
});
