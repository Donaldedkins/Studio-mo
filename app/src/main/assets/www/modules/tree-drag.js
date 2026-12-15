// Drag a row of the scene list (by its ⠿ handle): drop on another row to make it the parent, or on the top bar to
// take the object out of its group or hierarchy.
import * as H from './hierarchy.js';

export function canDrop(dragged, target, objects) {
  if (!dragged) return false;
  if (target === null) return !!H.parentOf(dragged, objects);          // take out: only if it has a parent
  return target !== dragged && !H.isUnder(target, dragged, objects) && H.parentOf(dragged, objects) !== target;
}

export function attachTreeDrag(handle, o, { host, objects, setParent, say, redraw }) {
  handle.style.touchAction = 'none';
  let ghost = null, bar = null, over = null;
  const rowAt = (x, y) => document.elementFromPoint(x, y)?.closest?.('.scene-row') || null;
  const clear = () => { ghost?.remove(); bar?.remove(); ghost = bar = null; host.querySelectorAll('.drop-on').forEach(r => r.classList.remove('drop-on')); over = null; };
  handle.addEventListener('pointerdown', e => {
    if (!e.isPrimary) return; e.preventDefault(); e.stopPropagation();
    handle.setPointerCapture(e.pointerId);
    ghost = document.createElement('div'); ghost.textContent = '⠿ ' + o.name;
    ghost.style.cssText = 'position:fixed;z-index:50;pointer-events:none;padding:4px 8px;background:#202833;border:1px solid #b4f06a;border-radius:8px;font-size:11px;color:#b4f06a;max-width:60vw;overflow:hidden;white-space:nowrap';
    bar = document.createElement('div'); bar.textContent = '⤴ Drop here to take out of its group';
    bar.style.cssText = 'padding:6px;margin-bottom:4px;border:1px dashed ' + (canDrop(o, null, objects) ? '#b4f06a' : '#3b4653') + ';border-radius:8px;font-size:10px;color:#8290a2;text-align:center';
    host.prepend(bar); document.body.append(ghost); move(e);
  });
  const move = e => {
    if (!ghost) return;
    ghost.style.left = (e.clientX + 10) + 'px'; ghost.style.top = (e.clientY - 12) + 'px';
    host.querySelectorAll('.drop-on').forEach(r => r.classList.remove('drop-on'));
    const row = rowAt(e.clientX, e.clientY), r = bar.getBoundingClientRect();
    over = e.clientY >= r.top && e.clientY <= r.bottom && e.clientX >= r.left && e.clientX <= r.right ? { out: true } : row ? { row } : null;
    if (over?.row) { const t = [...host.querySelectorAll('.scene-row')].indexOf(over.row); over.target = host._order?.[t] || null; if (canDrop(o, over.target, objects)) over.row.classList.add('drop-on'); }
    bar.style.background = over?.out && canDrop(o, null, objects) ? '#b4f06a33' : '';
  };
  handle.addEventListener('pointermove', move);
  const end = e => {
    if (!ghost) return; const d = over; clear();
    if (!d) return;
    if (d.out) { if (canDrop(o, null, objects)) setParent(o, null); else say(o.name + ' is not inside a group'); }
    else if (d.target && canDrop(o, d.target, objects)) setParent(o, d.target);
    else if (d.target) say('Cannot drop ' + o.name + ' there');
    redraw();
  };
  handle.addEventListener('pointerup', end); handle.addEventListener('pointercancel', () => { clear(); });
}
