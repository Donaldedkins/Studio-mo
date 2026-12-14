// Turns a loaded glTF / FBX / OBJ scene into Anora "pieces":
//  - every part of the model is its own piece and keeps its place in the file's hierarchy;
//  - a skeleton becomes an ordinary, editable Anora rig with the model's own skin weights;
//  - animation clips become ordinary Anora keyframes.
// No DOM; runs in node tests.
import * as THREE from '../../lib/three.module.js';
import * as R from '../rig/core.js';
import { closestEuler } from '../../anim.js';

const hasMesh = node => { let found = false; node.traverse(n => { if (n.isMesh) found = true; }); return found; };
const position = m => new THREE.Vector3().setFromMatrixPosition(m);
const baseName = name => String(name).replace(/_\d+$/, '');

export function upgradeMaterial(m) {
  if (m.isMeshStandardMaterial) return m;
  const n = new THREE.MeshPhysicalMaterial({ color: m.color, map: m.map, normalMap: m.normalMap, transparent: m.transparent,
    opacity: m.opacity, alphaTest: m.alphaTest, side: m.side, vertexColors: m.vertexColors, roughness: 0.5 });
  n.name = m.name;
  return n;
}
const upgrade = material => (Array.isArray(material) ? material.map(upgradeMaterial) : upgradeMaterial(material));

/** Fit to about `size` units, standing on the ground in the middle of the floor. */
export function fitOf(model, size = 2) {
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  if (box.isEmpty()) throw new Error('This file has no visible mesh');
  const extent = box.getSize(new THREE.Vector3()), centre = box.getCenter(new THREE.Vector3());
  const s = size / (Math.max(extent.x, extent.y, extent.z) || 1);
  const matrix = new THREE.Matrix4().makeScale(s, s, s).multiply(new THREE.Matrix4().makeTranslation(-centre.x, -box.min.y, -centre.z));
  // The scale is baked into the geometry, so every Anora object keeps sensible units.
  return { s, node: n => matrix.clone().multiply(n.matrixWorld).multiply(new THREE.Matrix4().makeScale(1 / s, 1 / s, 1 / s)), world: matrix };
}

function plainMesh(source, geometry) {
  const mesh = new THREE.Mesh(geometry, upgrade(source.material));
  mesh.name = source.name;
  return mesh;
}

function staticMesh(source, s) {
  const geometry = source.geometry.clone();
  geometry.morphAttributes = {};
  geometry.deleteAttribute('skinIndex'); geometry.deleteAttribute('skinWeight');
  geometry.scale(s, s, s);
  return plainMesh(source, geometry);
}

/** Bakes a skinned mesh in its current (rest) pose into fitted model space. Returns the mesh and per-vertex bone weights. */
function bakeSkinned(source, fit) {
  const geometry = source.geometry.clone();
  geometry.morphAttributes = {};
  const index = geometry.attributes.skinIndex, weight = geometry.attributes.skinWeight;
  geometry.deleteAttribute('skinIndex'); geometry.deleteAttribute('skinWeight'); geometry.deleteAttribute('tangent');
  const from = source.geometry.attributes.position, fromNormal = source.geometry.attributes.normal;
  const bones = source.skeleton.bones;
  const joint = bones.map((b, i) => b.matrixWorld.clone().multiply(source.skeleton.boneInverses[i]));
  const outer = fit.world.clone().multiply(source.matrixWorld).multiply(source.bindMatrixInverse);
  const points = new Float32Array(from.count * 3), normals = fromNormal ? new Float32Array(from.count * 3) : null;
  const influences = [];
  const sum = new THREE.Matrix4(), full = new THREE.Matrix4(), v = new THREE.Vector3(), normalMatrix = new THREE.Matrix3();
  for (let i = 0; i < from.count; i++) {
    const own = [];
    sum.elements.fill(0);
    let total = 0;
    for (let k = 0; k < index.itemSize; k++) {
      const w = weight.getComponent(i, k), b = index.getComponent(i, k);
      if (!(w > 0) || !bones[b]) continue;
      total += w; own.push([bones[b], w]);
      for (let e = 0; e < 16; e++) sum.elements[e] += joint[b].elements[e] * w;
    }
    if (total > 0) for (let e = 0; e < 16; e++) sum.elements[e] /= total; else sum.identity();
    full.multiplyMatrices(outer, sum).multiply(source.bindMatrix);
    v.fromBufferAttribute(from, i).applyMatrix4(full).toArray(points, i * 3);
    if (normals) v.fromBufferAttribute(fromNormal, i).applyMatrix3(normalMatrix.getNormalMatrix(full)).normalize().toArray(normals, i * 3);
    influences.push(own);
  }
  geometry.setAttribute('position', new THREE.BufferAttribute(points, 3));
  if (normals) geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  return { mesh: plainMesh(source, geometry), influences };
}

function buildRig(bones, fit) {
  const rig = R.createRig(), ids = new Map(), links = [];
  const head = b => position(fit.node(b));
  const span = new THREE.Box3();
  for (const b of bones) span.expandByPoint(head(b));
  const fallback = Math.max(0.05, span.getSize(new THREE.Vector3()).length() * 0.06);
  for (const b of bones) {   // parents come before children in a traversal
    const at = head(b);
    const children = b.children.filter(c => c.isBone).map(head).filter(p => p.distanceTo(at) > 1e-3);
    let tail = children.length ? children.reduce((sum, p) => sum.add(p), new THREE.Vector3()).divideScalar(children.length) : null;
    if (!tail || tail.distanceTo(at) < 1e-3) tail = new THREE.Vector3(0, 1, 0).transformDirection(fit.node(b)).multiplyScalar(fallback).add(at);
    let parent = b.parent;
    while (parent && !ids.has(parent)) parent = parent.parent;
    const made = R.addBone(rig, { name: b.name || 'Bone', parent: parent ? ids.get(parent) : null, head: at.toArray(), tail: tail.toArray() });
    ids.set(b, made.id);
    links.push({ node: b, id: made.id, rest: fit.node(b) });
  }
  return { rig, ids, links };
}

const boneAbove = (node, ids) => { for (let p = node; p; p = p.parent) if (ids.has(p)) return ids.get(p); return null; };

/**
 * @returns {{pieces: Array, rigPiece: object|null}} pieces are ordered parent-first:
 *   {name, parent: index|null, position, quaternion, scale, meshes: Mesh[], source: Object3D|null, rig?, links?}
 */
export function buildPieces(model, { name = 'Model', animated = new Set(), fit = fitOf(model) } = {}) {
  model.updateMatrixWorld(true);
  const skinned = [], boneSet = new Set();
  model.traverse(n => {
    if (n.isBone) boneSet.add(n);
    if (n.isSkinnedMesh) { skinned.push(n); n.skeleton.bones.forEach(b => boneSet.add(b)); }
  });
  const bones = [];
  model.traverse(n => { if (boneSet.has(n)) bones.push(n); });

  const pieces = [];
  const push = (pieceName, parent, world, meshes, source) => {
    const local = parent === null ? world.clone() : pieces[parent].world.clone().invert().multiply(world);
    const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    local.decompose(p, q, s);
    pieces.push({ name: pieceName, parent, position: p, quaternion: q, scale: s, world, meshes, source });
    return pieces.length - 1;
  };

  const inRig = new Set();
  let rigPiece = null;
  if (bones.length) {
    const { rig, ids, links } = buildRig(bones, fit);
    const rigMeshes = [];
    model.traverse(n => { if (n.isMesh && (n.isSkinnedMesh || boneAbove(n, ids))) rigMeshes.push(n); });
    if (rigMeshes.length) {
      const weights = {}, meshes = [];
      for (const source of rigMeshes) {
        inRig.add(source);
        let mesh, influences;
        if (source.isSkinnedMesh) ({ mesh, influences } = bakeSkinned(source, fit));
        else {
          // A rigid piece hanging on a bone: follows that bone completely.
          const geometry = source.geometry.clone().applyMatrix4(fit.world.clone().multiply(source.matrixWorld));
          geometry.morphAttributes = {};
          mesh = plainMesh(source, geometry);
          influences = null;
        }
        const points = mesh.geometry.attributes.position, holder = boneAbove(source, ids);
        const p = new THREE.Vector3();
        for (let i = 0; i < points.count; i++) {
          const w = {};
          if (influences) for (const [bone, value] of influences[i]) { const id = ids.get(bone); w[id] = (w[id] || 0) + value; }
          if (!Object.keys(w).length) w[holder || rig.bones[0].id] = 1;
          weights[R.pointKey(p.fromBufferAttribute(points, i).toArray())] = R.normalize(w);
        }
        meshes.push(mesh);
      }
      rig.weights = weights;
      rig.painted = true;   // the model's own weights are kept until the user re-binds
      rig.bound = R.boneSignature(rig);
      const at = push(name, null, new THREE.Matrix4(), meshes, null);
      rigPiece = pieces[at];
      Object.assign(rigPiece, { rig, links });
    }
  }

  // Rigid parts: keep a node when it has geometry, is animated, or groups two or more branches.
  const merged = node => {
    const kids = node.children;
    return !node.isMesh && kids.length > 1 && kids.every(c => c.isMesh && !c.children.length && !inRig.has(c) && !animated.has(c.name)
      && c.position.lengthSq() < 1e-12 && Math.abs(c.quaternion.w) > 1 - 1e-9 && c.scale.distanceTo(new THREE.Vector3(1, 1, 1)) < 1e-6)
      && new Set(kids.map(c => baseName(c.name))).size === 1;
  };
  const rest = node => hasMesh(node) && (() => { let found = false; node.traverse(n => { if (n.isMesh && !inRig.has(n)) found = true; }); return found; })();
  const found = [];   // tree of kept nodes
  const walk = (node, into) => {
    if (!rest(node)) return;
    const primitives = merged(node);
    const own = primitives ? node.children : node.isMesh && !inRig.has(node) ? [node] : [];
    const branches = primitives ? [] : node.children.filter(rest);
    let list = into;
    if (own.length || (node !== model && (animated.has(node.name) || branches.length > 1))) {
      const entry = { node, own, children: [] };
      into.push(entry); list = entry.children;
    }
    for (const c of branches) walk(c, list);
  };
  walk(model, found);
  const wrap = !rigPiece && found.length > 1 ? push(name, null, new THREE.Matrix4(), [], null) : null;
  const emit = (entry, parent) => {
    const label = entry.node.name || entry.own[0]?.name || name;
    const at = push(found.length === 1 && parent === null && !entry.children.length ? name : label, parent, fit.node(entry.node), entry.own.map(m => staticMesh(m, fit.s)), entry.node);
    for (const c of entry.children) emit(c, at);
  };
  for (const entry of found) emit(entry, rigPiece ? pieces.indexOf(rigPiece) : wrap);
  return { pieces, rigPiece, fit };
}

// ---------- animation ----------
// Drops samples that straight interpolation between their neighbours already gives.
export function thin(rows, tolerance = 0.002) {
  if (rows.length < 3) return rows.map((_, i) => i);
  const keep = [0];
  let from = 0;
  for (let to = 2; to < rows.length; to++) {
    for (let i = from + 1; i < to; i++) {
      const u = (i - from) / (to - from);
      if (rows[i].some((v, c) => Math.abs(rows[from][c] + (rows[to][c] - rows[from][c]) * u - v) > tolerance)) {
        from = to - 1; keep.push(from); break;
      }
    }
  }
  keep.push(rows.length - 1);
  return keep;
}

/**
 * Plays one clip on the source model and records it as Anora keys.
 * @returns {{frames:number, rigKeys:Array|null, tracks:Map<number, object>}}
 */
export function bakeClip(model, clip, built, fps = 24, limit = 1800) {
  const { pieces, rigPiece, fit } = built;
  const frames = Math.max(1, Math.min(limit, Math.round((clip.duration || 0) * fps)));
  const mixer = new THREE.AnimationMixer(model);
  const action = mixer.clipAction(clip);
  action.setLoop(THREE.LoopOnce, 1); action.clampWhenFinished = true; action.play();
  const rig = rigPiece ? R.clone({ ...rigPiece.rig, weights: null }) : null;
  const rigRows = [], rigPoses = [];
  const moving = pieces.map((p, i) => ({ i, p, rows: [], previous: null })).filter(x => x.p.source);
  for (let f = 0; f <= frames; f++) {
    mixer.setTime(Math.min(f / fps, clip.duration));
    model.updateMatrixWorld(true);
    if (rig) {
      rig.pose = {};
      const solved = new Map();
      for (const link of rigPiece.links) {
        const bone = R.boneById(rig, link.id);
        const want = fit.node(link.node).multiply(link.rest.clone().invert()).multiply(R.restMatrix(bone));
        R.setPoseFromMatrix(rig, link.id, want, solved);
        solved.set(link.id, want);
      }
      rigPoses.push(R.clone(rig.pose));
      rigRows.push(rig.bones.flatMap(b => {
        const p = rig.pose[b.id];
        const q = new THREE.Quaternion().setFromEuler(new THREE.Euler().fromArray(p.r));
        if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w);
        return [...p.t, q.x, q.y, q.z, q.w, p.s[0]];
      }));
    }
    for (const part of moving) {
      const parent = part.p.parent === null ? null : pieces[part.p.parent];
      const parentWorld = !parent ? new THREE.Matrix4() : parent.source ? fit.node(parent.source) : parent.world;
      const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
      parentWorld.clone().invert().multiply(fit.node(part.p.source)).decompose(p, q, s);
      const e = new THREE.Euler().setFromQuaternion(q);
      let r = [e.x, e.y, e.z];
      if (part.previous) r = closestEuler(part.previous, r);
      part.previous = r;
      part.rows.push([...p.toArray(), ...r, ...s.toArray()]);
    }
  }
  mixer.stopAllAction();
  model.updateMatrixWorld(true);

  const tracks = new Map();
  for (const part of moving) {
    if (!part.rows.some(row => row.some((v, c) => Math.abs(v - part.rows[0][c]) > 1e-4))) continue;
    const keep = thin(part.rows), set = {};
    ['px', 'py', 'pz', 'rx', 'ry', 'rz', 'sx', 'sy', 'sz'].forEach((c, n) => {
      set[c] = keep.map(f => ({ t: f / fps, v: part.rows[f][n], mode: 'linear', h: [0.42, 0, 0.58, 1], id: `${part.i}:${c}:${f}` }));
    });
    tracks.set(part.i, set);
  }
  const rigKeys = rig && rigRows.some(row => row.some((v, c) => Math.abs(v - rigRows[0][c]) > 1e-4))
    ? thin(rigRows).map(f => ({ t: f / fps, pose: rigPoses[f], widgetLimitedMotion: true, ik: [] })) : null;
  return { frames, rigKeys, tracks };
}
