// The scene tree and the "Hierarchy" controls of the side panel.
import * as H from './hierarchy.js';
import { longPress } from './objects/longpress.js';
import { attachTreeDrag } from './tree-drag.js';

const collapsed = new Set();

export function renderTree({ host, objects, state, select, marked = () => false, toggleVisible, setParent, say, redraw, hold }) {
  host.replaceChildren();
  const order = H.treeOrder(objects, collapsed); host._order = order.map(x => x.o);
  for (const { o, depth, children } of order) {
    const row = document.createElement('div'); row.className = 'scene-row';
    const name = document.createElement('button');
    name.className = o === state.selected || marked(o) ? 'on' : '';
    name.style.paddingLeft = (6 + Math.min(depth, 6) * 9) + 'px';
    name.style.overflow = 'hidden'; name.style.whiteSpace = 'nowrap'; name.style.textOverflow = 'ellipsis';
    const fold = document.createElement('span');
    fold.textContent = children ? (collapsed.has(o.id) ? '▸ ' : '▾ ') : (o === state.selected ? '▣ ' : '□ ');
    if (children) fold.onclick = e => { e.stopPropagation(); collapsed.has(o.id) ? collapsed.delete(o.id) : collapsed.add(o.id); redraw(); };
    name.append(fold, (H.boneOf(o) ? '🦴 ' : '') + o.name);
    name.title = o.name;
    name.onclick = () => select(o);
    if (hold) longPress(name, () => hold(o));
    const eye = document.createElement('button');
    eye.className = 'scene-eye'; eye.title = o.root.visible ? 'Hide object' : 'Show object'; eye.textContent = o.root.visible ? '◉' : '○';
    eye.onclick = () => toggleVisible(o);
    const link = document.createElement('button');
    const parented = !!H.parentOf(o, objects);
    link.className = 'scene-parent'; link.title = parented ? 'Unparent' : 'Parent the selected object to this one';
    link.textContent = parented ? '↗' : '⌁';
    link.onclick = () => {
      if (parented) return setParent(o, null);
      if (!state.selected || state.selected === o) return say('First select the child, then press ⌁ on its new parent');
      setParent(state.selected, o);
    };
    const grip = document.createElement('button');
    grip.className = 'scene-grip'; grip.textContent = '⠿'; grip.title = 'Drag to move into or out of a group'; grip.style.cssText = 'padding:0 4px;min-width:18px;opacity:.7';
    attachTreeDrag(grip, o, { host, objects, setParent, say, redraw });
    row.append(grip, name, eye, link); host.append(row);
  }
  if (!objects.length) { const n = document.createElement('div'); n.textContent = 'No objects yet'; n.style.color = '#8290a2'; host.append(n); }
}

export function hierarchyPage({ o, objects, api, select, title, note, button, choose }) {
  if (!o) return;
  title('Hierarchy');
  const parent = H.parentOf(o, objects);
  note(parent ? o.name + ' is a child of ' + parent.name + (H.boneOf(o) ? ', following a bone.' : '.') : o.name + ' has no parent.');
  const allowed = objects.filter(x => x !== o && !H.isUnder(x, o, objects));
  note('Parent');
  choose([['', 'None'], ...allowed.map(x => [String(x.id), x.name])], parent ? String(parent.id) : '',
    v => api.setParent(o, objects.find(x => String(x.id) === v) || null));
  if (parent?.rig?.bones.length) {
    note('Follow one bone of ' + parent.name);
    choose([['', 'Whole object'], ...parent.rig.bones.map(b => [b.id, b.name])], H.boneOf(o) || '', v => api.setParent(o, parent, v || null));
  }
  if (parent) button('Select parent', () => select(parent));
  const kids = H.childrenOf(o, objects);
  if (kids.length) { note('Children'); for (const k of kids.slice(0, 40)) button(k.name, () => select(k)); }
  note('Group with');
  choose([['', 'Choose an object…'], ...allowed.filter(x => x !== parent && x.kind !== 'camera').map(x => [String(x.id), x.name])], '',
    v => { const other = objects.find(x => String(x.id) === v); if (other) api.group([o, other]); });
  button('Put in new group', () => api.group([o]));
  if (o.kind === 'model') button('Centre pivot', () => api.centrePivot(o));
  button('Delete object (keeps children)', () => api.remove(o));
}
