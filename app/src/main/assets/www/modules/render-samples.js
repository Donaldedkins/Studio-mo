// Motion-blur samples for rendering: where the extra sub-frames sit around a frame, and fast pixel averaging.
export const SAMPLE_CHOICES = [3, 4, 6, 8, 10, 15];
export const MAX_SAMPLES = 15;

/** Time offsets, in frames, of `count` samples spread evenly over a shutter that is open `shutter` of a frame. */
export function blurOffsets(count, shutter = 0.5) {
  const n = Math.max(1, Math.min(MAX_SAMPLES, Math.round(Number(count) || 1)));
  if (n === 1) return [0];
  return Array.from({ length: n }, (_, i) => (i / (n - 1) - 0.5) * shutter);
}

/** Sums frames in integers (much faster than floats) and returns their average as bytes. */
export function createAccumulator(length) {
  const sum = new Uint32Array(length); let n = 0;
  return {
    add(pixels) { for (let i = 0; i < length; i++) sum[i] += pixels[i]; n++; },
    count: () => n,
    result(out = new Uint8ClampedArray(length)) { const half = n >> 1; for (let i = 0; i < length; i++) out[i] = ((sum[i] + half) / n) | 0; return out; },
    reset() { sum.fill(0); n = 0; },
  };
}
