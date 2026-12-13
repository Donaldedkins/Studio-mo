// What the three.js canvas draws over the native Filament view.
//
// Re-sending a mesh to Filament on every drag step is far too slow to feel live. So while a mesh is being
// posed it is hidden in Filament and drawn here at full frame rate, then handed back once Filament has
// loaded the final shape.
import * as THREE from '../lib/three.module.js';

/** posing(o): is its shape changing now. current(o): has Filament loaded and shown the latest shape. */
export function createFilamentPreview({ posing, current }) {
  const held = new Set();
  return {
    update(objects) {
      for (const o of [...held]) if (!objects.includes(o)) held.delete(o);
      for (const o of objects) {
        if (posing(o)) held.add(o);
        else if (held.has(o) && current(o)) held.delete(o);
      }
    },
    /** While posing, Filament hides the object (and does not re-send it). */
    hides: o => held.has(o) && posing(o),
    objects: () => [...held],
  };
}

/** Clears the canvas to transparent and draws only the previewed objects and editor helpers. */
export function drawOverFilament({ renderer, scene, camera, objects, preview, helpers }) {
  const roots = new Set(objects.map(o => o.root));
  const wanted = new Set([...preview.map(o => o.root), ...helpers.filter(Boolean)]);
  // Keep the parents of wanted objects visible too, but hide any other editor object among their children.
  const keep = new Set();
  for (const node of wanted) for (let n = node; n && n !== scene; n = n.parent) keep.add(n);
  const changed = [];
  const hide = node => { if (node.visible) { changed.push(node); node.visible = false; } };
  for (const node of scene.children) if (!node.isLight && !keep.has(node)) hide(node);
  for (const root of roots) if (!wanted.has(root)) {
    if (keep.has(root)) root.traverse(n => { if (n.isMesh && !keep.has(n)) hide(n); });
    else hide(root);
  }
  const background = scene.background, colour = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha();
  scene.background = null;
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  renderer.render(scene, camera);
  renderer.setClearColor(colour, alpha);
  scene.background = background;
  for (const node of changed) node.visible = true;
}
