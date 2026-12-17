// Image-to-mesh: error-driven adaptive Delaunay triangulation of a height field inside an alpha mask.
// Starts from the silhouette (simplified contour) and keeps adding the pixel that is worst approximated, so flat areas
// stay a few big triangles and detailed areas get as many as they need. Coordinates are working-grid pixels (x right, y DOWN).

const orient = (ax, ay, bx, by, cx, cy) => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);

/** Marching squares at `threshold` over an alpha field. Returns closed loops of [x, y] in pixel-centre coordinates, clamped to the image. */
export function contours(alpha, w, h, threshold = 0.5) {
  const W = w + 2, H = h + 2; // pad with an empty border so every loop closes
  const f = (x, y) => (x < 0 || y < 0 || x >= w || y >= h) ? 0 : alpha[y * w + x];
  const segs = new Map(); // start-key -> end-key, over edge-crossing keys
  const pts = new Map();
  const cross = (x0, y0, x1, y1) => {
    const a = f(x0, y0), b = f(x1, y1), t = (threshold - a) / ((b - a) || 1e-9);
    const key = x0 === x1 ? `v${x0},${Math.min(y0, y1)}` : `h${Math.min(x0, x1)},${y0}`;
    if (!pts.has(key)) pts.set(key, [Math.min(w - 1, Math.max(0, x0 + (x1 - x0) * t)), Math.min(h - 1, Math.max(0, y0 + (y1 - y0) * t))]);
    return key;
  };
  const link = (a, b) => { if (!segs.has(a)) segs.set(a, []); segs.get(a).push(b); if (!segs.has(b)) segs.set(b, []); segs.get(b).push(a); };
  for (let y = -1; y < h; y++) for (let x = -1; x < w; x++) {
    const v = [f(x, y), f(x + 1, y), f(x + 1, y + 1), f(x, y + 1)].map(q => q >= threshold ? 1 : 0);
    const code = v[0] | v[1] << 1 | v[2] << 2 | v[3] << 3;
    if (code === 0 || code === 15) continue;
    const top = () => cross(x, y, x + 1, y), right = () => cross(x + 1, y, x + 1, y + 1), bottom = () => cross(x, y + 1, x + 1, y + 1), left = () => cross(x, y, x, y + 1);
    switch (code) {
      case 1: case 14: link(left(), top()); break;
      case 2: case 13: link(top(), right()); break;
      case 3: case 12: link(left(), right()); break;
      case 4: case 11: link(right(), bottom()); break;
      case 6: case 9: link(top(), bottom()); break;
      case 7: case 8: link(left(), bottom()); break;
      case 5: link(left(), top()); link(right(), bottom()); break;
      case 10: link(top(), right()); link(left(), bottom()); break;
    }
  }
  const loops = [], used = new Set();
  for (const start of segs.keys()) {
    if (used.has(start)) continue;
    const loop = []; let prev = null, cur = start;
    while (cur && !used.has(cur)) {
      used.add(cur); loop.push(pts.get(cur));
      const next = segs.get(cur).find(k => k !== prev && !used.has(k));
      prev = cur; cur = next;
    }
    if (loop.length >= 3) loops.push(loop);
  }
  return loops;
}

/** Douglas-Peucker for a closed loop. */
export function simplifyLoop(loop, tol) {
  if (loop.length <= 3) return loop.slice();
  let a = 0, b = 0, best = -1;
  for (let i = 1; i < loop.length; i++) { const d = Math.hypot(loop[i][0] - loop[0][0], loop[i][1] - loop[0][1]); if (d > best) { best = d; b = i; } }
  const run = (lo, hi, pts, out) => { // open polyline pts[lo..hi]
    let far = -1, idx = -1;
    const [x0, y0] = pts[lo], [x1, y1] = pts[hi], len = Math.hypot(x1 - x0, y1 - y0) || 1e-9;
    for (let i = lo + 1; i < hi; i++) {
      const d = Math.abs((x1 - x0) * (y0 - pts[i][1]) - (x0 - pts[i][0]) * (y1 - y0)) / len;
      if (d > far) { far = d; idx = i; }
    }
    if (far > tol) { run(lo, idx, pts, out); out.push(pts[idx]); run(idx, hi, pts, out); }
  };
  const first = loop.slice(a, b + 1), second = loop.slice(b).concat([loop[0]]);
  const out = [loop[a]]; run(0, first.length - 1, first, out); out.push(loop[b]); run(0, second.length - 1, second, out);
  return out;
}

/**
 * input: { w, h, field (Float32 w*h, the value to approximate), mask (Uint8 w*h), loops (array of simplified loops),
 *          tol (stop when worst error is below this, in field units), minTris, maxTris, onProgress(frac), shouldStop() }
 * Calls `yieldNow()` (async) now and then so the UI stays alive. Returns { points: [[x,y]], tris: [[a,b,c]] }, tris counter-clockwise in (x, y-down) maths.
 */
export async function triangulate(input) {
  const { w, h, field, mask, loops, tol, minTris = 0, maxTris = 1e9, onProgress, shouldStop, yieldNow = async () => {} } = input;
  const xs = [], ys = [], vin = []; // vertex arrays
  const big = Math.max(w, h) * 40;
  xs.push(-big, w * 0.5, w + big); ys.push(-big, h + big, -big); // super triangle (CCW in the maths used here)
  if (orient(xs[0], ys[0], xs[1], ys[1], xs[2], ys[2]) < 0) { [xs[1], xs[2]] = [xs[2], xs[1]]; [ys[1], ys[2]] = [ys[2], ys[1]]; }
  const T = []; // triangles: {v:[a,b,c], n:[n0,n1,n2], alive, err, ex, ey, stamp}
  const newTri = (a, b, c) => { const t = { v: [a, b, c], n: [-1, -1, -1], alive: true, err: 0, ex: 0, ey: 0, stamp: 0 }; T.push(t); return T.length - 1; };
  newTri(0, 1, 2);
  let hint = 0;
  const inCircle = (t, px, py) => {
    const [a, b, c] = t.v;
    const ax = xs[a] - px, ay = ys[a] - py, bx = xs[b] - px, by = ys[b] - py, cx = xs[c] - px, cy = ys[c] - py;
    return (ax * ax + ay * ay) * (bx * cy - cx * by) - (bx * bx + by * by) * (ax * cy - cx * ay) + (cx * cx + cy * cy) * (ax * by - bx * ay);
  };
  const locate = (px, py) => {
    let t = T[hint]?.alive ? hint : T.findIndex(q => q.alive);
    for (let step = 0; step < 4 * T.length + 10; step++) {
      const tri = T[t]; let moved = false;
      for (let i = 0; i < 3; i++) {
        const a = tri.v[i], b = tri.v[(i + 1) % 3];
        if (orient(xs[a], ys[a], xs[b], ys[b], px, py) < -1e-12 && tri.n[i] >= 0) { t = tri.n[i]; moved = true; break; }
      }
      if (!moved) return t;
    }
    return T.findIndex(q => q.alive && [0, 1, 2].every(i => orient(xs[q.v[i]], ys[q.v[i]], xs[q.v[(i + 1) % 3]], ys[q.v[(i + 1) % 3]], px, py) >= -1e-9));
  };
  const created = [];
  const insert = (px, py, value) => {
    const start = locate(px, py);
    if (start < 0) return -1;
    for (const k of T[start].v) if (xs[k] === px && ys[k] === py) return k; // already a vertex
    const bad = new Set([start]), queue = [start], edges = [];
    while (queue.length) {
      const t = queue.pop(), tri = T[t];
      for (let i = 0; i < 3; i++) {
        const nb = tri.n[i];
        if (nb >= 0 && !bad.has(nb) && T[nb].alive && inCircle(T[nb], px, py) > 1e-9) { bad.add(nb); queue.push(nb); }
      }
    }
    for (const t of bad) for (let i = 0; i < 3; i++) {
      const nb = T[t].n[i];
      if (nb < 0 || !bad.has(nb)) edges.push({ a: T[t].v[i], b: T[t].v[(i + 1) % 3], out: nb });
    }
    const p = xs.length; xs.push(px); ys.push(py); vin.push(value);
    const byStart = new Map(), made = [];
    for (const e of edges) {
      const id = newTri(p, e.a, e.b); made.push(id); byStart.set(e.a, id);
      T[id].n[1] = e.out;
      if (e.out >= 0) { const o = T[e.out]; for (let j = 0; j < 3; j++) if (o.v[j] === e.b && o.v[(j + 1) % 3] === e.a) o.n[j] = id; }
    }
    for (const id of made) { const t = T[id], nxt = byStart.get(t.v[2]); t.n[2] = nxt; T[nxt].n[0] = id; }
    for (const t of bad) T[t].alive = false;
    hint = made[0]; created.push(...made);
    return p;
  };
  // vertex value (field sample) kept parallel to xs/ys; super vertices have none
  vin.push(0, 0, 0);
  const bil = (x, y) => {
    x = Math.min(w - 1, Math.max(0, x)); y = Math.min(h - 1, Math.max(0, y));
    const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1), fx = x - x0, fy = y - y0;
    return (field[y0 * w + x0] * (1 - fx) + field[y0 * w + x1] * fx) * (1 - fy) + (field[y1 * w + x0] * (1 - fx) + field[y1 * w + x1] * fx) * fy;
  };
  // 1. silhouette vertices, then make sure every silhouette edge exists (conforming Delaunay)
  const chains = loops.map(l => l.map(p => ({ x: p[0], y: p[1] })));
  const ids = new Map(), keyOf = (x, y) => x + ',' + y;
  const addPoint = (x, y) => { const k = keyOf(x, y); if (!ids.has(k)) ids.set(k, insert(x, y, bil(x, y))); return ids.get(k); };
  for (const c of chains) for (const p of c) p.id = addPoint(p.x, p.y);
  for (let round = 0; round < 6; round++) {
    const have = new Set();
    for (const t of T) if (t.alive) for (let i = 0; i < 3; i++) { const a = t.v[i], b = t.v[(i + 1) % 3]; have.add(a < b ? a + '_' + b : b + '_' + a); }
    let added = 0;
    for (const c of chains) for (let i = 0; i < c.length; i++) {
      const p = c[i], q = c[(i + 1) % c.length];
      if (p.id === q.id) continue;
      if (have.has(p.id < q.id ? p.id + '_' + q.id : q.id + '_' + p.id)) continue;
      if (Math.hypot(p.x - q.x, p.y - q.y) < 0.75) continue;
      const m = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }; m.id = addPoint(m.x, m.y);
      c.splice(i + 1, 0, m); added++; i++;
    }
    if (!added) break;
  }
  // 2. error-driven insertion
  const heap = []; // max-heap of [err, tri, stamp]
  const push = item => { heap.push(item); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] >= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { let l = 2 * i + 1, r = l + 1, m = i; if (l < heap.length && heap[l][0] > heap[m][0]) m = l; if (r < heap.length && heap[r][0] > heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
  const score = id => {
    const t = T[id];
    if (t.v.some(k => k < 3)) { t.err = 0; return; }
    const [a, b, c] = t.v, ax = xs[a], ay = ys[a], bx = xs[b], by = ys[b], cx = xs[c], cy = ys[c];
    const area = orient(ax, ay, bx, by, cx, cy);
    if (area < 1e-9) { t.err = 0; return; }
    const minX = Math.max(0, Math.ceil(Math.min(ax, bx, cx))), maxX = Math.min(w - 1, Math.floor(Math.max(ax, bx, cx)));
    const minY = Math.max(0, Math.ceil(Math.min(ay, by, cy))), maxY = Math.min(h - 1, Math.floor(Math.max(ay, by, cy)));
    const va = vin[a], vb = vin[b], vc = vin[c];
    let best = 0, bx_ = -1, by_ = -1;
    for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
      if (!mask[y * w + x]) continue;
      const w0 = orient(bx, by, cx, cy, x, y) / area, w1 = orient(cx, cy, ax, ay, x, y) / area, w2 = 1 - w0 - w1;
      if (w0 < -1e-9 || w1 < -1e-9 || w2 < -1e-9) continue;
      const e = Math.abs(field[y * w + x] - (w0 * va + w1 * vb + w2 * vc));
      if (e > best) { best = e; bx_ = x; by_ = y; }
    }
    t.err = best; t.ex = bx_; t.ey = by_; t.stamp++;
  };
  const centreInside = t => {
    const cxm = Math.round((xs[t.v[0]] + xs[t.v[1]] + xs[t.v[2]]) / 3), cym = Math.round((ys[t.v[0]] + ys[t.v[1]] + ys[t.v[2]]) / 3);
    return cxm >= 0 && cym >= 0 && cxm < w && cym < h && mask[cym * w + cxm] === 1;
  };
  const liveInside = () => T.reduce((n, t) => n + (t.alive && !t.v.some(k => k < 3) && centreInside(t) ? 1 : 0), 0);
  for (let i = 0; i < T.length; i++) if (T[i].alive) { score(i); if (T[i].err > 0) push([T[i].err, i, T[i].stamp]); }
  created.length = 0;
  let count = liveInside(), worst0 = heap.length ? heap[0][0] : 0, lastYield = Date.now(), stalled = 0;
  while (heap.length && count < maxTris) {
    const [err, id, stamp] = pop(), t = T[id];
    if (!t.alive || t.stamp !== stamp) continue;
    if (err < tol && count >= minTris) break;
    if (err <= 0) break;
    const before = xs.length;
    insert(t.ex, t.ey, field[t.ey * w + t.ex]);
    if (xs.length === before) { t.err = 0; if (++stalled > 50) break; continue; }
    for (const nid of created.splice(0)) if (T[nid].alive) { score(nid); if (T[nid].err > 0) push([T[nid].err, nid, T[nid].stamp]); }
    count += 2; // each insertion adds about two inside triangles; the exact count is recomputed at the end
    if (Date.now() - lastYield > 30) {
      lastYield = Date.now();
      if (onProgress) onProgress(Math.min(1, Math.max(count / Math.min(maxTris, Math.max(minTris, 1) * 4 + 8), worst0 > tol ? Math.log(worst0 / Math.max(heap[0]?.[0] || tol, tol)) / Math.log(worst0 / tol) : 1)));
      await yieldNow();
      if (shouldStop?.()) break;
    }
  }
  // 3. collect triangles inside the mask
  const points = [], remap = new Map(), tris = [];
  for (const t of T) {
    if (!t.alive || t.v.some(k => k < 3) || !centreInside(t)) continue;
    if (orient(xs[t.v[0]], ys[t.v[0]], xs[t.v[1]], ys[t.v[1]], xs[t.v[2]], ys[t.v[2]]) < 1e-9) continue;
    tris.push(t.v.map(k => { if (!remap.has(k)) { remap.set(k, points.length); points.push([xs[k], ys[k], vin[k]]); } return remap.get(k); }));
  }
  if (onProgress) onProgress(1);
  return { points, tris };
}
