// Texture paint buffer: a plain RGBA byte buffer that brush strokes are stamped into. No canvas or three.js needed, so it is unit tested.
// The UI uploads the buffer to a CanvasTexture after each stroke. Features: soft round brush (size, hardness, opacity, flow),
// blend modes (normal, multiply, add, erase, smudge), flood fill, colour pick, texture adjustments (hue, saturation, brightness,
// contrast, invert), and undo / redo of whole strokes.

export const BLEND = ['normal', 'multiply', 'add', 'erase', 'smudge'];

const clamp01 = x => x < 0 ? 0 : x > 1 ? 1 : x;

export function createPaintBuffer(size = 1024, fill = [255, 255, 255, 255]) {
  const data = new Uint8ClampedArray(size * size * 4);
  for (let i = 0; i < size * size; i++) data.set(fill, i * 4);
  return makeBuffer(size, size, data);
}
export function bufferFromRGBA(width, height, rgba) { return makeBuffer(width, height, Uint8ClampedArray.from(rgba)); }

function makeBuffer(width, height, data) {
  const undoStack = [], redoStack = [];
  // Each undo step is a full copy of the texture, so big textures keep fewer steps (about 48 MB in all).
  const maxUndo = () => Math.max(2, Math.min(8, Math.floor(48e6 / (width * height * 4))));
  let before = null, smudge = null;
  const b = {
    width, height, data, version: 0, dirty: null,
    options: { color: [255, 0, 80], size: 48, hardness: 0.6, opacity: 1, flow: 0.5, blend: 'normal', spacing: 0.18 },

    /** Begins a stroke (keeps one copy so Undo works for the whole stroke). */
    begin() { before = data.slice(); b.last = null; smudge = null; },
    /** Stamps along the line from the previous point to (x, y), in pixels. */
    stroke(x, y, pressure = 1) {
      if (!before) b.begin();
      const o = b.options, r = Math.max(0.5, o.size / 2);
      const from = b.last || [x, y], dx = x - from[0], dy = y - from[1], dist = Math.hypot(dx, dy);
      const step = Math.max(1, r * 2 * o.spacing), n = Math.max(1, Math.ceil(dist / step));
      for (let i = 1; i <= n; i++) stamp(from[0] + dx * i / n, from[1] + dy * i / n, r, pressure, dist > 0 ? [dx / dist, dy / dist] : [0, 0]);
      b.last = [x, y];
      b.version++;
    },
    end() {
      if (!before) return false;
      b.last = null;
      let changed = false;
      for (let i = 0; i < data.length; i++) if (data[i] !== before[i]) { changed = true; break; }
      if (changed) { undoStack.push(before); if (undoStack.length > maxUndo()) undoStack.shift(); redoStack.length = 0; }
      before = null; smudge = null;
      return changed;
    },
    canUndo: () => undoStack.length > 0,
    canRedo: () => redoStack.length > 0,
    undo() { if (!undoStack.length) return false; redoStack.push(data.slice()); data.set(undoStack.pop()); b.version++; b.dirty = null; return true; },
    redo() { if (!redoStack.length) return false; undoStack.push(data.slice()); data.set(redoStack.pop()); b.version++; b.dirty = null; return true; },
    snapshot() { undoStack.push(data.slice()); if (undoStack.length > maxUndo()) undoStack.shift(); redoStack.length = 0; },

    pick(x, y) { const i = (Math.max(0, Math.min(height - 1, Math.round(y))) * width + Math.max(0, Math.min(width - 1, Math.round(x)))) * 4; return [data[i], data[i + 1], data[i + 2], data[i + 3]]; },
    /** Flood fill from a pixel. tolerance 0..255 (largest channel difference). */
    fill(x, y, color = b.options.color, tolerance = 24) {
      b.snapshot();
      const x0 = Math.max(0, Math.min(width - 1, Math.round(x))), y0 = Math.max(0, Math.min(height - 1, Math.round(y)));
      const base = b.pick(x0, y0), seen = new Uint8Array(width * height), stack = [x0 + y0 * width];
      const near = i => { for (let k = 0; k < 4; k++) if (Math.abs(data[i * 4 + k] - base[k]) > tolerance) return false; return true; };
      while (stack.length) {
        const p = stack.pop();
        if (seen[p] || !near(p)) continue;
        seen[p] = 1;
        const px = p % width, py = (p / width) | 0;
        if (px > 0) stack.push(p - 1); if (px < width - 1) stack.push(p + 1); if (py > 0) stack.push(p - width); if (py < height - 1) stack.push(p + width);
      }
      const op = b.options.opacity;
      for (let p = 0; p < seen.length; p++) if (seen[p]) for (let k = 0; k < 3; k++) data[p * 4 + k] = data[p * 4 + k] * (1 - op) + color[k] * op;
      b.version++;
    },
    clear(color = [255, 255, 255, 255]) { b.snapshot(); for (let i = 0; i < width * height; i++) data.set(color, i * 4); b.version++; },
    /** Adjusts the whole texture. values: { hue (degrees), saturation (-1..1), brightness (-1..1), contrast (-1..1), invert (bool) }. */
    adjust({ hue = 0, saturation = 0, brightness = 0, contrast = 0, invert = false } = {}) {
      b.snapshot();
      const cf = 1 + contrast, sf = 1 + saturation;
      for (let i = 0; i < width * height; i++) {
        let r = data[i * 4] / 255, g = data[i * 4 + 1] / 255, bl = data[i * 4 + 2] / 255;
        if (hue) [r, g, bl] = hueShift(r, g, bl, hue);
        if (saturation) { const l = 0.2126 * r + 0.7152 * g + 0.0722 * bl; r = l + (r - l) * sf; g = l + (g - l) * sf; bl = l + (bl - l) * sf; }
        r = (r - 0.5) * cf + 0.5 + brightness; g = (g - 0.5) * cf + 0.5 + brightness; bl = (bl - 0.5) * cf + 0.5 + brightness;
        if (invert) { r = 1 - r; g = 1 - g; bl = 1 - bl; }
        data[i * 4] = clamp01(r) * 255; data[i * 4 + 1] = clamp01(g) * 255; data[i * 4 + 2] = clamp01(bl) * 255;
      }
      b.version++;
    },
    /** Rescales to another square size (nearest neighbour is fine for painting; keeps the picture). */
    resize(size) {
      if (size === width && size === height) return;
      b.snapshot();
      const out = new Uint8ClampedArray(size * size * 4);
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const sx = Math.min(width - 1, Math.floor(x * width / size)), sy = Math.min(height - 1, Math.floor(y * height / size));
        out.set(data.subarray((sy * width + sx) * 4, (sy * width + sx) * 4 + 4), (y * size + x) * 4);
      }
      b.width = b.height = size;
      b.data = out;
      width = height = size; data = out; undoStack.length = 0; redoStack.length = 0; b.version++;
    }
  };

  function stamp(cx, cy, r, pressure, dir) {
    const o = b.options, hard = Math.min(0.99, Math.max(0, o.hardness)), alphaBase = clamp01(o.opacity) * clamp01(o.flow) * clamp01(pressure);
    const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(width - 1, Math.ceil(cx + r)), y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(height - 1, Math.ceil(cy + r));
    b.dirty = b.dirty ? [Math.min(b.dirty[0], x0), Math.min(b.dirty[1], y0), Math.max(b.dirty[2], x1), Math.max(b.dirty[3], y1)] : [x0, y0, x1, y1];
    const c = o.color;
    // Smudge picks up the colour under the brush and drags it along.
    if (o.blend === 'smudge' && !smudge) smudge = b.pick(cx, cy).slice();
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / r;
      if (d > 1) continue;
      const falloff = d <= hard ? 1 : 1 - (d - hard) / (1 - hard), a = alphaBase * falloff * falloff * (3 - 2 * falloff) * (o.blend === 'smudge' ? 1 : 1);
      if (a <= 0) continue;
      const i = (y * width + x) * 4;
      if (o.blend === 'erase') { data[i + 3] = data[i + 3] * (1 - a); continue; }
      if (o.blend === 'smudge') {
        for (let k = 0; k < 4; k++) { const mixed = data[i + k] * (1 - a) + smudge[k] * a; smudge[k] = smudge[k] * (1 - a * 0.5) + data[i + k] * (a * 0.5); data[i + k] = mixed; }
        continue;
      }
      for (let k = 0; k < 3; k++) {
        const src = o.blend === 'multiply' ? data[i + k] * c[k] / 255 : o.blend === 'add' ? Math.min(255, data[i + k] + c[k]) : c[k];
        data[i + k] = data[i + k] * (1 - a) + src * a;
      }
      data[i + 3] = data[i + 3] + (255 - data[i + 3]) * a;
    }
  }
  return b;
}

function hueShift(r, g, b, deg) {
  const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  return [
    (0.213 + c * 0.787 - s * 0.213) * r + (0.715 - c * 0.715 - s * 0.715) * g + (0.072 - c * 0.072 + s * 0.928) * b,
    (0.213 - c * 0.213 + s * 0.143) * r + (0.715 + c * 0.285 + s * 0.140) * g + (0.072 - c * 0.072 - s * 0.283) * b,
    (0.213 - c * 0.213 - s * 0.787) * r + (0.715 - c * 0.715 + s * 0.715) * g + (0.072 + c * 0.928 + s * 0.072) * b
  ];
}

/** Default texture size for the device: bigger textures need more memory (4 bytes per pixel plus undo copies). */
export function defaultTextureSize(memoryGb) {
  if (!memoryGb || memoryGb <= 3) return 1024;
  if (memoryGb <= 6) return 2048;
  return 4096;
}
