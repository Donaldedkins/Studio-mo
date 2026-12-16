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
export function createMonitor({ host, probe, device, enabled, renderActions = null }) {
  document.head.append(Object.assign(document.createElement('style'), { textContent: CSS }));
  const make = (tag, props = {}) => Object.assign(document.createElement(tag), props);
  const pill = make('button', { className: 'pill', title: 'Device, scene and health details' });
  const hint = make('div', { className: 'hint', hidden: true });
  const card = make('div', { className: 'card', hidden: true });
  const controls = make('div', { className: 'render-actions' });
  controls.style.cssText = 'display:flex;gap:6px;margin:4px 0';
  controls.hidden = true;
  host.replaceChildren(pill, controls, hint, card);
  let donutTab = 'ram';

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

  const PIE = { anora: '#b4f06a', other: '#ff8f5a', free: '#4fd8ff', rest: '#6f7f93' };
  /** Slices are [label, value, colour]; returns an SVG donut and its legend. */
  function donut(slices, centre) {
    const total = slices.reduce((n, x) => n + Math.max(0, x[1]), 0) || 1, r = 38, c = 2 * Math.PI * r;
    const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 100 100'); svg.style.cssText = 'width:96px;height:96px;flex:none';
    let offset = 0;
    for (const [, v, colour] of slices) {
      const len = Math.max(0, v) / total * c, ring = document.createElementNS(NS, 'circle');
      for (const [k, val] of [['cx', 50], ['cy', 50], ['r', r], ['fill', 'none'], ['stroke', colour], ['stroke-width', 14], ['stroke-dasharray', len + ' ' + (c - len)], ['stroke-dashoffset', -offset], ['transform', 'rotate(-90 50 50)']]) ring.setAttribute(k, val);
      svg.append(ring); offset += len;
    }
    const t = document.createElementNS(NS, 'text'); t.textContent = centre; t.setAttribute('x', 50); t.setAttribute('y', 55); t.setAttribute('text-anchor', 'middle'); t.setAttribute('fill', '#e6edf5'); t.setAttribute('font-size', 15);
    svg.append(t);
    const legend = make('div', {}); legend.style.cssText = 'flex:1;min-width:0;font-size:10px';
    for (const [label, v, colour] of slices) {
      const line = make('div', {}); line.style.cssText = 'display:flex;align-items:center;gap:5px;margin:2px 0';
      const dot = make('span', {}); dot.style.cssText = 'width:9px;height:9px;border-radius:2px;flex:none;background:' + colour;
      const text = make('span', { textContent: label + ' · ' + Math.round(Math.max(0, v) / total * 100) + '%' }); text.style.cssText = 'flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
      line.append(dot, text); legend.append(line);
    }
    const wrap = make('div', {}); wrap.style.cssText = 'display:flex;gap:8px;align-items:center;margin:4px 0'; wrap.append(svg, legend);
    return { wrap, legend };
  }
  function hardware(s) {
    card.append(make('b', { textContent: 'Hardware use' }));
    const tabs = make('div', {}); tabs.style.cssText = 'display:flex;gap:4px;margin:3px 0';
    for (const [id, name] of [['ram', 'RAM'], ['cpu', 'CPU'], ['battery', 'Battery'], ['gpu', 'GPU']]) {
      const b = make('button', { textContent: name, className: id === donutTab ? 'on' : '' }); b.style.cssText = 'flex:1;padding:3px;font-size:10px';
      b.onclick = e => { e.stopPropagation(); donutTab = id; paint(); }; tabs.append(b);
    }
    card.append(tabs);
    if (donutTab === 'ram') {
      if (!Number.isFinite(s.totalMB) || !Number.isFinite(s.availMB)) return card.append(make('div', { textContent: 'RAM is read only inside the Android app.' }));
      const app = Number.isFinite(s.appMB) ? s.appMB : 0, other = Math.max(0, s.totalMB - s.availMB - app);
      const d = donut([['Anora ' + gb(app), app, PIE.anora], ['Other apps + system ' + gb(other), other, PIE.other], ['Free ' + gb(s.availMB), s.availMB, PIE.free]], Math.round((s.totalMB - s.availMB) / s.totalMB * 100) + '%');
      card.append(d.wrap);
      if (other > s.totalMB * 0.45) card.append(make('div', { textContent: 'Other apps hold a lot of RAM. Close some from the Recents screen so Anora keeps priority.' }));
      else card.append(make('div', { textContent: 'Android does not let one app see which other apps use how much, so they are shown together.' }));
    } else if (donutTab === 'cpu') {
      if (!Number.isFinite(s.cpu)) return card.append(make('div', { textContent: 'CPU is read only inside the Android app.' }));
      const mine = Math.max(0, Math.min(100, s.cpu));
      card.append(donut([['Anora ' + mine + '%', mine, PIE.anora], ['Everything else / idle', 100 - mine, PIE.rest]], mine + '%').wrap);
      card.append(make('div', { textContent: 'Android hides other apps’ CPU use from apps, so only Anora’s share is exact.' }));
    } else if (donutTab === 'battery') {
      if (!Number.isFinite(s.battery)) return card.append(make('div', { textContent: 'Battery is read only inside the Android app.' }));
      card.append(donut([['Charge' + (s.charging ? ' (charging)' : ''), s.battery, s.battery > 20 ? PIE.anora : PIE.other], ['Used', 100 - s.battery, PIE.rest]], s.battery + '%').wrap);
      if (Number.isFinite(s.tempC)) card.append(make('div', { textContent: 'Battery temperature ' + s.tempC.toFixed(1) + ' °C' }));
    } else {
      card.append(make('div', { textContent: 'Android does not let apps read GPU load, so there is no GPU chart. Frame time under Viewport is the best sign of GPU strain.' }));
    }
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
    controls.hidden = !render || !renderActions;
    if (render && renderActions) {
      const conceal = make('button', { textContent: renderActions.concealed() ? 'Show render' : 'Conceal render' });
      conceal.onclick = e => { e.stopPropagation(); renderActions.conceal(); paint(); };
      const stop = make('button', { textContent: 'Cancel render' });
      stop.onclick = e => { e.stopPropagation(); renderActions.cancel(); };
      for (const b of [conceal, stop]) b.style.cssText = 'flex:1;padding:6px 8px;font-size:11px';
      controls.replaceChildren(conceal, stop);
    }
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
    hardware(s);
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
