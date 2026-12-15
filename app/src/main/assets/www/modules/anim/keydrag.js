// Timeline keys: drag to retime (all channels of the key's keying set move together), long press for the key menu,
// other keying sets drawn grayed.
export const frameTime = (x, left, width, total, fps) => {
  const f = Math.round(Math.min(1, Math.max(0, (x - left) / Math.max(1, width))) * total * fps);
  return f / fps;
};
/** Grayed when the key's channel is outside the keying set being edited. */
export const dimmed = (channel, activeChannels) => !activeChannels.includes(channel);

/** Moves every key at `fromT` on `channels` to `toT`. Refuses (returns false) if another key already sits at `toT`. */
export function moveKeysAt(set, channels, fromT, toT, eps = 1e-4) {
  if (Math.abs(fromT - toT) < eps) return true;
  const lists = channels.map(c => set?.[c]).filter(Boolean);
  if (lists.some(l => l.some(k => Math.abs(k.t - toT) < eps && Math.abs(k.t - fromT) >= eps))) return false;
  for (const list of lists) { for (const k of list) if (Math.abs(k.t - fromT) < eps) k.t = toT; list.sort((a, b) => a.t - b.t); }
  return true;
}

let styled = false;
export function keyStyles() {
  if (styled || typeof document === 'undefined') return; styled = true;
  const s = document.createElement('style');
  s.textContent = '.keytick{touch-action:none}.keytick.dim{opacity:.32;filter:grayscale(1)}.keytick.dragging{outline:2px solid #fff;z-index:5}';
  document.head.append(s);
}

export function attachKeyDrag(mark, { lane, total, fps, onStart, onDrag, onEnd, onLong, ms = 520, slop = 6 }) {
  keyStyles();
  let down = null, timer = null, longFired = false;
  const stop = () => { clearTimeout(timer); timer = null; };
  mark.addEventListener('pointerdown', e => {
    if (!e.isPrimary) return;
    down = { x: e.clientX, y: e.clientY, moved: false }; longFired = false;
    try { mark.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
    onStart?.();
    timer = setTimeout(() => { if (down && !down.moved) { longFired = true; onLong?.(); } }, ms);
  });
  mark.addEventListener('pointermove', e => {
    if (!down || longFired) return;
    if (!down.moved && Math.hypot(e.clientX - down.x, e.clientY - down.y) < slop) return;
    down.moved = true; stop(); mark.classList.add('dragging');
    const r = lane.getBoundingClientRect();
    const t = frameTime(e.clientX, r.left, r.width, total, fps);
    if (onDrag(t)) mark.style.left = (t / total * 100) + '%';
  });
  const end = () => { stop(); if (!down) return; const moved = down.moved; down = null; mark.classList.remove('dragging'); mark._consume = moved || longFired; if (moved) onEnd?.(); };
  mark.addEventListener('pointerup', end); mark.addEventListener('pointercancel', end);
  return { consumed: () => { const c = mark._consume; mark._consume = false; return !!c; } };
}
