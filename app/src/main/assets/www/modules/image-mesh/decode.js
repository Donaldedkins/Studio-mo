// Image-to-mesh: reads any picture the WebView can decode (jpg, png, webp, gif, bmp, avif) plus Radiance .hdr and .exr.
import * as THREE from '../../lib/three.module.js';

export const IMAGE_TYPES = ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif', 'avif', 'hdr', 'exr'];

const toBytes = (data, w, h, floatSource) => {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    for (let c = 0; c < 3; c++) {
      let v = data[i * 4 + c];
      if (floatSource) v = Math.pow(Math.min(1, Math.max(0, v / (1 + v))), 1 / 2.2) * 1.25; // simple tone map for HDR
      out[i * 4 + c] = floatSource ? Math.min(255, v * 255) : v;
    }
    out[i * 4 + 3] = floatSource ? 255 : data[i * 4 + 3];
  }
  return out;
};

/** source: File/Blob or URL string. Returns { rgba, w, h, canvas }. maxSide caps the size kept in memory. */
export async function decodeImage(source, maxSide = 2048) {
  const name = (source.name || String(source)).toLowerCase();
  const url = typeof source === 'string' ? source : URL.createObjectURL(source);
  try {
    if (/\.(hdr|exr)(\?|$)/.test(name)) {
      const loader = name.includes('.exr') ? new (await import('../../lib/jsm/loaders/EXRLoader.js')).EXRLoader() : new (await import('../../lib/jsm/loaders/HDRLoader.js')).HDRLoader();
      loader.setDataType?.(THREE.FloatType);
      const tex = await loader.loadAsync(url), { width: w, height: h, data } = tex.image;
      const rgba = toBytes(data, w, h, true);
      return finish(rgba, w, h, maxSide, true);
    }
    const img = new Image();
    img.src = url;
    await img.decode();
    const w = img.naturalWidth, h = img.naturalHeight;
    if (!w || !h) throw new Error('This image has no pixels');
    const k = Math.min(1, maxSide / Math.max(w, h)), cw = Math.max(1, Math.round(w * k)), ch = Math.max(1, Math.round(h * k));
    const canvas = document.createElement('canvas');
    canvas.width = cw; canvas.height = ch;
    const g = canvas.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, cw, ch);
    return { rgba: g.getImageData(0, 0, cw, ch).data, w: cw, h: ch, canvas };
  } catch (e) {
    throw new Error('Could not read this image (' + (e.message || 'unsupported format') + '). Use PNG, JPG, WebP, BMP, GIF, AVIF, HDR or EXR.');
  } finally { if (typeof source !== 'string') setTimeout(() => URL.revokeObjectURL(url), 2000); }
}

function finish(rgba, w, h, maxSide) {
  const k = Math.min(1, maxSide / Math.max(w, h)), cw = Math.max(1, Math.round(w * k)), ch = Math.max(1, Math.round(h * k));
  const full = document.createElement('canvas'); full.width = w; full.height = h;
  full.getContext('2d').putImageData(new ImageData(rgba, w, h), 0, 0);
  if (k === 1) return { rgba, w, h, canvas: full };
  const canvas = document.createElement('canvas'); canvas.width = cw; canvas.height = ch;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.drawImage(full, 0, 0, cw, ch);
  return { rgba: g.getImageData(0, 0, cw, ch).data, w: cw, h: ch, canvas };
}

/** A depth map picture -> Float32 0..1 (uses brightness). */
export function depthFromPicture(img) {
  const d = new Float32Array(img.w * img.h);
  for (let i = 0; i < d.length; i++) d[i] = (0.2126 * img.rgba[i * 4] + 0.7152 * img.rgba[i * 4 + 1] + 0.0722 * img.rgba[i * 4 + 2]) / 255;
  return { data: d, w: img.w, h: img.h };
}

/** Pixels (RGBA bytes) -> canvas, for use as a texture. */
export function canvasFromRGBA(rgba, w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba), w, h), 0, 0);
  return c;
}
