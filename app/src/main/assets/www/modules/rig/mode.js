// The Rigging mode: ties the rig core to the editor (selection, touch, gizmo, panel, undo, keys).
import * as THREE from '../../lib/three.module.js';
import { TransformControls } from '../../lib/jsm/controls/TransformControls.js';
import * as R from './core.js';
import * as S from './skin.js';
import { createOverlay, BONE_TYPES, SHAPES } from './overlay.js';

const SUBMODES = ['Bones', 'Pose', 'Constraints', 'Shapes'];
const TYPES = [
  ['copy-rotation', 'Copy Rotation'], ['copy-location', 'Copy Location'], ['copy-scale', 'Copy Scale'],
  ['limit-rotation', 'Limit Rotation'], ['limit-location', 'Limit Location'], ['limit-scale', 'Limit Scale'],
  ['damped-track', 'Damped Track'],
];
const label = type => TYPES.find(t => t[0] === type)?.[1] || type;

export function createRigMode({ camera, canvas, orbit, objects, state, history, say, ui, keysChanged = () => {} }) {
  const overlay = createOverlay();
  const gizmo = new TransformControls(camera, canvas);
  const helper = gizmo.getHelper();
  const proxy = new THREE.Object3D();
  overlay.base.add(proxy);
  const runtime = new WeakMap();   // object -> { meshes, matrices, warnings }
  let sub = 'Bones', boneId = null, pick = null;
  let addType = 'copy-rotation', addTarget = '';
  const paint = { on: false, owner: null, draft: null, mode: 'add', radius: 0.35, strength: 0.25, active: null, version: 0 };
  let lastHeat = -1, dragStart = null, open = true;

  const owner = () => {
    const o = state.selected;
    return o && o.root && o.kind !== 'camera' && o.kind !== 'media' ? o : null;
  };
  const active = () => state.tab === 'Rigging' && owner()?.rig ? owner() : null;
  const suspended = o => o === state.selected && (state.tab === 'Edit / Modelling' || state.tab === 'Sculpt');
  const bone = () => { const o = active(); return o ? R.boneById(o.rig, boneId) : null; };
  const resolver = o => id => {
    const other = objects.find(x => String(x.id) === String(id));
    if (!other || other === o) return null;
    other.root.updateMatrixWorld(true); o.root.updateMatrixWorld(true);
    return o.root.worldToLocal(other.root.getWorldPosition(new THREE.Vector3()));
  };

  // ---------- evaluation ----------
  function meshesOf(o) {
    let r = runtime.get(o);
    if (!r) runtime.set(o, r = { meshes: null, matrices: new Map(), warnings: [] });
    const stale = !r.meshes || r.meshes.some(m => m.node.geometry !== m.geometry);
    if (stale) {
      if (r.meshes) S.restore(r.meshes);
      r.meshes = S.bindMeshes(o.root);
      if (o.rig.weights) S.fillWeights(o.rig, o.rig.weights, r.meshes);
      if (paint.owner === o) S.fillWeights(o.rig, paint.draft, r.meshes);
    }
    return r;
  }
  function refresh(o) {
    if (!o.rig) return;
    if (suspended(o)) { const r = runtime.get(o); if (r?.meshes) S.restore(r.meshes); return; }
    const r = meshesOf(o);
    const editingRest = o === active() && sub === 'Bones';
    if (editingRest) {
      r.matrices = new Map(o.rig.bones.map(b => [b.id, R.restMatrix(b)]));
      r.warnings = [];
      S.restore(r.meshes);
      return;
    }
    const solved = R.solveRig(o.rig, resolver(o));
    r.matrices = solved.matrices; r.warnings = solved.warnings;
    const weights = paint.on && paint.owner === o ? paint.draft : o.rig.weights;
    if (weights) S.deform(o.rig, r.meshes, r.matrices, weights);
    else S.restore(r.meshes);
  }
  function release(o) { const r = runtime.get(o); if (r?.meshes) S.restore(r.meshes); runtime.delete(o); }

  // ---------- editing with undo ----------
  function setRig(o, data) {
    if (data) o.rig = R.clone(data); else { release(o); delete o.rig; }
    if (!o.rig?.bones.some(b => b.id === boneId)) boneId = null;
    pick = null;
    refresh(o); ui(); keysChanged();
  }
  function record(o, before) {
    const after = o.rig ? R.clone(o.rig) : null;
    if (JSON.stringify(before) === JSON.stringify(after)) return;
    history.push(() => setRig(o, before), () => setRig(o, after));
  }
  function commit(fn) {
    const o = owner();
    if (!o) return say('Select a mesh object first');
    const before = o.rig ? R.clone(o.rig) : null;
    try {
      if (!o.rig) o.rig = R.createRig();
      fn(o.rig, o);
    } catch (error) { if (!before) delete o.rig; else o.rig = before; return say(error.message); }
    record(o, before);
    refresh(o); ui(); keysChanged();
  }

  const restBox = o => {
    const box = new THREE.Box3();
    for (const m of meshesOf(o).meshes) for (const p of m.points) box.expandByPoint(new THREE.Vector3(...p));
    if (box.isEmpty()) box.set(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5));
    return box;
  };
  function preset(kind) {
    commit((rig, o) => {
      const first = rig.bones.length;
      const last = R.addPreset(rig, kind, restBox(o));
      boneId = (kind === 'chain' ? last : rig.bones[first]).id;
      rig.weights = null;
    });
  }
  function bind() {
    commit((rig, o) => {
      if (!rig.bones.length) throw new Error('Add bones first');
      const r = meshesOf(o);
      if (!r.meshes.length) throw new Error('This object has no mesh that can be bound (models with their own skeleton are not supported yet)');
      rig.weights = S.fillWeights(rig, {}, r.meshes);
      say('Bound to mesh with automatic weights');
    });
    if (paint.on) { paint.draft = R.clone(owner().rig.weights); paint.version++; refresh(owner()); }
  }

  // ---------- weight painting ----------
  function setPaint(on) {
    const o = active();
    if (on) {
      if (!o || !o.rig.bones.length) return say('Add bones first');
      const r = meshesOf(o);
      if (!r.meshes.length) return say('This object has no mesh that can be weighted');
      paint.on = true; paint.owner = o;
      paint.draft = o.rig.weights ? R.clone(o.rig.weights) : S.fillWeights(o.rig, {}, r.meshes);
      if (!bone()) boneId = o.rig.bones[0].id;
      if (sub === 'Bones') sub = 'Pose';
      say('Weight mapping on: drag on the mesh to paint, drag empty space to orbit');
    } else {
      paint.on = false; const was = paint.owner; paint.owner = paint.draft = paint.active = null;
      orbit.enabled = true;
      overlay.showHeat(null, {}, null, -1);
      if (was) refresh(was);
    }
    paint.version++;
    if (o) refresh(o);
    ui();
  }
  function assign() {
    const o = paint.owner;
    if (!o) return;
    const before = R.clone(o.rig);
    o.rig.weights = R.clone(paint.draft);
    record(o, before);
    setPaint(false);
    say('Weights assigned');
  }
  const ray = new THREE.Raycaster();
  function rayFrom(e) {
    const box = canvas.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2((e.clientX - box.left) / box.width * 2 - 1, 1 - (e.clientY - box.top) / box.height * 2), camera);
  }
  function dab(e) {
    const o = paint.owner, r = meshesOf(o);
    rayFrom(e);
    const hit = ray.intersectObjects(r.meshes.map(m => m.node), false)[0];
    if (!hit) return false;
    const points = [], p = new THREE.Vector3();
    for (const m of r.meshes) {
      const position = m.node.geometry.attributes.position;
      m.keys.forEach((key, i) => points.push({ key, at: p.fromBufferAttribute(position, i).applyMatrix4(m.toRoot).toArray() }));
    }
    const unique = [...new Map(points.map(x => [x.key, x])).values()];
    const size = restBox(o).getSize(new THREE.Vector3()).length();
    o.root.updateMatrixWorld(true);
    R.paintWeights(paint.draft, unique, { bone: boneId, center: o.root.worldToLocal(hit.point.clone()), radius: size * paint.radius / 2, strength: paint.strength, mode: paint.mode });
    paint.version++;
    refresh(o);
    return true;
  }
  canvas.addEventListener('pointerdown', e => {
    if (!paint.on || paint.owner !== active()) return;
    if (!e.isPrimary) { paint.active = null; orbit.enabled = true; return; }
    if (gizmo.axis) return;
    if (dab(e)) { paint.active = e.pointerId; orbit.enabled = false; }
  });
  canvas.addEventListener('pointermove', e => { if (paint.active === e.pointerId) dab(e); });
  for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, e => {
    if (paint.active === e.pointerId) { paint.active = null; orbit.enabled = true; }
  });

  // ---------- picking and gizmo ----------
  function screen(o, local) {
    const box = canvas.getBoundingClientRect();
    const v = new THREE.Vector3(...local).applyMatrix4(o.root.matrixWorld).project(camera);
    return v.z > 1 ? null : new THREE.Vector2((v.x + 1) / 2 * box.width + box.left, (1 - v.y) / 2 * box.height + box.top);
  }
  function tap(e) {
    const o = active();
    if (!o) return false;
    if (gizmo.axis || gizmo.dragging || paint.on) return true;
    if (!o.rig.display.visible) return false;
    o.root.updateMatrixWorld(true);
    const at = new THREE.Vector2(e.clientX, e.clientY), r = meshesOf(o);
    let best = null, distance = 30;
    const test = (point, found, bias = 0) => {
      const s = point && screen(o, point);
      if (s && s.distanceTo(at) - bias < distance) { distance = s.distanceTo(at) - bias; best = found; }
    };
    if (sub === 'Bones') for (const b of o.rig.bones) {
      test(b.head, { type: 'head', id: b.id }, 6);
      test(b.tail, { type: 'tail', id: b.id }, 8);
    } else if (o.rig.linked) for (const ik of o.rig.ik) if (ik.influence > 0) {
      test(ik.target, { type: 'target', id: ik.id }, 10);
      if (ik.usePole) test(ik.pole, { type: 'pole', id: ik.id }, 10);
    }
    for (const b of o.rig.bones) {
      const m = r.matrices.get(b.id);
      if (!m) continue;
      for (const f of [0.25, 0.5, 0.75]) test(new THREE.Vector3(0, R.boneLength(b) * f, 0).applyMatrix4(m).toArray(), { type: 'bone', id: b.id });
    }
    if (!best) return false;
    pick = best;
    if (best.type === 'bone' || best.type === 'head' || best.type === 'tail') boneId = best.id;
    else boneId = o.rig.ik.find(i => i.id === best.id).bone;
    ui();
    return true;
  }
  function placeGizmo(o) {
    const r = runtime.get(o);
    let usable = !paint.on && o.rig.display.visible && pick && r;
    if (usable && (pick.type === 'head' || pick.type === 'tail')) {
      const b = R.boneById(o.rig, pick.id);
      usable = sub === 'Bones' && b;
      if (usable && !gizmo.dragging) { proxy.position.fromArray(b[pick.type]); proxy.quaternion.identity(); proxy.scale.setScalar(1); gizmo.setMode('translate'); }
    } else if (usable && (pick.type === 'target' || pick.type === 'pole')) {
      const ik = o.rig.ik.find(i => i.id === pick.id);
      usable = sub !== 'Bones' && ik && ik.influence > 0 && !ik.follow && o.rig.linked;
      if (usable && !gizmo.dragging) { proxy.position.fromArray(ik[pick.type]); proxy.quaternion.identity(); proxy.scale.setScalar(1); gizmo.setMode('translate'); }
    } else if (usable) {
      usable = sub !== 'Bones' && r.matrices.has(pick.id);
      if (usable && !gizmo.dragging) r.matrices.get(pick.id).decompose(proxy.position, proxy.quaternion, proxy.scale);
    }
    if (usable) { if (gizmo.object !== proxy) gizmo.attach(proxy); gizmo.size = 0.75; }
    else if (gizmo.object) gizmo.detach();
    helper.visible = !!usable;
  }
  gizmo.addEventListener('objectChange', () => {
    const o = active();
    if (!o || !pick) return;
    if (pick.type === 'head' || pick.type === 'tail') {
      const b = R.boneById(o.rig, pick.id), old = [...b[pick.type]], next = proxy.position.toArray();
      const other = pick.type === 'head' ? b.tail : b.head;
      if (new THREE.Vector3(...next).distanceTo(new THREE.Vector3(...other)) < 1e-3) return;
      // Joints shared with other bones move together.
      for (const x of o.rig.bones) for (const end of ['head', 'tail']) if (x[end].every((v, i) => Math.abs(v - old[i]) < 1e-5)) x[end] = [...next];
    } else if (pick.type === 'target' || pick.type === 'pole') {
      o.rig.ik.find(i => i.id === pick.id)[pick.type] = proxy.position.toArray();
    } else {
      proxy.updateMatrix();
      const parts = { translate: ['t'], rotate: ['r'], scale: ['s'] }[gizmo.mode];
      R.setPoseFromMatrix(o.rig, pick.id, proxy.matrix.clone(), runtime.get(o).matrices, parts);
    }
    refresh(o);
  });
  gizmo.addEventListener('dragging-changed', e => {
    orbit.enabled = !e.value;
    const o = active();
    if (!o) return;
    if (e.value) dragStart = R.clone(o.rig);
    else if (dragStart) { record(o, dragStart); dragStart = null; ui(); }
  });

  // ---------- keys ----------
  function addKey(frameTime) {
    const o = active();
    if (!o || !o.rig.bones.length) return false;
    const before = R.clone(o.rig);
    R.setPoseKey(o.rig, frameTime);
    record(o, before);
    say('Pose keyframe added'); keysChanged();
    return true;
  }
  function deleteKey(frameTime, tolerance) {
    const o = active();
    if (!o) return false;
    const before = R.clone(o.rig);
    o.rig.keys = o.rig.keys.filter(k => Math.abs(k.t - frameTime) > tolerance);
    if (o.rig.keys.length === before.keys.length) return false;
    record(o, before);
    say('Pose keyframe deleted'); keysChanged();
    return true;
  }
  function applyTime(t) {
    for (const o of objects) if (o.rig) { R.applyKeys(o.rig, t); refresh(o); }
  }

  // ---------- panel ----------
  function page({ title, note, button, toggle, slider, choose }) {
    const o = owner();
    title('Rigging');
    if (!o) { note('Select a mesh object (a shape or an imported static model) to rig it.'); return; }
    const rig = o.rig;
    if (!rig?.bones.length) {
      note(o.name + ' has no bones yet. Pick a starting skeleton:');
      button('Bone chain (3)', () => preset('chain'));
      button('Humanoid', () => preset('humanoid'));
      button('Single bone', () => addSingle(o));
      return;
    }
    for (const name of SUBMODES) button(name, () => { sub = name; pick = null; if (name === 'Bones' && paint.on) setPaint(false); else { refresh(o); ui(); } }, sub === name);
    const d = rig.display;
    button(d.draw === 'solid' ? 'View: Solid' : 'View: Wire', () => { d.draw = d.draw === 'solid' ? 'wire' : 'solid'; ui(); });
    toggle('X-ray', d, 'xray');
    title('Bone');
    choose(rig.bones.map(b => [b.id, b.name]), bone()?.id ?? '', v => { boneId = v; pick = sub === 'Bones' ? { type: 'tail', id: v } : { type: 'bone', id: v }; ui(); });
    const b = bone();
    if (!b) note('Tap a bone in the viewport or choose one above.');
    ({ Bones: bonesPage, Pose: posePage, Constraints: constraintPage, Shapes: shapePage })[sub]({ o, rig, b, title, note, button, toggle, slider, choose });
    const warnings = runtime.get(o)?.warnings || [];
    for (const w of new Set(warnings)) note('⚠ ' + w);
  }
  function addSingle(o) {
    commit(rig => {
      const box = restBox(o), c = box.getCenter(new THREE.Vector3());
      boneId = R.addBone(rig, { head: [c.x, box.min.y, c.z], tail: [c.x, box.max.y, c.z] }).id;
    });
  }

  function bonesPage({ o, rig, b, title, note, button }) {
    note('Rest pose. Tap a joint ball, then drag the arrows to move it.');
    if (b) {
      button('Extrude child', () => commit(r => {
        const dir = new THREE.Vector3(...b.tail).sub(new THREE.Vector3(...b.head));
        const made = R.addBone(r, { name: b.name, parent: b.id, head: b.tail, tail: dir.add(new THREE.Vector3(...b.tail)).toArray(), shape: b.shape });
        boneId = made.id; pick = { type: 'tail', id: made.id };
      }));
      button('Subdivide', () => commit(r => {
        const target = R.boneById(r, b.id), mid = target.head.map((v, i) => (v + target.tail[i]) / 2), end = target.tail;
        target.tail = mid;
        const made = R.addBone(r, { name: target.name, parent: target.id, head: mid, tail: end, shape: target.shape });
        for (const x of r.bones) if (x.parent === target.id && x.id !== made.id) x.parent = made.id;
      }));
      button('Mirror X', () => commit(r => { R.mirrorBone(r, b.id); }));
      button('Delete bone', () => commit(r => { R.removeBone(r, b.id); boneId = null; pick = null; }));
    }
    button('New root bone', () => addSingle(o));
    title('Mesh binding');
    note(rig.weights ? 'Mesh is bound. Re-bind after adding or moving bones.' : 'Not bound yet: posing will not move the mesh.');
    button(rig.weights ? 'Re-bind (auto weights)' : 'Bind mesh (auto weights)', bind, !rig.weights);
    if (rig.weights) button('Unbind', () => commit(r => { r.weights = null; }));
    if (o.mesh) button('Add mesh detail', () => detail(o));
    button('Remove rig', () => { if (paint.on) setPaint(false); const before = R.clone(rig); release(o); delete o.rig; record(o, before); boneId = pick = null; ui(); keysChanged(); });
  }

  let detailHook = null;
  function detail(o) {
    if (!detailHook) return;
    if (o.mesh.f.length > 4000) return say('This mesh already has plenty of detail');
    const r = runtime.get(o);
    if (r?.meshes) S.restore(r.meshes);
    detailHook(o);
    refresh(o); ui();
    say('Mesh subdivided so it can bend smoothly');
  }

  function posePage({ o, rig, b, title, note, button, slider, choose }) {
    if (!rig.weights) { note('Bind the mesh to make it follow the bones.'); button('Bind mesh (auto weights)', bind, true); }
    note('FK: tap a bone and use Rotate / Move. IK: tap the pink target and drag it. ◇+ keys the whole pose.');
    button('Reset pose', () => commit(r => R.resetPose(r)));
    if (!b) return;
    title('Inverse kinematics');
    const ik = rig.ik.find(i => i.bone === b.id);
    if (!ik) {
      note('Adds a target that pulls this bone and its parent.');
      button('Add IK to ' + b.name, () => commit(r => { const made = R.addIK(r, b.id, 2); r.linked = true; pick = { type: 'target', id: made.id }; }));
      return;
    }
    button('IK', () => commit(r => { const x = r.ik.find(i => i.id === ik.id); R.snapIK(r, x, resolver(o)); x.influence = 1; r.linked = true; pick = { type: 'target', id: x.id }; }), ik.influence > 0);
    button('FK', () => commit(r => { R.bakeToFK(r, resolver(o)); pick = { type: 'bone', id: b.id }; }), ik.influence === 0);
    slider('IK influence', ik, 'influence', 0, 1, 0.05, () => refresh(o));
    slider('Chain length', ik, 'chain', 1, 8, 1, () => refresh(o));
    button(ik.usePole ? 'Pole target: on' : 'Pole target: off', () => commit(r => { const x = r.ik.find(i => i.id === ik.id); x.usePole = !x.usePole; }), ik.usePole);
    note('Follow a scene object');
    choose([['', 'None (drag the target)'], ...objects.filter(x => x !== o).map(x => [String(x.id), x.name])], ik.follow || '', v => commit(r => { r.ik.find(i => i.id === ik.id).follow = v || null; }));
    button('Remove IK', () => commit(r => { r.ik = r.ik.filter(i => i.id !== ik.id); pick = null; }));
    if (!rig.linked) note('⚠ The constraint engine is unlinked, so IK is paused.');
  }

  function constraintPage({ o, rig, b, title, note, button, slider, choose }) {
    button(rig.linked ? 'Engine: LINKED' : 'Engine: UNLINKED', () => commit(r => { r.linked = !r.linked; }), rig.linked);
    note(rig.linked ? 'Constraints and IK drive the bones.' : 'Constraints and IK are kept but not applied; bones are plain FK.');
    if (!b) return;
    title('Add to ' + b.name);
    choose(TYPES, addType, v => { addType = v; addTarget = ''; ui(); });
    const needsTarget = !addType.startsWith('limit-');
    if (needsTarget) {
      const targets = rig.bones.filter(x => x.id !== b.id).map(x => [x.id, 'Bone: ' + x.name]);
      if (addType === 'damped-track') targets.push(...objects.filter(x => x !== o).map(x => [String(x.id), 'Object: ' + x.name]));
      if (!targets.some(t => t[0] === addTarget)) addTarget = targets[0]?.[0] || '';
      choose(targets, addTarget, v => { addTarget = v; });
    }
    button('＋ Add constraint', () => commit(r => {
      if (needsTarget && !addTarget) throw new Error('Choose a target first');
      const axes = { x: true, y: true, z: true };
      const settings = addType === 'limit-scale' ? { axes, min: [0.5, 0.5, 0.5], max: [1.5, 1.5, 1.5] }
        : addType === 'limit-location' ? { axes, min: [-0.25, -0.25, -0.25], max: [0.25, 0.25, 0.25] }
        : addType === 'limit-rotation' ? { axes, min: [-0.785, -0.785, -0.785], max: [0.785, 0.785, 0.785] } : { axes };
      r.constraints.push({ id: 'c' + r.seq++, bone: b.id, type: addType, target: needsTarget ? addTarget : null, influence: 1, enabled: true, settings });
    }));
    const stack = rig.constraints.filter(c => c.bone === b.id);
    stack.forEach((c, index) => {
      title((index + 1) + '. ' + label(c.type));
      if (c.target) note('Target: ' + (R.boneById(rig, c.target)?.name || objects.find(x => String(x.id) === c.target)?.name || 'missing'));
      const edit = fn => commit(r => fn(r.constraints.find(x => x.id === c.id), r));
      button(c.enabled ? '👁 On' : 'Off', () => edit(x => { x.enabled = !x.enabled; }), c.enabled);
      button('↑', () => edit((x, r) => swap(r, x, stack[index - 1])));
      button('↓', () => edit((x, r) => swap(r, x, stack[index + 1])));
      button('Delete', () => edit((x, r) => { r.constraints = r.constraints.filter(y => y !== x); }));
      slider('Influence', c, 'influence', 0, 1, 0.05, () => refresh(o));
      if (c.type !== 'damped-track') for (const axis of ['x', 'y', 'z']) button(axis.toUpperCase(), () => edit(x => { x.settings.axes[axis] = !x.settings.axes[axis]; }), c.settings.axes[axis]);
      if (c.type.startsWith('limit-')) {
        const degrees = c.type === 'limit-rotation', scale = degrees ? 180 / Math.PI : 1, range = degrees ? 180 : 5;
        for (const end of ['min', 'max']) for (const [i, axis] of ['X', 'Y', 'Z'].entries()) {
          if (!c.settings.axes[axis.toLowerCase()]) continue;
          const view = { v: c.settings[end][i] * scale };
          slider(end + ' ' + axis, view, 'v', -range, range, degrees ? 5 : 0.05, () => { c.settings[end][i] = view.v / scale; refresh(o); });
        }
      }
    });
  }
  function swap(rig, a, neighbour) {
    if (!neighbour) return;
    const i = rig.constraints.indexOf(a), j = rig.constraints.findIndex(c => c.id === neighbour.id);
    [rig.constraints[i], rig.constraints[j]] = [rig.constraints[j], rig.constraints[i]];
  }

  function shapePage({ rig, b, title, note, button, toggle, slider, choose }) {
    const d = rig.display;
    note('Bones are non-renderable: they never appear in images, video or GLB export.');
    title('Bone appearance');
    for (const [type, name] of BONE_TYPES) button(name, () => { d.type = type; ui(); }, d.type === type);
    toggle('Show bones', d, 'visible');
    if (!b) return;
    title('Shape of ' + b.name);
    for (const shape of SHAPES) button(shape, () => commit(r => { R.boneById(r, b.id).shape = shape; r.display.type = 'shape'; }), d.type === 'shape' && b.shape === shape);
    slider('Shape size', b, 'size', 0.2, 4, 0.1);
    button('Use this shape on all bones', () => commit(r => { for (const x of r.bones) { x.shape = b.shape; x.size = b.size; } r.display.type = 'shape'; }));
  }

  // ---------- floating weight mapping tab ----------
  const card = typeof document !== 'undefined' ? document.createElement('div') : null;
  if (card) {
    card.id = 'rigWeights'; card.hidden = true;
    document.body.append(card);
    const style = document.createElement('style');
    style.textContent = '#rigWeights{position:fixed;z-index:13;left:50%;transform:translateX(-50%);bottom:calc(var(--timeline-height,44px) + 52px);width:min(340px,94vw);max-height:34vh;overflow:auto;background:#191e26f5;border:1px solid var(--accent);border-radius:12px;padding:6px 8px;box-shadow:0 8px 24px #0008}#rigWeights[hidden]{display:none}#rigWeights .row{display:flex;gap:4px;flex-wrap:wrap;align-items:center;margin:3px 0}#rigWeights .row button,#rigWeights select{padding:5px 9px;min-height:30px}#rigWeights .row b{flex:1;font-size:11px}#rigWeights label{display:flex;gap:8px;align-items:center;font-size:11px}#rigWeights input{flex:1}@media (orientation:landscape){#rigWeights{left:10px;transform:none;width:300px;max-height:52vh}}body.graph-open #rigWeights,.clean #rigWeights,.atHome #rigWeights{display:none!important}';
    document.head.append(style);
  }
  function drawCard() {
    if (!card) return;
    const o = active();
    card.hidden = !o || !o.rig.bones.length;
    if (card.hidden) return;
    card.replaceChildren();
    const row = () => { const d = document.createElement('div'); d.className = 'row'; card.append(d); return d; };
    const button = (host, text, fn, on) => { const b = document.createElement('button'); b.textContent = text; b.onclick = fn; if (on) b.className = 'on'; host.append(b); return b; };
    const head = row();
    head.append(Object.assign(document.createElement('b'), { textContent: 'Weight mapping' }));
    button(head, paint.on ? 'Enabled' : 'Enable', () => { open = true; setPaint(!paint.on); }, paint.on);
    button(head, open ? '▾' : '▴', () => { open = !open; drawCard(); });
    if (!paint.on || !open) return;
    const tools = row();
    const select = document.createElement('select');
    for (const b of o.rig.bones) select.add(new Option(b.name, b.id));
    select.value = boneId;
    select.onchange = () => { boneId = select.value; pick = { type: 'bone', id: boneId }; ui(); };
    tools.append(select);
    for (const [mode, text] of [['add', 'Add'], ['subtract', 'Subtract'], ['smooth', 'Smooth']]) button(tools, text, () => { paint.mode = mode; drawCard(); }, paint.mode === mode);
    for (const [key, text, min, max] of [['radius', 'Brush size', 0.05, 1], ['strength', 'Strength', 0.05, 1]]) {
      const l = document.createElement('label'); l.textContent = text;
      const input = Object.assign(document.createElement('input'), { type: 'range', min, max, step: 0.05, value: paint[key] });
      input.oninput = () => { paint[key] = Number(input.value); };
      l.append(input); card.append(l);
    }
    const end = row();
    button(end, 'Assign weights', assign, true);
    button(end, 'Auto', () => { paint.draft = S.fillWeights(o.rig, {}, meshesOf(o).meshes); paint.version++; refresh(o); });
    button(end, 'Cancel', () => setPaint(false));
  }

  // Called after every editor UI update. Returns true while the rig owns the gizmo.
  function sync() {
    if (paint.on && paint.owner !== active()) setPaint(false);
    const o = active();
    if (o && !R.boneById(o.rig, boneId)) { boneId = null; pick = null; }
    for (const x of objects) if (x.rig) refresh(x);
    drawCard();
    if (!o && gizmo.object) gizmo.detach();
    return !!o && o.rig.bones.length > 0;
  }
  function draw(renderer) {
    const o = active();
    if (!o || !o.rig.bones.length) { if (gizmo.object) gizmo.detach(); return; }
    if (o.rig.constraints.some(c => c.target && !R.boneById(o.rig, c.target)) || o.rig.ik.some(i => i.follow)) refresh(o);
    const r = meshesOf(o);
    o.root.updateMatrixWorld(true);
    overlay.base.matrix.copy(o.root.matrixWorld);
    overlay.base.matrixWorldNeedsUpdate = true;
    if (o.rig.bones.some(b => !r.matrices.has(b.id))) refresh(o);
    overlay.update(o.rig, r.matrices, { selected: boneId, joints: sub === 'Bones' });
    if (paint.on && paint.owner === o) overlay.showHeat(r.meshes, paint.draft, boneId, paint.version + ':' + boneId);
    placeGizmo(o);
    overlay.draw(renderer, camera, o.rig, gizmo.object ? helper : null);
  }

  return {
    page, sync, draw, tap, addKey, deleteKey, applyTime, release,
    setGizmoMode(mode) { gizmo.setMode(mode); },
    setDetailHook(fn) { detailHook = fn; },
    keyTimes: () => active()?.rig.keys.map(k => k.t) || [],
    save: o => o.rig ? R.clone(o.rig) : undefined,
    load(o, data) { if (data?.version === 1 && Array.isArray(data.bones)) { o.rig = R.clone(data); refresh(o); } },
  };
}
