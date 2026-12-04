// Polygon mesh tools. A mesh is { v: [[x,y,z]], f: [[i,j,k,...]] }, faces counter-clockwise.
import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

const V = a => new THREE.Vector3(a[0], a[1], a[2]);
const A = v => [v.x, v.y, v.z];
const key = (a, b) => a < b ? a + '_' + b : b + '_' + a;

export const clone = m => ({ v: m.v.map(p => p.slice()), f: m.f.map(f => f.slice()) });

export function faceNormal(m, f) {
  const n = new THREE.Vector3();
  for (let i = 0; i < f.length; i++) {
    const a = m.v[f[i]], b = m.v[f[(i + 1) % f.length]];
    n.x += (a[1] - b[1]) * (a[2] + b[2]);
    n.y += (a[2] - b[2]) * (a[0] + b[0]);
    n.z += (a[0] - b[0]) * (a[1] + b[1]);
  }
  return n.normalize();
}

function compact(m) {
  const map = new Map(), v = [];
  m.f = m.f.map(f => f.map(i => {
    if (!map.has(i)) { map.set(i, v.length); v.push(m.v[i]); }
    return map.get(i);
  }));
  m.v = v;
  return m;
}

// Merges points closer than the tolerance (neighbouring grid cells are checked too).
function weld(points, faces, tol = 2e-5) {
  const grid = new Map(), v = [];
  const ids = points.map(p => {
    const c = p.map(x => Math.floor(x / (tol * 4)));
    for (let x = -1; x < 2; x++) for (let y = -1; y < 2; y++) for (let z = -1; z < 2; z++)
      for (const i of grid.get((c[0] + x) + ',' + (c[1] + y) + ',' + (c[2] + z)) || [])
        if (Math.abs(v[i][0] - p[0]) < tol && Math.abs(v[i][1] - p[1]) < tol && Math.abs(v[i][2] - p[2]) < tol) return i;
    const k = c.join();
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(v.length);
    v.push(p);
    return v.length - 1;
  });
  const f = faces.map(face => face.map(i => ids[i]).filter((x, i, a) => x !== a[(i + 1) % a.length]))
    .filter(face => face.length > 2);
  return { v, f };
}

export function fromGeometry(geometry) {
  const pos = geometry.attributes.position, idx = geometry.index;
  const pts = [];
  for (let i = 0; i < pos.count; i++) pts.push([pos.getX(i), pos.getY(i), pos.getZ(i)]);
  const n = idx ? idx.count : pos.count, tris = [];
  for (let i = 0; i < n; i += 3) tris.push([0, 1, 2].map(k => idx ? idx.getX(i + k) : i + k));
  return trisToQuads(weld(pts, tris));
}

// Joins pairs of flat triangles back into quads, so loop cuts work.
function trisToQuads(m) {
  const edges = new Map();
  m.f.forEach((f, fi) => f.forEach((a, i) => edges.set(a + '>' + f[(i + 1) % f.length], fi)));
  const len = (a, b) => V(m.v[a]).distanceTo(V(m.v[b]));
  const used = new Set(), out = [];
  const longest = (f, a, b) => f.every((x, i) => len(x, f[(i + 1) % 3]) <= len(a, b) * 1.001);
  m.f.forEach((f, fi) => {
    if (used.has(fi)) return;
    used.add(fi);
    if (f.length === 3) for (let i = 0; i < 3; i++) {
      const a = f[i], b = f[(i + 1) % 3], c = f[(i + 2) % 3];
      const gi = edges.get(b + '>' + a);
      if (gi === undefined || used.has(gi) || m.f[gi].length !== 3) continue;
      const g = m.f[gi];
      if (faceNormal(m, f).dot(faceNormal(m, g)) < 0.999 || !longest(f, a, b) || !longest(g, a, b)) continue;
      used.add(gi);
      out.push([b, c, a, g.find(x => x !== a && x !== b)]);
      return;
    }
    out.push(f);
  });
  m.f = out;
  return m;
}

export function triangulate(m, f) {
  if (f.length === 3) return [f];
  const n = faceNormal(m, f);
  const u = new THREE.Vector3(Math.abs(n.x) < 0.9 ? 1 : 0, Math.abs(n.x) < 0.9 ? 0 : 1, 0).cross(n).normalize();
  const w = n.clone().cross(u);
  const flat = f.map(i => { const p = V(m.v[i]); return new THREE.Vector2(p.dot(u), p.dot(w)); });
  const tris = THREE.ShapeUtils.triangulateShape(flat, []);
  return tris.map(t => {
    const [a, b, c] = t;
    const cross = (flat[b].x - flat[a].x) * (flat[c].y - flat[a].y) - (flat[b].y - flat[a].y) * (flat[c].x - flat[a].x);
    return (cross < 0 ? [a, c, b] : t).map(k => f[k]);
  });
}

// Returns a render geometry plus, for each triangle, the polygon it came from.
export function toGeometry(m) {
  const pos = [], uv = [], faceOfTri = [];
  m.f.forEach((f, fi) => {
    const n = faceNormal(m, f);
    const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
    for (const tri of triangulate(m, f)) {
      faceOfTri.push(fi);
      for (const i of tri) {
        const p = m.v[i];
        pos.push(...p);
        if (ax >= ay && ax >= az) uv.push(p[2] * 0.5 + 0.5, p[1] * 0.5 + 0.5);
        else if (ay >= az) uv.push(p[0] * 0.5 + 0.5, p[2] * 0.5 + 0.5);
        else uv.push(p[0] * 0.5 + 0.5, p[1] * 0.5 + 0.5);
      }
    }
  });
  let g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g = toCreasedNormals(g, Math.PI / 5);
  return { geometry: g, faceOfTri };
}

export const edgeKey = key;
export function edgesOf(m) {
  const out = new Map();
  m.f.forEach((f, fi) => f.forEach((a, i) => {
    const b = f[(i + 1) % f.length], k = key(a, b);
    if (!out.has(k)) out.set(k, { a, b, faces: [] });
    out.get(k).faces.push(fi);
  }));
  return out;
}

export function isClosed(m) {
  const have = new Set();
  for (const f of m.f) for (let i = 0; i < f.length; i++) {
    const k = f[i] + '>' + f[(i + 1) % f.length];
    if (have.has(k)) return false;
    have.add(k);
  }
  for (const k of have) { const [a, b] = k.split('>'); if (!have.has(b + '>' + a)) return false; }
  return true;
}

// ---------- primitives (clean polygons: caps are single faces) ----------
export function primitive(type) {
  const v = [], f = [];
  const ringOf = (n, r, y, turn = 0) => {
    const ids = [];
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI * 2 + turn;
      ids.push(v.length);
      v.push([Math.sin(a) * r, y, Math.cos(a) * r]);
    }
    return ids;
  };
  const band = (lo, hi) => lo.forEach((a, i) => { const j = (i + 1) % lo.length; f.push([a, lo[j], hi[j], hi[i]]); });
  if (type === 'Cube') {
    for (const y of [-0.6, 0.6]) v.push([-0.6, y, -0.6], [0.6, y, -0.6], [0.6, y, 0.6], [-0.6, y, 0.6]);
    f.push([0, 1, 2, 3], [4, 7, 6, 5], [0, 4, 5, 1], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 4, 0]);
  } else if (type === 'Plane') {
    v.push([-0.8, 0, -0.8], [-0.8, 0, 0.8], [0.8, 0, 0.8], [0.8, 0, -0.8]);
    f.push([0, 1, 2, 3]);
  } else if (type === 'Cylinder' || type === 'Prism') {
    const n = type === 'Prism' ? 3 : 24, r = type === 'Prism' ? 0.8 : 0.6;
    const lo = ringOf(n, r, -0.7), hi = ringOf(n, r, 0.7);
    band(lo, hi);
    f.push(lo.slice().reverse(), hi);
  } else if (type === 'Cone') {
    const lo = ringOf(24, 0.7, -0.7), tip = v.push([0, 0.7, 0]) - 1;
    lo.forEach((a, i) => f.push([a, lo[(i + 1) % lo.length], tip]));
    f.push(lo.slice().reverse());
  } else if (type === 'Sphere') {
    const rows = [];
    for (let j = 1; j < 16; j++) { const p = j / 16 * Math.PI; rows.push(ringOf(24, 0.8 * Math.sin(p), -0.8 * Math.cos(p))); }
    const south = v.push([0, -0.8, 0]) - 1, north = v.push([0, 0.8, 0]) - 1;
    for (let j = 0; j + 1 < rows.length; j++) band(rows[j], rows[j + 1]);
    rows[0].forEach((a, i) => f.push([south, rows[0][(i + 1) % 24], a]));
    const top = rows[rows.length - 1];
    top.forEach((a, i) => f.push([a, top[(i + 1) % 24], north]));
  } else if (type === 'Torus') {
    const rows = [];
    for (let j = 0; j < 12; j++) { const p = j / 12 * Math.PI * 2; rows.push(ringOf(32, 0.7 + 0.25 * Math.cos(p), 0.25 * Math.sin(p))); }
    rows.forEach((r, j) => band(r, rows[(j + 1) % 12]));
  }
  return { v, f };
}

// ---------- face tools ----------
// Moves the selected faces out (or in) and builds side walls. Returns the cap faces.
export function extrude(m, sel, dist) {
  const dir = new Map(), edges = new Set();
  for (const fi of sel) {
    const f = m.f[fi], n = faceNormal(m, f);
    f.forEach((a, i) => {
      edges.add(a + '>' + f[(i + 1) % f.length]);
      if (!dir.has(a)) dir.set(a, []);
      const list = dir.get(a);
      if (!list.some(x => x.dot(n) > 0.999)) list.push(n);
    });
  }
  const copy = new Map();
  for (const [i, normals] of dir) {
    const sum = normals.reduce((s, n) => s.add(n), new THREE.Vector3()).normalize();
    const scale = 1 / Math.max(0.4, sum.dot(normals[0]));
    copy.set(i, m.v.length);
    m.v.push(A(V(m.v[i]).addScaledVector(sum, dist * scale)));
  }
  const walls = [];
  for (const e of edges) {
    const [a, b] = e.split('>').map(Number);
    if (!edges.has(b + '>' + a)) walls.push([a, b, copy.get(b), copy.get(a)]);
  }
  for (const fi of sel) m.f[fi] = m.f[fi].map(i => copy.get(i));
  m.f.push(...walls);
  compact(m);
}

// Shrinks the selected region with an even border width. Selection stays on the inner faces.
export function inset(m, sel, width) {
  if (width <= 0) return;
  const inside = new Set();
  for (const fi of sel) m.f[fi].forEach((a, i) => inside.add(a + '>' + m.f[fi][(i + 1) % m.f[fi].length]));
  const rim = [];
  for (const fi of sel) {
    const f = m.f[fi], n = faceNormal(m, f);
    f.forEach((a, i) => {
      const b = f[(i + 1) % f.length];
      if (inside.has(b + '>' + a)) return;
      const d = V(m.v[b]).sub(V(m.v[a])).normalize();
      rim.push({ a, b, inward: n.clone().cross(d).normalize(), len: V(m.v[a]).distanceTo(V(m.v[b])) });
    });
  }
  if (!rim.length) throw new Error('Inset needs a region with a border');
  const w = Math.min(width, Math.min(...rim.map(e => e.len)) * 0.48);
  const at = new Map();
  for (const e of rim) for (const i of [e.a, e.b]) {
    if (!at.has(i)) at.set(i, []);
    at.get(i).push(e.inward);
  }
  const copy = new Map();
  for (const [i, dirs] of at) {
    const sum = dirs.reduce((s, d) => s.add(d), new THREE.Vector3()).divideScalar(dirs.length);
    const q = V(m.v[i]).addScaledVector(sum, w / Math.max(0.15, sum.lengthSq()));
    copy.set(i, m.v.length);
    m.v.push(A(q));
  }
  for (const fi of sel) m.f[fi] = m.f[fi].map(i => copy.get(i) ?? i);
  for (const e of rim) m.f.push([e.a, e.b, copy.get(e.b), copy.get(e.a)]);
}

// Splits each selected face into quads around its centre. Returns the new selection.
export function subdivide(m, sel) {
  const mid = new Map();
  const half = (a, b) => {
    const k = key(a, b);
    if (!mid.has(k)) { mid.set(k, m.v.length); m.v.push(A(V(m.v[a]).lerp(V(m.v[b]), 0.5))); }
    return mid.get(k);
  };
  const out = new Set(), extra = [];
  const base = m.f.length;
  for (const fi of sel) {
    const f = m.f[fi], n = f.length;
    const c = m.v.push(A(f.reduce((s, i) => s.add(V(m.v[i])), new THREE.Vector3()).divideScalar(n))) - 1;
    const quads = f.map((a, i) => [a, half(a, f[(i + 1) % n]), c, half(f[(i + n - 1) % n], a)]);
    m.f[fi] = quads[0];
    out.add(fi);
    for (const q of quads.slice(1)) { out.add(base + extra.length); extra.push(q); }
  }
  m.f.forEach((f, fi) => {
    if (sel.has(fi)) return;
    m.f[fi] = f.flatMap((a, i) => { const k = key(a, f[(i + 1) % f.length]); return mid.has(k) ? [a, mid.get(k)] : [a]; });
  });
  m.f.push(...extra);
  return out;
}

export function deleteFaces(m, sel) {
  m.f = m.f.filter((f, i) => !sel.has(i));
  compact(m);
}

// Collapses the chosen points into their centre.
export function merge(m, verts) {
  if (verts.size < 2) throw new Error('Select at least two points to merge');
  const c = [...verts].reduce((s, i) => s.add(V(m.v[i])), new THREE.Vector3()).divideScalar(verts.size);
  const keep = verts.values().next().value;
  m.v[keep] = A(c);
  m.f = m.f.map(f => f.map(i => verts.has(i) ? keep : i).filter((x, i, a) => x !== a[(i + 1) % a.length]))
    .filter(f => new Set(f).size > 2);
  compact(m);
}

// Follows an edge straight on through four-way junctions.
export function edgeLoop(m, start) {
  const edges = edgesOf(m), at = new Map();
  for (const [k, e] of edges) for (const i of [e.a, e.b]) { if (!at.has(i)) at.set(i, []); at.get(i).push(k); }
  const out = new Set([start]);
  for (let v of [edges.get(start).a, edges.get(start).b]) {
    let k = start;
    for (;;) {
      const around = at.get(v);
      if (around.length !== 4) break;
      const faces = edges.get(k).faces;
      const next = around.find(x => x !== k && !edges.get(x).faces.some(f => faces.includes(f)));
      if (!next || out.has(next)) break;
      out.add(next);
      const e = edges.get(next);
      v = e.a === v ? e.b : e.a;
      k = next;
    }
  }
  return out;
}

// Chamfers only the chosen edges. Faces that don't touch them are left alone.
export function bevel(m, chosen, width, segments = 1) {
  if (width <= 0) return;
  const edges = edgesOf(m), owner = new Map();
  m.f.forEach((f, fi) => f.forEach((a, i) => owner.set(a + '>' + f[(i + 1) % f.length], fi)));
  const around = new Map();
  for (const e of edges.values()) for (const i of [e.a, e.b]) around.set(i, (around.get(i) || 0) + 1);
  const picked = new Map();
  let shortest = Infinity;
  for (const k of chosen) {
    const e = edges.get(k);
    if (!e) continue;
    if (owner.get(e.a + '>' + e.b) === undefined || owner.get(e.b + '>' + e.a) === undefined || e.faces.length !== 2)
      throw new Error('Bevel needs edges shared by two faces');
    for (const i of [e.a, e.b]) picked.set(i, (picked.get(i) || 0) + 1);
    shortest = Math.min(shortest, V(m.v[e.a]).distanceTo(V(m.v[e.b])));
  }
  if (!picked.size) throw new Error('Select edges to bevel');
  for (const e of edges.values()) if (picked.has(e.a) || picked.has(e.b)) {
    if (e.faces.length !== 2) throw new Error('Bevel cannot run next to a hole');
    shortest = Math.min(shortest, V(m.v[e.a]).distanceTo(V(m.v[e.b])));
  }
  const w = Math.min(width, shortest * 0.45);
  const corner = m.f.map(() => new Map()), slid = new Map(), caps = [];
  const original = m.v.map(p => V(p));
  const add = p => m.v.push(A(p)) - 1;
  const sinBetween = (v, a, b) => Math.max(0.35, original[a].clone().sub(original[v]).normalize()
    .cross(original[b].clone().sub(original[v]).normalize()).length());
  // A new point on edge v-u, far enough along it to be w away from edge v-s.
  const slide = (v, u, s) => {
    const k = v + '>' + u;
    if (!slid.has(k)) {
      const d = original[u].clone().sub(original[v]), len = d.length();
      slid.set(k, add(original[v].clone().addScaledVector(d.normalize(), Math.min(w / sinBetween(v, u, s), len * 0.9))));
    }
    return slid.get(k);
  };
  for (const [v, count] of picked) {
    // Walk the faces round this point in order.
    const first = m.f.findIndex(f => f.includes(v)), fan = [];
    let fi = first;
    do {
      const f = m.f[fi], i = f.indexOf(v);
      const prev = f[(i + f.length - 1) % f.length], next = f[(i + 1) % f.length];
      fan.push({ fi, prev, next });
      fi = owner.get(v + '>' + prev);
    } while (fi !== first && fi !== undefined && fan.length <= 256);
    if (fi !== first || fan.length !== around.get(v)) throw new Error('Mesh is not clean around a chosen edge');
    const isPicked = u => chosen.has(key(v, u));
    if (count === 1) {
      const s = fan.find(x => isPicked(x.prev)), t = fan.find(x => isPicked(x.next));
      const ef = s.next, eg = t.prev, three = fan.length === 3;
      const pf = slide(v, ef, s.prev), pg = slide(v, eg, t.next);
      for (const x of fan) {
        if (x === s) corner[x.fi].set(v, [pf]);
        else if (x === t) corner[x.fi].set(v, [pg]);
        else {
          const side = u => u === ef ? pf : u === eg ? pg : null;
          corner[x.fi].set(v, [side(x.prev), three ? null : v, side(x.next)].filter(p => p !== null));
        }
      }
      if (!three) caps.push({ v, pf, pg });
    } else {
      // Chosen edges divide the fan into sectors; each sector gets one new point.
      const start = fan.findIndex(x => isPicked(x.next));
      const order = fan.slice(start).concat(fan.slice(0, start));
      const ring = [];
      let sector = [];
      for (const x of order) {
        sector.push(x);
        if (!isPicked(x.prev)) continue;
        const a = sector[0].next, b = x.prev;
        let p;
        if (sector.length === 1) {
          const da = original[a].clone().sub(original[v]).normalize(), db = original[b].clone().sub(original[v]).normalize();
          const sin = da.clone().cross(db).length();
          p = add(sin < 0.15 ? original[v].clone().addScaledVector(faceNormal(m, m.f[x.fi]).cross(da), w)
            : original[v].clone().addScaledVector(da.add(db), w / sin));
        } else {
          const u = sector[sector.length >> 1].next;
          p = slide(v, u, a);
        }
        sector.forEach(y => corner[y.fi].set(v, [p]));
        ring.push(p);
        sector = [];
      }
      if (ring.length > 2) caps.push({ ring });
    }
  }
  const faces = m.f.map((f, fi) => f.flatMap(a => corner[fi].get(a) || [a]));
  for (const k of chosen) {
    const e = edges.get(k);
    if (!e) continue;
    const F = owner.get(e.a + '>' + e.b), G = owner.get(e.b + '>' + e.a);
    const at = (fi, v) => corner[fi].get(v)[0];
    const a0 = at(F, e.a), a1 = at(G, e.a), b0 = at(F, e.b), b1 = at(G, e.b);
    const count = Math.max(1, Math.min(12, Math.round(segments)));
    const a = [a0], b = [b0];
    for (let j = 1; j < count; j++) {
      const t = j / count, smooth = t * t * (3 - 2 * t);
      a.push(add(V(m.v[a0]).lerp(V(m.v[a1]), smooth)));
      b.push(add(V(m.v[b0]).lerp(V(m.v[b1]), smooth)));
    }
    a.push(a1); b.push(b1);
    for (let j = 0; j < count; j++) faces.push([b[j], a[j], a[j + 1], b[j + 1]]);
  }
  // Close the little gaps at the ends of the new strips.
  const directed = new Set();
  for (const f of faces) f.forEach((a, i) => directed.add(a + '>' + f[(i + 1) % f.length]));
  for (const c of caps) {
    const loop = c.ring ? c.ring : [c.pf, c.v, c.pg];
    const clash = loop.some((a, i) => directed.has(a + '>' + loop[(i + 1) % loop.length]));
    faces.push(clash ? loop.slice().reverse() : loop.slice());
  }
  m.f = faces.map(f => f.filter((x, i, a) => x !== a[(i + 1) % a.length])).filter(f => f.length > 2);
  compact(m);
}

// Cuts a ring of quads, starting from one side of the chosen face.
export function loopCut(m, faceIndex, side, cuts, slide = 0) {
  const start = m.f[faceIndex];
  if (start.length !== 4) throw new Error('Loop cut needs a four-sided face');
  const edgeFaces = new Map();
  m.f.forEach((f, fi) => f.forEach((a, i) => {
    const k = key(a, f[(i + 1) % f.length]);
    if (!edgeFaces.has(k)) edgeFaces.set(k, []);
    edgeFaces.get(k).push(fi);
  }));
  const ring = new Map([[faceIndex, side % 2]]);
  const ringEdges = new Set();
  const edgeAt = (f, i) => key(f[i % 4], f[(i + 1) % 4]);
  for (const s of [side % 2, side % 2 + 2]) {
    let fi = faceIndex, i = s;
    for (;;) {
      const k = edgeAt(m.f[fi], i);
      ringEdges.add(k);
      const next = (edgeFaces.get(k) || []).find(x => x !== fi);
      if (next === undefined || ring.has(next) || m.f[next].length !== 4) break;
      const g = m.f[next];
      const j = [0, 1, 2, 3].find(x => edgeAt(g, x) === k);
      ring.set(next, j % 2);
      fi = next;
      i = (j + 2) % 4;
    }
  }
  const flow = new Map(), pending = [faceIndex], seen = new Set();
  const s0 = side % 2;
  flow.set(key(start[s0], start[(s0 + 1) % 4]), start[s0]);
  while (pending.length) {
    const fi = pending.pop();
    if (seen.has(fi)) continue;
    seen.add(fi);
    const f = m.f[fi], s = ring.get(fi), q = [0, 1, 2, 3].map(i => f[(i + s) % 4]);
    const k0 = key(q[0], q[1]), k1 = key(q[2], q[3]);
    if (flow.has(k0)) { if (!flow.has(k1)) flow.set(k1, flow.get(k0) === q[0] ? q[3] : q[2]); }
    else if (flow.has(k1)) flow.set(k0, flow.get(k1) === q[3] ? q[0] : q[1]);
    else { pending.unshift(fi); seen.delete(fi); continue; }
    for (const k of [k0, k1]) for (const n of edgeFaces.get(k) || []) if (ring.has(n) && !seen.has(n)) pending.push(n);
  }
  const made = new Map();
  const points = (a, b) => {
    const k = key(a, b);
    if (!made.has(k)) {
      const lo = Math.min(a, b), hi = Math.max(a, b), ids = [];
      // 'from' keeps the slide direction the same all the way round the ring.
      const from = flow.get(k) ?? lo, to = from === lo ? hi : lo;
      for (let c = 1; c <= cuts; c++) {
        let t = c / (cuts + 1);
        t += slide * (slide > 0 ? 1 - t : t) * 0.95;
        ids.push(m.v.length);
        m.v.push(A(V(m.v[from]).lerp(V(m.v[to]), t)));
      }
      made.set(k, { from, ids });
    }
    const e = made.get(k);
    return a === e.from ? e.ids : e.ids.slice().reverse();
  };
  const extra = [];
  for (const [fi, s] of ring) {
    const f = m.f[fi], q = [0, 1, 2, 3].map(i => f[(i + s) % 4]);
    ringEdges.add(key(q[0], q[1]));
    ringEdges.add(key(q[2], q[3]));
    const P = [q[0], ...points(q[0], q[1]), q[1]];
    const Q = [q[3], ...points(q[3], q[2]), q[2]];
    const strips = [];
    for (let c = 0; c <= cuts; c++) strips.push([P[c], P[c + 1], Q[c + 1], Q[c]]);
    m.f[fi] = strips[0];
    extra.push(...strips.slice(1));
  }
  // Neighbouring faces get the new points too, so no cracks open.
  m.f.forEach((f, fi) => {
    if (ring.has(fi)) return;
    const out = [];
    f.forEach((a, i) => {
      const b = f[(i + 1) % f.length];
      out.push(a);
      if (ringEdges.has(key(a, b))) out.push(...points(a, b));
    });
    m.f[fi] = out;
  });
  m.f.push(...extra);
}

// Slices the whole mesh with a flat plane across axis 0, 1 or 2.
export function bisect(m, axis, at) {
  const d = i => { const x = m.v[i][axis] - at; return Math.abs(x) < 1e-5 ? 0 : x; };
  const made = new Map(), out = [];
  for (const f of m.f) {
    const loop = [];
    f.forEach((a, i) => {
      const b = f[(i + 1) % f.length];
      loop.push(a);
      if (d(a) * d(b) < 0) {
        const k = key(a, b);
        if (!made.has(k)) {
          const t = d(a) / (d(a) - d(b));
          made.set(k, m.v.length);
          m.v.push(A(V(m.v[a]).lerp(V(m.v[b]), t)));
        }
        loop.push(made.get(k));
      }
    });
    const hi = loop.filter(i => d(i) >= 0), lo = loop.filter(i => d(i) <= 0);
    if (f.some(i => d(i) > 0) && f.some(i => d(i) < 0) && hi.length > 2 && lo.length > 2) out.push(hi, lo);
    else out.push(loop);
  }
  m.f = out;
}

// ---------- Booleans: local cutting ----------
// Only faces whose bounds meet the other surface are cut. Every other face is kept or
// dropped whole, so the cost follows the size of the seam, not the size of the models.
const EPS = 1e-6;
function soup(m, matrix) {
  const flip = matrix.determinant() < 0;
  const pts = m.v.map(p => V(p).applyMatrix4(matrix));
  const faces = [], tris = [];
  for (const f of m.f) {
    const own = [];
    for (let t of triangulate(m, f)) {
      if (flip) t = [t[0], t[2], t[1]];
      const p = t.map(i => pts[i]);
      const n = p[1].clone().sub(p[0]).cross(p[2].clone().sub(p[0]));
      if (n.lengthSq() < 1e-16) continue;
      n.normalize();
      const tri = { p, n, w: n.dot(p[0]), box: new THREE.Box3().setFromPoints(p).expandByScalar(EPS * 10) };
      tris.push(tri);
      own.push(tri);
    }
    const loop = f.map(i => pts[i]);
    if (flip) loop.reverse();
    if (own.length) faces.push({ loop, tris: own, box: new THREE.Box3().setFromPoints(loop).expandByScalar(EPS * 10) });
  }
  return { faces, tris, tree: tree(tris) };
}
function tree(list) {
  const box = new THREE.Box3();
  list.forEach(t => box.union(t.box));
  if (list.length <= 8) return { box, list };
  const s = box.getSize(new THREE.Vector3()), ax = s.x > s.y && s.x > s.z ? 'x' : s.y > s.z ? 'y' : 'z';
  const sorted = list.slice().sort((a, b) => (a.box.min[ax] + a.box.max[ax]) - (b.box.min[ax] + b.box.max[ax]));
  const h = sorted.length >> 1;
  return { box, a: tree(sorted.slice(0, h)), b: tree(sorted.slice(h)) };
}
function visit(node, test, fn) {
  if (!test(node.box)) return;
  if (node.list) node.list.forEach(t => { if (test(t.box)) fn(t); });
  else { visit(node.a, test, fn); visit(node.b, test, fn); }
}
const RAYS = [[0.5773, 0.5812, 0.5735], [-0.3714, 0.8921, 0.2579], [0.1291, -0.4177, 0.8993], [-0.8017, -0.2673, -0.5345], [0.9129, 0.1826, -0.3651]]
  .map(r => new THREE.Vector3(...r).normalize());
function isInside(p, solid) {
  if (!solid.tree.box.containsPoint(p)) return false;
  const hit = new THREE.Vector3();
  let result = false;
  for (const d of RAYS) {
    const ray = new THREE.Ray(p, d);
    let count = 0, shaky = false;
    visit(solid.tree, b => ray.intersectsBox(b), t => {
      const den = t.n.dot(d);
      if (Math.abs(den) < 1e-9) return;
      const s = (t.w - t.n.dot(p)) / den;
      if (s <= 0) return;
      hit.copy(p).addScaledVector(d, s);
      const e = edgeDistance(hit, t);
      if (Math.abs(e) < 1e-6) shaky = true;
      else if (e > 0) count++;
    });
    result = count % 2 === 1;
    if (!shaky) break;
  }
  return result;
}
// Signed distance inside a triangle (positive when the point, on its plane, is within it).
function edgeDistance(p, t) {
  let min = Infinity;
  for (let i = 0; i < 3; i++) {
    const a = t.p[i], out = t.p[(i + 1) % 3].clone().sub(a).cross(t.n).normalize();
    min = Math.min(min, -out.dot(p.clone().sub(a)));
  }
  return min;
}
function splitBy(poly, n, w, out) {
  const d = poly.map(p => n.dot(p) - w);
  if (!d.some(x => x > EPS) || !d.some(x => x < -EPS)) { out.push(poly); return; }
  const f = [], b = [];
  poly.forEach((p, i) => {
    const j = (i + 1) % poly.length;
    if (d[i] >= -EPS) f.push(p);
    if (d[i] <= EPS) b.push(p);
    if ((d[i] > EPS && d[j] < -EPS) || (d[i] < -EPS && d[j] > EPS)) {
      const x = p.clone().lerp(poly[j], d[i] / (d[i] - d[j]));
      f.push(x);
      b.push(x);
    }
  });
  if (f.length > 2) out.push(f);
  if (b.length > 2) out.push(b);
}
// The stretch of the shared line covered by a convex polygon where it meets a plane.
function span(poly, n, w, dir) {
  let lo = Infinity, hi = -Infinity;
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length], a = n.dot(p) - w, b = n.dot(q) - w;
    const take = x => { const s = dir.dot(x); lo = Math.min(lo, s); hi = Math.max(hi, s); };
    if (Math.abs(a) <= EPS) take(p);
    if ((a > EPS && b < -EPS) || (a < -EPS && b > EPS)) take(p.clone().lerp(q, a / (a - b)));
  });
  return [lo, hi];
}
const coplanar = (a, b) => Math.abs(a.n.dot(b.n)) > 0.99999 && b.p.every(p => Math.abs(a.n.dot(p) - a.w) < EPS * 20);
function cut(face, near) {
  const result = [];
  for (const own of face.tris) {
    let parts = [own.p];
    for (const t of near) {
      if (!own.box.intersectsBox(t.box)) continue;
      const next = [];
      if (coplanar(own, t)) {
        let cur = parts;
        for (let i = 0; i < 3; i++) {
          const n = t.p[(i + 1) % 3].clone().sub(t.p[i]).cross(t.n).normalize(), w = n.dot(t.p[i]), step = [];
          for (const p of cur) {
            if (new THREE.Box3().setFromPoints(p).expandByScalar(EPS).intersectsBox(t.box)) splitBy(p, n, w, step);
            else step.push(p);
          }
          cur = step;
        }
        next.push(...cur);
      } else {
        const dir = own.n.clone().cross(t.n);
        if (dir.lengthSq() < 1e-12) continue;
        dir.normalize();
        const B = span(t.p, own.n, own.w, dir);
        for (const p of parts) {
          const A1 = span(p, t.n, t.w, dir);
          if (Math.min(A1[1], B[1]) - Math.max(A1[0], B[0]) > EPS) splitBy(p, t.n, t.w, next);
          else next.push(p);
        }
      }
      parts = next;
      if (parts.length > 600) throw new Error('Boolean seam is too complex here');
    }
    result.push(...parts);
  }
  return result;
}
// Adds points that lie on a neighbour's open edge, so seams close.
function fixSeams(m) {
  const have = new Set();
  m.f.forEach(f => f.forEach((a, i) => have.add(a + '>' + f[(i + 1) % f.length])));
  const open = new Set();
  for (const k of have) { const [a, b] = k.split('>'); if (!have.has(b + '>' + a)) { open.add(+a); open.add(+b); } }
  const list = [...open].sort((a, b) => m.v[a][0] - m.v[b][0]);
  const from = x => { let lo = 0, hi = list.length; while (lo < hi) { const md = (lo + hi) >> 1; if (m.v[list[md]][0] < x) lo = md + 1; else hi = md; } return lo; };
  m.f = m.f.map(f => f.flatMap((a, i) => {
    const b = f[(i + 1) % f.length];
    if (have.has(b + '>' + a)) return [a];
    const pa = V(m.v[a]), ab = V(m.v[b]).sub(pa), len = ab.lengthSq(), on = [];
    const max = Math.max(m.v[a][0], m.v[b][0]) + 1e-4;
    for (let n = from(Math.min(m.v[a][0], m.v[b][0]) - 1e-4); n < list.length && m.v[list[n]][0] <= max; n++) {
      const c = list[n];
      if (f.includes(c)) continue;
      const ac = V(m.v[c]).sub(pa), t = ac.dot(ab) / len;
      if (t > 0 && t < 1 && ac.addScaledVector(ab, -t).lengthSq() < 2e-9) on.push([t, c]);
    }
    return [a, ...on.sort((x, y) => x[0] - y[0]).map(x => x[1])];
  }));
  return m;
}
// Glues fragments of one face back into as few polygons as possible (never with holes).
function dissolve(m) {
  const polys = m.f.slice();
  const tryJoin = (p, q) => {
    const P = new Set(p.map((a, i) => a + '>' + p[(i + 1) % p.length]));
    const Q = new Set(q.map((a, i) => a + '>' + q[(i + 1) % q.length]));
    const next = new Map();
    let shared = 0, total = 0;
    for (const [mine, other] of [[P, Q], [Q, P]]) for (const e of mine) {
      const [a, b] = e.split('>').map(Number);
      if (other.has(b + '>' + a)) { shared++; continue; }
      if (next.has(a)) return null;
      next.set(a, b);
      total++;
    }
    if (!shared) return null;
    const start = next.keys().next().value, loop = [];
    let v = start;
    do { loop.push(v); v = next.get(v); } while (v !== undefined && v !== start && loop.length <= total);
    return v === start && loop.length === total ? loop : null;
  };
  for (let i = 0; i < polys.length; i++) {
    for (let again = true; again && polys[i];) {
      again = false;
      for (let j = i + 1; j < polys.length; j++) {
        if (!polys[j]) continue;
        const u = tryJoin(polys[i], polys[j]);
        if (u) { polys[i] = u; polys[j] = null; again = true; }
      }
    }
  }
  m.f = polys.filter(Boolean);
  return m;
}
// Drops points left in the middle of a straight edge, where only two faces use them.
function tidy(m) {
  const near = m.v.map(() => new Set()), uses = new Array(m.v.length).fill(0);
  m.f.forEach(f => f.forEach((a, i) => { const b = f[(i + 1) % f.length]; near[a].add(b); near[b].add(a); uses[a]++; }));
  const drop = new Set();
  near.forEach((s, i) => {
    if (s.size !== 2 || uses[i] !== 2) return;
    const [a, b] = [...s];
    if (drop.has(a) || drop.has(b)) return;
    const u = V(m.v[a]).sub(V(m.v[i])).normalize(), w = V(m.v[b]).sub(V(m.v[i])).normalize();
    if (u.dot(w) < -0.999999) drop.add(i);
  });
  if (drop.size) m.f = m.f.map(f => f.filter(i => !drop.has(i))).filter(f => f.length > 2);
  return compact(m);
}
const indexed = (loops, tol) => {
  const pts = [], faces = loops.map(l => l.map(p => { pts.push(A(p)); return pts.length - 1; }));
  return weld(pts, faces, tol);
};
// op: 'union', 'subtract' or 'intersect'. mb is placed into ma's space by matrix.
export function boolean(ma, mb, matrix, op) {
  if (!isClosed(ma) || !isClosed(mb)) throw new Error('Boolean needs two closed solids (no holes, not a plane)');
  if (ma.f.length > 12000 || mb.f.length > 12000) throw new Error('Too many faces for a boolean (limit 12000 each)');
  const a = soup(ma, new THREE.Matrix4()), b = soup(mb, matrix);
  const loops = [];
  let touched = 0;
  const run = (src, other, first) => {
    const keep = state => first
      ? (op === 'union' ? state === 'out' || state === 'same' : op === 'subtract' ? state === 'out' || state === 'opp' : state === 'in' || state === 'same')
      : (op === 'union' ? state === 'out' : state === 'in');
    const emit = loop => loops.push(!first && op === 'subtract' ? loop.slice().reverse() : loop);
    for (const face of src.faces) {
      const near = [];
      visit(other.tree, box => box.intersectsBox(face.box), t => near.push(t));
      const classify = poly => {
        const c = poly.reduce((s, p) => s.add(p), new THREE.Vector3()).divideScalar(poly.length);
        const n = face.tris[0].n;
        for (const t of near) if (Math.abs(t.n.dot(n)) > 0.99999 && Math.abs(t.n.dot(c) - t.w) < EPS * 20 && edgeDistance(c, t) > -EPS)
          return t.n.dot(n) > 0 ? 'same' : 'opp';
        return isInside(c, other) ? 'in' : 'out';
      };
      if (!near.length) { if (keep(classify(face.tris[0].p))) emit(face.loop); continue; }
      const parts = cut(face, near), kept = parts.filter(p => keep(classify(p)));
      if (!kept.length) continue;
      if (kept.length === parts.length && parts.length === face.tris.length) { emit(face.loop); continue; }
      touched++;
      const local = dissolve(fixSeams(indexed(kept, 2e-6)));
      for (const f of local.f) emit(f.map(i => V(local.v[i])));
    }
  };
  run(a, b, true);
  run(b, a, false);
  if (!loops.length) throw new Error('Boolean result is empty');
  const out = tidy(fixSeams(indexed(loops)));
  out.cutFaces = touched;
  return out;
}
