// Retopologize: rebuilds a mesh with even, well shaped polygons so textures stretch as little as possible.
// Isotropic remeshing (split long edges, collapse short ones, flip edges toward 6 neighbours, smooth along the surface,
// pull points back onto the original surface). Hard edges and open borders keep their shape. Optionally pairs triangles into quads.
// Pure maths, no three.js, so it runs in the unit tests.

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = a => Math.hypot(a[0], a[1], a[2]);
const dist = (a, b) => len(sub(a, b));
const unit = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const ek = (a, b) => a < b ? a + '_' + b : b + '_' + a;
const triNormalRaw = (A, B, C) => cross(sub(B, A), sub(C, A));

export const LIMITS = { minFaces: 50, maxFaces: 250000 };

/** Splits polygons into triangles (quads along the shorter diagonal, bigger polygons as a fan around a new centre point). */
export function triangulateAll(m) {
  const v = m.v.map(p => p.slice()), f = [];
  for (const face of m.f) {
    if (face.length < 3) continue;
    if (face.length === 3) f.push(face.slice());
    else if (face.length === 4) {
      const [a, b, c, d] = face;
      if (dist(v[a], v[c]) <= dist(v[b], v[d])) f.push([a, b, c], [a, c, d]); else f.push([a, b, d], [b, c, d]);
    } else {
      const c = [0, 0, 0];
      for (const i of face) { c[0] += v[i][0]; c[1] += v[i][1]; c[2] += v[i][2]; }
      v.push(mul(c, 1 / face.length));
      const ci = v.length - 1;
      face.forEach((a, i) => f.push([a, face[(i + 1) % face.length], ci]));
    }
  }
  return { v, f: f.filter(t => len(triNormalRaw(v[t[0]], v[t[1]], v[t[2]])) > 1e-14) };
}

function closestOnTriangle(p, a, b, c) {
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a);
  const d1 = dot(ab, ap), d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return a;
  const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return b;
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return add(a, mul(ab, d1 / (d1 - d3)));
  const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return c;
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return add(a, mul(ac, d2 / (d2 - d6)));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) return add(b, mul(sub(c, b), (d4 - d3) / ((d4 - d3) + (d5 - d6))));
  const den = 1 / (va + vb + vc);
  return add(a, add(mul(ab, vb * den), mul(ac, vc * den)));
}

/** Closest-point queries against the original surface, through a uniform grid. */
function surfaceIndex(m) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of m.v) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); }
  const n = Math.max(2, Math.min(48, Math.round(Math.cbrt(m.f.length / 2))));
  const size = [0, 1, 2].map(k => Math.max((hi[k] - lo[k]) / n, 1e-9));
  const cell = p => [0, 1, 2].map(k => Math.max(0, Math.min(n - 1, Math.floor((p[k] - lo[k]) / size[k]))));
  const grid = new Map(), id = (x, y, z) => (x * n + y) * n + z;
  m.f.forEach((t, ti) => {
    const pts = t.map(i => m.v[i]), a = cell([Math.min(...pts.map(p => p[0])), Math.min(...pts.map(p => p[1])), Math.min(...pts.map(p => p[2]))]),
      b = cell([Math.max(...pts.map(p => p[0])), Math.max(...pts.map(p => p[1])), Math.max(...pts.map(p => p[2]))]);
    for (let x = a[0]; x <= b[0]; x++) for (let y = a[1]; y <= b[1]; y++) for (let z = a[2]; z <= b[2]; z++) {
      const k = id(x, y, z);
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(ti);
    }
  });
  return {
    closest(p, reach) {
      const c = cell(p);
      for (let r = 1; r <= n; r = r * 2) {
        let best = null, bd = Infinity;
        for (let x = Math.max(0, c[0] - r); x <= Math.min(n - 1, c[0] + r); x++)
          for (let y = Math.max(0, c[1] - r); y <= Math.min(n - 1, c[1] + r); y++)
            for (let z = Math.max(0, c[2] - r); z <= Math.min(n - 1, c[2] + r); z++)
              for (const ti of grid.get(id(x, y, z)) || []) {
                const t = m.f[ti], q = closestOnTriangle(p, m.v[t[0]], m.v[t[1]], m.v[t[2]]), d = dist(p, q);
                if (d < bd) { bd = d; best = q; }
              }
        if (best && bd <= Math.min(...size) * r) return best;
        if (best && r >= n) return best;
      }
      return p;
    }
  };
}

/**
 * Remeshes m (polygons in, triangles out unless quads is set).
 * options: { faces (target polygon count), keepHardEdges, hardAngle (deg), iterations, quads, onProgress(frac), shouldStop() }
 * Returns a new { v, f }. The input is not changed.
 */
export function retopologize(m, options = {}) {
  const o = { faces: 2000, keepHardEdges: true, hardAngle: 40, iterations: 5, quads: false, smooth: 0.5, ...options };
  const source = triangulateAll(m);
  if (!source.f.length) throw new Error('Nothing to retopologize');
  const original = { v: source.v.map(p => p.slice()), f: source.f.map(t => t.slice()) };
  const surface = surfaceIndex(original);
  let area = 0;
  for (const t of source.f) area += len(triNormalRaw(source.v[t[0]], source.v[t[1]], source.v[t[2]])) / 2;
  const target = Math.max(LIMITS.minFaces, Math.min(LIMITS.maxFaces, Math.round(o.quads ? o.faces * 2 : o.faces)));
  const L = Math.sqrt(4 * area / (Math.sqrt(3) * target));

  const V = source.v.map(p => p.slice());
  let F = source.f.map(t => t.slice());
  let vf = V.map(() => new Set());
  const rebuild = () => { vf = V.map(() => new Set()); F.forEach((t, i) => { if (t) t.forEach(v => vf[v].add(i)); }); };
  rebuild();
  const features = new Set();
  const edgeFaces = (a, b) => [...vf[a]].filter(f => vf[b].has(f));
  const normalOf = ti => unit(triNormalRaw(V[F[ti][0]], V[F[ti][1]], V[F[ti][2]]));
  if (o.keepHardEdges) {
    const lim = Math.cos(o.hardAngle * Math.PI / 180), seen = new Set();
    F.forEach(t => { for (let i = 0; i < 3; i++) { const a = t[i], b = t[(i + 1) % 3], k = ek(a, b); if (seen.has(k)) continue; seen.add(k);
      const fs = edgeFaces(a, b); if (fs.length === 2 && dot(normalOf(fs[0]), normalOf(fs[1])) < lim) features.add(k); } });
  }
  let pinned = new Set(), boundary = new Set();
  const refreshPins = () => {
    pinned = new Set(); boundary = new Set();
    const count = new Map();
    F.forEach(t => { if (t) for (let i = 0; i < 3; i++) { const k = ek(t[i], t[(i + 1) % 3]); count.set(k, (count.get(k) || 0) + 1); } });
    for (const [k, n] of count) if (n !== 2) { const [a, b] = k.split('_').map(Number); pinned.add(a); pinned.add(b); boundary.add(a); boundary.add(b); }
    for (const k of features) { const [a, b] = k.split('_').map(Number); pinned.add(a); pinned.add(b); }
  };
  const neighbours = v => { const s = new Set(); for (const f of vf[v]) for (const x of F[f]) if (x !== v) s.add(x); return s; };

  const splitPass = () => {
    const mids = new Map(), long = 4 / 3 * L;
    for (const t of F) { if (!t) continue; for (let i = 0; i < 3; i++) {
      const a = t[i], b = t[(i + 1) % 3], k = ek(a, b);
      if (!mids.has(k) && dist(V[a], V[b]) > long) {
        V.push(mul(add(V[a], V[b]), 0.5)); vf.push(new Set());
        const mid = V.length - 1; mids.set(k, mid);
        if (features.has(k)) { features.delete(k); features.add(ek(a, mid)); features.add(ek(mid, b)); }
      } } }
    if (!mids.size) return 0;
    const out = [];
    for (const t of F) {
      if (!t) continue;
      const [a, b, c] = t, mab = mids.get(ek(a, b)), mbc = mids.get(ek(b, c)), mca = mids.get(ek(c, a));
      const n = (mab !== undefined) + (mbc !== undefined) + (mca !== undefined);
      if (n === 0) out.push(t);
      else if (n === 3) out.push([a, mab, mca], [mab, b, mbc], [mca, mbc, c], [mab, mbc, mca]);
      else if (n === 1) {
        if (mab !== undefined) out.push([a, mab, c], [mab, b, c]);
        else if (mbc !== undefined) out.push([b, mbc, a], [mbc, c, a]);
        else out.push([c, mca, b], [mca, a, b]);
      } else {
        // Two split edges: rotate so that ab and bc are the split ones.
        let r = [a, b, c], m1 = mab, m2 = mbc;
        if (mab === undefined) { r = [b, c, a]; m1 = mbc; m2 = mca; }
        else if (mbc === undefined) { r = [c, a, b]; m1 = mca; m2 = mab; }
        out.push([m1, r[1], m2], [r[0], m1, m2], [r[0], m2, r[2]]);
      }
    }
    F = out; rebuild();
    return mids.size;
  };

  const collapsePass = () => {
    const short = 4 / 5 * L, long = 4 / 3 * L, tried = [];
    const seen = new Set();
    F.forEach(t => { if (t) for (let i = 0; i < 3; i++) { const a = t[i], b = t[(i + 1) % 3], k = ek(a, b);
      if (!seen.has(k)) { seen.add(k); const d = dist(V[a], V[b]); if (d < short) tried.push([d, a, b]); } } });
    tried.sort((x, y) => x[0] - y[0]);
    let done = 0;
    for (const [, a0, b0] of tried) {
      let a = a0, b = b0;
      if (!vf[a].size || !vf[b].size || !edgeFaces(a, b).length) continue;
      if (features.has(ek(a, b))) continue;
      if (pinned.has(a) && pinned.has(b)) continue;
      if (pinned.has(a)) { [a, b] = [b, a]; }           // keep the pinned point: b is kept, a is merged into it
      // Now: if one is pinned it is b (kept). Otherwise a is merged into b at the midpoint.
      const shared = edgeFaces(a, b);
      if (shared.length !== 2) continue;
      const na = neighbours(a), nb = neighbours(b), common = [...na].filter(x => nb.has(x));
      const opposite = shared.map(f => F[f].find(x => x !== a && x !== b));
      if (common.length !== 2 || !opposite.every(x => common.includes(x))) continue;
      const pos = pinned.has(b) ? V[b] : mul(add(V[a], V[b]), 0.5);
      let ok = true;
      for (const f of vf[a]) {
        if (shared.includes(f)) continue;
        const t = F[f], before = triNormalRaw(V[t[0]], V[t[1]], V[t[2]]);
        const moved = t.map(x => x === a ? pos : V[x]), after = triNormalRaw(moved[0], moved[1], moved[2]);
        if (dot(before, after) <= 0.2 * len(before) * len(after) || len(after) < 1e-14) { ok = false; break; }
        for (const x of t) if (x !== a && dist(pos, V[x]) > long) { ok = false; break; }
        if (!ok) break;
      }
      if (!ok) continue;
      V[b] = pos;
      for (const f of shared) { for (const x of F[f]) vf[x].delete(f); F[f] = null; }
      for (const f of [...vf[a]]) { F[f] = F[f].map(x => x === a ? b : x); vf[b].add(f); }
      vf[a].clear();
      done++;
    }
    if (done) { F = F.filter(Boolean); rebuild(); }
    return done;
  };

  const flipPass = () => {
    let done = 0;
    const seen = new Set();
    for (let ti = 0; ti < F.length; ti++) {
      const t = F[ti];
      if (!t) continue;
      for (let i = 0; i < 3; i++) {
        const a = t[i], b = t[(i + 1) % 3], k = ek(a, b);
        if (seen.has(k) || features.has(k)) continue;
        seen.add(k);
        const fs = edgeFaces(a, b);
        if (fs.length !== 2) continue;
        const f1 = F[fs[0]], f2 = F[fs[1]];
        // Orient so that f1 runs a->b.
        let p = a, q = b, t1 = f1, t2 = f2, i1 = fs[0], i2 = fs[1];
        const runs = tri => { const j = tri.indexOf(p); return tri[(j + 1) % 3] === q; };
        if (!runs(t1)) { [t1, t2] = [t2, t1]; [i1, i2] = [i2, i1]; }
        if (!runs(t1)) continue;
        const c = t1.find(x => x !== p && x !== q), d = t2.find(x => x !== p && x !== q);
        if (c === d || vf[c].size < 3 || vf[d].size < 3) continue;
        if (edgeFaces(c, d).length) continue;
        const val = x => vf[x].size + (boundary.has(x) ? 1 : 0), target = x => boundary.has(x) ? 4 : 6;
        const dev = (x, dlt) => (val(x) + dlt - target(x)) ** 2;
        const before = dev(p, 0) + dev(q, 0) + dev(c, 0) + dev(d, 0), after = dev(p, -1) + dev(q, -1) + dev(c, 1) + dev(d, 1);
        if (after >= before) continue;
        const n1 = triNormalRaw(V[p], V[q], V[c]), n2 = triNormalRaw(V[q], V[p], V[d]);
        const m1 = triNormalRaw(V[p], V[d], V[c]), m2 = triNormalRaw(V[d], V[q], V[c]), avg = add(unit(n1), unit(n2));
        if (dot(m1, avg) <= 0.2 * len(m1) * len(avg) || dot(m2, avg) <= 0.2 * len(m2) * len(avg)) continue;
        for (const x of F[i1]) vf[x].delete(i1);
        for (const x of F[i2]) vf[x].delete(i2);
        F[i1] = [p, d, c]; F[i2] = [d, q, c];
        for (const x of F[i1]) vf[x].add(i1);
        for (const x of F[i2]) vf[x].add(i2);
        done++;
        break;
      }
    }
    return done;
  };

  const smoothPass = () => {
    const next = new Map();
    for (let v = 0; v < V.length; v++) {
      if (!vf[v].size || pinned.has(v)) continue;
      const nb = [...neighbours(v)], q = [0, 0, 0], n = [0, 0, 0];
      for (const x of nb) { q[0] += V[x][0]; q[1] += V[x][1]; q[2] += V[x][2]; }
      const c = mul(q, 1 / nb.length);
      for (const f of vf[v]) { const r = triNormalRaw(V[F[f][0]], V[F[f][1]], V[F[f][2]]); n[0] += r[0]; n[1] += r[1]; n[2] += r[2]; }
      const nn = unit(n), move = sub(c, V[v]), tangent = sub(move, mul(nn, dot(move, nn)));
      next.set(v, surface.closest(add(V[v], mul(tangent, o.smooth)), L));
    }
    for (const [v, p] of next) {
      // Reject a move that would flip a triangle.
      const old = V[v];
      V[v] = p;
      let ok = true;
      for (const f of vf[v]) { const t = F[f]; if (len(triNormalRaw(V[t[0]], V[t[1]], V[t[2]])) < 1e-14) { ok = false; break; } }
      if (!ok) V[v] = old;
    }
  };

  for (let it = 0; it < o.iterations; it++) {
    if (o.shouldStop?.()) throw new Error('Cancelled');
    refreshPins();
    splitPass();
    refreshPins();
    collapsePass();
    refreshPins();
    for (let k = 0; k < 3; k++) if (!flipPass()) break;
    refreshPins();
    smoothPass(); smoothPass();
    o.onProgress?.((it + 1) / o.iterations);
  }
  // Compact.
  const map = new Map(), nv = [];
  let nf = F.filter(Boolean).map(t => t.map(i => { if (!map.has(i)) { map.set(i, nv.length); nv.push(V[i]); } return map.get(i); }));
  let out = { v: nv, f: nf };
  if (o.quads) out = pairQuads(out, { hard: features.size ? [...features].map(k => k.split('_').map(Number)).map(([a, b]) => ek(map.get(a), map.get(b))) : [] });
  return out;
}

/** Joins pairs of neighbouring triangles into quads when the quad is flat, convex and close to rectangular. Triangles that don't pair stay triangles. */
export function pairQuads(m, { maxDeviation = 40, flatness = 0.97, hard = [] } = {}) {
  const hardSet = new Set(hard), owners = new Map();
  m.f.forEach((t, fi) => { if (t.length === 3) for (let i = 0; i < 3; i++) owners.set(t[i] + '>' + t[(i + 1) % 3], fi); });
  const cand = [];
  m.f.forEach((t, fi) => {
    if (t.length !== 3) return;
    for (let i = 0; i < 3; i++) {
      const p = t[i], q = t[(i + 1) % 3], gi = owners.get(q + '>' + p);
      if (gi === undefined || gi < fi || hardSet.has(ek(p, q))) continue;
      const g = m.f[gi], r1 = t[(i + 2) % 3], r2 = g.find(x => x !== p && x !== q);
      const quad = [p, r2, q, r1], P = quad.map(x => m.v[x]);
      const n1 = unit(triNormalRaw(P[0], P[1], P[3])), n2 = unit(triNormalRaw(P[1], P[2], P[3]));
      if (dot(n1, n2) < flatness) continue;
      let worst = 0, convex = true;
      for (let k = 0; k < 4; k++) {
        const a = unit(sub(P[(k + 3) % 4], P[k])), b = unit(sub(P[(k + 1) % 4], P[k]));
        worst = Math.max(worst, Math.abs(Math.acos(Math.max(-1, Math.min(1, dot(a, b)))) * 180 / Math.PI - 90));
        if (dot(cross(sub(P[k], P[(k + 3) % 4]), sub(P[(k + 1) % 4], P[k])), n1) <= 0) convex = false;
      }
      if (convex && worst <= maxDeviation) cand.push({ worst, fi, gi, quad });
    }
  });
  cand.sort((a, b) => a.worst - b.worst);
  const used = new Set(), quads = [];
  for (const c of cand) { if (used.has(c.fi) || used.has(c.gi)) continue; used.add(c.fi); used.add(c.gi); quads.push(c.quad); }
  return { v: m.v, f: [...m.f.filter((t, i) => !used.has(i)), ...quads] };
}
