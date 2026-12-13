// Everything that creates, arranges, saves and restores objects in the hierarchy.
// app.js owns the object list; this module is handed the few functions it needs.
import * as THREE from '../lib/three.module.js';
import * as H from './hierarchy.js';
import { buildPieces, bakeClip } from './import/convert.js';
import { rememberGeometry, packMeshes, unpackMeshes, textureLibrary } from './model-data.js';
import { tracks } from '../anim.js';

const copy = data => JSON.parse(JSON.stringify(data));

export function createSceneObjects({ objects, scene, state, history, time, rigMode, make, detach, select, say, ui }) {
  const insert = o => { objects.push(o); scene.add(o.root); };
  const localOf = o => ({ position: o.root.position.clone(), rotation: o.root.rotation.clone(), scale: o.root.scale.clone() });

  const prepare = o => {
    H.markRoot(o.root);
    if (o.kind === 'model') H.eachOwn(o.root, n => { if (n.isMesh) rememberGeometry(n.geometry); });
    return o;
  };

  // ---------- parenting ----------
  const placement = o => ({ parent: H.parentOf(o, objects), bone: H.boneOf(o), local: localOf(o), keys: tracks[o.id] ? copy(tracks[o.id]) : null });
  function place(o, p) {
    const target = !p.parent ? scene : p.bone ? H.socketFor(p.parent.root, p.bone) : p.parent.root;
    target.add(o.root);
    o.root.position.copy(p.local.position); o.root.rotation.copy(p.local.rotation); o.root.scale.copy(p.local.scale);
    if (p.keys) tracks[o.id] = copy(p.keys); else delete tracks[o.id];
  }
  /** Moves `o` under `parent` without moving it on screen, keys included. Returns {before, after}. */
  function move(o, parent, bone = null) {
    const before = placement(o);
    o.root.parent.updateWorldMatrix(true, false);
    const from = o.root.parent.matrixWorld.clone();
    H.link(o, parent, { scene, objects, bone });
    if (tracks[o.id]) {
      const to = o.root.parent.matrixWorld.clone().invert().multiply(from);
      tracks[o.id] = H.rebaseTracks(tracks[o.id], to, before.local);
    }
    return { before, after: placement(o) };
  }
  const refreshRigs = () => { rigMode.applyTime(time.t); ui(); };
  function setParent(o, parent, bone = null) {
    try {
      const { before, after } = move(o, parent, bone);
      history.push(() => { place(o, before); refreshRigs(); }, () => { place(o, after); refreshRigs(); });
    } catch (error) { return say(error.message); }
    ui();
    say(parent ? o.name + ' now follows ' + parent.name + (bone ? ' (bone)' : '') : o.name + ' is no longer parented');
  }

  /** Removing an object keeps its children: they move up to its parent. */
  function remove(o) {
    const parent = H.parentOf(o, objects), bone = H.boneOf(o);
    const kids = H.childrenOf(o, objects).map(k => ({ k, ...move(k, parent, bone) }));
    const self = move(o, null), keys = tracks[o.id];
    const out = () => { detach(o); delete tracks[o.id]; };
    out();
    history.push(
      () => { if (keys) tracks[o.id] = keys; insert(o); place(o, self.before); for (const x of kids) place(x.k, x.before); select(o); refreshRigs(); },
      () => { for (const x of kids) place(x.k, x.after); place(o, self.after); out(); refreshRigs(); });
    ui();
  }

  /** Call before clearing the scene, so removing a parent cannot take kept objects with it. */
  function flatten() { for (const o of objects) if (o.root.parent !== scene) H.link(o, null, { scene, objects }); }

  function group(members) {
    const g = make(new THREE.Group(), 'group', 'Group');
    const box = new THREE.Box3();
    for (const o of members) box.expandByObject(o.root);
    if (!box.isEmpty()) g.root.position.copy(box.getCenter(new THREE.Vector3()));
    prepare(g); insert(g);
    const above = members.length ? H.parentOf(members[0], objects) : null;
    if (above && members.every(m => H.parentOf(m, objects) === above)) H.link(g, above, { scene, objects });
    const moves = members.map(o => ({ o, ...move(o, g) }));
    const home = placement(g);
    history.push(
      () => { for (const x of moves) place(x.o, x.before); detach(g); refreshRigs(); },
      () => { insert(g); place(g, home); for (const x of moves) place(x.o, x.after); select(g); refreshRigs(); });
    select(g);
    say('Grouped. Move, rotate or animate the group to move everything in it.');
    return g;
  }

  /** Puts the pivot in the middle of the object's own mesh, so wheels, doors and limbs turn about themselves. */
  function centrePivot(o) {
    if (o.kind !== 'model') return say('Centre pivot works on imported parts');
    if (o.rig) return say('Remove the rig before moving the pivot');
    if (tracks[o.id]) return say('Delete this part\'s keyframes before moving its pivot');
    o.root.updateMatrixWorld(true);
    const box = new THREE.Box3(), inverse = o.root.matrixWorld.clone().invert(), point = new THREE.Vector3();
    H.eachOwn(o.root, n => {
      if (!n.isMesh || n.userData.helper) return;
      const m = inverse.clone().multiply(n.matrixWorld), p = n.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) box.expandByPoint(point.fromBufferAttribute(p, i).applyMatrix4(m));
    });
    if (box.isEmpty()) return say('This object has no mesh of its own');
    const centre = box.getCenter(new THREE.Vector3());
    const shift = by => {
      for (const child of o.root.children) {
        if (child.matrixAutoUpdate) child.position.addScaledVector(centre, -by);
        else child.matrix.premultiply(new THREE.Matrix4().makeTranslation(-by * centre.x, -by * centre.y, -by * centre.z));
      }
      o.root.position.add(centre.clone().multiply(o.root.scale).applyQuaternion(o.root.quaternion).multiplyScalar(by));
    };
    shift(1);
    history.push(() => { shift(-1); ui(); }, () => { shift(1); ui(); });
    ui(); say('Pivot centred on ' + o.name);
  }

  // ---------- import ----------
  const uniqueName = base => {
    const taken = new Set(objects.map(o => o.name));
    let name = base, n = 2;
    while (taken.has(name)) name = base + ' ' + n++;
    return name;
  };

  /** `clip` is the index of the animation to apply, or -1 for none. */
  function importModel(model, { name, clips = [], clip = -1 }) {
    const animated = new Set();
    for (const c of clip < 0 ? [] : clips) for (const t of c.tracks) {
      const node = THREE.PropertyBinding.findNode(model, THREE.PropertyBinding.parseTrackName(t.name).nodeName);
      if (node?.name) animated.add(node.name);
    }
    const built = buildPieces(model, { name, animated });
    const baked = clip < 0 ? [] : // Converting is slow for long clips, so a rig keeps the chosen clip and at most seven others to switch to.
      (built.rigPiece ? [...new Set([clips[clip], ...clips.slice(0, 8)])].slice(0, 8) : [clips[clip]]).map(c => ({ name: c.name, clip: c, ...bakeClip(model, c, built, time.fps) }));
    const chosen = baked.find(b => b.clip === clips[clip]);
    const made = built.pieces.map((piece, i) => {
      const root = new THREE.Group();
      root.position.copy(piece.position); root.quaternion.copy(piece.quaternion); root.scale.copy(piece.scale);
      for (const mesh of piece.meshes) { mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = !piece.rig; root.add(mesh); }
      const o = make(root, piece.meshes.length || piece.rig ? 'model' : 'group', uniqueName(piece.name));
      prepare(o); insert(o);
      return o;
    });
    built.pieces.forEach((piece, i) => { if (piece.parent !== null) made[piece.parent].root.add(made[i].root); });
    for (const [i, set] of chosen?.tracks || []) tracks[made[i].id] = set;
    built.pieces.forEach((piece, i) => {
      if (!piece.rig) return;
      const o = made[i];
      const motions = baked.filter(b => b.rigKeys).map(b => ({ name: b.name || 'Animation', frames: b.frames, keys: b.rigKeys }));
      if (motions.length) o.motions = motions;
      rigMode.load(o, { ...piece.rig, keys: copy(chosen?.rigKeys || []) });
    });
    if (chosen) time.frames = Math.max(time.frames, chosen.frames);

    const saved = made.map(o => placement(o));
    history.push(
      () => { for (let i = made.length - 1; i >= 0; i--) { place(made[i], { ...saved[i], parent: null, bone: null, keys: null }); detach(made[i]); } ui(); },
      () => { made.forEach(insert); made.forEach((o, i) => place(o, saved[i])); select(made[0]); refreshRigs(); });
    select(made[0]);
    const bones = built.rigPiece?.rig.bones.length;
    say('Imported ' + made.length + (made.length === 1 ? ' object' : ' objects in a hierarchy') + (bones ? ' · editable rig with ' + bones + ' bones' : '') +
      (chosen ? ' · animation keyed' : ''));
    return made;
  }

  function applyMotion(o, index) {
    const motion = o.motions?.[index];
    if (!motion || !o.rig) return;
    const before = copy(o.rig.keys), after = copy(motion.keys);
    const set = keys => () => { o.rig.keys = copy(keys); refreshRigs(); };
    set(after)();
    history.push(set(before), set(after));
    time.frames = Math.max(time.frames, motion.frames);
    ui(); say('Motion: ' + motion.name);
  }

  function duplicate(o) {
    if (o.kind !== 'model') return false;
    const library = textureLibrary(), meshes = packMeshes(o.root, library);
    const root = new THREE.Group();
    root.add(...unpackMeshes(meshes, library.textures));
    const made = make(root, 'model', uniqueName(o.name + ' copy'));
    prepare(made); insert(made);
    const p = placement(o);
    p.local.position.x += 0.4; p.keys = null;
    place(made, p);
    if (o.motions) made.motions = copy(o.motions);
    rigMode.load(made, rigMode.save(o));
    history.push(() => { detach(made); ui(); }, () => { insert(made); place(made, p); select(made); refreshRigs(); });
    select(made);
    return true;
  }

  // ---------- projects ----------
  const common = o => ({
    parent: H.parentOf(o, objects)?.id ?? null, followBone: H.boneOf(o), visible: o.root.visible,
  });
  const transform = o => ({ position: o.root.position.toArray(), rotation: o.root.rotation.toArray().slice(0, 3), order: o.root.rotation.order, scale: o.root.scale.toArray() });

  /** Saved form of an imported part or a group. `library` collects the textures for the whole project. */
  function pack(o, library) {
    return { kind: o.kind, id: o.id, name: o.name, ...transform(o), ...common(o),
      ...(o.kind === 'model' ? { meshes: packMeshes(o.root, library), rig: rigMode.save(o), motions: o.motions } : {}) };
  }

  function unpack(item, textures, images) {
    const root = new THREE.Group();
    if (item.meshes) root.add(...unpackMeshes(item.meshes, textures, images));
    const o = make(root, item.kind === 'group' ? 'group' : 'model', item.name || 'Part');
    o.name = item.name || o.name;
    prepare(o); insert(o);
    root.rotation.order = item.order || 'XYZ';
    root.position.fromArray(item.position); root.rotation.fromArray(item.rotation); root.scale.fromArray(item.scale);
    if (item.motions) o.motions = copy(item.motions);
    rigMode.load(o, item.rig);
    return o;
  }

  /** Re-creates parent links once every object exists. Saved transforms are already relative to the parent. */
  function relink(items, idMap) {
    const find = id => objects.find(o => o.id === idMap.get(String(id)));
    for (const item of items) {
      const o = find(item.id);
      if (!o) continue;
      o.root.visible = item.visible !== false;
      const parent = item.parent == null ? null : find(item.parent);
      if (parent) (item.followBone ? H.socketFor(parent.root, item.followBone) : parent.root).add(o.root);
      // Constraint and IK targets name other objects by id, and ids change when a project is opened.
      for (const ik of o.rig?.ik || []) if (ik.follow && idMap.has(String(ik.follow))) ik.follow = String(idMap.get(String(ik.follow)));
      for (const c of o.rig?.constraints || []) if (c.target && idMap.has(String(c.target))) c.target = String(idMap.get(String(c.target)));
    }
  }

  return { insert, prepare, setParent, remove, flatten, group, centrePivot, importModel, applyMotion, duplicate, pack, common, unpack, relink };
}
