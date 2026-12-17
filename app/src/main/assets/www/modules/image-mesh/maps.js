// Image-to-mesh: pure helpers that turn pixels into masks, depth maps and normal maps. No DOM, so they can be tested.
// Conventions: images are row-major with row 0 at the TOP. Depth is 0..1 where 1 is NEAR (toward the viewer).
// Normal maps are tangent space, OpenGL style (green = up) unless a caller says otherwise.

export const clamp01 = v => v < 0 ? 0 : v > 1 ? 1 : v;

/** Alpha channel (0..1) from RGBA bytes. */
export function alphaOf(rgba, w, h) {
  const a = new Float32Array(w * h);
  for (let i = 0; i < a.length; i++) a[i] = rgba[i * 4 + 3] / 255;
  return a;
}
/** True when any pixel is not fully opaque. */
export const hasTransparency = alpha => { for (let i = 0; i < alpha.length; i++) if (alpha[i] < 0.999) return true; return false; };

export function luminanceOf(rgba, w, h) {
  const l = new Float32Array(w * h);
  for (let i = 0; i < l.length; i++) l[i] = (0.2126 * rgba[i * 4] + 0.7152 * rgba[i * 4 + 1] + 0.0722 * rgba[i * 4 + 2]) / 255;
  return l;
}

/** Separable box blur, repeated for a smooth (near-gaussian) result. */
export function blur(src, w, h, radius, passes = 2) {
  let a = Float32Array.from(src);
  const r = Math.max(0, Math.round(radius));
  if (!r) return a;
  let b = new Float32Array(a.length);
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < h; y++) {
      let sum = 0;
      for (let x = -r; x <= r; x++) sum += a[y * w + Math.min(w - 1, Math.max(0, x))];
      for (let x = 0; x < w; x++) {
        b[y * w + x] = sum / (2 * r + 1);
        sum += a[y * w + Math.min(w - 1, x + r + 1)] - a[y * w + Math.max(0, x - r)];
      }
    }
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let y = -r; y <= r; y++) sum += b[Math.min(h - 1, Math.max(0, y)) * w + x];
      for (let y = 0; y < h; y++) {
        a[y * w + x] = sum / (2 * r + 1);
        sum += b[Math.min(h - 1, y + r + 1) * w + x] - b[Math.max(0, y - r) * w + x];
      }
    }
  }
  return a;
}

/** Distance (in pixels) from every masked pixel to the nearest unmasked pixel (two-pass chamfer). */
export function distanceInside(mask, w, h) {
  const INF = 1e9, d = new Float32Array(w * h);
  for (let i = 0; i < d.length; i++) d[i] = mask[i] ? INF : 0;
  const S2 = Math.SQRT2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (!d[i]) continue;
    let v = d[i];
    // the image border counts as an edge only where the shape touches it with transparency beyond; treat outside as unmasked
    v = Math.min(v, (x ? d[i - 1] : 0) + 1, (y ? d[i - w] : 0) + 1, (x && y ? d[i - w - 1] : 0) + S2, (x < w - 1 && y ? d[i - w + 1] : 0) + S2);
    d[i] = v;
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x;
    if (!d[i]) continue;
    let v = d[i];
    v = Math.min(v, (x < w - 1 ? d[i + 1] : 0) + 1, (y < h - 1 ? d[i + w] : 0) + 1, (x < w - 1 && y < h - 1 ? d[i + w + 1] : 0) + S2, (x && y < h - 1 ? d[i + w - 1] : 0) + S2);
    d[i] = v;
  }
  return d;
}

/**
 * Makes a depth map from the picture alone (no neural network): a rounded "balloon" profile inside the transparent
 * silhouette, plus a relief taken from brightness (bright = near). This is a heuristic, not true depth estimation;
 * a real depth map (or normal map) supplied by the user always gives a better mesh.
 * options.relief 0..1: how much of the depth comes from brightness (the rest is the balloon profile).
 */
export function depthFromImage(rgba, w, h, options = {}) {
  const alpha = alphaOf(rgba, w, h);
  const transparent = hasTransparency(alpha);
  const relief = clamp01(options.relief ?? (transparent ? 0.5 : 1));
  const out = new Float32Array(w * h);
  if (relief < 1 && transparent) {
    const mask = Uint8Array.from(alpha, v => v >= 0.5 ? 1 : 0);
    const dist = distanceInside(mask, w, h);
    let max = 0;
    for (const v of dist) if (v > max && v < 1e8) max = v;
    for (let i = 0; i < out.length; i++) {
      const t = max ? Math.min(1, dist[i] / max) : 0;
      out[i] = Math.sqrt(Math.max(0, 1 - (1 - t) * (1 - t))); // circular profile
    }
  }
  if (relief > 0) {
    const lum = luminanceOf(rgba, w, h);
    const smooth = blur(lum, w, h, Math.max(1, Math.round(Math.max(w, h) / 64)), 2);
    let lo = 1, hi = 0;
    for (let i = 0; i < smooth.length; i++) { if (alpha[i] < 0.5) continue; lo = Math.min(lo, smooth[i]); hi = Math.max(hi, smooth[i]); }
    const span = hi - lo || 1;
    for (let i = 0; i < out.length; i++) {
      const rel = clamp01((smooth[i] - lo) / span);
      out[i] = transparent ? (1 - relief) * out[i] + relief * rel : rel;
    }
  }
  return out;
}

/** Tangent-space normal map from a depth map. strength = depth range relative to image height. Returns Float32 xyz triplets (-1..1). */
export function normalsFromDepth(depth, w, h, strength = 1) {
  const n = new Float32Array(w * h * 3), k = strength * h; // depth units to pixel units
  const at = (x, y) => depth[Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))] * k;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = (at(x + 1, y) - at(x - 1, y)) / 2;
    const dy = (at(x, y - 1) - at(x, y + 1)) / 2; // row 0 is up
    const len = Math.hypot(dx, dy, 1), i = (y * w + x) * 3;
    n[i] = -dx / len; n[i + 1] = -dy / len; n[i + 2] = 1 / len;
  }
  return n;
}

/** Decodes an RGB normal-map picture (bytes) to unit vectors. flipY for DirectX-style maps. */
export function decodeNormals(rgba, w, h, flipY = false) {
  const n = new Float32Array(w * h * 3);
  for (let p = 0; p < w * h; p++) {
    let x = rgba[p * 4] / 127.5 - 1, y = rgba[p * 4 + 1] / 127.5 - 1, z = rgba[p * 4 + 2] / 127.5 - 1;
    if (flipY) y = -y;
    if (z < 0.05) z = 0.05;
    const len = Math.hypot(x, y, z) || 1;
    n[p * 3] = x / len; n[p * 3 + 1] = y / len; n[p * 3 + 2] = z / len;
  }
  return n;
}

/** Depth map (0..1, 1 near) from unit normals by solving the Poisson equation on a coarse-to-fine grid. */
export function depthFromNormals(normals, w, h, strength = 1) {
  // gradient field in pixels per pixel; row 0 is up so dh/drow = +ny/nz
  const px = new Float32Array(w * h), py = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const nz = Math.max(0.2, normals[i * 3 + 2]);
    px[i] = -normals[i * 3] / nz; py[i] = normals[i * 3 + 1] / nz;
  }
  const solve = (gw, gh, gx, gy, init) => {
    const hgt = init || new Float32Array(gw * gh), div = new Float32Array(gw * gh);
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      const i = y * gw + x;
      div[i] = (x < gw - 1 ? gx[i] : 0) - (x ? gx[i - 1] : 0) + (y < gh - 1 ? gy[i] : 0) - (y ? gy[i - gw] : 0);
    }
    const omega = 1.7;
    for (let it = 0; it < 90; it++) for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      const i = y * gw + x;
      let sum = 0, c = 0;
      if (x) { sum += hgt[i - 1]; c++; } if (x < gw - 1) { sum += hgt[i + 1]; c++; }
      if (y) { sum += hgt[i - gw]; c++; } if (y < gh - 1) { sum += hgt[i + gw]; c++; }
      hgt[i] += omega * ((sum - div[i]) / c - hgt[i]);
    }
    return hgt;
  };
  // pyramid: halve until the grid is at most 40 px on its long side
  const levels = [{ w, h, gx: px, gy: py }];
  while (Math.max(levels.at(-1).w, levels.at(-1).h) > 40) {
    const a = levels.at(-1), nw = Math.max(2, a.w >> 1), nh = Math.max(2, a.h >> 1);
    const gx = new Float32Array(nw * nh), gy = new Float32Array(nw * nh);
    for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
      const sx = Math.min(a.w - 1, x * 2), sy = Math.min(a.h - 1, y * 2);
      // a step on the coarse grid spans two fine pixels
      gx[y * nw + x] = (a.gx[sy * a.w + sx] + a.gx[sy * a.w + Math.min(a.w - 1, sx + 1)]);
      gy[y * nw + x] = (a.gy[sy * a.w + sx] + a.gy[Math.min(a.h - 1, sy + 1) * a.w + sx]);
    }
    levels.push({ w: nw, h: nh, gx, gy });
  }
  let cur = null;
  for (let l = levels.length - 1; l >= 0; l--) {
    const L = levels[l];
    let init = null;
    if (cur) { // upsample (heights double because a coarse pixel is two fine pixels)
      init = new Float32Array(L.w * L.h);
      for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
        const cx = Math.min(cur.w - 1, x >> 1), cy = Math.min(cur.h - 1, y >> 1);
        init[y * L.w + x] = cur.h_[cy * cur.w + cx];
      }
    }
    cur = { w: L.w, h: L.h, h_: solve(L.w, L.h, L.gx, L.gy, init) };
  }
  const out = Float32Array.from(cur.h_);
  let lo = Infinity, hi = -Infinity;
  for (const v of out) { if (v < lo) lo = v; if (v > hi) hi = v; }
  const span = hi - lo;
  if (!(span > 1e-9)) return new Float32Array(w * h).fill(0.5);
  // keep the physical scale: depth range (in pixels) divided by the image height and the requested strength
  const natural = span / (h * Math.max(strength, 1e-3));
  const scale = Math.min(1, natural) / span;
  const mid = (lo + hi) / 2;
  for (let i = 0; i < out.length; i++) out[i] = clamp01(0.5 + (out[i] - mid) * scale);
  return out;
}

/** Bilinear sample of a w*h float field at fractional pixel coordinates (clamped). */
export function sample(field, w, h, x, y) {
  x = Math.min(w - 1, Math.max(0, x)); y = Math.min(h - 1, Math.max(0, y));
  const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1), fx = x - x0, fy = y - y0;
  return (field[y0 * w + x0] * (1 - fx) + field[y0 * w + x1] * fx) * (1 - fy) + (field[y1 * w + x0] * (1 - fx) + field[y1 * w + x1] * fx) * fy;
}

/** Nearest-neighbour or bilinear resize of RGBA bytes (used to cap the analysis size). */
export function resizeRGBA(rgba, w, h, nw, nh) {
  if (nw === w && nh === h) return rgba;
  const out = new Uint8ClampedArray(nw * nh * 4);
  for (let y = 0; y < nh; y++) {
    const sy = (y + 0.5) * h / nh - 0.5, y0 = Math.max(0, Math.floor(sy)), y1 = Math.min(h - 1, y0 + 1), fy = Math.min(1, Math.max(0, sy - y0));
    for (let x = 0; x < nw; x++) {
      const sx = (x + 0.5) * w / nw - 0.5, x0 = Math.max(0, Math.floor(sx)), x1 = Math.min(w - 1, x0 + 1), fx = Math.min(1, Math.max(0, sx - x0));
      for (let c = 0; c < 4; c++) {
        out[(y * nw + x) * 4 + c] = (rgba[(y0 * w + x0) * 4 + c] * (1 - fx) + rgba[(y0 * w + x1) * 4 + c] * fx) * (1 - fy)
          + (rgba[(y1 * w + x0) * 4 + c] * (1 - fx) + rgba[(y1 * w + x1) * 4 + c] * fx) * fy;
      }
    }
  }
  return out;
}
/** Resize a float field (depth map) to a new size, bilinear. */
export function resizeField(field, w, h, nw, nh) {
  if (nw === w && nh === h) return field;
  const out = new Float32Array(nw * nh);
  for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) out[y * nw + x] = sample(field, w, h, (x + 0.5) * w / nw - 0.5, (y + 0.5) * h / nh - 0.5);
  return out;
}
