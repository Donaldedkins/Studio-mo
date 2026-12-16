// What the long-press menu does: isolate, delete, properties, animate in isolation, grouping and origin.
import * as THREE from '../../lib/three.module.js';
import { showMenu, confirmSheet, showForm } from './menu.js';
import { childrenOf, parentOf, isUnder, eachOwn } from '../hierarchy.js';

const el = (tag, props = {}, ...children) => { const n = Object.assign(document.createElement(tag), props); n.append(...children); return n; };
const DEG = 180 / Math.PI;

export function createObjectActions(app) {
  const { scene, camera, orbit, gizmo, objects, state, history, sceneObjects, ground, groundSettings, select, say, ui } = app;
  let iso = null, placing = null;

  // ---------- isolate ----------
  const members = target => (target === ground ? [] : objects.filter(x => x === target || isUnder(x, target, objects)));

  function hideOthers() {
    const keep = new Set(members(iso.target));
    for (const o of objects) {
      eachOwn(o.root, n => {
        if (!n.isMesh && !n.isLine) return;
        if (keep.has(o)) return;
        if (n.visible && !iso.hidden.has(n)) { iso.hidden.add(n); n.visible = false; }
      });
    }
  }
  function frame(root) {
    const box = new THREE.Box3().setFromObject(root);
    if (box.isEmpty()) return;
    const centre = box.getCenter(new THREE.Vector3()), radius = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 0.2);
    const away = camera.position.clone().sub(orbit.target).normalize();
    orbit.target.copy(centre);
    camera.position.copy(centre).addScaledVector(away, radius / Math.sin(camera.fov / 2 / DEG) * 1.15);
    orbit.update();
  }
  function isolate(target, animate = false) {
    exit();
    app.leaveCameraView();
    iso = { target, animate, hidden: new Set(), position: camera.position.clone(), lookAt: orbit.target.clone(),
      tab: state.tab, selected: state.selected, ground: ground.visible };
    if (target === ground) ground.visible = true; else ground.visible = false;
    hideOthers();
    frame(target === ground ? ground : target.root);
    if (target !== ground) { if (animate) state.tab = 'Animation'; select(target); }
    if (animate) app.openTimeline(true);
    document.body.classList.add('isolating');
    ui();
    document.getElementById('scenePanel').scrollTop = 0;
  }
  function exit() {
    if (!iso) return;
    const was = iso;
    iso = null;
    for (const n of was.hidden) n.visible = true;
    ground.visible = was.ground;
    camera.position.copy(was.position); orbit.target.copy(was.lookAt); orbit.update();
    state.tab = was.tab;
    if (was.animate) app.openTimeline(false);
    document.body.classList.remove('isolating');
    ui();
  }
  const hides = o => !!iso && (iso.target === ground || !members(iso.target).includes(o));

  /** Extra controls at the top of the left panel while isolating. */
  function panel(host) {
    if (!iso) return;
    const row = el('div', { className: 'scene-actions' });
    const add = (text, run) => row.append(el('button', { textContent: text, onclick: run }));
    add('← General', exit);
    if (iso.animate) {
      add('◆ Key', app.addKey); add('▶ / ⏸', app.togglePlay); add('Motion Graph', app.toggleGraph);
      for (const [text, mode] of [['Move', 'translate'], ['Rotate', 'rotate'], ['Scale', 'scale']]) add(text, () => app.transformMode(mode));
    }
    host.prepend(el('h4', { textContent: iso.animate ? 'Animating in isolation' : 'Isolated' }), row);
  }

  // ---------- origin by hand ----------
  function placeOrigin(o) {
    finishOrigin(false);
    select(o);
    const marker = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 8), new THREE.MeshBasicMaterial({ color: 0xff8a2a, depthTest: false }));
    marker.renderOrder = 20; marker.userData.helper = true;
    o.root.getWorldPosition(marker.position);
    scene.add(marker);
    const bar = el('div', { className: 'om-originbar' }, el('span', { textContent: 'Drag the arrows or tap the model' }),
      el('button', { textContent: 'Set origin', onclick: () => finishOrigin(true) }),
      el('button', { textContent: 'Cancel', onclick: () => finishOrigin(false) }));
    document.body.append(bar);
    placing = { o, marker, bar, mode: gizmo.mode };
    gizmo.setMode('translate'); gizmo.attach(marker);
  }
  function finishOrigin(apply) {
    if (!placing) return;
    const { o, marker, bar, mode } = placing;
    placing = null;
    bar.remove(); gizmo.detach(); gizmo.setMode(mode); marker.removeFromParent(); marker.geometry.dispose();
    if (apply && objects.includes(o)) sceneObjects.setOrigin(o, marker.position);
    if (state.selected) gizmo.attach(state.selected.root);
    ui();
  }
  function tapOrigin(ray) {
    if (!placing) return false;
    const hit = ray.intersectObject(placing.o.root, true)[0];
    if (hit) placing.marker.position.copy(hit.point);
    return true;
  }

  // ---------- properties ----------
  function properties(o) {
    select(o);
    const root = o.root, grab = () => [root.position.clone(), root.rotation.clone(), root.scale.clone(), o.name];
    const before = grab();
    const apply = v => () => { root.position.copy(v[0]); root.rotation.copy(v[1]); root.scale.copy(v[2]); o.name = v[3]; ui(); };
    const vector = (label, value, set) => ['x', 'y', 'z'].map(axis => ({ label: label + ' ' + axis.toUpperCase(), type: 'number',
      value: +value(axis).toFixed(3), set: v => { set(axis, v); ui(); } }));
    const materials = [];
    eachOwn(root, n => { if (n.isMesh) materials.push(...[].concat(n.material)); });
    const first = materials[0];
    showForm(o.name, [
      { label: 'Name', type: 'text', value: o.name, set: v => { if (v.trim()) o.name = v.trim(); ui(); } },
      ...vector('Position', a => root.position[a], (a, v) => { root.position[a] = v; }),
      ...vector('Rotation°', a => root.rotation[a] * DEG, (a, v) => { root.rotation[a] = v / DEG; }),
      ...vector('Scale', a => root.scale[a], (a, v) => { root.scale[a] = v || 0.001; }),
      ...(first?.color ? [{ label: 'Colour', type: 'color', value: '#' + first.color.getHexString(), set: v => { materials.forEach(m => m.color?.set(v)); ui(); } }] : []),
      ...(first && 'roughness' in first ? ['roughness', 'metalness'].map(key => ({ label: key[0].toUpperCase() + key.slice(1) + ' 0–1', type: 'number', step: 0.05,
        value: first[key], set: v => { materials.forEach(m => { m[key] = Math.min(1, Math.max(0, v)); }); ui(); } })) : []),
      { label: 'Origin to centre', run: () => sceneObjects.originTo(o, 'centre') },
      { label: 'Origin to bottom', run: () => sceneObjects.originTo(o, 'bottom') },
      { label: 'Origin to world centre', run: () => sceneObjects.originTo(o, 'world') },
      { label: 'Place origin by hand', run: () => placeOrigin(o) },
    ], () => {
      const after = grab();
      if (before.some((v, i) => (v.equals ? !v.equals(after[i]) : v !== after[i]))) history.push(apply(before), apply(after));
    });
  }

  // ---------- grouping ----------
  function groupWith(o) {
    const choices = objects.filter(x => x !== o && x.kind !== 'camera' && !isUnder(x, o, objects) && !isUnder(o, x, objects));
    if (!choices.length) return sceneObjects.group([o]);
    const picked = new Set();
    showForm('Group ' + o.name + ' with…', choices.map(x => ({ label: x.name, type: 'checkbox', value: false,
      set: on => { on ? picked.add(x) : picked.delete(x); } })), () => {
      // A part and its own parent cannot both be members; the parent already carries it.
      const list = [...picked].filter(x => ![...picked].some(p => p !== x && isUnder(x, p, objects)));
      sceneObjects.group([o, ...list]);
    });
  }

  // ---------- menus ----------
  function menu(o) {
    if (o === ground) return groundMenu();
    select(o);
    const back = iso?.target === o;
    const items = [
      back ? { label: '← Back to general', run: exit } : { label: 'Isolate', run: () => isolate(o) },
      ...(back && iso.animate ? [] : [{ label: 'Animate in isolation', run: () => isolate(o, true) }]),
      ...(o.kind === 'camera' ? [app.inCameraView(o) ? { label: 'Exit camera view', run: () => app.exitCameraView() } : { label: 'Jump into camera view', run: () => app.enterCameraView(o) }] : []),
      { label: o.root.visible === false ? 'Show' : 'Hide', run: () => app.toggleVisible(o) },
      { label: 'Object properties', run: () => properties(o) },
      { label: 'Delete (hold = instant)', run: () => confirmSheet('Delete ' + o.name + '. Are you sure?', () => remove(o)), hold: () => remove(o) },
    ];
    if (o.kind !== 'camera') {
      items.push({ label: 'Group with…', run: () => groupWith(o) });
      if (childrenOf(o, objects).length) items.push({ label: 'Ungroup', run: () => sceneObjects.ungroup(o) });
      if (parentOf(o, objects)) {
        items.push({ label: 'Remove from group', run: () => sceneObjects.setParent(o, null) });
        items.push({ label: 'Select whole model', run: () => { let top = o; while (parentOf(top, objects)) top = parentOf(top, objects); select(top); } });
      }
      items.push({ label: 'Set origin…', run: () => showMenu('Origin of ' + o.name, [
        { label: 'Centre of object', run: () => sceneObjects.originTo(o, 'centre') },
        { label: 'Bottom centre', run: () => sceneObjects.originTo(o, 'bottom') },
        { label: 'World centre', run: () => sceneObjects.originTo(o, 'world') },
        { label: 'Place by hand / tap', run: () => placeOrigin(o) },
      ]) });
    }
    showMenu(o.name, items);
  }
  function remove(o) { if (iso && (o === iso.target || isUnder(iso.target, o, objects))) exit(); sceneObjects.removeTree(o); }

  // ---------- ground ----------
  const setGround = changes => { Object.assign(groundSettings(), changes); app.applyGround(); ui(); };
  function groundProperties() {
    const g = groundSettings();
    const number = (label, key, step) => ({ label, type: 'number', step, value: g[key], set: v => setGround({ [key]: v }) });
    showForm('Ground plane', [
      { label: 'Show', type: 'checkbox', value: ground.visible, set: v => { ground.visible = v; ui(); } },
      { label: 'Colour', type: 'color', value: g.color, set: v => setGround({ color: v }) },
      number('Size (metres)', 'size', 1), number('Height', 'height', 0.05),
      number('Tilt°', 'tilt', 1), number('Turn°', 'turn', 1), number('Roughness 0–1', 'roughness', 0.05), number('Metalness 0–1', 'metalness', 0.05),
      { label: 'Turn into an editable mesh', run: () => app.groundToMesh() },
    ]);
  }
  function groundMenu() {
    const back = iso?.target === ground;
    showMenu('Ground plane', [
      back ? { label: '← Back to general', run: exit } : { label: 'Isolate', run: () => isolate(ground) },
      { label: 'Animate in isolation', run: () => isolate(app.groundToMesh(), true) },
      { label: 'Object properties', run: groundProperties },
      { label: 'Edit as mesh', run: () => app.groundToMesh() },
      { label: 'Delete (hold = instant)', run: () => confirmSheet('Remove the ground plane. Are you sure?', hideGround), hold: hideGround },
    ]);
  }
  function hideGround() {
    exit();
    const set = v => () => { ground.visible = v; ui(); };
    set(false)(); history.push(set(true), set(false));
    say('Ground removed. Bring it back with the Ground row in the scene list.');
  }

  return { menu, isolate, exit, hides, panel, properties, tapOrigin, groundProperties, get placing() { return !!placing; } };
}
