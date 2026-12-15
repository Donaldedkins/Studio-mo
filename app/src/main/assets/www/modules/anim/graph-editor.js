// Graph Editor: edits how the animation eases between two keys. A floating card with the segment's curve, two
// draggable bezier handles (like Alight Motion / After Effects), interpolation presets and a scope (this key,
// the whole channel, or every axis of the keying set).
import { PRESETS, applyPreset, presetOf, setHandle, segmentSamples, targetKeys, Y_RANGE } from './easing.js';

export function createGraphEditor({ host = document.body, getContext, begin, changed }) {
  const card = document.createElement('div');
  card.id = 'graphEditor'; card.hidden = true;
  card.style.cssText = 'position:fixed;right:10px;bottom:calc(var(--timeline-height,44px) + 8px);z-index:16;width:min(270px,62vw);padding:8px;background:#202833f4;border:1px solid #b4f06a;border-radius:12px;font-size:11px;touch-action:none';
  const head = document.createElement('div'); head.style.cssText = 'display:flex;justify-content:space-between;align-items:center;color:#b4f06a;font-weight:700;margin-bottom:4px';
  const title = document.createElement('span'); title.textContent = 'Graph Editor';
  const close = document.createElement('button'); close.textContent = '✕'; close.style.padding = '2px 8px'; close.onclick = () => api.hide();
  head.append(title, close);
  const cv = document.createElement('canvas'); cv.width = 250; cv.height = 170; cv.style.cssText = 'width:100%;height:auto;background:#111720;border-radius:8px;touch-action:none';
  const info = document.createElement('div'); info.style.cssText = 'color:#8290a2;margin:4px 0;min-height:14px';
  const row = document.createElement('div'); row.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px';
  const scope = document.createElement('select'); scope.style.cssText = 'width:100%;margin-top:6px';
  for (const [v, t] of [['key', 'Apply to: this key'], ['channel', 'Apply to: whole channel'], ['set', 'Apply to: all axes in this set']]) { const o = document.createElement('option'); o.value = v; o.textContent = t; scope.append(o); }
  const presetButtons = PRESETS.map(p => { const b = document.createElement('button'); b.textContent = p.label; b.style.cssText = 'padding:4px 6px;font-size:10px'; b.onclick = () => preset(p); row.append(b); return [p, b]; });
  card.append(head, cv, info, row, scope); host.append(card);

  const pad = 16, W = () => cv.width, H = () => cv.height;
  const X = x => pad + x * (W() - 2 * pad);
  const Y = y => H() - pad - (y - Y_RANGE[0]) / (Y_RANGE[1] - Y_RANGE[0]) * (H() - 2 * pad);
  const unX = px => (px - pad) / (W() - 2 * pad);
  const unY = py => Y_RANGE[0] + (H() - pad - py) / (H() - 2 * pad) * (Y_RANGE[1] - Y_RANGE[0]);
  let drag = null;

  function draw() {
    const g = cv.getContext('2d'), ctx = getContext(), key = ctx?.key;
    g.clearRect(0, 0, W(), H());
    g.strokeStyle = '#ffffff22'; g.lineWidth = 1;
    for (const y of [0, 1]) { g.beginPath(); g.moveTo(X(0), Y(y)); g.lineTo(X(1), Y(y)); g.stroke(); }
    for (const x of [0, 1]) { g.beginPath(); g.moveTo(X(x), Y(Y_RANGE[0])); g.lineTo(X(x), Y(Y_RANGE[1])); g.stroke(); }
    if (!key) { g.fillStyle = '#8290a2'; g.font = '11px sans-serif'; g.fillText('Select a key that has a next key', 14, H() / 2); info.textContent = ''; return; }
    const pts = segmentSamples(key);
    g.strokeStyle = '#e07b39'; g.lineWidth = 2; g.beginPath();
    pts.forEach(([x, y], i) => i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y))); g.stroke();
    if (key.mode === 'bezier') {
      for (const [i, from] of [[0, [0, 0]], [2, [1, 1]]]) {
        const at = [X(key.h[i]), Y(key.h[i + 1])];
        g.strokeStyle = '#6cf'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(X(from[0]), Y(from[1])); g.lineTo(...at); g.stroke();
        g.fillStyle = '#6cf'; g.beginPath(); g.arc(at[0], at[1], 8, 0, 7); g.fill();
      }
    }
    g.fillStyle = '#fff'; for (const p of [[0, 0], [1, 1]]) { g.beginPath(); g.arc(X(p[0]), Y(p[1]), 4, 0, 7); g.fill(); }
    const id = presetOf(key);
    info.textContent = ctx.label + ' · ' + (id === 'custom' ? 'Custom curve' : PRESETS.find(p => p.id === id).label);
    for (const [p, b] of presetButtons) b.className = p.id === id ? 'on' : '';
  }

  function preset(p) {
    const ctx = getContext(); if (!ctx?.key) return;
    const done = begin();
    for (const k of targetKeys(scope.value, ctx)) applyPreset(k, p);
    done(); changed(); draw();
  }
  const local = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * W() / r.width, (e.clientY - r.top) * H() / r.height]; };
  cv.addEventListener('pointerdown', e => {
    const ctx = getContext(), key = ctx?.key; if (!key) return;
    const [x, y] = local(e);
    if (key.mode !== 'bezier') { applyPreset(key, PRESETS[1]); draw(); }
    const near = i => Math.hypot(X(key.h[i]) - x, Y(key.h[i + 1]) - y) < 26;
    const i = near(0) && (!near(2) || Math.hypot(X(key.h[0]) - x, Y(key.h[1]) - y) <= Math.hypot(X(key.h[2]) - x, Y(key.h[3]) - y)) ? 0 : near(2) ? 2 : -1;
    if (i < 0) return;
    drag = { i, finish: begin() }; cv.setPointerCapture(e.pointerId);
  });
  cv.addEventListener('pointermove', e => {
    if (!drag) return;
    const ctx = getContext(), key = ctx?.key; if (!key) return;
    const [x, y] = local(e);
    setHandle(key, drag.i, unX(x), unY(y));
    if (scope.value !== 'key') for (const k of targetKeys(scope.value, ctx)) if (k !== key) { k.mode = 'bezier'; k.h = key.h.slice(); }
    changed(); draw();
  });
  const up = () => { if (!drag) return; drag.finish(); drag = null; changed(); draw(); };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);

  const api = { show() { card.hidden = false; draw(); }, hide() { card.hidden = true; }, toggle() { card.hidden ? api.show() : api.hide(); }, refresh() { if (!card.hidden) draw(); }, isOpen: () => !card.hidden, card };
  return api;
}
