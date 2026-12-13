// The Rigging mode: ties the rig core to the editor (selection, touch, gizmo, panel, undo, keys).
import * as THREE from '../../lib/three.module.js';
import { TransformControls } from '../../lib/jsm/controls/TransformControls.js';
import * as R from './core.js';
import * as S from './skin.js';
import * as W from './widgets.js';
import * as K from './skeleton.js';
import { openDrawPad } from './draw-modal.js';
import { createOverlay, BONE_TYPES } from './overlay.js';

const SUBMODES = ['Bones', 'Pose', 'Widgets', 'Constraints', 'Look'];
const TYPES = [
  ['copy-rotation', 'Copy Rotation'], ['copy-location', 'Copy Location'], ['copy-scale', 'Copy Scale'],
  ['limit-rotation', 'Limit Rotation'], ['limit-location', 'Limit Location'], ['limit-scale', 'Limit Scale'],
  ['damped-track', 'Damped Track'],
];
const label = type => TYPES.find(t => t[0] === type)?.[1] || type;

export function createRigMode({ camera, canvas, orbit, objects, state, history, say, ui, keysChanged = () => {}, drive = null }) {
  const overlay = createOverlay();
  const gizmo = new TransformControls(camera, canvas);
  const helper = gizmo.getHelper();
  const proxy = new THREE.Object3D();
  overlay.base.add(proxy);
  const runtime = new WeakMap();   // object -> { meshes, matrices, warnings }
  let sub = 'Bones', boneId = null, pick = null, poseSub = 'Transform', widgetDrag = null;
  let addType = 'copy-rotation', addTarget = '';
  const paint = { on: false, owner: null, draft: null, mode: 'add', radius: 0.35, strength: 0.25, active: null, version: 0 };
  let dirty = false, carPage = false, dragStart = null, open = true, userMode = 'translate', scaleStart = 1;
  let widgetId = null, placing = null;
  const widget = () => active()?.rig.widgets.find(w => w.id === widgetId) || null;
  const widgetForBone = (o, id) => o?.rig?.widgets?.find(w => w.bone === id) || null;
  const matricesOf = o => meshesOf(o).matrices;
  function rememberPoseTarget(o, target) {
    if (!o?.rig) return;
    o.rig.poseTarget = target ? { type: target.type, id: target.id } : null;
    pick = target ? { type: target.type, id: target.id } : null;
    if (target?.type === 'widget') { widgetId = target.id; const w = o.rig.widgets.find(x => x.id === target.id); if (w?.bone) boneId = w.bone; }
    else if (target?.type === 'bone') boneId = target.id;
  }
  function defaultPoseTarget(o, id) {
    if (!o?.rig || !id) return null;
    const w = o.rig.widgetPoseMode === 'trs2' ? null : widgetForBone(o, id);
    return w ? { type: 'widget', id: w.id } : { type: 'bone', id };
  }
  function restorePoseTarget(o) {
    if (!o?.rig) return;
    const saved = o.rig.poseTarget;
    const valid = saved?.type === 'widget' ? o.rig.widgets.some(w => w.id === saved.id && w.bone) : saved?.type === 'bone' ? !!R.boneById(o.rig, saved.id) : false;
    if (valid) rememberPoseTarget(o, saved);
    else rememberPoseTarget(o, defaultPoseTarget(o, boneId || o.rig.bones[0]?.id));
  }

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
      r.meshes = o.rig.imported ? [] : S.bindMeshes(o.root);
      if (o.rig.weights) S.fillWeights(o.rig, o.rig.weights, r.meshes);
      if (paint.owner === o) S.fillWeights(o.rig, paint.draft, r.meshes);
    }
    return r;
  }
  function refresh(o) {
    if (!o.rig) return;
    if (suspended(o)) { const r = runtime.get(o); if (r?.meshes) S.restore(r.meshes); return; }
    const r = meshesOf(o);
    if (o.rig.imported) {
      const solved = R.solveRig(o.rig, resolver(o));
      r.matrices = solved.matrices; r.warnings = solved.warnings;
      if (!o.links) adopt(o, o.rig.imported === true ? null : o.rig);
      if (o.links) K.poseSkeleton(o.rig, o.links, o.root, r.matrices);
      return;
    }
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
  function release(o) {
    const r = runtime.get(o);
    if (r?.meshes) S.restore(r.meshes);
    runtime.delete(o);
    if (o.links) { K.restoreSkeleton(o.links); delete o.links; o.mixer?.clipAction(o.clips[o.clip]).play(); }
  }
  // The imported animation would overwrite the pose every frame, so it rests while the model is rigged.
  function adopt(o) {
    o.mixer?.stopAllAction();
    o.links = K.adoptSkeleton(R.createRig(), o.root);
  }
  function useSkeleton(o) {
    o.mixer?.stopAllAction();
    const rig = R.createRig();
    try { o.links = K.adoptSkeleton(rig, o.root); } catch (error) { return say(error.message); }
    rig.imported = true;
    o.rig = rig;
    record(o, null);
    boneId = rig.bones[0]?.id ?? null;
    say(rig.bones.length + ' bones taken from the model');
    setSub('Pose');
  }

  // ---------- editing with undo ----------
  function setRig(o, data) {
    if (data) o.rig = R.clone(data); else { release(o); delete o.rig; }
    if (!o.rig?.bones.some(b => b.id === boneId)) boneId = null;
    if (!o.rig?.widgets?.some(w => w.id === widgetId)) widgetId = null;
    pick = null; placing = null;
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
      rig.weights = null; rig.painted = false;
      pick = { type: 'bone', id: boneId };
    });
    // Straight to posing, bound, so Move / Rotate / Scale change the mesh at once.
    if (owner()?.rig?.bones.length) setSub('Pose');
  }
  // Posing a mesh that is not bound would move bones only, so binding happens by itself.
  // Painted weights are never replaced; automatic ones are rebuilt after bones are added or refitted.
  function ensureBound(o) {
    const rig = o?.rig;
    if (!rig?.bones.length || rig.painted || rig.imported) return;
    const signature = R.boneSignature(rig);
    if (rig.weights && (!rig.bound || rig.bound === signature)) return;
    const r = meshesOf(o);
    if (!r.meshes.length) return;
    const before = R.clone(rig);
    S.restore(r.meshes);
    rig.weights = S.fillWeights(rig, {}, r.meshes);
    rig.bound = signature;
    record(o, before);
  }
  function setSub(name) {
    sub = name; placing = null;
    const o = active();
    if (name === 'Bones' && paint.on) return setPaint(false);
    if (name === 'Pose' && o) restorePoseTarget(o);
    if (name !== 'Bones' && name !== 'Look') ensureBound(o);
    if (o) refresh(o);
    ui();
  }
  function bind() {
    commit((rig, o) => {
      if (!rig.bones.length) throw new Error('Add bones first');
      const r = meshesOf(o);
      if (!r.meshes.length) throw new Error('This object has no mesh that can be bound (models with their own skeleton are not supported yet)');
      rig.weights = S.fillWeights(rig, {}, r.meshes);
      rig.bound = R.boneSignature(rig); rig.painted = false;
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
    o.rig.painted = true;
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
    const center = o.root.worldToLocal(hit.point.clone()).toArray();
    const source = r.meshes.find(m => m.node === hit.object);
    const corners = [hit.face.a, hit.face.b, hit.face.c].map(i => p.fromBufferAttribute(source.node.geometry.attributes.position, i).applyMatrix4(source.toRoot).toArray());
    const radius = R.reachingRadius(size * paint.radius / 2, center, corners);
    R.paintWeights(paint.draft, unique, { bone: boneId, center, radius, strength: paint.strength, mode: paint.mode });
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
  // Where a tap lands on the mesh: halfway through it, so a bone sits inside the limb.
  function meshPoint(o, e, inside) {
    const r = meshesOf(o), nodes = r.meshes.map(m => m.node);
    o.root.updateMatrixWorld(true);
    rayFrom(e);
    const sides = new Map();
    for (const n of nodes) for (const m of [n.material].flat()) { if (!sides.has(m)) sides.set(m, m.side); m.side = THREE.DoubleSide; }
    const hits = ray.intersectObjects(nodes, false);
    for (const [m, side] of sides) m.side = side;
    if (!hits.length) return null;
    const exit = inside && hits.find(h => h.distance - hits[0].distance > 1e-4);
    const world = exit ? hits[0].point.clone().lerp(exit.point, 0.5) : hits[0].point.clone();
    return o.root.worldToLocal(world);
  }
  function placeTap(o, e) {
    const point = meshPoint(o, e, placing.kind === 'bone' && placing.inside);
    if (!point) return say('Tap on the mesh');
    if (placing.kind === 'widget') {
      const w = widget();
      placing = null;
      if (!w) return;
      return commit(() => {
        const where = W.widgetMatrix(w, matricesOf(o)).setPosition(point);
        W.placeWidget(o.rig.widgets.find(x => x.id === w.id), where, matricesOf(o));
      });
    }
    let at = point.toArray();
    // A tap close to an existing tip joins the chain there.
    const screenTap = new THREE.Vector2(e.clientX, e.clientY);
    const near = o.rig.bones.find(b => screen(o, b.tail)?.distanceTo(screenTap) < 26);
    if (!placing.head) {
      placing.head = near ? [...near.tail] : at;
      placing.parent = near?.id || null;
      say('Root set. Now tap where the tip goes');
      return ui();
    }
    const head = placing.head, parent = placing.parent;
    if (new THREE.Vector3(...at).distanceTo(new THREE.Vector3(...head)) < 1e-3) return;
    commit(rig => {
      const made = R.addBone(rig, { head, tail: at, parent });
      boneId = made.id; pick = null;
      placing.head = at; placing.parent = made.id;
    });
    say('Bone added. Tap again to continue the chain, or press Finish');
  }
  function tap(e) {
    if (carPage) return false;
    let o = active();
    if (!o && state.tab === 'Rigging' && placing && owner()) o = owner();
    if (!o) return false;
    if (gizmo.axis || gizmo.dragging || paint.on) return true;
    o.root.updateMatrixWorld(true);
    if (placing) { placeTap(o, e); return true; }
    const at = new THREE.Vector2(e.clientX, e.clientY), r = meshesOf(o);
    let best = null, distance = 30;
    const test = (point, found, bias = 0) => {
      const s = point && screen(o, point);
      if (s && s.distanceTo(at) - bias < distance) { distance = s.distanceTo(at) - bias; best = found; }
    };
    const showBones = o.rig.display.visible, showWidgets = o.rig.display.widgets !== false;
    if (showWidgets && sub !== 'Bones') for (const w of o.rig.widgets) {
      const matrix = W.widgetMatrix(w, r.matrices);
      for (const path of W.widgetPaths(w)) for (let i = 1; i < path.length; i++) for (const f of [0, 0.25, 0.5, 0.75]) {
        const p = new THREE.Vector3(...path[i - 1]).lerp(new THREE.Vector3(...path[i]), f);
        test(p.applyMatrix4(matrix).toArray(), { type: 'widget', id: w.id }, 6);
      }
    }
    if (showBones) {
      if (sub === 'Bones') for (const b of o.rig.bones) {
        test(b.head, { type: 'head', id: b.id }, 6);
        test(b.tail, { type: 'tail', id: b.id }, 8);
      } else if (o.rig.linked) for (const ik of o.rig.ik) if (ik.influence > 0) {
        test(ik.target, { type: 'target', id: ik.id }, 10);
        if (ik.usePole) test(ik.pole, { type: 'pole', id: ik.id }, 10);
      }
      for (const b of o.rig.bones) {
        const m = r.matrices.get(b.id);
        if (m) for (const f of [0.25, 0.5, 0.75]) test(new THREE.Vector3(0, R.boneLength(b) * f, 0).applyMatrix4(m).toArray(), { type: 'bone', id: b.id });
      }
    }
    if (!best) return false;
    // While a widget is being fitted, tapping a bone only chooses where to assign it.
    if (sub === 'Widgets' && widget() && best.type === 'bone') { boneId = best.id; ui(); return true; }
    if (best.type === 'widget') {
      const w = o.rig.widgets.find(x => x.id === best.id);
      widgetId = w.id;
      if (w.bone) boneId = w.bone;
      if (w.bone && sub === 'Widgets') rememberPoseTarget(o, { type: 'widget', id: w.id });
      if (sub === 'Pose' && o.rig.widgetPoseMode !== 'trs2' && w.bone) rememberPoseTarget(o, { type: 'widget', id: w.id });
      else if (sub !== 'Widgets' && w.bone) {
        const ik = o.rig.linked && o.rig.ik.find(i => i.bone === w.bone && i.influence > 0 && !i.follow);
        best = ik ? { type: 'target', id: ik.id } : { type: 'bone', id: w.bone };
        sub = 'Pose'; rememberPoseTarget(o, best);
      } else { sub = 'Widgets'; pick = best; }
      if (sub === 'Pose' && o.rig.widgetPoseMode !== 'trs2') pick = { type: 'widget', id: w.id };
    } else {
      if (best.type === 'target' || best.type === 'pole') boneId = o.rig.ik.find(i => i.id === best.id).bone;
      else boneId = best.id;
      if (sub === 'Widgets') sub = 'Pose';
      const target = sub === 'Pose' && best.type === 'bone' ? defaultPoseTarget(o, best.id) : best;
      rememberPoseTarget(o, target);
    }
    ui();
    return true;
  }
  function placeGizmo(o) {
    const r = runtime.get(o);
    if (!paint.on && !placing && !pick && boneId && sub !== 'Widgets') pick = { type: 'bone', id: boneId };
    let usable = !paint.on && !placing && pick && r, mode = userMode;
    const set = (position, quaternion) => { proxy.position.copy(position); proxy.quaternion.copy(quaternion); proxy.scale.setScalar(1); };
    if (usable && pick.type === 'widget') {
      const w = widget();
      usable = (sub === 'Widgets' || (sub === 'Pose' && o.rig.widgetPoseMode !== 'trs2')) && !!w && o.rig.display.widgets !== false;
      if (usable && !gizmo.dragging) W.widgetMatrix(w, r.matrices).decompose(proxy.position, proxy.quaternion, proxy.scale);
    } else if (usable && (pick.type === 'head' || pick.type === 'tail')) {
      const b = R.boneById(o.rig, pick.id);
      usable = sub === 'Bones' && b;
      mode = 'translate';
      if (usable && !gizmo.dragging) set(new THREE.Vector3(...b[pick.type]), new THREE.Quaternion());
    } else if (usable && (pick.type === 'target' || pick.type === 'pole')) {
      const ik = o.rig.ik.find(i => i.id === pick.id);
      usable = sub !== 'Bones' && ik && ik.influence > 0 && !ik.follow && o.rig.linked;
      mode = 'translate';
      if (usable && !gizmo.dragging) set(new THREE.Vector3(...ik[pick.type]), new THREE.Quaternion());
    } else if (usable) {
      usable = sub !== 'Widgets' || !widget();
      usable = usable && r.matrices.has(pick.id);
      if (usable && !gizmo.dragging) r.matrices.get(pick.id).decompose(proxy.position, proxy.quaternion, proxy.scale);
    }
    if (usable) { if (gizmo.mode !== mode) gizmo.setMode(mode); if (gizmo.object !== proxy) gizmo.attach(proxy); gizmo.size = 0.75; }
    else if (gizmo.object) gizmo.detach();
    helper.visible = !!usable;
  }
  // One factor for all three axes: whichever handle moved furthest wins.
  function uniformDrag() {
    const ratios = proxy.scale.toArray().map(v => Math.max(0.05, Math.abs(v)) / scaleStart);
    const factor = ratios.reduce((a, b) => Math.abs(Math.log(b)) > Math.abs(Math.log(a)) ? b : a, 1);
    proxy.scale.setScalar(scaleStart * factor);
    return factor;
  }
  function moveLimitedWidget(o, w, candidate, drag) {
    const r = runtime.get(o), bone = R.boneById(o.rig, w.bone);
    if (!r || !bone || !drag) return;
    const constrained = R.constrainWidgetBoneMotion(
      drag.startPosition.toArray(), candidate.toArray(), drag.head.toArray(), drag.axis.toArray(),
      drag.radius, drag.length
    );
    const matrix = r.matrices.get(bone.id);
    if (!matrix) return;
    const pivot = new THREE.Vector3().setFromMatrixPosition(matrix);
    const currentQ = new THREE.Quaternion(), currentScale = new THREE.Vector3();
    matrix.decompose(new THREE.Vector3(), currentQ, currentScale);
    const currentTip = R.tipOf(o.rig, bone.id, r.matrices);
    const currentLength = Math.max(currentTip.distanceTo(pivot), 1e-5);
    const desiredDirection = new THREE.Vector3(...constrained.direction);
    const facing = new THREE.Vector3(0, 1, 0).applyQuaternion(currentQ);
    const nextQ = new THREE.Quaternion().setFromUnitVectors(facing, desiredDirection).multiply(currentQ);
    const desiredBone = new THREE.Matrix4().compose(pivot, nextQ, currentScale);
    R.setPoseFromMatrix(o.rig, bone.id, desiredBone, r.matrices, ['r']);
    const pose = R.poseOf(o.rig, bone.id);
    pose.stretch = Math.max(0.02, (pose.stretch ?? 1) * (constrained.length / currentLength));
    const matrices = R.solveRig(o.rig, resolver(o)).matrices;
    const face = pivot.clone().sub(new THREE.Vector3(...constrained.position)).normalize();
    const faceQ = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), face);
    const target = new THREE.Matrix4().compose(new THREE.Vector3(...constrained.position), faceQ, proxy.scale);
    W.placeWidget(w, target, matrices);
    proxy.position.fromArray(constrained.position);
    proxy.quaternion.copy(faceQ);
    proxy.updateMatrix();
    r.matrices = matrices;
    dirty = true;
  }
  function moveSurroundWidget(o, w, candidate, drag) {
    const r = runtime.get(o), bone = R.boneById(o.rig, w.bone);
    if (!r || !bone || !drag) return;
    const delta = candidate.clone().sub(drag.startPosition);
    const desired = drag.startBoneMatrix.clone();
    const position = new THREE.Vector3().setFromMatrixPosition(desired).add(delta);
    desired.setPosition(position);
    R.setPoseFromMatrix(o.rig, bone.id, desired, r.matrices, ['t']);
    const matrices = R.solveRig(o.rig, resolver(o)).matrices;
    W.placeWidget(w, proxy.matrix.clone(), matrices);
    r.matrices = matrices;
    dirty = true;
  }
  function rotateWidgetBone(o, w, drag) {
    const r = runtime.get(o), bone = R.boneById(o.rig, w.bone);
    if (!r || !bone || !drag) return;
    const deltaQ = proxy.quaternion.clone().multiply(drag.startWidgetQuaternion.clone().invert());
    const pivot = drag.controlMode === 'surround' ? drag.center : drag.head;
    const around = new THREE.Matrix4().makeTranslation(pivot.x, pivot.y, pivot.z)
      .multiply(new THREE.Matrix4().makeRotationFromQuaternion(deltaQ))
      .multiply(new THREE.Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z));
    const desired = around.multiply(drag.startBoneMatrix.clone());
    R.setPoseFromMatrix(o.rig, bone.id, desired, r.matrices, ['t', 'r']);
    const matrices = R.solveRig(o.rig, resolver(o)).matrices;
    W.placeWidget(w, proxy.matrix.clone(), matrices);
    r.matrices = matrices;
    dirty = true;
  }
  function widgetMotionStart(o, w) {
    const matrices = runtime.get(o)?.matrices;
    if (!matrices || !w?.bone) return null;
    const matrix = matrices.get(w.bone);
    if (!matrix) return null;
    const head = new THREE.Vector3().setFromMatrixPosition(matrix);
    const axis = new THREE.Vector3(0, 1, 0).transformDirection(matrix).normalize();
    const tip = R.tipOf(o.rig, w.bone, matrices);
    const startPosition = new THREE.Vector3().setFromMatrixPosition(W.widgetMatrix(w, matrices));
    const widgetWorld = W.widgetMatrix(w, matrices);
    const widgetQuaternion = new THREE.Quaternion();
    widgetWorld.decompose(new THREE.Vector3(), widgetQuaternion, new THREE.Vector3());
    const controlMode = w.controlMode || W.classifyWidgetControlMode(startPosition.toArray(), head.toArray(), tip.toArray());
    w.controlMode = controlMode; // migrate older saved rigs without changing their widget placement
    return {
      id: w.id, head, axis, length: head.distanceTo(tip), radius: head.distanceTo(startPosition),
      startPosition, startBoneMatrix: matrix.clone(), startWidgetQuaternion: widgetQuaternion,
      center: head.clone().lerp(tip, 0.5), controlMode,
    };
  }

  gizmo.addEventListener('objectChange', () => {
    const o = active();
    if (!o || !pick) return;
    proxy.updateMatrix();
    if (pick.type === 'widget') {
      const w = widget();
      if (w) {
        const r = runtime.get(o);
        const poseWidget = sub === 'Pose' && o.rig.widgetPoseMode !== 'trs2' && !!w.bone;
        const drag = widgetDrag?.id === w.id ? widgetDrag : (poseWidget ? widgetMotionStart(o, w) : null);
        if (poseWidget && gizmo.mode === 'translate' && w.controlMode === 'surround') {
          moveSurroundWidget(o, w, proxy.position.clone(), drag);
        } else if (poseWidget && gizmo.mode === 'translate' && o.rig.widgetLimitedMotion !== false) {
          moveLimitedWidget(o, w, proxy.position.clone(), drag);
        } else if (poseWidget && gizmo.mode === 'rotate') {
          rotateWidgetBone(o, w, drag);
        } else {
          W.placeWidget(w, proxy.matrix.clone(), r.matrices);
          // With Limited Motion disabled, retain the earlier unrestricted facing-controller
          // translation behaviour. Scaling always changes only the widget itself.
          if (poseWidget && gizmo.mode === 'translate' && o.rig.widgetLimitedMotion === false && w.controlMode !== 'surround') {
            const boneMatrix = r.matrices.get(w.bone);
            if (boneMatrix) {
              const pivot = new THREE.Vector3(), currentQ = new THREE.Quaternion(), scale = new THREE.Vector3();
              boneMatrix.decompose(pivot, currentQ, scale);
              const direction = proxy.position.clone().sub(pivot);
              const facing = new THREE.Vector3(0, 1, 0).applyQuaternion(currentQ);
              if (direction.lengthSq() > 1e-8 && direction.dot(facing) >= -1e-5) {
                const nextQ = new THREE.Quaternion().setFromUnitVectors(facing, direction.normalize()).multiply(currentQ);
                const desired = new THREE.Matrix4().compose(pivot, nextQ, scale);
                R.setPoseFromMatrix(o.rig, w.bone, desired, r.matrices, ['r']);
                dirty = true;
              }
            }
          }
        }
      }
      return;
    }
    if (pick.type === 'head' || pick.type === 'tail') {
      const b = R.boneById(o.rig, pick.id), next = proxy.position.toArray();
      R.setBoneEnds(o.rig, b.id, pick.type === 'head' ? next : b.head, pick.type === 'tail' ? next : b.tail);
    } else if (pick.type === 'target' || pick.type === 'pole') {
      o.rig.ik.find(i => i.id === pick.id)[pick.type] = proxy.position.toArray();
    } else if (sub === 'Bones') {
      // Rest pose: move, turn or resize the whole bone while fitting it to the mesh.
      const start = R.boneById(dragStart || o.rig, pick.id);
      const head = new THREE.Vector3(...start.head), tail = new THREE.Vector3(...start.tail);
      const length = head.distanceTo(tail);
      const b = R.boneById(o.rig, pick.id);
      if (gizmo.mode === 'translate') {
        const delta = proxy.position.clone().sub(head);
        R.setBoneEnds(o.rig, b.id, head.add(delta).toArray(), tail.add(delta).toArray());
      } else if (gizmo.mode === 'rotate') {
        const dir = new THREE.Vector3(0, 1, 0).applyQuaternion(proxy.quaternion);
        R.setBoneEnds(o.rig, b.id, b.head, dir.clone().multiplyScalar(length).add(head).toArray());
        const plain = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
        const twist = plain.invert().multiply(proxy.quaternion);
        b.roll = 2 * Math.atan2(twist.y, twist.w);
      } else {
        const factor = uniformDrag();
        R.setBoneEnds(o.rig, b.id, b.head, tail.sub(head).multiplyScalar(factor).add(head).toArray());
      }
    } else {
      if (gizmo.mode === 'scale') { uniformDrag(); proxy.updateMatrix(); }
      const parts = { translate: ['t'], rotate: ['r'], scale: ['s'] }[gizmo.mode];
      R.setPoseFromMatrix(o.rig, pick.id, proxy.matrix.clone(), runtime.get(o).matrices, parts);
    }
    dirty = true;
  });
  gizmo.addEventListener('dragging-changed', e => {
    orbit.enabled = !e.value;
    const o = active();
    if (!o) return;
    if (e.value) {
      dragStart = R.clone(o.rig); scaleStart = proxy.scale.x;
      const w = pick?.type === 'widget' ? widget() : null;
      widgetDrag = w && sub === 'Pose' && o.rig.widgetPoseMode !== 'trs2' && w.bone
        ? widgetMotionStart(o, w) : null;
    } else if (dragStart) {
      const before = dragStart; dragStart = null; widgetDrag = null; dirty = false; refresh(o); record(o, before); ui();
    }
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
    if (drive && carPage) {
      button('← Back to rigging', () => { carPage = false; drive.close(); ui(); });
      return drive.page({ title, note, button, toggle, slider, choose });
    }
    const carButton = () => { if (drive) button('🚗 Car driver', () => { carPage = true; if (paint.on) setPaint(false); else ui(); }); };
    if (!o) { note('Select a mesh object (a shape or an imported static model) to rig it.'); carButton(); return; }
    const rig = o.rig;
    if (!rig?.bones.length && K.skeletonBones(o.root).length) {
      note(o.name + ' comes with its own skeleton (' + K.skeletonBones(o.root).length + ' bones).');
      button('Use its skeleton', () => useSkeleton(o), true);
      if (o.clips.length) note('Its imported animation pauses while you pose it. Remove the rig to get it back.');
      title('Vehicles');
      carButton();
      return;
    }
    if (!rig?.bones.length) {
      note(o.name + ' has no bones yet. Pick a starting skeleton:');
      button('Bone chain (3)', () => preset('chain'));
      button('Humanoid', () => preset('humanoid'));
      button('Single bone', () => addSingle(o));
      button(placing ? 'Finish placing' : 'Draw bones on mesh', () => startPlacing(), !!placing);
      if (placing) note(placing.head ? 'Tap where the tip goes.' : 'Tap the mesh where the root goes.');
      title('Vehicles');
      carButton();
      return;
    }
    if (rig.imported && sub === 'Bones') sub = 'Pose';
    for (const name of SUBMODES) if (!(rig.imported && name === 'Bones')) button(name, () => setSub(name), sub === name);
    const d = rig.display;
    button(d.draw === 'solid' ? 'View: Solid' : 'View: Wire', () => { d.draw = d.draw === 'solid' ? 'wire' : 'solid'; ui(); });
    toggle('X-ray', d, 'xray');
    title('Bone');
    choose(rig.bones.map(b => [b.id, b.name]), bone()?.id ?? '', v => { boneId = v; if (sub === 'Pose') rememberPoseTarget(o, defaultPoseTarget(o, v)); else if (!(sub === 'Widgets' && widget())) pick = { type: 'bone', id: v }; ui(); });
    const b = bone();
    if (!b) note('Tap a bone in the viewport or choose one above.');
    ({ Bones: bonesPage, Pose: posePage, Widgets: widgetPage, Constraints: constraintPage, Look: lookPage })[sub]({ o, rig, b, title, note, button, toggle, slider, choose });
    const warnings = runtime.get(o)?.warnings || [];
    for (const w of new Set(warnings)) note('⚠ ' + w);
  }
  function startPlacing() {
    if (placing) { placing = null; return ui(); }
    const o = owner();
    if (!o) return;
    if (!o.rig) { o.rig = R.createRig(); }
    sub = 'Bones'; pick = null;
    placing = { kind: 'bone', inside: true, head: null, parent: null };
    refresh(o); ui();
    say('Tap the mesh to set the root, then tap for the tip');
  }
  function addSingle(o) {
    commit(rig => {
      const box = restBox(o), c = box.getCenter(new THREE.Vector3());
      boneId = R.addBone(rig, { head: [c.x, box.min.y, c.z], tail: [c.x, box.max.y, c.z] }).id;
    });
  }

  function bonesPage({ o, rig, b, title, note, button, slider }) {
    note('Rest pose. Tap a joint ball to move one end, or tap a bone body to Move / Rotate / Scale the whole bone.');
    button(placing ? 'Finish placing' : 'Draw bones on mesh', () => startPlacing(), !!placing);
    if (placing) {
      note(placing.head ? 'Tap where the tip goes.' : 'Tap the mesh where the root goes.');
      button(placing.inside ? 'Depth: inside mesh' : 'Depth: on surface', () => { placing.inside = !placing.inside; ui(); });
    }
    if (b) {
      title('Size of ' + b.name);
      const view = { length: R.boneLength(b), thickness: b.thickness || 1 };
      const max = Math.max(5, view.length * 3);
      slider('Length (taller / shorter)', view, 'length', 0.02, max, 0.02, () => {
        const head = new THREE.Vector3(...b.head), dir = new THREE.Vector3(...b.tail).sub(head).normalize();
        R.setBoneEnds(rig, b.id, b.head, dir.multiplyScalar(view.length).add(head).toArray()); refresh(o);
      });
      slider('Thickness', view, 'thickness', 0.3, 3, 0.1, () => { b.thickness = view.thickness; });
      title('Edit');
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
    rig.widgetLimitedMotion ??= true;
    button('Transform', () => { poseSub = 'Transform'; ui(); }, poseSub === 'Transform');
    button('Widget Pose', () => { poseSub = 'Widget Pose'; ui(); }, poseSub === 'Widget Pose');
    if (poseSub === 'Widget Pose') {
      title('Widget Pose');
      button(rig.widgetLimitedMotion ? 'Limited Motion · ON' : 'Limited Motion · OFF',
        () => commit(r => { r.widgetLimitedMotion = !r.widgetLimitedMotion; }), rig.widgetLimitedMotion);
      note(rig.widgetLimitedMotion
        ? 'ON: the widget travels on a fixed-radius arc around the bone tip. The widget face stays aimed at the bone tip while the bone follows the widget. This state can be keyed.'
        : 'OFF: the widget uses the normal TRS1 movement with no fixed-distance orbit. This state can be keyed.');
      return;
    }
    if (rig.imported) button('Remove rig', () => { const before = R.clone(rig); release(o); delete o.rig; record(o, before); boneId = pick = null; ui(); keysChanged(); });
    else if (!rig.weights) { note('Bind the mesh to make it follow the bones.'); button('Bind mesh (auto weights)', bind, true); }
    if (o.mesh && o.mesh.v.length < 60) { note('This mesh has very few points, so it cannot bend smoothly.'); button('Add mesh detail', () => detail(o)); }
    note('FK: tap a bone and use Rotate / Move. IK: tap the pink target and drag it. ◇+ keys the whole pose.');
    button('Reset pose', () => commit(r => R.resetPose(r)));
    const mode = rig.widgetPoseMode === 'trs2' ? 'trs2' : 'trs1';
    title('Widget pose mode');
    button('TRS1 · Widget drives bone', () => commit(r => { r.widgetPoseMode = 'trs1'; rememberPoseTarget(o, defaultPoseTarget(o, b?.id || boneId)); }), mode === 'trs1');
    button('TRS2 · Existing bone TRS', () => commit(r => { r.widgetPoseMode = 'trs2'; if (r.poseTarget?.type === 'widget') rememberPoseTarget(o, { type: 'bone', id: b?.id || boneId }); }), mode === 'trs2');
    note(mode === 'trs1' ? 'Move the assigned widget to turn its bone around the bone pivot. Rotate turns the bone; Scale changes only the widget. A widget below the pivot will not flip the bone downward.' : 'TRS2 keeps the existing direct bone Move / Rotate / Scale behaviour.');
    if (!b) return;
    title('Transform ' + b.name);
    const p = R.poseOf(rig, b.id);
    const view = { tx: p.t[0], ty: p.t[1], tz: p.t[2], rx: p.r[0] * 180 / Math.PI, ry: p.r[1] * 180 / Math.PI, rz: p.r[2] * 180 / Math.PI, s: p.s[0] };
    const write = () => {
      const now = R.poseOf(rig, b.id);
      now.t = [view.tx, view.ty, view.tz]; now.r = [view.rx, view.ry, view.rz].map(v => v * Math.PI / 180); now.s = R.uniform(view.s);
      refresh(o);
    };
    for (const [key, text] of [['tx', 'Move X'], ['ty', 'Move Y'], ['tz', 'Move Z']]) slider(text, view, key, -10, 10, 0.02, write);
    for (const [key, text] of [['rx', 'Rotate X'], ['ry', 'Rotate Y'], ['rz', 'Rotate Z']]) slider(text, view, key, -360, 360, 5, write);
    slider('Scale', view, 's', 0.05, 5, 0.05, write);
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
    if (drive) button('🚗 Car driver', () => { carPage = true; ui(); });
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

  function newWidget(o, data) {
    const b = bone(), matrices = matricesOf(o);
    const m = b && matrices.get(b.id);
    let position, quaternion = new THREE.Quaternion(), size;
    if (b && m) {
      position = new THREE.Vector3(0, R.boneLength(b) / 2, 0).applyMatrix4(m);
      m.decompose(new THREE.Vector3(), quaternion, new THREE.Vector3());
      size = W.wrapSize(b, [...W.pointsOf(meshesOf(o).meshes)], R.boneLength(b) * 0.45);
    } else {
      const box = restBox(o);
      position = box.getCenter(new THREE.Vector3());
      size = box.getSize(new THREE.Vector3()).length() * 0.2;
    }
    const made = { id: 'w' + o.rig.seq++, bone: null, color: W.WIDGET_COLOURS[o.rig.widgets.length % W.WIDGET_COLOURS.length], pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1], ...data };
    W.placeWidget(made, new THREE.Matrix4().compose(position, quaternion, new THREE.Vector3(size, size, size)), matrices);
    o.rig.widgets.push(made);
    o.rig.display.widgets = true;
    widgetId = made.id; pick = { type: 'widget', id: made.id };
    return made;
  }
  const editWidget = fn => commit((rig, o) => fn(rig.widgets.find(w => w.id === widgetId), rig, o));
  function pad(existing) {
    const o = active(), b = bone();
    openDrawPad({
      strokes: existing?.strokes || [], colour: existing?.color, assignTo: b?.name || '', say,
      onSave: ({ strokes, colour, assign }) => commit((rig, object) => {
        if (object !== o) throw new Error('The selected object changed');
        let w = existing && rig.widgets.find(x => x.id === existing.id);
        if (w) Object.assign(w, { shape: 'custom', strokes, color: colour });
        else w = newWidget(object, { shape: 'custom', strokes, color: colour });
        if (assign && b) { W.assignWidget(rig, w, b.id, matricesOf(object)); rememberPoseTarget(object, { type: 'widget', id: w.id }); }
        widgetId = w.id; pick = { type: 'widget', id: w.id };
      }),
    });
  }
  function widgetPage({ o, rig, b, title, note, button, slider, choose }) {
    note('A widget is the controller of a bone. Make one, place it with Move / Rotate / Scale, then assign it.');
    title('Generate rig widget');
    for (const [shape, name] of W.WIDGET_SHAPES) button(name, () => commit((r, object) => { newWidget(object, { shape }); }));
    button('✎ Draw custom widget', () => pad(null), true);
    if (!rig.widgets.length) return;
    title('Widgets');
    const names = rig.widgets.map(w => [w.id, (w.shape === 'custom' ? 'Custom' : W.WIDGET_SHAPES.find(s => s[0] === w.shape)?.[1]) + ' → ' + (R.boneById(rig, w.bone)?.name || 'not assigned')]);
    choose([['', 'Choose a widget'], ...names], widget()?.id || '', v => { widgetId = v || null; const w = widget(); if (w?.bone) { boneId = w.bone; rememberPoseTarget(o, { type: 'widget', id: w.id }); } else pick = w ? { type: 'widget', id: w.id } : null; ui(); });
    const w = widget();
    if (!w) return note('Tap a widget in the viewport or choose one.');
    if (b && w.bone !== b.id) button('Assign to ' + b.name, () => commit((r, object) => { const x = r.widgets.find(v => v.id === widgetId); W.assignWidget(r, x, b.id, matricesOf(object)); rememberPoseTarget(object, { type: 'widget', id: x.id }); }), true);
    if (w.bone) button('Unassign', () => commit((r, object) => { const x = r.widgets.find(v => v.id === widgetId); W.assignWidget(r, x, null, matricesOf(object)); if (r.poseTarget?.type === 'widget' && r.poseTarget.id === x.id) rememberPoseTarget(object, { type: 'bone', id: boneId }); }));
    note(w.bone ? 'Assigned to ' + R.boneById(rig, w.bone)?.name + '. Still editable.' : 'Not assigned. Choose a bone above, then Assign.');
    button(placing ? 'Tap the mesh…' : 'Place by tapping mesh', () => { placing = placing ? null : { kind: 'widget' }; ui(); }, !!placing);
    title('Colour');
    for (const c of W.WIDGET_COLOURS) {
      const swatch = button(w.color === c ? '●' : ' ', () => editWidget(x => { x.color = c; }));
      swatch.style.cssText = 'background:' + c + ';color:#000;width:30px;height:30px;padding:0;border-radius:50%';
    }
    title('Shape');
    for (const [shape, name] of W.WIDGET_SHAPES) button(name, () => editWidget(x => { x.shape = shape; }), w.shape === shape);
    button(w.shape === 'custom' ? 'Edit drawing' : 'Draw my own', () => pad(w), w.shape === 'custom');
    title('Size and placement');
    const view = { size: Math.cbrt(w.scale[0] * w.scale[1] * w.scale[2]), x: w.pos[0], y: w.pos[1], z: w.pos[2], rx: w.rot[0] * 180 / Math.PI, ry: w.rot[1] * 180 / Math.PI, rz: w.rot[2] * 180 / Math.PI };
    const live = () => widget();
    slider('Size', view, 'size', 0.02, Math.max(5, view.size * 3), 0.02, () => { const x = live(), f = view.size / Math.cbrt(x.scale[0] * x.scale[1] * x.scale[2]); x.scale = x.scale.map(v => v * f); });
    for (const [i, key] of ['x', 'y', 'z'].entries()) slider('Offset ' + key.toUpperCase(), view, key, -10, 10, 0.02, () => { live().pos[i] = view[key]; });
    for (const [i, key] of ['rx', 'ry', 'rz'].entries()) slider('Turn ' + 'XYZ'[i], view, key, -360, 360, 5, () => { live().rot[i] = view[key] * Math.PI / 180; });
    button('Duplicate', () => editWidget((x, r) => { const copy = { ...R.clone(x), id: 'w' + r.seq++, bone: null }; if (x.bone) { copy.bone = x.bone; W.assignWidget(r, copy, null, matricesOf(o)); } r.widgets.push(copy); widgetId = copy.id; pick = { type: 'widget', id: copy.id }; }));
    button('Delete widget', () => commit(r => { r.widgets = r.widgets.filter(x => x.id !== widgetId); widgetId = null; pick = null; }));
  }

  function lookPage({ rig, title, note, button, toggle }) {
    const d = rig.display;
    note('Bones and widgets are non-renderable: they never appear in images, video or GLB export.');
    title('Bone appearance');
    for (const [type, name] of BONE_TYPES) button(name, () => { d.type = type; ui(); }, d.type === type);
    title('Show');
    toggle('Bones', d, 'visible');
    button('Widgets', () => { d.widgets = d.widgets === false; ui(); }, d.widgets !== false);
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
    card.hidden = !o || !o.rig.bones.length || o.rig.imported || carPage;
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
    if (o && !R.boneById(o.rig, boneId)) { boneId = null; if (pick?.type !== 'widget') pick = null; }
    if (state.tab !== 'Rigging') { placing = null; if (carPage) { carPage = false; drive?.close(); } }
    for (const x of objects) if (x.rig) refresh(x);
    drawCard();
    if (!o && gizmo.object) gizmo.detach();
    return !!o || carPage;   // the car page places parts itself, so the editor gizmo stays away
  }
  function draw(renderer) {
    const o = active();
    if (!o || carPage) { if (gizmo.object) gizmo.detach(); return; }
    if (o.rig.constraints.some(c => c.target && !R.boneById(o.rig, c.target)) || o.rig.ik.some(i => i.follow)) refresh(o);
    const r = meshesOf(o);
    if (dirty) { dirty = false; refresh(o); }
    o.root.updateMatrixWorld(true);
    overlay.base.matrix.copy(o.root.matrixWorld);
    overlay.base.matrixWorldNeedsUpdate = true;
    if (o.rig.bones.some(b => !r.matrices.has(b.id))) refresh(o);
    overlay.update(o.rig, r.matrices, { selected: boneId, joints: false, widget: sub === 'Widgets' ? widgetId : null });
    if (paint.on && paint.owner === o) overlay.showHeat(r.meshes, paint.draft, boneId, paint.version + ':' + boneId);
    placeGizmo(o);
    overlay.draw(renderer, camera, o.rig, gizmo.object ? helper : null);
  }

  return {
    page, sync, draw, tap, addKey, deleteKey, applyTime, release,
    setGizmoMode(mode) {
      userMode = mode;
      // Rotate and Scale act on a whole bone, so a picked joint or IK handle gives way to its bone.
      if (mode !== 'translate' && pick && pick.type !== 'bone' && pick.type !== 'widget' && boneId) pick = { type: 'bone', id: boneId };
    },
    /** True while this object's mesh is being posed, so the live viewport should draw it itself. */
    posing: (o, playing) => !!o.rig?.bones.length && ((state.tab === 'Rigging' && o === state.selected) || (playing && o.rig.keys.length > 0)),
    poseSignature: o => o.rig?.imported ? JSON.stringify([o.rig.pose, o.rig.ik.map(i => [i.target, i.influence])]) : '',
    dragging: () => gizmo.dragging || !!gizmo.axis || paint.active !== null,
    setDetailHook(fn) { detailHook = fn; },
    keyTimes: () => active()?.rig.keys.map(k => k.t) || [],
    save: o => o.rig ? R.clone(o.rig) : undefined,
    load(o, data) {
      if (data?.version !== 1 || !Array.isArray(data.bones)) return;
      o.rig = R.clone(data);
      o.rig.widgets ||= [];
      o.rig.widgetPoseMode ||= 'trs1';
      if (!BONE_TYPES.some(t => t[0] === o.rig.display.type)) o.rig.display.type = 'octahedral';
      refresh(o);
    },
  };
}
