// Motion-blur samples for rendering: where the extra sub-frames sit around a frame, and fast pixel averaging.
export const SAMPLE_CHOICES = [3, 4, 6, 8, 10, 15];
export const MAX_SAMPLES = 15;

/**
 * Time offsets, in frames, of `count` samples over a shutter that is open `shutter` of a frame.
 * Without a seed they are spaced evenly. With a seed (the frame number) each sample is jittered inside its own
 * equal slice of the shutter: the coverage stays even, but the pattern differs from frame to frame, so fast motion
 * shows smooth blur instead of faint repeating ghost steps.
 */
export function blurOffsets(count, shutter = 0.5, seed = null) {
  const n = Math.max(1, Math.min(MAX_SAMPLES, Math.round(Number(count) || 1)));
  if (n === 1) return [0];
  if (seed === null || seed === undefined) return Array.from({ length: n }, (_, i) => (i / (n - 1) - 0.5) * shutter);
  let h = (Math.imul(Number(seed) | 0, 2654435761) ^ 0x9e3779b9) >>> 0;
  const rand = () => { h ^= h << 13; h >>>= 0; h ^= h >>> 17; h ^= h << 5; h >>>= 0; return h / 4294967296; };
  rand(); rand();
  return Array.from({ length: n }, (_, i) => ((i + rand()) / n - 0.5) * shutter);
}

// sRGB byte <-> linear light, so blended samples add up as light does (a bright highlight stays bright in a blur).
const TO_LINEAR = new Uint16Array(256), FROM_LINEAR = new Uint8Array(4096);
for (let i = 0; i < 256; i++) { const c = i / 255; TO_LINEAR[i] = Math.round((c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4) * 4095); }
for (let i = 0; i < 4096; i++) { const l = i / 4095; FROM_LINEAR[i] = Math.round(255 * (l <= 0.0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - 0.055)); }

/** Sums frames in integers (much faster than floats) and returns their average as bytes. */
export function createAccumulator(length, { linear = false } = {}) {
  const sum = new Uint32Array(length); let n = 0;
  return {
    /** `weight` counts one picture for several identical samples, so a still moment is drawn only once. */
    add(pixels, weight = 1) {
      if (!linear) { for (let i = 0; i < length; i++) sum[i] += pixels[i] * weight; }
      else for (let i = 0; i < length; i += 4) { sum[i] += TO_LINEAR[pixels[i]] * weight; sum[i + 1] += TO_LINEAR[pixels[i + 1]] * weight; sum[i + 2] += TO_LINEAR[pixels[i + 2]] * weight; sum[i + 3] += pixels[i + 3] * weight; }
      n += weight;
    },
    count: () => n,
    result(out = new Uint8ClampedArray(length)) {
      const half = n >> 1;
      if (!linear) { for (let i = 0; i < length; i++) out[i] = ((sum[i] + half) / n) | 0; return out; }
      for (let i = 0; i < length; i += 4) { out[i] = FROM_LINEAR[Math.round(sum[i] / n)]; out[i + 1] = FROM_LINEAR[Math.round(sum[i + 1] / n)]; out[i + 2] = FROM_LINEAR[Math.round(sum[i + 2] / n)]; out[i + 3] = ((sum[i + 3] + half) / n) | 0; }
      return out;
    },
    reset() { sum.fill(0); n = 0; },
  };
}
