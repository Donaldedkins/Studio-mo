// A 2D pad for drawing your own controller widget, one stroke at a time, in top, front or side view.
import { tidyStroke, strokeCopies, WIDGET_COLOURS } from './widgets.js';

const CSS = '#widgetPad{position:fixed;inset:0;z-index:60;background:#0b0e13f2;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;padding:8px;overflow:auto}#widgetPad .row{display:flex;gap:4px;flex-wrap:wrap;justify-content:center;max-width:420px}#widgetPad canvas{touch-action:none;background:#151a21;border:1px solid var(--line,#303947);border-radius:10px;width:min(92vw,52vh);height:min(92vw,52vh);flex:none}#widgetPad .swatch{width:28px;height:28px;padding:0;border-radius:50%}#widgetPad .swatch.on{outline:3px solid #fff}@media(orientation:landscape){#widgetPad{flex-direction:row;flex-wrap:wrap;align-content:center}#widgetPad .row{flex-direction:row;width:min(300px,40vw)}#widgetPad canvas{width:min(80vh,52vw);height:min(80vh,52vw)}}';

export function openDrawPad({ strokes = [], colour = WIDGET_COLOURS[0], assignTo = '', onSave, say = () => {} }) {
  if (!document.getElementById('widgetPadStyle')) document.head.append(Object.assign(document.createElement('style'), { id: 'widgetPadStyle', textContent: CSS }));
  const data = JSON.parse(JSON.stringify(strokes));
  const tool = { view: data.at(-1)?.view || 'top', curved: false, mirrorX: true, mirrorY: false, colour };
  let trace = null;
  const root = Object.assign(document.createElement('div'), { id: 'widgetPad' });
  const canvas = Object.assign(document.createElement('canvas'), { width: 640, height: 640 });
  const top = document.createElement('div'), bottom = document.createElement('div');
  top.className = bottom.className = 'row';
  root.append(top, canvas, bottom);
  document.body.append(root);
  const context = canvas.getContext('2d');
  const toScreen = ([u, v]) => [320 + u * 280, 320 - v * 280];

  function path(points, style, width) {
    context.beginPath();
    points.forEach((p, i) => { const [x, y] = toScreen(p); if (i) context.lineTo(x, y); else context.moveTo(x, y); });
    context.strokeStyle = style; context.lineWidth = width; context.lineJoin = context.lineCap = 'round';
    context.stroke();
  }
  function paint() {
    context.clearRect(0, 0, 640, 640);
    for (let i = -10; i <= 10; i++) path([[i / 10, -1], [i / 10, 1]], '#232b36', 1), path([[-1, i / 10], [1, i / 10]], '#232b36', 1);
    path([[0, -1], [0, 1]], tool.mirrorX ? '#b4f06a' : '#46546a', 2);
    path([[-1, 0], [1, 0]], tool.mirrorY ? '#b4f06a' : '#46546a', 2);
    for (const stroke of data) for (const line of strokeCopies(stroke)) path(line, stroke.view === tool.view ? tool.colour : '#566377', stroke.view === tool.view ? 5 : 2);
    if (trace) path(trace, '#ffffff', 3);
  }
  const button = (host, text, fn, on) => {
    const b = Object.assign(document.createElement('button'), { textContent: text, onclick: fn, className: on ? 'on' : '' });
    host.append(b);
    return b;
  };
  function controls() {
    top.replaceChildren(); bottom.replaceChildren();
    for (const [view, name] of [['top', 'Top view'], ['front', 'Front view'], ['side', 'Side view']]) button(top, name, () => { tool.view = view; controls(); }, tool.view === view);
    button(top, 'Straight', () => { tool.curved = false; controls(); }, !tool.curved);
    button(top, 'Curved', () => { tool.curved = true; controls(); }, tool.curved);
    button(top, 'Mirror ↔', () => { tool.mirrorX = !tool.mirrorX; controls(); }, tool.mirrorX);
    button(top, 'Mirror ↕', () => { tool.mirrorY = !tool.mirrorY; controls(); }, tool.mirrorY);
    for (const c of WIDGET_COLOURS) {
      const b = button(bottom, '', () => { tool.colour = c; controls(); });
      b.className = 'swatch' + (tool.colour === c ? ' on' : ''); b.style.setProperty('background', c, 'important'); b.setAttribute('aria-label', 'Colour ' + c);
    }
    button(bottom, 'Undo line', () => { data.pop(); paint(); });
    button(bottom, 'Clear', () => { data.length = 0; paint(); });
    button(bottom, 'Cancel', () => root.remove());
    const save = assign => () => {
      if (!data.length) return say('Draw a line first');
      root.remove();
      onSave({ strokes: data, colour: tool.colour, assign });
    };
    button(bottom, 'Save', save(false), !assignTo);
    if (assignTo) button(bottom, 'Save and assign to ' + assignTo, save(true), true);
    paint();
  }
  const at = e => {
    const box = canvas.getBoundingClientRect();
    return [(e.clientX - box.left) / box.width * 640, (e.clientY - box.top) / box.height * 640]
      .map((n, i) => Math.max(-1, Math.min(1, (i ? 320 - n : n - 320) / 280)));
  };
  canvas.addEventListener('pointerdown', e => { if (!e.isPrimary) return; canvas.setPointerCapture(e.pointerId); trace = [at(e)]; paint(); });
  canvas.addEventListener('pointermove', e => { if (trace && e.isPrimary) { trace.push(at(e)); paint(); } });
  canvas.addEventListener('pointerup', e => {
    if (!trace || !e.isPrimary) return;
    const stroke = tidyStroke(trace, tool);
    trace = null;
    const [a, b] = [stroke.points[0], stroke.points.at(-1)];
    if (stroke.closed || Math.hypot(a[0] - b[0], a[1] - b[1]) > 0.04) data.push({ ...stroke, view: tool.view });
    paint();
  });
  canvas.addEventListener('pointercancel', () => { trace = null; paint(); });
  controls();
}
