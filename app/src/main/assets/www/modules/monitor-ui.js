// The small overlay: a one-line pill, a hint that appears when something matters, and a detail card on tap.
import { diagnose, createAdvisor, overall, short, gb } from './monitor.js';

const COLOURS = { good: '#4cd964', fair: '#4aa3ff', risky: '#ff9f1a', critical: '#ff453a' };
const THERMAL = ['normal', 'light', 'moderate', 'severe', 'critical', 'emergency', 'shutdown'];
const CSS = `
#stats{z-index:9!important;display:flex;flex-direction:column;align-items:center;gap:4px;width:max-content;max-width:min(340px,92vw);text-shadow:none!important;pointer-events:none}
#stats[hidden]{display:none!important}
#stats button,#stats .card,#stats .hint{pointer-events:auto;background:#141920e8;border:1px solid #3b4653;border-radius:9px;color:#d5deea}
#stats button.pill{padding:3px 9px;font-size:10px;line-height:14px;white-space:nowrap;font-variant-numeric:tabular-nums}
#stats .dot{display:inline-block;width:7px;height:7px;border-radius:50%;margin-right:5px}
#stats .hint{padding:6px 10px;font-size:11px;line-height:1.35;border-left-width:4px;text-align:left}
#stats .card{padding:8px 10px;font-size:10px;line-height:1.5;width:min(300px,86vw);max-height:46vh;overflow:auto;overscroll-behavior:contain;touch-action:pan-y}
#stats .card b{display:block;margin:5px 0 1px;color:#b4f06a;font-size:9px;letter-spacing:.12em;text-transform:uppercase}
#stats .card b:first-child{margin-top:0}
#stats .row{display:flex;justify-content:space-between;gap:12px}
#stats .row span:first-child{color:#8d9cad}
`;

/**
 * probe() returns the page's readings: { scene, tab, dof, shadows, quality, glLost, busy, engine, unsavedMinutes }.
 * device() returns the Android readings, or null in a plain browser.
 */
export function createMonitor({ host, probe, device, enabled }) {
  document.head.append(Object.assign(document.createElement('style'), { textContent: CSS }));
  const make = (tag, props = {}) => Object.assign(document.createElement(tag), props);
  const pill = make('button', { className: 'pill', title: 'Device, scene and health details' });
  const hint = make('div', { className: 'hint', hidden: true });
  const card = make('div', { className: 'card', hidden: true });
  host.replaceChildren(pill, hint, card);

  const history = [], advise = createAdvisor();
  let frames = 0, since = performance.now(), hintTimer, render = null, last = { issues: [], sample: null };
  try { card.hidden = localStorage.getItem('anora.monitorOpen') !== '1'; } catch {}

  pill.onclick = () => {
    card.hidden = !card.hidden;
    try { localStorage.setItem('anora.monitorOpen', card.hidden ? '0' : '1'); } catch {}
    paint();
  };
  hint.onclick = () => { hint.hidden = true; };

  function showHint(message) {
    if (!message) return;
    hint.dataset.issue = message.kind === 'issue' ? message.id : '';
    hint.textContent = (message.kind === 'tip' ? 'Tip · ' : message.short + ' — ') + message.advice;
    hint.style.borderLeftColor = message.kind === 'tip' ? '#b4f06a' : COLOURS[message.level];
    hint.hidden = false;
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => { hint.hidden = true; }, message.level === 'critical' ? 20000 : 9000);
  }

  function sample() {
    const now = performance.now(), elapsed = now - since;
    const fps = Math.round(frames * 1000 / elapsed);
    frames = 0; since = now;
    host.hidden = !enabled();
    if (document.hidden || elapsed > 5000) return;   // just woke up: the count means nothing
    let phone = null;
    try { phone = device(); } catch {}
    const page = probe();
    const current = { at: now, ...phone, ...page, fps: page.busy ? NaN : fps, heapMB: performance.memory ? performance.memory.usedJSHeapSize / 1048576 : undefined };
    history.push(current);
    if (history.length > 150) history.shift();
    const issues = diagnose(history);
    last = { issues, sample: current };
    // A warning goes away as soon as its problem does.
    if (hint.dataset.issue && !issues.some(i => i.id === hint.dataset.issue)) hint.hidden = true;
    if (!host.hidden) showHint(advise(issues, current));
    paint();
  }

  function paint() {
    const s = last.sample;
    if (!s || host.hidden) return;
    const level = overall(last.issues), scene = s.scene;
    const head = render
      ? `Rendering ${render.done}/${render.total}${render.left ? ' · ' + render.left + ' left' : ''}`
      : `${Number.isFinite(s.fps) ? s.fps + ' fps' : 'busy'} · ${short(scene.tris)} tris`;
    const extra = level === 'good' ? (Number.isFinite(s.battery) ? ` · ${s.charging ? '⚡' : ''}${s.battery}%` : '') : ` · ${last.issues[0].short}`;
    const dot = make('span', { className: 'dot' });
    dot.style.background = COLOURS[level];
    const word = make('strong', { textContent: level });
    word.style.color = COLOURS[level];
    pill.replaceChildren(dot, word, ' · ' + head + extra);
    if (card.hidden) return;

    const scroll = card.scrollTop;
    card.replaceChildren();
    const section = text => card.append(make('b', { textContent: text }));
    const row = (name, value) => {
      if (value === undefined || value === null || value === '') return;
      const line = make('div', { className: 'row' });
      line.append(make('span', { textContent: name }), make('span', { textContent: value }));
      card.append(line);
    };
    section('Health');
    if (!last.issues.length) card.append(make('div', { textContent: 'Everything looks fine.' }));
    for (const issue of last.issues.slice(0, 4)) {
      const line = make('div', { textContent: `● ${issue.short}. ${issue.advice}` });
      line.style.color = COLOURS[issue.level];
      card.append(line);
    }
    section('Device');
    row('Model', s.model);
    row('Anora memory', Number.isFinite(s.appMB) ? gb(s.appMB) : undefined);
    row('Phone RAM free', Number.isFinite(s.availMB) ? `${gb(s.availMB)} of ${gb(s.totalMB)}` : undefined);
    row('Script memory', s.heapMB ? gb(s.heapMB) : undefined);
    row('App CPU', Number.isFinite(s.cpu) ? `${s.cpu}% of ${s.cores} cores` : undefined);
    row('Temperature', Number.isFinite(s.tempC) ? s.tempC.toFixed(1) + ' °C (battery)' : undefined);
    row('Throttling', Number.isFinite(s.thermal) && s.thermal >= 0 ? THERMAL[s.thermal] : undefined);
    row('Battery', Number.isFinite(s.battery) ? `${s.battery}%${s.charging ? ' charging' : ''}` : undefined);
    row('Free storage', Number.isFinite(s.freeMB) ? gb(s.freeMB) : undefined);
    if (!device()) card.append(make('div', { textContent: 'Heat, RAM and storage are read only inside the Android app.' }));
    section('Scene');
    row('Objects', `${scene.objects} (${scene.hidden} hidden)`);
    row('Triangles · vertices', `${short(scene.tris)} · ${short(scene.verts)}`);
    row('Meshes · materials', `${scene.meshes} · ${scene.materials}`);
    row('Textures', scene.textures);
    row('Cameras', scene.cameras);
    row('Keyframes', scene.keys);
    row('Timeline', scene.timeline);
    row('Heaviest', scene.heaviest ? `${scene.heaviest.name} · ${short(scene.heaviest.tris)}` : undefined);
    section('Viewport');
    row('Renderer', s.engine);
    row('Size', scene.viewport);
    row('Frame time', s.fps > 0 ? (1000 / s.fps).toFixed(0) + ' ms' : undefined);
    card.scrollTop = scroll;
  }

  setInterval(sample, 1000);
  let renderStart = 0;
  return {
    /** Call once per drawn viewport frame. */
    frame() { frames++; },
    /** Progress of an export; pass nothing when it ends. */
    progress(done, total) {
      if (!total) { render = null; since = performance.now(); frames = 0; return; }
      if (!render || done <= 1) renderStart = performance.now();
      const seconds = done > 1 ? (performance.now() - renderStart) / 1000 / (done - 1) * (total - done) : 0;
      render = { done, total, left: seconds >= 60 ? Math.ceil(seconds / 60) + ' min' : seconds >= 1 ? Math.ceil(seconds) + ' s' : '' };
      paint();
    },
    sample,
  };
}
