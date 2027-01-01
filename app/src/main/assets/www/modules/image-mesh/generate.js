// Image-to-mesh: turns decoded pixels (+ optional depth / normal map) into mesh data.
// Two modes share one adaptive triangulator:
//  'mesh'       orthographic relief: z = depth * thickness. Fewest polygons for a given tolerance (game-asset style).
//  'projection' every vertex lies on the camera ray through its pixel, at a distance given by depth. From the projector
//               position the textured mesh reproduces the picture exactly: UV = pixel position (exact), and the error is
//               measured in 1/distance, which is what makes a flat 3D triangle correct under perspective.
// Local frame = the image plane's own frame (x right, y up, z toward the viewer, plane centred at the origin).
import { alphaOf, hasTransparency, depthFromImage, normalsFromDepth, decodeNormals, depthFromNormals, resizeRGBA, resizeField, clamp01, blur } from './maps.js';
import { luminance, guidedFilter, addDetail, detailedMap } from './detail.js';
import { contours, simplifyLoop, triangulate } from './triangulate.js';

export const DEFAULTS = {
  mode: 'mesh',          // 'mesh' | 'projection'
  mirror: true,          // closed solid with the same detail on the back; off = open (hollow) shell
  minTris: 100, maxTris: 20000,
  tol: 0.8,              // worst allowed error in working pixels
  thickness: 0.35,       // depth range as a fraction of the image height
  relief: -1,            // -1 = automatic (see depthFromImage)
  invertDepth: false,    // supplied depth maps: white = near unless inverted
  flipNormalY: false,    // DirectX-style normal maps
  fov: 40,               // projection: vertical field of view of the projector, degrees
  alphaCut: 0.5,
  height: 1.8,           // plane height in scene units (Anora image planes are 1.8 high)
  cutout: true,          // mesh mode: separate a clearly nearer object from its background
  detail: 0,             // 0..2: fine relief taken from the picture (mesh mode)
  refine: true,          // snap AI depth to the edges in the picture
  mapRes: 1024,          // long side of the normal and depth textures
  res: 0                 // working resolution (long side); 0 = automatic per mode
};

export const WORKING_RES = { mesh: 320, projection: 512 };

/** Maps vertex position (plane frame) to image UV. Used for the first build and again after every edit. */
export function uvOf(x, y, z, p) {
  const W = p.width, H = p.height;
  if (p.mode === 'projection') {
    const zf = z < p.zBase - 1e-7 ? 2 * p.zBase - z : z; // mirrored back side maps like its front twin
    const t = p.D - zf, s = p.D / t;
    return [x * s / W + 0.5, y * s / H + 0.5];
  }
  return [x / W + 0.5, y / H + 0.5];
}
/** Projector distance for a vertical field of view. */
export const projectorDistance = (height, fovDeg) => (height / 2) / Math.tan(fovDeg * Math.PI / 360);

/** Otsu split of a depth map. Returns the threshold only when object and background are clearly separate. */
export function foreground(depth) {
  const hist = new Array(64).fill(0);
  for (const v of depth) hist[Math.min(63, Math.floor(clamp01(v) * 64))]++;
  const n = depth.length;
  let sum = 0, sq = 0;
  hist.forEach((c, i) => { sum += i * c; sq += i * i * c; });
  const variance = sq / n - (sum / n) ** 2;
  let below = 0, belowSum = 0, best = 0, cut = 0, share = 0;
  for (let i = 0; i < 63; i++) {
    below += hist[i]; belowSum += i * hist[i];
    if (!below || below === n) continue;
    const p = below / n, between = p * (1 - p) * (belowSum / below - (sum - belowSum) / (n - below)) ** 2;
    if (between > best) { best = between; cut = (i + 1) / 64; share = 1 - p; }
  }
  return variance > 0 && best / variance > 0.72 && share > 0.04 && share < 0.65 ? cut : 0;
}

/**
 * input: { rgba, w, h (source pixels), depth?: {data: Float32 (0..1) , w, h}, normal?: {rgba, w, h}, options }
 * hooks: onProgress(frac, label), shouldStop(), yieldNow()
 * returns { positions: Float32Array, indices: Uint32Array, uvs: Float32Array, params, maps: {depth, normal, w, h}, stats }
 */
export async function generate(input, hooks = {}) {
  const o = { ...DEFAULTS, ...input.options };
  const { onProgress = () => {}, shouldStop = () => false, yieldNow = () => new Promise(r => setTimeout(r)) } = hooks;
  const long = Math.max(input.w, input.h), res = o.res || WORKING_RES[o.mode] || 320, scale = Math.min(1, res / long);
  const w = Math.max(8, Math.round(input.w * scale)), h = Math.max(8, Math.round(input.h * scale));
  const rgba = resizeRGBA(input.rgba, input.w, input.h, w, h);
  onProgress(0.03, 'Reading image');
  await yieldNow();
  // alpha mask: transparent parts are excluded from the mesh
  const alpha = alphaOf(rgba, w, h), mask = new Uint8Array(w * h);
  let any = 0;
  for (let i = 0; i < mask.length; i++) { mask[i] = alpha[i] >= o.alphaCut ? 1 : 0; any += mask[i]; }
  if (!any) throw new Error('The image is fully transparent, so there is nothing to build a mesh from');
  // depth: supplied map > normal map > estimated from the picture
  onProgress(0.08, 'Preparing depth');
  let depth, source;
  if (input.depth) {
    depth = resizeField(input.depth.data, input.depth.w, input.depth.h, w, h);
    if (o.invertDepth) depth = Float32Array.from(depth, v => 1 - v);
    source = input.depthSource || 'depth map';
  } else if (input.normal) {
    const nr = resizeRGBA(input.normal.rgba, input.normal.w, input.normal.h, w, h);
    depth = depthFromNormals(decodeNormals(nr, w, h, o.flipNormalY), w, h, o.thickness);
    source = 'normal map';
  } else {
    depth = depthFromImage(rgba, w, h, o.relief >= 0 ? { relief: o.relief } : {});
    source = 'estimated from the picture';
  }
  const lum = input.depth && o.refine || o.detail > 0 ? luminance(rgba, w, h) : null;
  if (input.inverseDepth && o.refine) depth = guidedFilter(lum, depth, w, h, Math.max(2, Math.round(Math.max(w, h) / 100)));
  // a model from a picture: keep the object, drop the background, then use the full depth range on what is left
  if (o.mode === 'mesh' && o.cutout && input.depth && !hasTransparency(alpha)) {
    const fg = foreground(depth);
    if (fg) {
      let lo = 1, hi = 0;
      for (let i = 0; i < mask.length; i++) { mask[i] = alpha[i] = depth[i] > fg ? 1 : 0; if (mask[i]) { lo = Math.min(lo, depth[i]); hi = Math.max(hi, depth[i]); } }
      depth = Float32Array.from(depth, v => clamp01((v - lo) / (hi - lo || 1)));
      source += ', background removed';
    }
  }
  // fine detail goes in after the background cut, so it cannot change the silhouette
  if (o.mode === 'mesh' && o.detail > 0) depth = addDetail(depth, lum, w, h, o.detail);
  await yieldNow();
  // the value the triangulator must approximate, in working pixels
  const D = projectorDistance(o.height, o.fov), amount = o.thickness * o.height; // scene units
  const zOfDepth = d => (d - 0.5) * amount;                 // mesh: relative to the plane; projection: offset toward the viewer
  const unitsPerPx = o.height / h;
  const field = new Float32Array(w * h);
  if (o.mode === 'projection') {
    // inverse view distance, scaled so one unit is about one pixel of screen-space error
    // AI depth is already inverse distance: mapping it linearly keeps flat walls and floors flat
    const near = 1 / (D - amount / 2), far = 1 / (D + amount / 2);
    for (let i = 0; i < field.length; i++) field[i] = (input.inverseDepth ? far + (near - far) * depth[i] : 1 / (D - zOfDepth(depth[i]))) * D * h;
  } else {
    for (let i = 0; i < field.length; i++) field[i] = zOfDepth(depth[i]) / unitsPerPx;
  }
  // silhouette
  onProgress(0.14, 'Tracing outline');
  const loopTol = o.mode === 'projection' ? 0.35 : Math.max(0.8, o.tol * 0.8);
  const loops = contours(alpha, w, h, o.alphaCut).map(l => simplifyLoop(l, loopTol)).filter(l => l.length >= 3);
  await yieldNow();
  const tri = await triangulate({
    w, h, field, mask, loops, tol: o.tol, minTris: o.minTris, maxTris: o.maxTris, yieldNow, shouldStop,
    onProgress: f => onProgress(0.18 + 0.62 * f, 'Building mesh')
  });
  if (shouldStop()) throw new Error('Cancelled');
  if (!tri.tris.length) throw new Error('Could not build a mesh from this image');
  onProgress(0.82, 'Placing vertices');
  const W = o.height * input.w / input.h;
  const params = { mode: o.mode, width: W, height: o.height, D, thickness: o.thickness, zBase: 0, mirror: o.mirror, fov: o.fov };
  // vertex positions in the plane frame (y up); winding flips because image y runs down
  const n = tri.points.length, front = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  let zMin = Infinity;
  for (let i = 0; i < n; i++) {
    const [px, py, f] = tri.points[i];
    const u = px / (w - 1), v = 1 - py / (h - 1); // exact UV of this pixel
    const sx = (u - 0.5) * W, sy = (v - 0.5) * o.height;
    let x, y, z;
    if (o.mode === 'projection') {
      const dist = (D * h) / f;        // field = D*h/distance, so this is the view distance
      const s = dist / D;
      x = sx * s; y = sy * s; z = D - dist;
    } else { x = sx; y = sy; z = f * unitsPerPx; }
    front[i * 3] = x; front[i * 3 + 1] = y; front[i * 3 + 2] = z; uv[i * 2] = u; uv[i * 2 + 1] = v;
    if (z < zMin) zMin = z;
  }
  params.zBase = zMin;
  const frontTris = tri.tris.map(([a, b, c]) => [a, c, b]);
  let positions = front, uvs = uv, indices = frontTris.flat();
  let verts = n;
  if (o.mirror) {
    // back side = reflection of the front in the plane z = zBase; vertices on that plane are shared, so the seam is welded
    const eps = 1e-6 * o.height, backOf = new Int32Array(n);
    const extra = [], extraUV = [];
    for (let i = 0; i < n; i++) {
      const z = front[i * 3 + 2];
      if (Math.abs(z - params.zBase) < eps) backOf[i] = i;
      else { backOf[i] = n + extra.length / 3; extra.push(front[i * 3], front[i * 3 + 1], 2 * params.zBase - z); extraUV.push(uv[i * 2], uv[i * 2 + 1]); }
    }
    const idx = indices.slice();
    for (const [a, b, c] of frontTris) idx.push(backOf[a], backOf[c], backOf[b]);
    // walls along open edges whose endpoints sit above the mirror plane
    const edgeCount = new Map();
    for (const [a, b, c] of frontTris) for (const [p, q] of [[a, b], [b, c], [c, a]]) edgeCount.set(p + '>' + q, true);
    for (const [a, b, c] of frontTris) for (const [p, q] of [[a, b], [b, c], [c, a]]) {
      if (edgeCount.has(q + '>' + p)) continue; // interior edge
      const pb = backOf[p], qb = backOf[q];
      if (pb !== p || qb !== q) { if (pb !== p) idx.push(p, pb, q); if (qb !== q) idx.push(pb !== p ? pb : p, qb, q); }
    }
    positions = new Float32Array(n * 3 + extra.length); positions.set(front); positions.set(extra, n * 3);
    uvs = new Float32Array(n * 2 + extraUV.length); uvs.set(uv); uvs.set(extraUV, n * 2);
    indices = idx; verts = n + extra.length / 3;
  }
  // maps for optional textures (always produced; the UI decides whether to attach them)
  onProgress(0.9, 'Making maps');
  const mapScale = Math.min(1, Math.max(o.mapRes, Math.max(w, h)) / long);
  const mw = Math.max(w, Math.round(input.w * mapScale)), mh = Math.max(h, Math.round(input.h * mapScale));
  const outDepth = detailedMap(depth, w, h, resizeRGBA(input.rgba, input.w, input.h, mw, mh), mw, mh, o.mode === 'mesh' ? o.detail : 0);
  const normals = normalsFromDepth(blur(outDepth, mw, mh, 1, 1), mw, mh, o.thickness);
  const normalRGBA = new Uint8ClampedArray(mw * mh * 4), depthRGBA = new Uint8ClampedArray(mw * mh * 4);
  for (let i = 0; i < mw * mh; i++) {
    const g = clamp01(outDepth[i]) * 255;
    for (let k = 0; k < 3; k++) { normalRGBA[i * 4 + k] = (normals[i * 3 + k] * 0.5 + 0.5) * 255; depthRGBA[i * 4 + k] = g; }
    normalRGBA[i * 4 + 3] = depthRGBA[i * 4 + 3] = 255;
  }
  onProgress(1, 'Done');
  return {
    positions, uvs, indices: Uint32Array.from(indices), params,
    maps: { w: mw, h: mh, depthRGBA, normalRGBA },
    stats: { vertices: verts, triangles: indices.length / 3, frontTriangles: frontTris.length, depthSource: source, transparent: hasTransparency(alpha), workingSize: [w, h] }
  };
}
