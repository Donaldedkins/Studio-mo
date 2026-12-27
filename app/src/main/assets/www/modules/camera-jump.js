// A small temporary pill at the top of the viewport that appears when a camera is selected and jumps into that camera's view.
// It goes away by itself after 3 seconds, when something else is selected, or after it is tapped.

export const JUMP_MS = 3000;

function domPill(o, onTap) {
  const b = document.createElement('button');
  b.textContent = '🎥 Camera view';
  b.setAttribute('aria-label', 'Jump into camera view of ' + (o.name || 'camera'));
  const top = (document.getElementById('top')?.getBoundingClientRect().bottom ?? 44) + 40; // below the stats readout
  b.style.cssText = `position:fixed;left:50%;top:${top}px;transform:translateX(-50%);z-index:40;padding:6px 12px;font:600 12px system-ui;`
    + 'color:#fff;background:#1d6fe8;border:0;border-radius:999px;box-shadow:0 4px 14px #0007;opacity:0;transition:opacity .2s;touch-action:manipulation;width:auto';
  b.onclick = e => { e.stopPropagation(); onTap(); };
  document.body.append(b);
  requestAnimationFrame(() => { b.style.opacity = '1'; });
  return { remove() { b.style.opacity = '0'; setTimeout(() => b.remove(), 220); } };
}

/**
 * enter(camera) jumps into its view. inView(camera) says whether the viewport already shows it.
 * make / schedule / cancel can be replaced (the tests do).
 */
export function createCameraJump({ enter, inView, make = domPill, schedule = (fn, ms) => setTimeout(fn, ms), cancel = id => clearTimeout(id) }) {
  let pill = null, timer = null, shownFor = null;
  const hide = () => { if (timer !== null) cancel(timer); timer = null; pill?.remove(); pill = null; shownFor = null; };
  return {
    /** Call whenever the selection changes. */
    onSelect(o) {
      hide();
      if (!o || o.kind !== 'camera' || inView(o)) return;
      shownFor = o;
      pill = make(o, () => { const cam = shownFor; hide(); if (cam) enter(cam); });
      timer = schedule(hide, JUMP_MS);
    },
    hide,
    isShowing: () => !!pill
  };
}
