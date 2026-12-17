// Chroma key panel for image and video planes (Corridor Key style controls). Shown in the Material tab when a plane is selected.
import { KEY_DEFAULTS, VIEWS, installKey, syncKey, addHint, autoHint, estimateKeyColor } from './keyer.js';

const hex = c => '#' + c.map(v => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('');
const unhex = s => [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16) / 255);

function grab(o, maxSide = 512) {
  const src = o.video || o.root.material.map?.image;
  const w0 = src?.videoWidth || src?.naturalWidth || src?.width, h0 = src?.videoHeight || src?.naturalHeight || src?.height;
  if (!w0) throw new Error('The picture is not ready yet');
  const k = Math.min(1, maxSide / Math.max(w0, h0)), w = Math.round(w0 * k), h = Math.round(h0 * k);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(src, 0, 0, w, h);
  return { rgba: g.getImageData(0, 0, w, h).data, w, h };
}
const seek = (v, t) => new Promise(ok => { const done = () => { v.removeEventListener('seeked', done); ok(); }; v.addEventListener('seeked', done); v.currentTime = t; });

export function createKeyPanel({ say, pickFiles, ui, importFiles }) {
  const ctxFrames = { n: 5 };
  async function learn(o, prior) {
    const frames = [];
    if (o.video) {
      const v = o.video, keep = v.currentTime, wasPaused = v.paused;
      v.pause();
      const n = Math.max(1, Math.round(ctxFrames.n));
      for (let i = 0; i < n; i++) { await seek(v, (v.duration || 0) * (i + 0.5) / n); frames.push(grab(o, 256)); }
      await seek(v, keep); if (!wasPaused) v.play();
    } else frames.push(grab(o, 256));
    const k = estimateKeyColor(frames, prior);
    if (!k) return say('Could not find a clear ' + prior + ' screen in the picture');
    o.key.key = k; syncKey(o); say('Key colour learned from ' + frames.length + ' frame(s)');
  }
  function hintHere(o) {
    const f = grab(o, 256), a = autoHint(f.rgba, f.w, f.h, { ...KEY_DEFAULTS, ...o.key });
    addHint(o, o.video ? o.video.currentTime : 0, a, f.w, f.h);
    o.key.hintStrength ||= 0.8; syncKey(o); say('Hint frame set (' + o.keyHints.length + ' total)');
  }
  function importHint(o) {
    pickFiles(false, async ([file]) => {
      const url = URL.createObjectURL(file), img = new Image(); img.src = url; await img.decode();
      const c = document.createElement('canvas'); c.width = Math.min(512, img.naturalWidth); c.height = Math.round(c.width * img.naturalHeight / img.naturalWidth);
      const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, c.width, c.height);
      const px = g.getImageData(0, 0, c.width, c.height).data, a = new Float32Array(c.width * c.height);
      for (let i = 0; i < a.length; i++) a[i] = (0.2126 * px[i * 4] + 0.7152 * px[i * 4 + 1] + 0.0722 * px[i * 4 + 2]) / 255;
      URL.revokeObjectURL(url);
      addHint(o, o.video ? o.video.currentTime : 0, a, c.width, c.height); ui();
    }, ['png', 'jpg', 'jpeg', 'webp', 'bmp']);
  }

  return function panel(h, o) {
    const { title, note, button, toggle, slider, choose } = h;
    installKey(o);
    const k = o.key, sync = () => syncKey(o);
    title('Chroma key · Corridor Key');
    toggle('Key this ' + (o.video ? 'video' : 'image'), k, 'on', sync);
    if (!k.on) return note('Turn the key on to remove a green or blue screen from this plane.');
    note('Engine: Corridor Key controls on a built-in offline keyer. The neural Corridor Key model is not bundled yet; the controls below will drive it when it is.');
    title('Key colour');
    button('Green screen', () => { k.key = [0, 0.8, 0.2]; sync(); ui(); });
    button('Blue screen', () => { k.key = [0.1, 0.3, 0.9]; sync(); ui(); });
    const color = document.createElement('input'); color.type = 'color'; color.value = hex(k.key); color.oninput = () => { k.key = unhex(color.value); sync(); };
    h.panel.append(color);
    button('Learn colour from picture', () => learn(o, k.key[2] > k.key[1] ? 'blue' : 'green').then(ui).catch(e => say(e.message)));
    if (o.video) { slider('Context frames sampled', ctxFrames, 'n', 1, 12, 1); note('Context frames are spread across the clip; the key colour is the median screen colour over them.'); }
    title('Hint (rough matte)');
    button('Hint from this ' + (o.video ? 'frame' : 'image'), () => { try { hintHere(o); ui(); } catch (e) { say(e.message); } });
    button('Import hint matte…', () => importHint(o));
    if (o.keyHints?.length) button('Clear hints (' + o.keyHints.length + ')', () => { o.keyHints = []; sync(); ui(); });
    note(o.video ? 'Set hints on several frames; each frame uses the nearest hint in time.' : 'A hint tells the keyer where the subject is, so edges and hair are kept while stray screen colour is dropped.');
    if (o.keyHints?.length) slider('Hint strength', k, 'hintStrength', 0, 1, 0.05, sync);
    title('Matte');
    slider('Tolerance', k, 'tolerance', 0, 0.5, 0.01, sync);
    slider('Softness', k, 'softness', 0, 0.5, 0.01, sync);
    slider('Clip black', k, 'clipBlack', 0, 0.99, 0.01, sync);
    slider('Clip white', k, 'clipWhite', 0.01, 1, 0.01, sync);
    slider('Matte gamma', k, 'matteGamma', 0.2, 3, 0.05, sync);
    slider('Grow / shrink (px)', k, 'grow', -6, 6, 0.5, sync);
    slider('Feather (px)', k, 'feather', 0, 8, 0.5, sync);
    slider('Despeckle', k, 'despeckle', 0, 0.8, 0.05, sync);
    title('Despill');
    slider('Despill strength', k, 'despill', 0, 1, 0.05, sync);
    slider('Spill limit (average ↔ max)', k, 'spillMode', 0, 1, 0.05, sync);
    slider('Restore brightness', k, 'lumaRestore', 0, 1, 0.05, sync);
    slider('Edge decontaminate', k, 'decontaminate', 0, 1, 0.05, sync);
    slider('Input gamma', k, 'inputGamma', 0.4, 2.5, 0.05, sync);
    title('View');
    button('Final', () => { k.view = 0; sync(); ui(); }, k.view === 0);
    button('Black and white matte', () => { k.view = 1; sync(); ui(); }, k.view === 1);
    button('Over checkerboard', () => { k.view = 4; sync(); ui(); }, k.view === 4);
    choose(VIEWS.map((v, i) => [i, v]), k.view, v => { k.view = +v; sync(); ui(); });
    button('Reset key settings', () => { const on = k.on; Object.assign(k, KEY_DEFAULTS, { on }); o.keyHints = []; sync(); ui(); });
    note('Keyed planes show in Anora Original renders. The viewport view mode is for checking only; return to Final before rendering.');
  };
}
