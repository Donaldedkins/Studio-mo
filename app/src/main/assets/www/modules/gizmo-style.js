// Right-side gizmo controls: long-press ▲ / ▼ to grow or shrink the move/turn/scale gizmo live, and a small
// round button that opens a side card for colour saturation and line width / length.
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const LIMITS = { size: [0.4, 4], saturation: [0, 2], width: [0.5, 4], length: [0.5, 2] };
export const defaults = () => ({ size: 1, saturation: 1, width: 1, length: 1 });

/** Next size after one step; `dir` is +1 (up) or -1 (down). Steps are proportional so they feel even. */
export function stepSize(size, dir, ratio = 1.04) {
  return clamp(dir > 0 ? size * ratio : size / ratio, ...LIMITS.size);
}

const AXES = new Set(['X', 'Y', 'Z']);
const BASE = { radius: 0.0075, height: 0.5, end: 0.08, endGrow: 1.6, centre: 0.1, centreGrow: 1.8 };   // TransformControls resets scale every frame, so geometry and positions are changed instead

/** The mode groups (gizmo.translate / rotate / scale and the matching invisible pickers) of a TransformControls helper. */
export function groupsOf(helper) {
  const g = helper.children.find(c => c.gizmo && c.picker);
  return g ? { gizmo: g.gizmo, picker: g.picker } : null;
}
const isShaft = m => { const p = m.geometry?.parameters; return !!(m.isMesh && p && p.radiusTop !== undefined && p.radiusTop > 0 && p.radiusTop < 0.05 && p.height >= 0.2); };
const isArc = m => { const p = m.geometry?.parameters; return !!(m.isMesh && m.geometry.type === 'TorusGeometry' && p && Math.abs(p.radius - 0.5) < 1e-6 && p.tube < 0.05); };
export const shafts = helper => { const out = []; helper.traverse(c => { if (isShaft(c)) out.push(c); }); return out; };

/** Rotate arc of `length` (1 = the original half circle) that grows or shrinks from its middle; 2 or more is a full ring. */
export function arcGeometry(Torus, length, tube) {
  const arc = Math.min(2 * Math.PI, Math.PI * length);
  const g = new Torus(0.5, tube, 3, 64, arc);
  g.rotateZ(Math.PI / 2 - arc / 2);          // the original arc is centred on 90 degrees; keep the middle fixed
  g.rotateY(Math.PI / 2); g.rotateX(Math.PI / 2);
  return g;
}

/** Longer or shorter arrows, scale ends, shafts and rotate arcs; thicker lines; bigger scale handles. */
export function applyShape(helper, s, geometries) {
  const G = groupsOf(helper); if (!G) return;
  const geo = (key, make) => { if (!geometries.has(key)) geometries.set(key, make()); return geometries.get(key); };
  const r = BASE.radius * s.width;
  for (const mode of ['translate', 'scale']) for (const kind of ['gizmo', 'picker']) {
    for (const m of G[kind][mode]?.children || []) {
      if (m.name === 'XYZ' && kind === 'gizmo' && mode === 'scale' && m.geometry?.type === 'BoxGeometry') {
        const k = BASE.centre * BASE.centreGrow;
        m.geometry = geo('centre', () => new m.geometry.constructor(k, k, k));
        continue;
      }
      if (!AXES.has(m.name) || !m.isMesh) continue;
      if (m.position.lengthSq() > 0 || m.userData.anoraBase) { m.userData.anoraBase ||= m.position.clone(); m.position.copy(m.userData.anoraBase).multiplyScalar(s.length); }
      if (kind !== 'gizmo') continue;
      if (isShaft(m)) {
        if (mode === 'scale') m.geometry = geo('ss' + s.width + '|' + s.length, () => new m.geometry.constructor(r, r, s.length, 3));   // spans both ends
        else m.geometry = geo('ts' + s.width + '|' + s.length, () => { const g = new m.geometry.constructor(r, r, BASE.height * s.length, 3); g.translate(0, 0.25 * s.length, 0); return g; });
      } else if (mode === 'scale' && m.geometry?.type === 'BoxGeometry') {
        const k = BASE.end * BASE.endGrow;
        m.geometry = geo('end', () => { const g = new m.geometry.constructor(k, k, k); g.translate(0, k / 2, 0); return g; });
      }
    }
  }
  for (const m of G.gizmo.rotate?.children || []) {
    if (AXES.has(m.name) && isArc(m)) m.geometry = geo('arc' + s.width + '|' + s.length, () => arcGeometry(m.geometry.constructor, s.length, r));
  }
}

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
  applyShape(helper, s, geometries);
}

export function createGizmoStyle({ gizmo, host = document.body, store = globalThis.localStorage }) {
  let s = defaults();
  try { s = { ...s, ...JSON.parse(store?.getItem('anora.gizmoStyle') || '{}') }; } catch { /* use defaults */ }
  const cache = new WeakMap(), geometries = new Map();
  const apply = () => { applyStyle(gizmo, s, { cache, geometries }); try { store?.setItem('anora.gizmoStyle', JSON.stringify(s)); } catch { /* ignore */ } };

  const bar = document.createElement('div');
  bar.id = 'gizmoBar';
  bar.style.cssText = 'position:fixed;right:10px;bottom:calc(var(--timeline-height,44px) + 8px);z-index:11;display:flex;flex-direction:row;gap:3px;align-items:center;padding:4px;background:#171d26ed;border:1px solid #3b4653;border-radius:7px';
  const mk = (text, title) => { const b = document.createElement('button'); b.textContent = text; b.title = title; b.style.cssText = 'height:31px;padding:4px 8px;font-size:11px;border-radius:5px;min-width:36px;touch-action:none;user-select:none'; return b; };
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
    card.id = 'gizmoCard';
    card.style.cssText = 'position:fixed;right:10px;bottom:calc(var(--timeline-height,44px) + 52px);z-index:14;width:190px;padding:10px;background:#202833f2;border:1px solid #b4f06a;border-radius:12px;font-size:11px';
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
