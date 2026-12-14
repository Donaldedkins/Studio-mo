// The small pop-up shown after a long press, and the sheets opened from it.
import { longPress } from './longpress.js';

const el = (tag, props = {}, ...children) => { const n = Object.assign(document.createElement(tag), props); n.append(...children); return n; };
let layer = null;

export function closeSheet() { layer?.remove(); layer = null; }

function open(title, body) {
  closeSheet();
  layer = el('div', { className: 'om-layer' });
  const card = el('div', { className: 'om-card' }, el('h3', { textContent: title }), ...body);
  layer.append(card);
  const opened = performance.now();
  layer.addEventListener('pointerdown', e => { if (e.target === layer && performance.now() - opened > 300) closeSheet(); });
  document.body.append(layer);
  return card;
}

/** items: {label, run} and, for delete, {hold} which runs at once on a long press. */
export function showMenu(title, items) {
  open(title, items.map(item => {
    const b = el('button', { textContent: item.label });
    if (item.hold) longPress(b, () => { closeSheet(); item.hold(); }, { ms: 600 });
    b.addEventListener('click', () => { closeSheet(); item.run(); });
    return b;
  }));
}

export function confirmSheet(question, yes) {
  open(question, [
    el('button', { textContent: 'Yes', className: 'om-danger', onclick: () => { closeSheet(); yes(); } }),
    el('button', { textContent: 'No', onclick: closeSheet }),
  ]);
}

/** fields: {label, type: 'text'|'number'|'color'|'checkbox', value, step, set(value)} or {label, run}. */
export function showForm(title, fields, done) {
  const rows = fields.map(f => {
    if (f.run) return el('button', { textContent: f.label, onclick: () => { closeSheet(); done?.(); f.run(); } });
    const input = el('input', { type: f.type, step: f.step ?? 'any' });
    if (f.type === 'checkbox') input.checked = f.value; else input.value = f.value;
    input.addEventListener('change', () => {
      if (f.type === 'number') { const v = parseFloat(input.value); if (Number.isFinite(v)) f.set(v); }
      else f.set(f.type === 'checkbox' ? input.checked : input.value);
    });
    return el('label', {}, el('span', { textContent: f.label }), input);
  });
  open(title, [...rows, el('button', { textContent: 'Done', onclick: () => { closeSheet(); done?.(); } })]);
}
