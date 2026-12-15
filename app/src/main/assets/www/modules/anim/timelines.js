// "Timelines": every animated owner in one scrolling list; tap one to make it the timeline being edited.
export function listTimelines(tracks, objects, names = {}) {
  const rows = [];
  for (const owner of Object.keys(tracks)) {
    const set = tracks[owner] || {}, times = Object.values(set).flat().map(k => k.t);
    if (!times.length) continue;
    const o = objects.find(x => String(x.id) === owner);
    const label = owner === 'camera' ? (names.camera || 'Viewport camera') : owner === 'light' ? (names.light || 'Light') : (o?.name || 'Object ' + owner);
    rows.push({ owner, label, channels: Object.keys(set), keys: Object.values(set).reduce((n, l) => n + l.length, 0), first: Math.min(...times), last: Math.max(...times), isObject: !!o });
  }
  const rank = r => r.owner === 'camera' ? 1 : r.owner === 'light' ? 2 : 0;
  return rows.sort((a, b) => rank(a) - rank(b) || a.label.localeCompare(b.label));
}

export function createTimelinesSheet({ host = document.body, anchor, rows, currentOwner, choose, groups, currentGroup, chooseGroup, fps }) {
  const btn = document.createElement('button'); btn.id = 'timelinesBtn'; btn.textContent = 'Timelines'; btn.title = 'All timelines';
  btn.style.cssText = 'padding:4px 8px;font-size:11px';
  anchor.after(btn);
  let sheet = null;
  const close = () => { sheet?.remove(); sheet = null; btn.classList.remove('on'); };
  function open() {
    close(); btn.classList.add('on');
    sheet = document.createElement('div'); sheet.id = 'timelinesSheet';
    sheet.style.cssText = 'position:fixed;left:8px;right:8px;bottom:calc(var(--timeline-height,44px) + 6px);z-index:16;max-height:42vh;display:flex;gap:8px;padding:8px;background:#202833f4;border:1px solid #b4f06a;border-radius:12px';
    const list = document.createElement('div'); list.style.cssText = 'flex:1;overflow:auto;overscroll-behavior:contain';
    const side = document.createElement('div'); side.style.cssText = 'width:42%;max-width:200px;display:flex;flex-direction:column;gap:6px';
    const title = document.createElement('div'); title.textContent = 'Timelines'; title.style.cssText = 'color:#b4f06a;font-weight:700;margin-bottom:4px';
    list.append(title);
    const data = rows();
    if (!data.length) { const n = document.createElement('div'); n.textContent = 'Nothing is animated yet.'; n.style.color = '#8290a2'; list.append(n); }
    for (const r of data) {
      const b = document.createElement('button');
      b.style.cssText = 'display:block;width:100%;text-align:left;margin:3px 0;padding:7px';
      b.className = r.owner === currentOwner() ? 'on' : '';
      b.textContent = r.label + ' · ' + r.keys + ' keys · f' + Math.round(r.first * fps()) + '–' + Math.round(r.last * fps());
      b.onclick = () => { choose(r); close(); };
      list.append(b);
    }
    const label = document.createElement('div'); label.textContent = 'Animating'; label.style.cssText = 'color:#8290a2;font-size:10px';
    const sel = document.createElement('select');
    for (const [id, text] of groups()) { const o = document.createElement('option'); o.value = id; o.textContent = text; sel.append(o); }
    sel.value = currentGroup(); sel.onchange = () => { chooseGroup(sel.value); };
    const x = document.createElement('button'); x.textContent = '✕ Close'; x.onclick = close;
    side.append(label, sel, x); sheet.append(list, side); host.append(sheet);
  }
  btn.onclick = () => sheet ? close() : open();
  return { open, close, button: btn };
}
