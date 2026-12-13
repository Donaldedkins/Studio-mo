// Breaks an imported model into its parts, so wheels and doors can be picked one by one.
import * as THREE from '../../lib/three.module.js';

const solid = node => { let found = false; node.traverse(n => { if (n.isMesh) found = true; }); return found; };

/** The named pieces at the first level where the model branches: a wheel stays one piece with its rim. */
export function partsOf(root) {
  let node = root;
  for (;;) {
    const children = node.children.filter(solid);
    if (node.isMesh || children.length > 1) break;
    if (!children.length) break;
    node = children[0];
  }
  const pieces = node.children.filter(solid);
  if (node.isMesh) pieces.unshift(node);
  return pieces.length > 1 ? pieces : [];
}

export function hasSkin(root) { let found = false; root.traverse(n => { if (n.isSkinnedMesh) found = true; }); return found; }

/** A free-standing copy of one piece, standing exactly where it is now. */
export function detachPart(root, piece) {
  root.updateMatrixWorld(true);
  const copy = piece.clone(piece !== root);
  if (piece.isMesh) for (const child of [...copy.children]) if (piece.children.some(c => c.name === child.name && solid(c))) copy.remove(child);
  copy.position.set(0, 0, 0); copy.quaternion.identity(); copy.scale.set(1, 1, 1);
  copy.updateMatrix();
  // A fit group keeps any shear from the parents, which position/rotation/scale cannot express.
  const fit = new THREE.Group(), holder = new THREE.Group();
  fit.matrixAutoUpdate = false;
  fit.matrix.copy(piece.matrixWorld);
  const centre = new THREE.Box3().setFromObject(piece).getCenter(new THREE.Vector3());
  fit.matrix.premultiply(new THREE.Matrix4().makeTranslation(-centre.x, -centre.y, -centre.z));
  fit.matrixWorldNeedsUpdate = true;
  holder.position.copy(centre);
  fit.add(copy);
  holder.add(fit);
  return holder;
}
