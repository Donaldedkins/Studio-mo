// A dot on the selected group's origin. It is a screen overlay, so it never appears in renders or picking.
import * as THREE from '../../lib/three.module.js';
import { shown } from '../hierarchy.js';

/** Screen position of a world point, or null when it is behind the camera or outside the view. */
export function screenPoint(world, camera, rect) {
  const p = world.clone().project(camera);
  if (p.z < -1 || p.z > 1 || Math.abs(p.x) > 1 || Math.abs(p.y) > 1) return null;
  return { x: rect.left + (p.x + 1) / 2 * rect.width, y: rect.top + (1 - p.y) / 2 * rect.height };
}

export function createOriginDot({ dom, camera, state }) {
  const dot = document.createElement('div'); dot.id = 'originDot'; dot.hidden = true; document.body.append(dot);
  const world = new THREE.Vector3();
  const tick = () => {
    requestAnimationFrame(tick);
    const o = state.selected;
    // Only over the live 3D view: not at home, in clean view or while something covers the screen.
    const idle = !o || o.kind !== 'group' || !shown(o.root) || /\b(atHome|clean|rendering)\b/.test(document.body.className);
    const at = idle ? null : screenPoint(o.root.getWorldPosition(world), camera, dom.getBoundingClientRect());
    dot.hidden = !at;
    if (at) { dot.style.left = at.x + 'px'; dot.style.top = at.y + 'px'; }
  };
  tick();
}
