// Easing and interpolation for one segment (a key and the key after it). Pure data helpers; the Graph Editor draws them.
import { evaluate } from '../../anim.js';

export const PRESETS = [
  { id: 'linear', label: 'Linear', mode: 'linear' },
  { id: 'ease', label: 'Ease', h: [0.42, 0, 0.58, 1] },
  { id: 'in', label: 'Ease in', h: [0.42, 0, 1, 1] },
  { id: 'out', label: 'Ease out', h: [0, 0, 0.58, 1] },
  { id: 'over', label: 'Overshoot', h: [0.34, 1.56, 0.64, 1] },
  { id: 'back', label: 'Anticipate', h: [0.36, 0, 0.66, -0.56] },
  { id: 'hold', label: 'Hold', mode: 'constant' },
];
export const Y_RANGE = [-1, 2];

export function applyPreset(key, preset) {
  key.mode = preset.mode || 'bezier';
  if (preset.h) key.h = preset.h.slice();
  else if (!key.h) key.h = [0.42, 0, 0.58, 1];
}
export function presetOf(key) {
  if (key.mode === 'linear') return 'linear';
  if (key.mode === 'constant') return 'hold';
  return PRESETS.find(p => p.h && p.h.every((v, i) => Math.abs(v - key.h[i]) < 1e-3))?.id || 'custom';
}
/** Handle `index` is 0 (the one leaving the first key) or 2 (the one arriving at the next key). x stays in 0..1. */
export function clampHandle(x, y) { return [Math.min(1, Math.max(0, x)), Math.min(Y_RANGE[1], Math.max(Y_RANGE[0], y))]; }
export function setHandle(key, index, x, y) {
  const [cx, cy] = clampHandle(x, y);
  key.mode = 'bezier'; key.h ||= [0.42, 0, 0.58, 1];
  key.h[index] = cx; key.h[index + 1] = cy;
}
/** Samples of the segment's curve, 0..1 in and 0..1 out (can overshoot). */
export function segmentSamples(key, n = 80) {
  const pair = [{ t: 0, v: 0, mode: key.mode, h: key.h }, { t: 1, v: 1, mode: 'linear', h: key.h }];
  const out = [];
  for (let i = 0; i <= n; i++) { const x = i / n; out.push([x, evaluate(pair, x === 1 ? 1 : x)]); }
  return out;
}
/** Which keys a preset or handle edit reaches: this key, every key of the channel, or every channel of the keying set. */
export function targetKeys(scope, { tracks, channel, key, channels }) {
  const lists = scope === 'set' ? channels.map(c => tracks[c]).filter(Boolean) : [tracks[channel]].filter(Boolean);
  if (scope === 'key') return key ? [key] : [];
  return lists.flatMap(list => list.slice(0, -1));
}
