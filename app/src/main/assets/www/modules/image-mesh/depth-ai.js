// Offline AI depth through the Android bridge (render/DepthBridge.java). Returns null where there is no bridge.
const waiting = new Map();
let serial = 0;

/** Network input size: long side about `long`, both sides multiples of 14, aspect kept. */
export function modelSize(w, h, long = 518) {
  const k = long / Math.max(w, h), snap = v => Math.max(14, Math.round(v * k / 14) * 14);
  return [snap(w), snap(h)];
}

/** Bridge answer (16-bit little-endian base64) to { data: Float32 0..1 (1 = near), w, h }. */
export function decodeDepth(r) {
  const bin = atob(r.data), data = new Float32Array(r.w * r.h);
  for (let i = 0; i < data.length; i++) data[i] = (bin.charCodeAt(i * 2) | bin.charCodeAt(i * 2 + 1) << 8) / 65535;
  return { data, w: r.w, h: r.h };
}

export async function estimateDepth(canvas, long = 518) {
  const bridge = globalThis.AndroidDepth;
  if (!bridge?.available?.()) return null;
  const [w, h] = modelSize(canvas.width, canvas.height, long);
  const small = document.createElement('canvas'); small.width = w; small.height = h;
  const g = small.getContext('2d');
  g.fillStyle = '#808080'; g.fillRect(0, 0, w, h); g.drawImage(canvas, 0, 0, w, h);
  globalThis.__anoraDepth = (id, r) => { waiting.get(id)?.(r); waiting.delete(id); };
  const id = String(++serial);
  const r = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { waiting.delete(id); reject(new Error('Depth AI timed out')); }, 120000);
    waiting.set(id, v => { clearTimeout(timer); resolve(v); });
    bridge.estimate(id, small.toDataURL('image/jpeg', 0.95).split(',')[1]);
  });
  if (r.error) throw new Error(r.error);
  return decodeDepth(r);
}
