// Touch mesh editing: pick points, edges or faces, move them with T/S/R, run live tools.
import * as THREE from 'three';
import * as M from './mesh.js';
import { maxFaces, overLimitMessage } from './modules/modeling/limits.js';
import { BEVEL_SLIDERS, applyBevelValues } from './modules/modeling/bevel.js';

export function createEditor({ camera, canvas, gizmo, say, rebuild, history, ui }) {
  const ed = { o: null, mode: 'face', sel: new Set(), op: null };
  const flat = (color, extra) => ({ color, depthWrite: false, toneMapped: false, ...extra });
  const group = new THREE.Group(), pivot = new THREE.Object3D();
  const wire = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial(flat(0x111111, { polygonOffset: false })));
  const hot = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial(flat(0xffa31a, { depthTest: false })));
  const dots = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial(flat(0xffffff, { vertexColors: true, size: 11, sizeAttenuation: false })));
  const fill = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial(flat(0xff8800,
    { transparent: true, opacity: 0.45, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })));
  for (const x of [group, wire, hot, dots, fill]) { x.userData.helper = true; x.raycast = () => {}; }
  // Drawn after the solid mesh, or the mesh would paint over them.
  [wire, fill, hot, dots].forEach((x, i) => x.renderOrder = i + 1);
  group.add(fill, wire, hot, dots, pivot);

  const setPositions = (obj, pos, colors) => {
    obj.geometry.dispose();
    obj.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    if (colors) obj.geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  };
  const mesh = () => ed.o.mesh;

  ed.verts = () => {
    const m = mesh();
    if (ed.mode === 'vertex') return new Set(ed.sel);
    if (ed.mode === 'face') return new Set([...ed.sel].flatMap(i => m.f[i]));
    const edges = M.edgesOf(m);
    return new Set([...ed.sel].flatMap(k => [edges.get(k).a, edges.get(k).b]));
  };
  ed.faces = () => {
    if (ed.mode === 'face') return new Set(ed.sel);
    const v = ed.verts();
    return new Set(mesh().f.flatMap((f, i) => f.every(x => v.has(x)) ? [i] : []));
  };
  ed.edges = () => {
    const m = mesh();
    if (ed.mode === 'edge') return new Set(ed.sel);
    if (ed.mode === 'face') return new Set([...ed.sel].flatMap(i => m.f[i].map((a, j) => M.edgeKey(a, m.f[i][(j + 1) % m.f[i].length]))));
    const v = ed.verts();
    return new Set([...M.edgesOf(m)].filter(([, e]) => v.has(e.a) && v.has(e.b)).map(([k]) => k));
  };

  ed.draw = () => {
    if (!ed.o) return;
    const m = mesh(), edges = M.edgesOf(m), chosen = ed.edges(), v = ed.verts();
    const all = [], lit = [], face = [];
    for (const [k, e] of edges) (chosen.has(k) ? lit : all).push(...m.v[e.a], ...m.v[e.b]);
    for (const i of ed.faces()) for (const t of M.triangulate(m, m.f[i])) for (const x of t) face.push(...m.v[x]);
    setPositions(wire, all);
    setPositions(hot, lit);
    setPositions(fill, face);
    dots.visible = ed.mode === 'vertex';
    if (dots.visible) setPositions(dots, m.v.flat(), m.v.flatMap((p, i) => v.has(i) ? [1, 0.55, 0] : [0.05, 0.05, 0.05]));
  };

  // Puts the T/S/R handles on the middle of the selection (faces: blue arrow follows the face).
  ed.place = () => {
    if (gizmo.dragging) return;
    gizmo.detach();
    if (!ed.o || ed.op || !ed.sel.size) return;
    const m = mesh(), v = ed.verts(), c = new THREE.Vector3(), n = new THREE.Vector3();
    for (const i of v) c.add(new THREE.Vector3(...m.v[i]));
    pivot.position.copy(c.divideScalar(v.size));
    pivot.scale.set(1, 1, 1);
    pivot.quaternion.identity();
    if (ed.mode === 'face') for (const i of ed.sel) n.add(M.faceNormal(m, m.f[i]));
    if (n.lengthSq() > 0.01) pivot.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n.normalize());
    pivot.updateMatrix();
    gizmo.setSpace('local');
    gizmo.attach(pivot);
  };
  const refresh = () => { ed.draw(); ed.place(); };

  ed.enter = o => {
    if (ed.o === o) return;
    ed.exit();
    ed.o = o;
    ed.sel.clear();
    o.root.add(group);
    refresh();
  };
  ed.exit = () => {
    if (!ed.o) return;
    ed.cancel();
    gizmo.detach();
    gizmo.setSpace('world');
    group.removeFromParent();
    ed.o = null;
    ed.sel.clear();
    bar();
  };
  ed.reset = () => { ed.op = null; ed.sel.clear(); bar(); refresh(); };
  ed.setMode = mode => {
    if (ed.op) return;
    const v = ed.verts(), m = mesh();
    ed.mode = mode;
    if (mode === 'vertex') ed.sel = v;
    else if (mode === 'face') ed.sel = new Set(m.f.flatMap((f, i) => f.every(x => v.has(x)) ? [i] : []));
    else ed.sel = new Set([...M.edgesOf(m)].filter(([, e]) => v.has(e.a) && v.has(e.b)).map(([k]) => k));
    refresh();
  };
  const everything = () => ed.mode === 'face' ? [...mesh().f.keys()] : ed.mode === 'vertex' ? [...mesh().v.keys()] : [...M.edgesOf(mesh()).keys()];
  ed.all = () => { if (!ed.op) { ed.sel = new Set(everything()); refresh(); } };
  ed.none = () => { if (!ed.op) { ed.sel.clear(); refresh(); } };
  ed.loopSelect = () => {
    if (ed.mode !== 'edge' || !ed.sel.size) return say('Choose Edge, then tap an edge first');
    for (const k of [...ed.sel]) for (const x of M.edgeLoop(mesh(), k)) ed.sel.add(x);
    refresh();
  };
  ed.grow = () => {
    const v = ed.verts(), m = mesh();
    const near = m.f.flatMap((f, i) => f.some(x => v.has(x)) ? [i] : []);
    const points = new Set(near.flatMap(i => m.f[i]));
    if (ed.mode === 'face') ed.sel = new Set(near);
    else if (ed.mode === 'vertex') ed.sel = points;
    else ed.sel = new Set([...M.edgesOf(m)].filter(([, e]) => points.has(e.a) && points.has(e.b)).map(([k]) => k));
    refresh();
  };

  // ---------- picking ----------
  const screen = i => {
    const p = new THREE.Vector3(...mesh().v[i]).applyMatrix4(ed.o.root.matrixWorld).project(camera);
    return [(p.x + 1) / 2 * canvas.clientWidth, (1 - p.y) / 2 * canvas.clientHeight];
  };
  const toSegment = (p, a, b) => {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(a[0] + t * dx - p[0], a[1] + t * dy - p[1]);
  };
  function nearest(p, kind, faceIndex) {
    const m = mesh();
    let best = null, d = faceIndex === undefined ? 24 : Infinity;
    const faces = faceIndex === undefined ? m.f : [m.f[faceIndex]];
    for (const f of faces) f.forEach((a, i) => {
      const b = f[(i + 1) % f.length];
      const x = kind === 'vertex' ? Math.hypot(screen(a)[0] - p[0], screen(a)[1] - p[1]) : toSegment(p, screen(a), screen(b));
      if (x < d) { d = x; best = kind === 'vertex' ? a : M.edgeKey(a, b); }
    });
    return best;
  }
  ed.tap = (p, hit) => {
    ed.o.root.updateMatrixWorld();
    const fi = hit ? ed.o.faceOfTri[hit.faceIndex] : undefined;
    if (ed.op) {
      if (ed.op.name !== 'Loop cut') return;
      const k = nearest(p, 'edge', fi);
      if (k !== null) pickLoop(k, fi);
      return;
    }
    const item = ed.mode === 'face' ? fi ?? null : nearest(p, ed.mode, fi);
    if (item === null) return;
    if (!ed.sel.delete(item)) ed.sel.add(item);
    refresh();
  };

  // ---------- moving the selection ----------
  let drag = null;
  gizmo.addEventListener('dragging-changed', e => {
    if (!ed.o || gizmo.object !== pivot) return;
    if (e.value) {
      pivot.updateMatrix();
      drag = { before: M.clone(mesh()), start: pivot.matrix.clone().invert(), verts: ed.verts() };
    } else if (drag) {
      commit(drag.before);
      drag = null;
      ed.place();
    }
  });
  gizmo.addEventListener('objectChange', () => {
    if (!drag) return;
    pivot.updateMatrix();
    const t = pivot.matrix.clone().multiply(drag.start), m = mesh(), p = new THREE.Vector3();
    for (const i of drag.verts) m.v[i] = p.fromArray(drag.before.v[i]).applyMatrix4(t).toArray();
    rebuild(ed.o);
    ed.draw();
  });

  // ---------- history ----------
  function commit(before) {
    const o = ed.o, after = M.clone(o.mesh);
    const set = x => () => { o.mesh = M.clone(x); rebuild(o); if (ed.o === o) ed.reset(); };
    history.push(set(before), set(after));
  }
  // One-step tool with undo.
  ed.run = fn => {
    if (ed.op) return say('Finish the current tool first (OK or Cancel)');
    const before = M.clone(mesh());
    try {
      const next = fn(mesh());
      if (mesh().f.length > maxFaces()) throw new Error(overLimitMessage(mesh().f.length));
      ed.sel = next || new Set();
      rebuild(ed.o);
      commit(before);
    } catch (e) {
      ed.o.mesh = before;
      rebuild(ed.o);
      say(e.message);
    }
    refresh();
  };

  // ---------- live tools: drag a slider, see the result, then OK or Cancel ----------
  function preview() {
    const op = ed.op;
    ed.o.mesh = M.clone(op.base);
    try {
      op.apply(mesh(), op.values);
      if (mesh().f.length > maxFaces()) throw new Error(overLimitMessage(mesh().f.length));
      op.failed = false;
    } catch (e) {
      ed.o.mesh = M.clone(op.base);
      op.failed = true;
      say(e.message);
    }
    rebuild(ed.o);
    if (op.keep) { ed.mode = 'face'; ed.sel = new Set(op.keep); } else ed.sel.clear();
    ed.draw();
  }
  function start(name, sliders, apply, keep) {
    ed.op = { name, sliders, apply, keep, base: M.clone(mesh()), values: Object.fromEntries(sliders.map(s => [s[0], s[3]])), before: new Set(ed.sel), mode: ed.mode };
    gizmo.detach();
    bar();
    preview();
  }
  ed.extrude = () => {
    if (ed.op) return;
    const f = ed.faces();
    if (!f.size) return say('Select one or more faces first');
    start('Extrude', [['distance', -1.5, 1.5, 0.3, 0.01]], (m, v) => M.extrude(m, f, v.distance), f);
  };
  ed.inset = () => {
    if (ed.op) return;
    const f = ed.faces();
    if (!f.size) return say('Select one or more faces first');
    start('Inset', [['width', 0, 0.6, 0.15, 0.005]], (m, v) => M.inset(m, f, v.width), f);
  };
  ed.bevel = () => {
    if (ed.op) return;
    let e = ed.edges();
    if (!e.size) { e = new Set(M.edgesOf(mesh()).keys()); say('Nothing selected: bevelling every edge'); }
    start('Bevel', BEVEL_SLIDERS, (m, v) => applyBevelValues(m, e, v));
  };
  ed.slice = () => {
    if (ed.op) return;
    start('Slice', [['axis (X Y Z)', 0, 2, 0, 1], ['position', -1.5, 1.5, 0, 0.01]], (m, v) => M.bisect(m, v['axis (X Y Z)'], v.position));
  };
  ed.loopCut = () => {
    if (ed.op) return;
    const k = ed.mode === 'edge' && ed.sel.size === 1 ? [...ed.sel][0] : null;
    ed.op = { name: 'Loop cut', waiting: true, base: M.clone(mesh()), before: new Set(ed.sel), mode: ed.mode };
    gizmo.detach();
    ed.sel.clear();
    ed.draw();
    bar();
    if (k) pickLoop(k);
  };
  function pickLoop(k, preferred) {
    // The preview changes the mesh, so a new pick starts again from the original.
    if (!ed.op.waiting) { say('Cancel, then start Loop cut again to choose another edge'); return; }
    const m = ed.op.base;
    const has = i => m.f[i].length === 4 && m.f[i].some((a, j) => M.edgeKey(a, m.f[i][(j + 1) % 4]) === k);
    const fi = preferred !== undefined && has(preferred) ? preferred : [...m.f.keys()].find(has);
    if (fi === undefined) return say('Loop cut needs an edge of a four-sided face');
    const side = [0, 1, 2, 3].find(j => M.edgeKey(m.f[fi][j], m.f[fi][(j + 1) % 4]) === k);
    Object.assign(ed.op, { waiting: false, sliders: [['cuts', 1, 8, 1, 1], ['slide', -1, 1, 0, 0.01]], values: { cuts: 1, slide: 0 },
      apply: (mm, v) => M.loopCut(mm, fi, side, v.cuts, v.slide) });
    bar();
    preview();
  }
  ed.ok = () => {
    const op = ed.op;
    if (!op) return;
    if (op.waiting || op.failed) return ed.cancel();
    ed.op = null;
    commit(op.base);
    bar();
    refresh();
    ui();
  };
  ed.cancel = () => {
    const op = ed.op;
    if (!op) return;
    ed.op = null;
    ed.o.mesh = op.base;
    ed.mode = op.mode;
    ed.sel = op.before;
    rebuild(ed.o);
    bar();
    refresh();
    ui();
  };
  function bar() {
    const box = document.getElementById('opbar'), op = ed.op;
    box.replaceChildren();
    box.style.display = op ? 'flex' : 'none';
    if (!op) return;
    box.append(Object.assign(document.createElement('b'), { textContent: op.waiting ? 'Loop cut: tap an edge' : op.name }));
    for (const [name, min, max, , step, names] of op.sliders || []) {
      const label = document.createElement('label'), text = document.createElement('span'), input = document.createElement('input');
      Object.assign(input, { type: 'range', min, max, step });
      input.value = op.values[name];
      const show = () => text.textContent = name + ' ' + (names ? names[Math.round(op.values[name])] ?? op.values[name] : +(+op.values[name]).toFixed(3));
      input.oninput = () => { op.values[name] = +input.value; show(); preview(); };
      show();
      label.append(text, input);
      box.append(label);
    }
    for (const [text, fn] of [['OK', ed.ok], ['Cancel', ed.cancel]])
      box.append(Object.assign(document.createElement('button'), { textContent: text, onclick: fn }));
  }
  return ed;
}
