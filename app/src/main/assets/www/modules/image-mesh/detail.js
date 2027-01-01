// Sharper, finer depth: AI depth is smooth, the photograph is not.
import { blur, resizeField, clamp01 } from './maps.js';

export function luminance(rgba, w, h) {
  const out = new Float32Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = (0.2126 * rgba[i * 4] + 0.7152 * rgba[i * 4 + 1] + 0.0722 * rgba[i * 4 + 2]) / 255;
  return out;
}

/** Guided filter (He et al.): smooths `depth` while snapping its steps to the edges seen in `guide`. */
export function guidedFilter(guide, depth, w, h, radius, eps = 2e-3) {
  const box = f => blur(f, w, h, radius, 1), times = (a, b) => a.map((v, i) => v * b[i]);
  const mI = box(guide), mP = box(depth), mII = box(times(guide, guide)), mIP = box(times(guide, depth));
  const a = new Float32Array(w * h), b = new Float32Array(w * h);
  for (let i = 0; i < a.length; i++) {
    a[i] = (mIP[i] - mI[i] * mP[i]) / (Math.max(0, mII[i] - mI[i] * mI[i]) + eps);
    b[i] = mP[i] - a[i] * mI[i];
  }
  const ma = box(a), mb = box(b);
  return Float32Array.from(guide, (v, i) => clamp01(ma[i] * v + mb[i]));
}

/**
 * Presses the picture's fine light and shade (joints, grooves, grain) into the depth. Brighter than its surroundings
 * counts as raised, which suits most surfaces but not painted patterns, hence the amount control.
 */
export function addDetail(depth, lum, w, h, amount) {
  if (!(amount > 0)) return depth;
  const base = blur(lum, w, h, Math.max(2, Math.round(Math.max(w, h) / 90)), 2);
  return Float32Array.from(depth, (v, i) => clamp01(v + amount * 0.12 * Math.max(-0.25, Math.min(0.25, lum[i] - base[i]))));
}

/** Depth at map resolution with detail taken from the larger picture, for the normal and depth textures. */
export function detailedMap(depth, w, h, rgba, mw, mh, amount) {
  return addDetail(resizeField(depth, w, h, mw, mh), luminance(rgba, mw, mh), mw, mh, amount);
}
