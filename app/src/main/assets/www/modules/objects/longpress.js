/** Calls `fire` when a finger stays still on `element`. `begin(event)` returns false to ignore a touch. */
export function longPress(element, fire, { ms = 500, slop = 9, begin } = {}) {
  let timer = null, start = null, fired = false;
  const cancel = () => { clearTimeout(timer); timer = null; };
  element.addEventListener('pointerdown', e => {
    cancel(); fired = false;
    if (e.isPrimary === false) return;
    const context = begin ? begin(e) : true;
    if (context === false) return;
    start = [e.clientX, e.clientY];
    timer = setTimeout(() => { fired = true; fire(context, e); }, ms);
  });
  element.addEventListener('pointermove', e => { if (timer && Math.hypot(e.clientX - start[0], e.clientY - start[1]) > slop) cancel(); });
  element.addEventListener('pointerup', cancel);
  element.addEventListener('pointercancel', cancel);
  element.addEventListener('contextmenu', e => e.preventDefault());
  // A long press must not also count as a tap on the same button.
  element.addEventListener('click', e => { if (fired) { fired = false; e.stopImmediatePropagation(); e.preventDefault(); } }, true);
  return cancel;
}
