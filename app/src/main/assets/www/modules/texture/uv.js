// UV unwrap for Anora meshes ({ v, f } with polygon faces). Pure maths, no three.js.
//
// "Smart" unwrap: faces are grouped into islands (neighbouring faces whose normals stay within an angle limit),
// each island is flattened onto the plane of its average normal and turned to the tightest fit, and all islands
// are packed into the 0..1 square with ONE shared scale, so the texture keeps the same density everywhere.
// The result is one [u, v] per face corner: uv[faceIndex][cornerIndex].

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const ekey = (a, b) => a < b ? a + '_' + b : b + '_' + a;

export function faceNormal(m, f) {
  const n = [0, 0, 0];
  for (let i = 0; i < f.length; i++) {
    const a = m.v[f[i]], b = m.v[f[(i + 1) % f.length]];
    n[0] += (a[1] - b[1]) * (a[2] + b[2]);
    n[1] += (a[2] - b[2]) * (a[0] + b[0]);
    n[2] += (a[0] - b[0]) * (a[1] + b[1]);
  }
  return unit(n);
}
const faceArea = (m, f) => {
  const n = [0, 0, 0];
  for (let i = 0; i < f.length; i++) {
    const a = m.v[f[i]], b = m.v[f[(i + 1) % f.length]];
    n[0] += (a[1] - b[1]) * (a[2] + b[2]); n[1] += (a[2] - b[2]) * (a[0] + b[0]); n[2] += (a[0] - b[0]) * (a[1] + b[1]);
  }
  return Math.hypot(n[0], n[1], n[2]) / 2;
};

/** Splits the faces into islands. angle in degrees; seams (Set of edge keys "a_b") are never crossed. Returns arrays of face indices. */
export function findIslands(m, { angle = 66, seams = new Set() } = {}) {
  const limit = Math.cos(angle * Math.PI / 180), cone = Math.cos(angle * 0.8 * Math.PI / 180);
  const normals = m.f.map(f => faceNormal(m, f));
  const edgeFaces = new Map();
  m.f.forEach((f, fi) => f.forEach((a, i) => {
    const k = ekey(a, f[(i + 1) % f.length]);
    if (!edgeFaces.has(k)) edgeFaces.set(k, []);
    edgeFaces.get(k).push(fi);
  }));
  const owner = new Array(m.f.length).fill(-1), islands = [];
  // Seed with the largest faces so big flat areas make the islands and small faces join them.
  const order = m.f.map((f, i) => i).sort((a, b) => faceArea(m, m.f[b]) - faceArea(m, m.f[a]));
  for (const seed of order) {
    if (owner[seed] >= 0) continue;
    const id = islands.length, faces = [seed], avg = normals[seed].slice(), seedN = normals[seed];
    owner[seed] = id;
    for (let q = 0; q < faces.length; q++) {
      const fi = faces[q], f = m.f[fi];
      for (let i = 0; i < f.length; i++) {
        const k = ekey(f[i], f[(i + 1) % f.length]);
        if (seams.has(k)) continue;
        for (const gi of edgeFaces.get(k)) {
          if (owner[gi] >= 0) continue;
          // Compare with the neighbour we came from (so curved strips can wrap) and with the island's overall direction.
          if (dot(normals[fi], normals[gi]) < limit || dot(unit(avg), normals[gi]) < limit || dot(seedN, normals[gi]) < cone) continue;
          owner[gi] = id; faces.push(gi);
          avg[0] += normals[gi][0]; avg[1] += normals[gi][1]; avg[2] += normals[gi][2];
        }
      }
    }
    islands.push(faces);
  }
  return islands;
}

/** Flattens one island onto its average-normal plane, then rotates it to the smallest bounding box. */
export function flattenIsland(m, faces) {
  const n = [0, 0, 0];
  for (const fi of faces) { const fn = faceNormal(m, m.f[fi]), a = faceArea(m, m.f[fi]); n[0] += fn[0] * a; n[1] += fn[1] * a; n[2] += fn[2] * a; }
  const nz = unit(n);
  const helper = Math.abs(nz[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const ux = unit(cross(helper, nz)), uy = cross(nz, ux);
  const pts = new Map();
  for (const fi of faces) for (const vi of m.f[fi]) if (!pts.has(vi)) { const p = m.v[vi]; pts.set(vi, [dot(p, ux), dot(p, uy)]); }
  // Try 90 rotation steps of 2 degrees for the smallest box.
  let best = null;
  for (let d = 0; d < 90; d += 2) {
    const c = Math.cos(d * Math.PI / 180), s = Math.sin(d * Math.PI / 180);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of pts.values()) { const rx = x * c - y * s, ry = x * s + y * c; x0 = Math.min(x0, rx); x1 = Math.max(x1, rx); y0 = Math.min(y0, ry); y1 = Math.max(y1, ry); }
    const area = (x1 - x0) * (y1 - y0);
    if (!best || area < best.area - 1e-12) best = { d, c, s, area, x0, y0, w: x1 - x0, h: y1 - y0 };
  }
  const local = new Map();
  for (const [vi, [x, y]] of pts) local.set(vi, [(x * best.c - y * best.s) - best.x0, (x * best.s + y * best.c) - best.y0]);
  return { faces, local, w: Math.max(best.w, 1e-9), h: Math.max(best.h, 1e-9) };
}

/** Shelf-packs islands with one shared scale into the unit square (with a margin between them). Returns { scale, placed: [{ x, y }] }. */
export function packIslands(islands, margin = 0.01) {
  const fits = scale => {
    const placed = [];
    let x = 0, y = 0, rowH = 0;
    const order = islands.map((_, i) => i).sort((a, b) => islands[b].h - islands[a].h);
    for (const i of order) {
      const w = islands[i].w * scale, h = islands[i].h * scale;
      if (w > 1) return null;
      if (x + w > 1) { x = 0; y += rowH + margin; rowH = 0; }
      if (y + h > 1) return null;
      placed[i] = { x, y };
      x += w + margin; rowH = Math.max(rowH, h);
    }
    return placed;
  };
  let lo = 0, hi = 0;
  for (const i of islands) hi = Math.max(hi, 1 / Math.max(i.w, i.h));
  hi *= 2;
  let best = { scale: 0, placed: islands.map(() => ({ x: 0, y: 0 })) };
  for (let step = 0; step < 28; step++) {
    const mid = (lo + hi) / 2, p = fits(mid);
    if (p) { best = { scale: mid, placed: p }; lo = mid; } else hi = mid;
  }
  return best;
}

/**
 * Smart unwrap. options: { angle (deg), margin (0..0.1), seams (Set of edge keys) }.
 * Returns { uv, islands, coverage } where uv[face][corner] = [u, v] inside 0..1.
 */
export function smartUnwrap(m, options = {}) {
  const margin = options.margin ?? 0.01;
  const flat = findIslands(m, { angle: options.angle ?? 66, seams: options.seams }).map(faces => flattenIsland(m, faces));
  const { scale, placed } = packIslands(flat, margin);
  const uv = m.f.map(f => f.map(() => [0, 0]));
  flat.forEach((isl, i) => {
    for (const fi of isl.faces) m.f[fi].forEach((vi, c) => {
      const p = isl.local.get(vi);
      uv[fi][c] = [placed[i].x + p[0] * scale, placed[i].y + p[1] * scale];
    });
  });
  let covered = 0;
  for (const i of flat) covered += i.w * i.h * scale * scale;
  return { uv, islands: flat.map(i => i.faces), coverage: covered };
}

/** Box (cube) projection, one UV per face corner, split by the dominant axis of each face: the old default look. */
export function boxUnwrap(m, size = 2) {
  return { uv: m.f.map(f => {
    const n = faceNormal(m, f), ax = Math.abs(n[0]), ay = Math.abs(n[1]), az = Math.abs(n[2]);
    return f.map(i => { const p = m.v[i]; return ax >= ay && ax >= az ? [p[2] / size + 0.5, p[1] / size + 0.5] : ay >= az ? [p[0] / size + 0.5, p[2] / size + 0.5] : [p[0] / size + 0.5, p[1] / size + 0.5]; });
  }) };
}

/** Texel stretch report: ratio of UV area to surface area per face, as min/max/average relative to the mean (1 = even). */
export function distortion(m, uv) {
  let sa = 0, ua = 0; const r = [];
  m.f.forEach((f, fi) => {
    const a = faceArea(m, f);
    let u = 0;
    for (let i = 0; i < f.length; i++) { const p = uv[fi][i], q = uv[fi][(i + 1) % f.length]; u += p[0] * q[1] - q[0] * p[1]; }
    u = Math.abs(u) / 2; sa += a; ua += u; r.push([a, u]);
  });
  const mean = ua / Math.max(sa, 1e-12), ratios = r.filter(([a]) => a > 1e-12).map(([a, u]) => u / a / Math.max(mean, 1e-12));
  return { min: Math.min(...ratios), max: Math.max(...ratios), mean: ratios.reduce((s, x) => s + x, 0) / Math.max(1, ratios.length) };
}

/** Turns corner UVs into the per-triangle-corner array that toGeometry produces, given the polygon triangulation order. */
export function uvForTriangles(m, uv, triangulate) {
  const out = [];
  m.f.forEach((f, fi) => {
    for (const tri of triangulate(m, f)) for (const vi of tri) {
      const c = f.indexOf(vi);
      out.push(...uv[fi][c < 0 ? 0 : c]);
    }
  });
  return out;
}
