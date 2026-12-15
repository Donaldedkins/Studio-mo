// Right-side gizmo controls: long-press ▲ / ▼ to grow or shrink the move/turn/scale gizmo live, and a small
// round button that opens a side card for colour saturation and line width / length.
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const LIMITS = { size: [0.4, 4], saturation: [0, 2], width: [0.5, 4], length: [0.5, 2] };
export const defaults = () => ({ size: 1, saturation: 1, width: 1, length: 1 });

/** Next size after one step; `dir` is +1 (up) or -1 (down). Steps are proportional so they feel even. */
export function stepSize(size, dir, ratio = 1.04) {
  return clamp(dir > 0 ? size * ratio : size / ratio, ...LIMITS.size);
}

/** Thin shaft meshes of the TransformControls gizmo: cylinders with a very small radius. */
export function shafts(helper) {
  const out = [];
  helper.traverse(c => { const p = c.geometry?.parameters; if (c.isMesh && p && p.radiusTop !== undefined && p.radiusTop < 0.05 && p.radiusTop > 0 && p.height >= 0.2) out.push(c); });
  return out;
}

const BASE = { radius: 0.0075, height: 0.5 };   // TransformControls' own shaft; it resets scale every frame, so geometry is swapped
export function applyStyle(gizmo, s, { cache = new WeakMap(), geometries = new Map() } = {}) {
  gizmo.setSize(s.size);
  const helper = gizmo.getHelper ? gizmo.getHelper() : gizmo;
  const touched = new Set();
  helper.traverse(c => {
    for (const m of [].concat(c.material || [])) {
      if (!m?.color || touched.has(m)) continue; touched.add(m);
      if (!cache.has(m)) cache.set(m, m.color.clone());
      const base = cache.get(m), hsl = {};
      base.getHSL(hsl);
      m.color.setHSL(hsl.h, clamp(hsl.s * s.saturation, 0, 1), hsl.l);
      if (m._color) m._color.copy(m.color);     // TransformControls copies _color back every frame
    }
  });
  const key = s.width + '|' + s.length;
  for (const m of shafts(helper)) {
    if (!geometries.has(key)) {
      const g = new m.geometry.constructor(BASE.radius * s.width, BASE.radius * s.width, BASE.height * s.length, 3);
      g.translate(0, 0.25 * s.length, 0);
      geometries.set(key, g);
    }
    m.geometry = geometries.get(key);
  }
}

export function createGizmoStyle({ gizmo, host = document.body, store = globalThis.localStorage }) {
  let s = defaults();
  try { s = { ...s, ...JSON.parse(store?.getItem('anora.gizmoStyle') || '{}') }; } catch { /* use defaults */ }
  const cache = new WeakMap(), geometries = new Map();
  const apply = () => { applyStyle(gizmo, s, { cache, geometries }); try { store?.setItem('anora.gizmoStyle', JSON.stringify(s)); } catch { /* ignore */ } };

  const bar = document.createElement('div');
  bar.id = 'gizmoBar';
  bar.style.cssText = 'position:fixed;right:6px;top:calc(50% + 34px);z-index:13;display:flex;flex-direction:column;gap:4px;align-items:center';
  const mk = (text, title) => { const b = document.createElement('button'); b.textContent = text; b.title = title; b.style.cssText = 'padding:4px 8px;font-size:11px;border-radius:12px;min-width:30px;touch-action:none;user-select:none'; return b; };
  const up = mk('▲', 'Hold to enlarge gizmos'), down = mk('▼', 'Hold to shrink gizmos'), cfg = mk('●', 'Gizmo style');
  bar.append(up, down, cfg); host.append(bar);

  function hold(btn, dir) {
    let timer = null;
    const go = () => { s.size = stepSize(s.size, dir); apply(); };
    const stop = () => { clearInterval(timer); timer = null; };
    btn.addEventListener('pointerdown', e => { e.preventDefault(); go(); stop(); timer = setInterval(go, 40); });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) btn.addEventListener(ev, stop);
  }
  hold(up, 1); hold(down, -1);

  let card = null;
  cfg.onclick = () => {
    if (card) { card.remove(); card = null; return; }
    card = document.createElement('div');
    card.style.cssText = 'position:fixed;right:44px;top:calc(50% - 60px);z-index:14;width:190px;padding:10px;background:#202833f2;border:1px solid #b4f06a;border-radius:12px;font-size:11px';
    const title = document.createElement('div'); title.textContent = 'Gizmo style'; title.style.cssText = 'color:#b4f06a;margin-bottom:6px;font-weight:700';
    card.append(title);
    for (const [key, label] of [['saturation', 'Colour'], ['width', 'Line width'], ['length', 'Line length']]) {
      const row = document.createElement('label'); row.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:6px;margin:5px 0';
      const input = document.createElement('input'); input.type = 'range'; input.step = '0.05'; input.min = LIMITS[key][0]; input.max = LIMITS[key][1]; input.value = s[key]; input.style.width = '100px';
      input.oninput = () => { s[key] = Number(input.value); apply(); };
      row.append(label, input); card.append(row);
    }
    const reset = document.createElement('button'); reset.textContent = 'Reset'; reset.onclick = () => { s = defaults(); apply(); card.remove(); card = null; };
    card.append(reset); host.append(card);
  };
  apply();
  return { style: () => ({ ...s }), apply, bar };
}
