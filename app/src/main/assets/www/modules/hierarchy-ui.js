// The scene tree and the "Hierarchy" controls of the side panel.
import * as H from './hierarchy.js';
import { longPress } from './objects/longpress.js';
import { attachTreeDrag } from './tree-drag.js';

const collapsed = new Set();
let lastSelected = null;

const ICONS = { group: '⊕', model: '◇', prim: '■', camera: '🎥', lamp: '💡', media: '🖼' };
export const iconFor = o => ICONS[o.kind] || '□';

const make = (tag, className, text = '') => { const n = document.createElement(tag); n.className = className; n.textContent = text; return n; };

/** A newly selected child (picked in the viewport, say) must be visible in the tree, so its parents open. */
export function reveal(o, objects) {
  for (let p = o && H.parentOf(o, objects); p; p = H.parentOf(p, objects)) collapsed.delete(p.id);
}

export function renderTree({ host, objects, state, select, marked = () => false, toggleVisible, setParent, say, redraw, hold }) {
  host.replaceChildren();
  if (state.selected !== lastSelected) { lastSelected = state.selected; reveal(state.selected, objects); }
  const order = H.treeOrder(objects, collapsed); host._order = order.map(x => x.o);
  for (const { o, depth, children } of order) {
    const row = make('div', 'scene-row' + (H.shown(o.root) ? '' : ' scene-dim'));
    const cell = make('div', 'scene-cell' + (o === state.selected || marked(o) ? ' on' : ''));
    // One guide line per level shows what belongs to what.
    for (let i = 0; i < Math.min(depth, 6); i++) cell.append(make('i', 'scene-guide'));
    const fold = make('button', 'scene-fold', children ? (collapsed.has(o.id) ? '▸' : '▾') : '');
    if (children) {
      fold.title = collapsed.has(o.id) ? 'Expand' : 'Collapse';
      fold.onclick = () => { collapsed.has(o.id) ? collapsed.delete(o.id) : collapsed.add(o.id); redraw(); };
    } else fold.disabled = true;
    const name = make('button', 'scene-name');
    name.append(make('span', 'scene-icon', H.boneOf(o) ? '🦴' : iconFor(o)), o.name + (children ? ' (' + children + ')' : ''));
    name.title = o.name;
    name.onclick = () => select(o);
    if (hold) longPress(name, () => hold(o));
    cell.append(fold, name);
    const eye = make('button', 'scene-eye', o.root.visible ? '◉' : '○');
    eye.title = o.root.visible ? 'Hide object' : 'Show object';
    eye.onclick = () => toggleVisible(o);
    const parented = !!H.parentOf(o, objects);
    const link = make('button', 'scene-parent', parented ? '↗' : '⌁');
    link.title = parented ? 'Unparent' : 'Parent the selected object to this one';
    link.onclick = () => {
      if (parented) return setParent(o, null);
      if (!state.selected || state.selected === o) return say('First select the child, then press ⌁ on its new parent');
      setParent(state.selected, o);
    };
    const grip = make('button', 'scene-grip', '⠿');
    grip.title = 'Drag to move into or out of a group';
    attachTreeDrag(grip, o, { host, objects, setParent, say, redraw });
    row.append(grip, cell, eye, link); host.append(row);
  }
  if (!objects.length) { const n = make('div', '', 'No objects yet'); n.style.color = '#8290a2'; host.append(n); }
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
  if (o.kind === 'model' || o.kind === 'group') {
    button('Origin to centre', () => api.originTo(o, 'centre'));
    button('Origin to bottom', () => api.originTo(o, 'bottom'));
  }
  button('Delete object (keeps children)', () => api.remove(o));
}
