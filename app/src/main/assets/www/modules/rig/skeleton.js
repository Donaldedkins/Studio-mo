// Lets Anora pose a model that arrives with its own skeleton. The model keeps its own skin weights:
// each Anora bone simply drives the matching imported bone.
import * as THREE from '../../lib/three.module.js';
import { addBone, restMatrix } from './core.js';

export function skeletonBones(root) {
  const out = [];
  root.traverse(n => { if (n.isBone) out.push(n); });
  return out;
}

const relative = (root, node) => root.matrixWorld.clone().invert().multiply(node.matrixWorld);

/** Adds one rig bone per imported bone and returns how to drive them. Call with the model in its rest pose. */
export function adoptSkeleton(rig, root) {
  root.updateMatrixWorld(true);
  const bones = skeletonBones(root), ids = new Map(), links = [];
  const head = b => new THREE.Vector3().setFromMatrixPosition(relative(root, b));
  const size = new THREE.Box3();
  for (const b of bones) size.expandByPoint(head(b));
  const fallback = Math.max(0.05, size.getSize(new THREE.Vector3()).length() * 0.06);
  for (const b of bones) {   // parents come before children in a traversal
    const at = head(b);
    const children = b.children.filter(c => c.isBone).map(head).filter(p => p.distanceTo(at) > 1e-3);
    let tail = children.length ? children.reduce((s, p) => s.add(p), new THREE.Vector3()).divideScalar(children.length) : null;
    if (!tail || tail.distanceTo(at) < 1e-3) tail = new THREE.Vector3(0, 1, 0).transformDirection(relative(root, b)).multiplyScalar(fallback).add(at);
    let parent = b.parent;
    while (parent && !ids.has(parent)) parent = parent.parent;
    const made = addBone(rig, { name: b.name || 'Bone', parent: parent ? ids.get(parent) : null, head: at.toArray(), tail: tail.toArray() });
    ids.set(b, made.id);
    links.push({ node: b, id: made.id, rest: relative(root, b), local: [b.position.clone(), b.quaternion.clone(), b.scale.clone()] });
  }
  return links;
}

/** Moves the imported bones to follow the solved rig. matrices: Map(id -> posed matrix in object space). */
export function poseSkeleton(rig, links, root, matrices) {
  root.updateMatrixWorld(true);
  for (const { node, id, rest } of links) {
    const bone = rig.bones.find(b => b.id === id), posed = matrices.get(id);
    if (!bone || !posed) continue;
    const want = posed.clone().multiply(restMatrix(bone).invert()).multiply(rest);
    node.parent.updateWorldMatrix(true, false);
    relative(root, node.parent).invert().multiply(want).decompose(node.position, node.quaternion, node.scale);
    node.updateMatrixWorld(true);
  }
}

export function restoreSkeleton(links) {
  for (const { node, local: [p, q, s] } of links) { node.position.copy(p); node.quaternion.copy(q); node.scale.copy(s); }
}
