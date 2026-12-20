import test from 'node:test';
import assert from 'node:assert/strict';
import { bevelMesh, edgeKey, profileExponent, profileSamples, offsetFor, applyBevelValues, BEVEL_SLIDERS } from '../app/src/main/assets/www/modules/modeling/bevel.js';

const cube = () => ({
  v: [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]],
  f: [[3, 2, 1, 0], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]
});
const edgesOf = m => { const out = new Map(); m.f.forEach(f => f.forEach((a, i) => { const k = edgeKey(a, f[(i + 1) % f.length]); out.set(k, (out.get(k) || 0) + 1); })); return out; };
const closed = m => { const have = new Map(); for (const f of m.f) f.forEach((a, i) => { const k = a + '>' + f[(i + 1) % f.length]; have.set(k, (have.get(k) || 0) + 1); });
  return [...have].every(([k, n]) => { const [a, b] = k.split('>'); return n === 1 && have.get(b + '>' + a) === 1; }); };
const euler = m => m.v.length - edgesOf(m).size + m.f.length;
const pick = (m, pairs) => new Set(pairs.map(([a, b]) => edgeKey(a, b)));
const volume = m => { let vol = 0; for (const f of m.f) for (let i = 1; i < f.length - 1; i++) { const a = m.v[f[0]], b = m.v[f[i]], c = m.v[f[i + 1]];
  vol += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6; } return vol; };

test('one edge, flat chamfer: closed, same topology as a sphere, slightly less volume', () => {
  const m = cube(); bevelMesh(m, pick(m, [[0, 1]]), { amount: 0.2, segments: 1 });
  assert.ok(closed(m)); assert.equal(euler(m), 2);
  assert.ok(volume(m) < 8 && volume(m) > 7.9);
});
test('segments add profile loops on one edge', () => {
  const a = cube(), b = cube();
  bevelMesh(a, pick(a, [[0, 1]]), { amount: 0.2, segments: 1 });
  bevelMesh(b, pick(b, [[0, 1]]), { amount: 0.2, segments: 4 });
  assert.ok(closed(b)); assert.equal(euler(b), 2);
  assert.equal(b.f.length - a.f.length, 3);
});
test('every segment count stays watertight on one, two, three and all edges', () => {
  const sets = [[[0, 1]], [[0, 1], [1, 2]], [[0, 1], [1, 2], [1, 5]], [[0, 1], [1, 2], [2, 3], [3, 0]],
    [[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]]];
  for (const s of sets) for (const segments of [1, 2, 3, 6]) for (const profileType of ['super', 'stairs', 'moulding']) {
    const m = cube(); bevelMesh(m, pick(m, s), { amount: 0.15, segments, shape: 0.5, profileType });
    assert.ok(closed(m), `open mesh: ${s.length} edges, ${segments} segments, ${profileType}`);
    assert.equal(euler(m), 2, `euler: ${s.length} edges, ${segments} segments, ${profileType}`);
    assert.ok(m.v.every(p => p.every(Number.isFinite)));
  }
});
test('round profile on a 90 degree edge is a true quarter circle of the offset radius', () => {
  const m = cube(); bevelMesh(m, pick(m, [[0, 1]]), { amount: 0.4, segments: 8, shape: 0.5 });
  // Edge 0-1 runs along x at y=-1, z=-1, so the profile lives in the x=1 plane; its arc centre is y=-0.6, z=-0.6.
  const end = m.v.filter(p => p[0] > 0.999 && p[1] < -0.59 && p[2] < -0.59);
  assert.ok(end.length >= 9, 'profile points ' + end.length);
  for (const p of end) assert.ok(Math.abs(Math.hypot(p[1] + 0.6, p[2] + 0.6) - 0.4) < 1e-6);
});
test('shape: 0.25 is flat, below is concave, above is convex', () => {
  // distance from the original corner to the profile's middle point: convex profiles stay nearer the corner
  const mid = shape => { const m = cube(); bevelMesh(m, pick(m, [[0, 1]]), { amount: 0.4, segments: 4, shape });
    const prof = m.v.filter(p => p[0] > 0.999 && p[1] < -0.59 && p[2] < -0.59 && p[1] > -0.999 && p[2] > -0.999);
    return Math.min(...prof.map(p => Math.hypot(p[1] + 1, p[2] + 1))); };
  const d = [0.9, 0.5, 0.25, 0.05].map(mid);
  assert.ok(d[0] < d[1] && d[1] < d[2] && d[2] < d[3], d.join());
  assert.ok(Math.abs(d[2] - 0.4 * Math.SQRT1_2) < 1e-6, 'flat profile should sit on the chord: ' + d[2]);
});
test('exponent follows the documented shape values', () => {
  assert.equal(profileExponent(0.5), 2); assert.equal(profileExponent(0.25), 1);
  assert.ok(profileExponent(0.1) < 1 && profileExponent(0.8) > 2 && profileExponent(1) <= 12);
});
test('custom profiles keep every corner and get at least their own segment count', () => {
  const s = profileSamples({ profileType: 'stairs', segments: 1 });
  assert.equal(s.count, 4); assert.deepEqual(s.pts[1], [1, 0.5]);
  assert.equal(profileSamples({ profileType: 'custom', custom: [[1, 0], [0.5, 0.2], [0, 1]], segments: 4 }).count, 4);
});
test('width types convert to the same offset on a right angle', () => {
  const half = Math.PI / 4;
  assert.ok(Math.abs(offsetFor(1, 'offset', half, 10) - 1) < 1e-9);
  assert.ok(Math.abs(offsetFor(Math.SQRT2, 'width', half, 10) - 1) < 1e-9);
  assert.ok(Math.abs(offsetFor(Math.SQRT1_2, 'depth', half, 10) - 1) < 1e-9);
  assert.ok(Math.abs(offsetFor(0.1, 'percent', half, 10) - 1) < 1e-9);
});
test('clamp overlap limits huge bevels; off lets them grow further', () => {
  const on = cube(), off = cube();
  bevelMesh(on, pick(on, [[0, 1]]), { amount: 5, clamp: true });
  bevelMesh(off, pick(off, [[0, 1]]), { amount: 5, clamp: false });
  assert.ok(closed(on)); assert.ok(volume(off) < volume(on));
});
test('bevel refuses open edges and empty selections', () => {
  const open = { v: [[0,0,0],[1,0,0],[1,1,0],[0,1,0]], f: [[0,1,2,3]] };
  assert.throws(() => bevelMesh(open, pick(open, [[0, 1]])), /two faces/);
  assert.throws(() => bevelMesh(cube(), new Set()), /Select edges/);
});
test('slider values drive the live tool and every setting changes the result', () => {
  const v = Object.fromEntries(BEVEL_SLIDERS.map(s => [s[0], s[3]]));
  const run = patch => { const m = cube(); applyBevelValues(m, pick(m, [[0, 1]]), { ...v, ...patch }); return m; };
  assert.ok(run({}).f.length < run({ segments: 4 }).f.length);
  assert.notDeepEqual(run({ segments: 4, shape: 0.5 }).v, run({ segments: 4, shape: 0.9 }).v);
  assert.notDeepEqual(run({ amount: 0.1 }).v, run({ amount: 0.1, 'width type': 1 }).v);
  assert.ok(run({ profile: 1 }).f.length > run({ profile: 0 }).f.length);
});
