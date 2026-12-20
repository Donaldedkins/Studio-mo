// Blender-style bevel for Anora's polygon meshes ({ v: [[x,y,z]], f: [[i,j,k,...]] }, faces counter-clockwise).
// Pure maths, no three.js, so it runs in the unit tests. Replaces the simple chamfer that lived in mesh.js.
//
//  amount / width type   how far the bevel reaches (offset, width, depth or percent)
//  segments              1 = flat chamfer, 3+ = smooth curve
//  shape (profile)       0.5 round, 0.25 flat, below 0.25 concave, above 0.5 convex (1 = nearly square)
//  profile type          superellipse (the shape slider) or a custom profile (stair-step, moulding, or your own points)
//  clamp overlap         stops a bevel growing past its neighbouring edges
//
// Segments of several chosen edges that meet at a corner share their profile points, so the result stays closed.

export const WIDTH_TYPES = ['offset', 'width', 'depth', 'percent'];
export const MAX_SEGMENTS = 16;

/** Custom profiles are lists of [c, s] points from [1,0] (start on one face) to [0,1] (start on the other).
 *  [c, s] = how far along the two "return" directions the point sits, so a circle quarter is [cos t, sin t] and [1,1] is the original corner. */
export const CUSTOM_PROFILES = {
  stairs: [[1, 0], [1, 0.5], [0.5, 0.5], [0.5, 1], [0, 1]],
  moulding: [[1, 0], [0.9, 0.2], [0.75, 0.2], [0.65, 0.45], [0.5, 0.5], [0.45, 0.65], [0.2, 0.75], [0.2, 0.9], [0, 1]]
};

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = a => Math.hypot(a[0], a[1], a[2]);
const unit = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const edgeKey = (a, b) => a < b ? a + '_' + b : b + '_' + a;

function faceNormal(m, f) {
  const n = [0, 0, 0];
  for (let i = 0; i < f.length; i++) {
    const a = m.v[f[i]], b = m.v[f[(i + 1) % f.length]];
    n[0] += (a[1] - b[1]) * (a[2] + b[2]);
    n[1] += (a[2] - b[2]) * (a[0] + b[0]);
    n[2] += (a[0] - b[0]) * (a[1] + b[1]);
  }
  return unit(n);
}

/** Exponent of the superellipse for the Shape slider. 0.5 -> 2 (circle), 0.25 -> 1 (straight), 1 -> 12 (almost square), 0 -> 0.25 (deeply concave). */
export function profileExponent(shape) {
  const s = Math.min(1, Math.max(0, shape));
  if (s >= 0.5) return 2 + (s - 0.5) / 0.5 * 10;
  if (s >= 0.25) return 1 + (s - 0.25) / 0.25;
  return Math.max(0.25, 1 - (0.25 - s) / 0.25 * 0.75);
}

/** The [c, s] points a profile uses for a given number of segments (c and s both run 1 -> 0 and 0 -> 1). Returns { pts, count }. */
export function profileSamples(opts) {
  const poly = opts.profileType === 'custom' ? opts.custom : CUSTOM_PROFILES[opts.profileType];
  const want = Math.max(1, Math.min(MAX_SEGMENTS, Math.round(opts.segments || 1)));
  if (poly && poly.length > 1) {
    // Keep every corner of a custom profile; extra segments subdivide its pieces evenly.
    const sub = Math.max(1, Math.ceil(want / (poly.length - 1)));
    const pts = [];
    for (let i = 0; i < poly.length - 1; i++) for (let j = 0; j < sub; j++) {
      const t = j / sub;
      pts.push([poly[i][0] + (poly[i + 1][0] - poly[i][0]) * t, poly[i][1] + (poly[i + 1][1] - poly[i][1]) * t]);
    }
    pts.push(poly[poly.length - 1].slice());
    return { pts, count: pts.length - 1 };
  }
  const n = profileExponent(opts.shape ?? 0.5), pts = [];
  for (let j = 0; j <= want; j++) {
    const phi = j / want * Math.PI / 2;
    pts.push([Math.pow(Math.max(0, Math.cos(phi)), 2 / n), Math.pow(Math.max(0, Math.sin(phi)), 2 / n)]);
  }
  return { pts, count: want };
}

/** Converts the amount to how far each new edge sits from the old one, measured along the neighbouring faces. */
export function offsetFor(amount, widthType, halfAngle, shortestEdge) {
  const gh = Math.min(Math.PI / 2, Math.max(0.1, halfAngle));
  switch (widthType) {
    case 'width': return amount / (2 * Math.sin(gh));
    case 'depth': return amount / Math.max(0.2, Math.cos(gh));
    case 'percent': return amount * shortestEdge;
    default: return amount;
  }
}

/**
 * Bevels the chosen edges of m in place. chosen is a Set of edge keys (see edgeKey).
 * opts: { amount, widthType, segments, shape, profileType, custom, clamp }
 */
export function bevelMesh(m, chosen, opts = {}) {
  const o = { amount: 0.08, widthType: 'offset', segments: 1, shape: 0.5, profileType: 'super', clamp: true, ...opts };
  if (!(o.amount > 0)) return;
  const edges = new Map(), owner = new Map();
  m.f.forEach((f, fi) => f.forEach((a, i) => {
    const b = f[(i + 1) % f.length], k = edgeKey(a, b);
    if (!edges.has(k)) edges.set(k, { a, b, faces: [] });
    edges.get(k).faces.push(fi);
    owner.set(a + '>' + b, fi);
  }));
  const around = new Map();
  for (const e of edges.values()) for (const i of [e.a, e.b]) around.set(i, (around.get(i) || 0) + 1);
  const picked = new Map(), original = m.v.map(p => p.slice());
  const dist = (a, b) => len(sub(original[a], original[b]));
  let shortest = Infinity, halfSum = 0, halfCount = 0;
  for (const k of chosen) {
    const e = edges.get(k);
    if (!e) continue;
    if (e.faces.length !== 2 || owner.get(e.a + '>' + e.b) === undefined || owner.get(e.b + '>' + e.a) === undefined)
      throw new Error('Bevel needs edges shared by two faces');
    for (const i of [e.a, e.b]) picked.set(i, (picked.get(i) || 0) + 1);
    shortest = Math.min(shortest, dist(e.a, e.b));
    const nF = faceNormal(m, m.f[owner.get(e.a + '>' + e.b)]), nG = faceNormal(m, m.f[owner.get(e.b + '>' + e.a)]);
    halfSum += (Math.PI - Math.acos(Math.max(-1, Math.min(1, dot(nF, nG))))) / 2;
    halfCount++;
  }
  if (!picked.size) throw new Error('Select edges to bevel');
  for (const e of edges.values()) if (picked.has(e.a) || picked.has(e.b)) {
    if (e.faces.length !== 2) throw new Error('Bevel cannot run next to a hole');
    shortest = Math.min(shortest, dist(e.a, e.b));
  }
  let w = offsetFor(o.amount, o.widthType, halfSum / Math.max(1, halfCount), shortest);
  w = Math.min(w, shortest * (o.clamp ? 0.45 : 0.95));
  const { pts: samples, count } = profileSamples(o);

  const corner = m.f.map(() => new Map()), slid = new Map(), caps = [];
  const addPoint = p => m.v.push(p) - 1;
  const sinBetween = (v, a, b) => Math.max(0.35, len(cross(unit(sub(original[a], original[v])), unit(sub(original[b], original[v])))));
  // A new point on edge v-u, far enough along it to be w away from edge v-s.
  const slide = (v, u, s) => {
    const k = v + '>' + u;
    if (!slid.has(k)) {
      const d = sub(original[u], original[v]), l = len(d);
      slid.set(k, addPoint(add(original[v], mul(unit(d), Math.min(w / sinBetween(v, u, s), l * (o.clamp ? 0.9 : 0.98))))));
    }
    return slid.get(k);
  };

  for (const [v, cnt] of picked) {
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
    const isPicked = u => chosen.has(edgeKey(v, u));
    if (cnt === 1) {
      const s = fan.find(x => isPicked(x.prev)), t = fan.find(x => isPicked(x.next));
      const ef = s.next, eg = t.prev, three = fan.length === 3;
      const pf = slide(v, ef, s.prev), pg = slide(v, eg, t.next);
      for (const x of fan) {
        if (x === s) corner[x.fi].set(v, [pf]);
        else if (x === t) corner[x.fi].set(v, [pg]);
        else {
          const side = u => u === ef ? pf : u === eg ? pg : null;
          corner[x.fi].set(v, [side(x.prev), three ? 'chain' : v, side(x.next)].filter(p => p !== null));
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
          const da = unit(sub(original[a], original[v])), db = unit(sub(original[b], original[v]));
          const sin = len(cross(da, db));
          p = addPoint(sin < 0.15 ? add(original[v], mul(cross(faceNormal(m, m.f[x.fi]), da), w))
            : add(original[v], mul(add(da, db), w / sin)));
        } else {
          p = slide(v, sector[sector.length >> 1].next, a);
        }
        sector.forEach(y => corner[y.fi].set(v, [p]));
        ring.push(p);
        sector = [];
      }
      if (ring.length > 2) caps.push({ v, ring });
    }
  }

  // Profile points between the two corner points of an edge end; shared by the strip, the corner caps and neighbouring faces.
  const chains = new Map();
  const chainFor = (v, A, B) => {
    const key = v + ':' + Math.min(A, B) + '_' + Math.max(A, B);
    if (!chains.has(key)) {
      const lo = Math.min(A, B), hi = Math.max(A, B), O = original[v], PA = m.v[lo], PB = m.v[hi];
      const C = sub(add(PA, PB), O), ca = sub(O, PB), cb = sub(O, PA);
      const list = [lo];
      for (let j = 1; j < count; j++) list.push(addPoint(add(add(C, mul(ca, samples[j][0])), mul(cb, samples[j][1]))));
      list.push(hi);
      chains.set(key, list);
    }
    const list = chains.get(key);
    return list[0] === A ? list : list.slice().reverse();
  };
  const between = (v, from, to) => chainFor(v, from, to).slice(1, -1);

  const faces = m.f.map((f, fi) => f.flatMap(a => {
    const c = corner[fi].get(a);
    if (!c) return [a];
    if (!c.includes('chain')) return c;
    const i = c.indexOf('chain');
    return [...c.slice(0, i), ...between(a, c[i - 1], c[i + 1] ?? c[0]), ...c.slice(i + 1)].filter(x => x !== 'chain');
  }));
  const at = (fi, v) => corner[fi].get(v)[0];
  for (const k of chosen) {
    const e = edges.get(k);
    if (!e) continue;
    const F = owner.get(e.a + '>' + e.b), G = owner.get(e.b + '>' + e.a);
    const ca = chainFor(e.a, at(F, e.a), at(G, e.a)), cb = chainFor(e.b, at(F, e.b), at(G, e.b));
    for (let j = 0; j < count; j++) faces.push([cb[j], ca[j], ca[j + 1], cb[j + 1]]);
  }
  // Close the corners where the new strips end.
  const directed = new Set();
  for (const f of faces) f.forEach((a, i) => directed.add(a + '>' + f[(i + 1) % f.length]));
  for (const c of caps) {
    let loop;
    if (c.ring) {
      loop = [];
      c.ring.forEach((p, i) => {
        const next = c.ring[(i + 1) % c.ring.length];
        loop.push(p, ...between(c.v, p, next));
      });
    } else loop = [c.pf, ...between(c.v, c.pf, c.pg), c.pg, c.v];
    const clash = loop.some((a, i) => directed.has(a + '>' + loop[(i + 1) % loop.length]));
    faces.push(clash ? loop.slice().reverse() : loop.slice());
  }
  m.f = faces.map(f => f.filter((x, i, a) => x !== a[(i + 1) % a.length])).filter(f => f.length > 2);
  // Drop the points nobody uses any more.
  const map = new Map(), nv = [];
  m.f = m.f.map(f => f.map(i => { if (!map.has(i)) { map.set(i, nv.length); nv.push(m.v[i]); } return map.get(i); }));
  m.v = nv;
}

/** Slider table for the editor's live tool bar: [name, min, max, default, step, optional labels]. */
export const BEVEL_SLIDERS = [
  ['amount', 0, 1, 0.08, 0.005],
  ['width type', 0, 3, 0, 1, ['Offset', 'Width', 'Depth', 'Percent (amount x 100)']],
  ['segments', 1, MAX_SEGMENTS, 1, 1],
  ['shape', 0, 1, 0.5, 0.01],
  ['profile', 0, 2, 0, 1, ['Superellipse (shape)', 'Stair-step', 'Moulding']],
  ['clamp overlap', 0, 1, 1, 1, ['Off', 'On']]
];

/** Turns the slider values into bevelMesh options and runs it. */
export function applyBevelValues(m, chosen, v) {
  bevelMesh(m, chosen, {
    amount: v.amount, widthType: WIDTH_TYPES[v['width type']] || 'offset', segments: v.segments, shape: v.shape,
    profileType: ['super', 'stairs', 'moulding'][v.profile] || 'super', clamp: !!v['clamp overlap']
  });
}
