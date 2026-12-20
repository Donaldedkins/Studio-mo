// Texture tools for the Material tab: UV unwrap, retopologize and texture paint, plus the bits that keep them in the project.
import * as THREE from '../../lib/three.module.js';
import { smartUnwrap, boxUnwrap, distortion, uvForTriangles } from './uv.js';
import { retopologize } from './retopo.js';
import { createPaintBuffer, bufferFromRGBA, defaultTextureSize, BLEND } from './paint.js';
import { maxFaces, overLimitMessage } from '../modeling/limits.js';

/** Applies a per-corner UV layout to a freshly built geometry. Drops the layout if the mesh changed shape since it was made. */
export function applyCornerUV(M, geometry, o) {
  const uv = o.uvCorners;
  if (!uv) return;
  if (uv.length !== o.mesh.f.length || uv.some((f, i) => f.length !== o.mesh.f[i].length)) { o.uvCorners = null; return; }
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvForTriangles(o.mesh, uv, M.triangulate), 2));
}

const SLOTS = [['map', 'Colour'], ['roughnessMap', 'Roughness'], ['metalnessMap', 'Metallic'], ['emissiveMap', 'Emission']];
const hex = c => '#' + c.map(x => Math.round(x).toString(16).padStart(2, '0')).join('');
const unhex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));

export function createTextureTools(ctx) {
  const { M, state, say, ui, rebuild, history, dom, camera, gizmo, select, materialsOf, pickFiles, panel, hasRig, editable } = ctx;
  const t = {
    unwrap: { angle: 60, margin: 0.01 },
    retopo: { faces: 2000, hard: true, angle: 40, quads: false, passes: 5, unwrapAfter: true },
    paint: { on: false, slot: 'map', tool: 'brush', size: 1024, adjust: { hue: 0, saturation: 0, brightness: 0, contrast: 0 }, stats: '' },
    report: ''
  };
  const buffers = new Map();       // material.uuid + slot -> { buf, canvas, ctx2d, texture, material, slot, flipY }
  const painted = new WeakMap();   // object -> Set of slots that were painted (saved with the project)
  let stroking = null, lastUpload = 0, ray = new THREE.Raycaster();

  const meshOf = o => { let found = null; o.root.traverse(c => { if (!found && c.isMesh && !c.userData.helper) found = c; }); return found; };
  const commit = (o, before, after) => {
    const set = d => () => { o.mesh = M.clone(d.mesh); o.uvCorners = d.uv ? d.uv.map(f => f.map(p => p.slice())) : null; rebuild(o); ctx.ui(); };
    history.push(set(before), set(after));
  };
  const snap = o => ({ mesh: M.clone(o.mesh), uv: o.uvCorners ? o.uvCorners.map(f => f.map(p => p.slice())) : null });

  // ---------- UV unwrap ----------
  function runUnwrap(o, quiet) {
    const before = snap(o), r = smartUnwrap(o.mesh, { angle: t.unwrap.angle, margin: t.unwrap.margin });
    o.uvCorners = r.uv;
    rebuild(o);
    commit(o, before, snap(o));
    const d = distortion(o.mesh, r.uv);
    t.report = `UV unwrap: ${r.islands.length} islands, ${Math.round(r.coverage * 100)}% of the square used, stretch ${d.min.toFixed(2)}–${d.max.toFixed(2)} (1 is even).`;
    if (!quiet) say(t.report);
  }
  function runBox(o) {
    const before = snap(o);
    o.uvCorners = boxUnwrap(o.mesh).uv;
    rebuild(o); commit(o, before, snap(o));
    t.report = 'UVs reset to box projection (faces on opposite sides share texture space).';
    say(t.report);
  }

  // ---------- retopologize ----------
  function runRetopo(o) {
    if (hasRig(o)) return say('This shape has a rig. Retopologize it before rigging (the rig would lose its weights).');
    if (editable && ctx.editorBusy?.()) return say('Finish the current modelling tool first');
    const before = snap(o), faces = before.mesh.f.length;
    say(faces > 30000 ? 'Retopologizing a heavy mesh, this can take a few seconds…' : 'Retopologizing…');
    setTimeout(() => {
      try {
        const out = retopologize(before.mesh, { faces: t.retopo.faces, keepHardEdges: t.retopo.hard, hardAngle: t.retopo.angle, quads: t.retopo.quads, iterations: t.retopo.passes });
        if (out.f.length > maxFaces()) throw new Error(overLimitMessage(out.f.length));
        o.mesh = out; o.uvCorners = null;
        rebuild(o);
        if (t.retopo.unwrapAfter) { const r = smartUnwrap(o.mesh, { angle: t.unwrap.angle, margin: t.unwrap.margin }); o.uvCorners = r.uv; rebuild(o); }
        commit(o, before, snap(o));
        const tris = out.f.filter(f => f.length === 3).length, quads = out.f.filter(f => f.length === 4).length;
        t.report = `Retopologized: ${faces.toLocaleString()} → ${out.f.length.toLocaleString()} polygons (${quads} quads, ${tris} triangles)` + (t.retopo.unwrapAfter ? ', UVs unwrapped.' : '.');
        say(t.report);
      } catch (e) { o.mesh = before.mesh; o.uvCorners = before.uv; rebuild(o); say('Retopologize failed: ' + e.message); }
      ctx.ui();
    }, 30);
  }

  // ---------- texture paint ----------
  const canvasOf = size => { const c = document.createElement('canvas'); c.width = c.height = size; return c; };
  function entryFor(o, hit) {
    const mat = [].concat(hit.object.material)[0];
    const key = mat.uuid + ':' + t.paint.slot;
    if (buffers.has(key)) return buffers.get(key);
    const slot = t.paint.slot, size = t.paint.size, canvas = canvasOf(size), c2 = canvas.getContext('2d', { willReadFrequently: true });
    const existing = mat[slot]?.image;
    let flipY = o.kind !== 'model';
    let buf;
    if (existing && (existing.width || existing.videoWidth)) {
      c2.drawImage(existing, 0, 0, size, size);
      flipY = mat[slot].flipY;
      const d = c2.getImageData(0, 0, size, size);
      buf = bufferFromRGBA(size, size, d.data);
    } else {
      // Start from the colour the material already shows, so painting does not change its look.
      const base = slot === 'map' ? mat.color.getHexString(THREE.SRGBColorSpace).match(/../g).map(h => parseInt(h, 16))
        : slot === 'roughnessMap' ? Array(3).fill(Math.round((mat.roughness ?? 0.5) * 255))
        : slot === 'metalnessMap' ? Array(3).fill(Math.round((mat.metalness ?? 0) * 255)) : [0, 0, 0];
      buf = createPaintBuffer(size, [...base, 255]);
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.flipY = flipY;
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    if (slot === 'map' || slot === 'emissiveMap') texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    mat[slot] = texture;
    if (slot === 'map') mat.color.set(0xffffff);
    if (slot === 'roughnessMap') mat.roughness = 1;
    if (slot === 'metalnessMap') mat.metalness = 1;
    if (slot === 'emissiveMap') { mat.emissive.set(0xffffff); mat.emissiveIntensity = Math.max(mat.emissiveIntensity || 0, 1); }
    mat.needsUpdate = true;
    const entry = { buf, canvas, c2, texture, material: mat, slot, flipY, image: null };
    entry.upload = full => {
      const img = new ImageData(new Uint8ClampedArray(buf.data.buffer, buf.data.byteOffset, buf.data.length), buf.width, buf.height);
      if (full || !buf.dirty) c2.putImageData(img, 0, 0);
      else { const [x0, y0, x1, y1] = buf.dirty; c2.putImageData(img, 0, 0, x0, y0, x1 - x0 + 1, y1 - y0 + 1); }
      buf.dirty = null;
      texture.needsUpdate = true;
    };
    entry.upload(true);
    buffers.set(key, entry);
    if (!painted.has(o)) painted.set(o, new Set());
    return entry;
  }
  const texel = (entry, uv) => [uv.x * entry.buf.width, (entry.flipY ? 1 - uv.y : uv.y) * entry.buf.height];
  function hitAt(e, o) {
    const r = dom.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2), camera);
    return ray.intersectObject(o.root, true).find(h => h.object.isMesh && !h.object.userData.helper && h.object.visible && h.uv);
  }
  function active() {
    const o = state.selected;
    return t.paint.on && state.tab === 'Material' && o && (o.kind === 'prim' || o.kind === 'model') && o.root.visible ? o : null;
  }
  function paintAt(entry, hit, first) {
    const [x, y] = texel(entry, hit.uv);
    const jump = entry.buf.last && Math.hypot(x - entry.buf.last[0], y - entry.buf.last[1]) > entry.buf.width * 0.12;
    if (jump) entry.buf.last = null;
    entry.buf.stroke(x, y, 1);
    const now = performance.now();
    if (now - lastUpload > 60) { lastUpload = now; entry.upload(false); }
  }
  dom.addEventListener('pointerdown', e => {
    const o = active();
    if (!o) return;
    if (!e.isPrimary) { if (stroking) endStroke(); return; }
    const hit = hitAt(e, o);
    if (!hit) return;
    if (!o.uvCorners && o.kind === 'prim' && !o.imageMesh) { runUnwrap(o, true); say('Painting needs a UV layout, so the shape was unwrapped first.'); return e.stopImmediatePropagation(); }
    const entry = entryFor(o, hit);
    e.stopImmediatePropagation();
    e.preventDefault();
    if (t.paint.tool === 'pick') { const [x, y] = texel(entry, hit.uv), c = entry.buf.pick(x, y); entry.buf.options.color = c.slice(0, 3); ctx.ui(); return; }
    if (t.paint.tool === 'fill') {
      const [x, y] = texel(entry, hit.uv), before = true;
      entry.buf.fill(x, y); entry.upload(true); pushUndo(entry, o);
      return;
    }
    ctx.orbit.enabled = false;
    stroking = { entry, o };
    entry.buf.begin();
    paintAt(entry, hit, true);
  }, { capture: true });
  dom.addEventListener('pointermove', e => {
    if (!stroking) return;
    e.stopImmediatePropagation();
    const hit = hitAt(e, stroking.o);
    if (hit) paintAt(stroking.entry, hit, false); else stroking.entry.buf.last = null;
  }, { capture: true });
  const endStroke = () => {
    if (!stroking) return;
    const { entry, o } = stroking;
    stroking = null;
    ctx.orbit.enabled = true;
    if (entry.buf.end()) { entry.upload(false); pushUndo(entry, o, true); }
  };
  dom.addEventListener('pointerup', endStroke, { capture: true });
  dom.addEventListener('pointercancel', endStroke, { capture: true });
  // The buffer keeps its own undo steps; this ties them to Anora's Undo / Redo.
  function pushUndo(entry, o) {
    entry.upload(true);
    (painted.get(o) || painted.set(o, new Set()).get(o)).add(entry.slot);
    history.push(() => { entry.buf.undo(); entry.upload(true); }, () => { entry.buf.redo(); entry.upload(true); });
  }
  const currentEntry = o => { const m = meshOf(o); if (!m) return null; return buffers.get([].concat(m.material)[0].uuid + ':' + t.paint.slot) || null; };
  function ensureEntry(o) {
    const m = meshOf(o);
    if (!m) return null;
    if (!o.uvCorners && o.kind === 'prim' && !o.imageMesh) { runUnwrap(o, true); }
    const hit = { object: m };
    return entryFor(o, hit);
  }
  function loadPicture(o) {
    pickFiles(false, async ([file]) => {
      const entry = ensureEntry(o);
      if (!entry) return;
      const url = URL.createObjectURL(file);
      try {
        const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Could not read that picture')); i.src = url; });
        const c = canvasOf(entry.buf.width), c2 = c.getContext('2d', { willReadFrequently: true });
        c2.drawImage(img, 0, 0, c.width, c.height);
        entry.buf.snapshot();
        entry.buf.data.set(c2.getImageData(0, 0, c.width, c.height).data);
        entry.buf.version++;
        pushUndo(entry, o);
        say('Picture loaded into the ' + SLOTS.find(s => s[0] === t.paint.slot)[1].toLowerCase() + ' texture');
      } catch (e) { say(e.message); } finally { URL.revokeObjectURL(url); }
    }, ['png', 'jpg', 'jpeg', 'webp']);
  }

  /** Called from ui(): paint mode stops when the tab or the selection changes. */
  t.sync = () => { if (t.paint.on && !active()) { endStroke(); t.paint.on = false; } };
  t.isPainting = () => !!active();

  // ---------- panel ----------
  t.page = ({ title, note, button, toggle, slider, choose }, o) => {
    if (!o || !(o.kind === 'prim' || o.kind === 'model')) return;
    const prim = o.kind === 'prim';
    title('UV unwrap');
    if (prim) {
      slider('Island angle limit', t.unwrap, 'angle', 10, 89, 1);
      slider('Island margin', t.unwrap, 'margin', 0, 0.05, 0.005);
      button('Unwrap (smart)', () => { try { runUnwrap(o); ui(); } catch (e) { say('Unwrap failed: ' + e.message); } });
      button('Reset to box projection', () => { runBox(o); ui(); });
      note(t.report.startsWith('UV') ? t.report : (o.uvCorners ? 'This shape has its own UV layout.' : 'No UV layout yet: shapes use a box projection until you unwrap.'));
    } else note('Imported models keep the UVs they came with.');

    if (prim) {
      title('Retopologize');
      slider('Target polygons', t.retopo, 'faces', 100, Math.min(maxFaces(), 100000), 100);
      toggle('Keep hard edges', t.retopo, 'hard');
      if (t.retopo.hard) slider('Hard edge angle', t.retopo, 'angle', 10, 80, 1);
      toggle('Make quads where possible', t.retopo, 'quads');
      slider('Quality passes', t.retopo, 'passes', 2, 8, 1);
      toggle('Unwrap UVs afterwards', t.retopo, 'unwrapAfter');
      button('Retopologize', () => runRetopo(o));
      note(`Current mesh: ${o.mesh.f.length.toLocaleString()} polygons (limit ${maxFaces().toLocaleString()}). Even polygons mean the texture stretches less.`);
    }

    title('Texture paint');
    toggle('Paint mode', t.paint, 'on', () => {
      if (t.paint.on) { gizmo.detach(); say('Paint mode: drag on the shape to paint. Two fingers (or off the shape) orbit.'); }
      else { endStroke(); select(o); }
      ui();
    });
    if (!t.paint.on) return note('Turn on Paint mode to draw straight onto the shape. Shapes are unwrapped automatically the first time.');
    choose(SLOTS.map(([k, n]) => [k, n]), t.paint.slot, v => { t.paint.slot = v; ui(); });
    choose([['brush', 'Brush'], ['fill', 'Fill area'], ['pick', 'Pick colour']], t.paint.tool, v => { t.paint.tool = v; ui(); });
    const entry = ensureEntry(o);
    if (!entry) return note('This object has no mesh to paint.');
    const opt = entry.buf.options;
    const row = document.createElement('label');
    row.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:8px;margin:6px 0;font-size:12px';
    const swatch = document.createElement('input'); swatch.type = 'color'; swatch.value = hex(opt.color); swatch.style.cssText = 'width:64px;height:30px;border:0;padding:0;background:none';
    swatch.oninput = () => { opt.color = unhex(swatch.value); };
    row.append(Object.assign(document.createElement('span'), { textContent: 'Colour' }), swatch);
    panel.append(row);
    slider('Brush size (texture px)', opt, 'size', 2, 300, 1);
    slider('Hardness', opt, 'hardness', 0, 1, 0.01);
    slider('Opacity', opt, 'opacity', 0.05, 1, 0.01);
    slider('Flow', opt, 'flow', 0.05, 1, 0.01);
    choose(BLEND.map(b => [b, b[0].toUpperCase() + b.slice(1)]), opt.blend, v => { opt.blend = v; });
    button('Undo', () => ctx.undo());
    title('Modify the texture');
    const a = t.paint.adjust;
    slider('Hue', a, 'hue', -180, 180, 1);
    slider('Saturation', a, 'saturation', -1, 1, 0.05);
    slider('Brightness', a, 'brightness', -0.5, 0.5, 0.02);
    slider('Contrast', a, 'contrast', -0.8, 0.8, 0.05);
    button('Apply to texture', () => { entry.buf.adjust(a); pushUndo(entry, o); Object.assign(a, { hue: 0, saturation: 0, brightness: 0, contrast: 0 }); ui(); });
    button('Invert colours', () => { entry.buf.adjust({ invert: true }); pushUndo(entry, o); });
    button('Fill whole texture with colour', () => { entry.buf.clear([...opt.color, 255]); pushUndo(entry, o); });
    button('Load a picture into the texture…', () => loadPicture(o));
    const sizes = [[512, '512 px'], [1024, '1024 px'], [2048, '2048 px']].concat((navigator.deviceMemory || 4) > 6 ? [[4096, '4096 px (high memory)']] : []);
    note('Texture size (applies to textures created from now on)');
    panel.append(choose(sizes, t.paint.size, v => { t.paint.size = Number(v); }));
    note(`Texture ${entry.buf.width}×${entry.buf.height}. The device default is ${defaultTextureSize(navigator.deviceMemory)} px. Bigger textures use more memory and make each stroke slower.`);
  };

  // ---------- project save / load (shapes only) ----------
  t.pack = o => {
    if (!o.uvCorners && !painted.get(o)?.size) return undefined;
    const out = {};
    if (o.uvCorners) out.uv = o.uvCorners.map(f => f.flat().map(x => Math.round(x * 1e5) / 1e5));
    const mat = [].concat(meshOf(o)?.material || [])[0];
    for (const slot of painted.get(o) || []) {
      const e = mat && buffers.get(mat.uuid + ':' + slot), canvas = e?.canvas || mat?.[slot]?.image;
      if (canvas?.toDataURL) { try { (out.paint ||= {})[slot] = { png: canvas.toDataURL('image/png'), flipY: e ? e.flipY : mat[slot].flipY }; } catch { /* too large for this device */ } }
    }
    return out;
  };
  t.unpack = (o, data) => {
    if (!data) return;
    if (data.uv) { o.uvCorners = data.uv.map(f => { const c = []; for (let i = 0; i < f.length; i += 2) c.push([f[i], f[i + 1]]); return c; }); rebuild(o); }
    for (const [slot, p] of Object.entries(data.paint || {})) {
      const img = new Image();
      img.onload = () => {
        const mat = [].concat(meshOf(o)?.material || [])[0];
        if (!mat) return;
        const canvas = canvasOf(img.width); canvas.getContext('2d').drawImage(img, 0, 0);
        const tex = new THREE.CanvasTexture(canvas); tex.flipY = p.flipY !== false; tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        if (slot === 'map' || slot === 'emissiveMap') tex.colorSpace = THREE.SRGBColorSpace;
        mat[slot] = tex;
        if (slot === 'map') mat.color.set(0xffffff); if (slot === 'roughnessMap') mat.roughness = 1; if (slot === 'metalnessMap') mat.metalness = 1;
        if (slot === 'emissiveMap') mat.emissive.set(0xffffff);
        mat.needsUpdate = true;
        if (!painted.has(o)) painted.set(o, new Set());
        painted.get(o).add(slot);
      };
      img.src = p.png;
    }
  };
  return t;
}
