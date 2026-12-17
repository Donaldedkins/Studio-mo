// Floating-button tray: a floating control (gizmo size bar, Move/Rotate/Scale pad, operation bar, multiselect exit,
// update-render button, ...) that sits on top of other buttons can be tucked away with a double tap or a long press.
// It only tucks away when another button is actually showing beneath it. Tucked controls become chips at the very
// bottom of the Animation tab (below all its features); tapping a chip brings the control back.

const LABELS = {
  gizmoBar: 'Gizmo size', tsr: 'Move / Rotate / Scale', opbar: 'Operation bar',
  multiExit: 'Multiselect exit', dofUpdate: 'Update render', rigWeights: 'Weight painting',
};
// Never floating controls: layout shells, overlays, dialogs, readouts.
const SKIP = new Set(['top', 'lefttools', 'view', 'panel', 'scenePanel', 'time', 'graph', 'msg', 'dialog', 'homeScreen',
  'stats', 'numericPad', 'renderEnginePad', 'lightModal']);
const HIDE_CLASS = 'dock-hidden';
const OTHER_SELECTOR = 'button,input,select,textarea,a[href],summary,[role="button"]';

export const TIMING = { doubleTapMs: 320, longPressMs: 600, moveSlop: 10, tapSlop: 28, minOverlapPx: 60, minOverlapShare: 0.2 };

/** Area of the intersection of two {left,top,right,bottom} rects (0 when they do not touch). */
export function overlapArea(a, b) {
  const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return w > 0 && h > 0 ? w * h : 0;
}
/** Centre of the intersection of two rects. */
export function overlapCentre(a, b) {
  return [(Math.max(a.left, b.left) + Math.min(a.right, b.right)) / 2, (Math.max(a.top, b.top) + Math.min(a.bottom, b.bottom)) / 2];
}
/** True when `other` is covered enough by `rect` for it to count as "a button sharing the same screen space". */
export function sharesSpace(rect, other, t = TIMING) {
  const area = overlapArea(rect, other);
  const otherArea = Math.max(1, (other.right - other.left) * (other.bottom - other.top));
  return area >= Math.min(t.minOverlapPx, otherArea) && area / otherArea >= t.minOverlapShare;
}

/** Decides tap gestures. Pure state machine so it can be tested without a browser. */
export function createGestureTracker(t = TIMING) {
  let last = null;
  return {
    /** Registers a tap on `key` at (x, y, time). Returns true when it completes a double tap. */
    tap(key, x, y, at) {
      const hit = last && last.key === key && at - last.at <= t.doubleTapMs && Math.hypot(x - last.x, y - last.y) <= t.tapSlop;
      last = hit ? null : { key, x, y, at };
      return !!hit;
    },
    reset() { last = null; },
  };
}

export function createDockTray({ say = () => {}, doc = document, now = () => performance.now() } = {}) {
  const docked = new Map();            // id -> element
  let tray = null;
  const gestures = createGestureTracker();

  if (!doc.getElementById('dockTrayCss')) {
    const css = doc.createElement('style');
    css.id = 'dockTrayCss';
    css.textContent = `.${HIDE_CLASS}{display:none!important}` +
      '#dockTray{margin:14px 0 6px;padding-top:6px;border-top:1px solid #3b4653}' +
      '#dockTray .dockChips{display:flex;flex-wrap:wrap;gap:6px}' +
      '#dockTray .dockChip{border:1px solid #b4f06a;color:#b4f06a;background:#202833;border-radius:14px;padding:6px 10px;font-size:11px}' +
      '#dockTray .dockNote{font-size:10px;color:#81909f;margin:4px 0}';
    doc.head.append(css);
  }

  /** The floating control a touch landed on, or null. Only labelled (id) direct children of <body> that float. */
  function floaterOf(target) {
    let el = target?.closest ? target : target?.parentElement;
    while (el && el.parentElement !== doc.body) el = el.parentElement;
    if (!el || !el.id || SKIP.has(el.id) || el.dataset.dock === 'off') return null;
    const cs = doc.defaultView.getComputedStyle(el);
    if (cs.position !== 'fixed') return null;
    const r = el.getBoundingClientRect(), vw = doc.defaultView.innerWidth, vh = doc.defaultView.innerHeight;
    if (r.width > vw * 0.6 || r.height > vh * 0.5) return null;      // overlays and docks are not floating buttons
    return el;
  }

  /** Is there another button showing under `el` (really on screen, not clipped or hidden)? */
  function hasButtonUnder(el) {
    const r = el.getBoundingClientRect();
    for (const o of doc.querySelectorAll(OTHER_SELECTOR)) {
      if (el.contains(o) || o.closest('#dockTray')) continue;
      const or = o.getBoundingClientRect();
      if (!or.width || !or.height || !sharesSpace(r, or)) continue;
      const [cx, cy] = overlapCentre(r, or);
      if (doc.elementsFromPoint(cx, cy).includes(o)) return true;
    }
    return false;
  }

  function dock(el) {
    el.classList.add(HIDE_CLASS);
    docked.set(el.id, el);
    say(`${LABELS[el.id] || el.id} tucked away — restore it at the bottom of the Animation tab`);
    refresh();
  }
  function restore(id) {
    const el = docked.get(id);
    if (!el) return;
    el.classList.remove(HIDE_CLASS);
    docked.delete(id);
    say(`${LABELS[id] || id} restored`);
    refresh();
  }

  function refresh() {
    if (!tray?.isConnected) return;
    tray.replaceChildren();
    const title = doc.createElement('h4'); title.textContent = 'Minimised controls';
    tray.append(title);
    if (!docked.size) {
      const n = doc.createElement('div'); n.className = 'dockNote';
      n.textContent = 'Double-tap or long-press a floating button that covers another button to tuck it here.';
      tray.append(n);
      return;
    }
    const chips = doc.createElement('div'); chips.className = 'dockChips';
    for (const id of docked.keys()) {
      const b = doc.createElement('button'); b.className = 'dockChip'; b.textContent = `${LABELS[id] || id} ↗`;
      b.title = 'Bring back'; b.onclick = () => restore(id);
      chips.append(b);
    }
    tray.append(chips);
  }

  /** Call at the end of the Animation page: puts the tray below every other feature in the panel. */
  function mount(panel) {
    tray = doc.getElementById('dockTray') || doc.createElement('div');
    tray.id = 'dockTray';
    panel.append(tray);
    refresh();
  }

  // --- gestures (capture phase, so they work whatever the control does with its own taps) ---
  let press = null, swallowClick = false;
  const clearPress = () => { if (press) clearTimeout(press.timer); press = null; };
  doc.addEventListener('pointerdown', e => {
    clearPress(); swallowClick = false;
    const el = floaterOf(e.target);
    if (!el) return;
    const holdsRepeat = !!e.target.closest?.('[title^="Hold"]');          // e.g. gizmo ▲ ▼ use long press themselves
    const noDouble = !!e.target.closest?.('#quickkey');                    // a double tap there would add two keyframes
    if (!noDouble && gestures.tap(el.id, e.clientX, e.clientY, now())) {
      if (hasButtonUnder(el)) { swallowClick = true; e.preventDefault(); dock(el); }
      return;
    }
    if (holdsRepeat) return;
    press = { x: e.clientX, y: e.clientY, timer: setTimeout(() => {
      press = null;
      if (hasButtonUnder(el)) { swallowClick = true; dock(el); }
    }, TIMING.longPressMs) };
  }, true);
  doc.addEventListener('pointermove', e => {
    if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > TIMING.moveSlop) clearPress();
  }, true);
  for (const ev of ['pointerup', 'pointercancel']) doc.addEventListener(ev, clearPress, true);
  doc.addEventListener('click', e => {
    if (!swallowClick) return;
    swallowClick = false; e.stopPropagation(); e.preventDefault();
  }, true);

  return { mount, dock, restore, docked: () => [...docked.keys()], hasButtonUnder, floaterOf };
}
