// A file browser inside Anora. Android lists the folders; file contents are served from https://app.local/_file/.
import { extOf } from '../import/zip.js';

const SIDE_FILES = ['bin', 'mtl', 'png', 'jpg', 'jpeg', 'webp', 'bmp'];
const IMAGES = ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'];
const VIDEOS = ['mp4', 'webm', 'mkv', 'mov', '3gp'];
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', bmp: 'image/bmp', gif: 'image/gif',
  mp4: 'video/mp4', webm: 'video/webm', mkv: 'video/x-matroska', mov: 'video/quicktime', '3gp': 'video/3gpp' };
export const mimeOf = name => MIME[extOf(name)] || '';
export const mediaKind = name => (IMAGES.includes(extOf(name)) ? 'image' : VIDEOS.includes(extOf(name)) ? 'video' : null);

const el = (tag, props = {}, ...children) => { const n = Object.assign(document.createElement(tag), props); n.append(...children); return n; };

const encoded = path => path.split('/').filter(Boolean).map(encodeURIComponent).join('/');
export const fileUrl = path => 'https://app.local/_file/' + encoded(path);
/** A small JPEG made by Android (a frame for videos), so big pictures do not fill memory. */
export const thumbUrl = (path, size) => 'https://app.local/_thumb/' + encoded(path) + '?s=' + size;

/** For a loose model, the textures and companions next to it (and in a textures folder) come along. */
export function companions(entry, folder, list) {
  if (!['gltf', 'fbx', 'obj'].includes(extOf(entry.name))) return [];
  const pick = (items, dir) => items.filter(f => !f.dir && SIDE_FILES.includes(extOf(f.name))).map(f => ({ ...f, path: dir + '/' + f.name }));
  const out = pick(list(folder), folder);
  for (const sub of list(folder).filter(f => f.dir && /^(textures?|maps|materials)$/i.test(f.name))) out.push(...pick(list(folder + '/' + sub.name), folder + '/' + sub.name));
  return out.slice(0, 60);
}

const read = async (path, name) => {
  const response = await fetch(fileUrl(path));
  if (!response.ok) throw new Error('Could not read ' + name);
  return new File([await response.blob()], name, { type: mimeOf(name) });
};

/**
 * android: the AndroidFiles bridge. accept: extensions to show. Resolves with File objects,
 * 'system' to use Android's own picker, or null if closed.
 */
export function browse(android, { accept, title = 'Open a file' }) {
  const list = path => { try { return JSON.parse(android.list(path)) || []; } catch { return []; } };
  const home = android.home();
  let folder = home;
  try { folder = localStorage.getItem('anora.folder') || home; } catch { /* storage may be unavailable */ }
  return new Promise(resolve => {
    const layer = el('div', { className: 'om-layer' }), card = el('div', { className: 'om-card om-files' });
    layer.append(card); document.body.append(layer);
    const finish = value => { document.removeEventListener('visibilitychange', redraw); layer.remove(); resolve(value); };
    const row = (text, fn) => el('button', { textContent: text, onclick: fn });
    function redraw() { if (!card.querySelector('.om-preview')) draw(); }
    function draw() {
      card.replaceChildren(el('h3', { textContent: title }));
      card.append(el('div', { className: 'om-bar' },
        row('⬆ Up', () => { if (folder !== home) { folder = folder.slice(0, folder.lastIndexOf('/')) || home; draw(); } }),
        row('Downloads', () => { folder = home + '/Download'; draw(); }),
        row('Phone', () => { folder = home; draw(); }),
        row('Other app…', () => finish('system')),
        row('✕', () => finish(null))));
      if (!android.hasAccess()) {
        card.append(el('p', { textContent: 'Anora needs permission to show your folders. Allow it once, then come back.' }),
          row('Allow file access', () => android.requestAccess()), row('Refresh', draw));
        return;
      }
      card.append(el('p', { textContent: folder.replace(home, 'Phone') }));
      const entries = list(folder).filter(f => !f.name.startsWith('.') && (f.dir || accept.includes(extOf(f.name))))
        .sort((a, b) => b.dir - a.dir || a.name.localeCompare(b.name));
      if (!entries.length) card.append(el('p', { textContent: 'No matching files here.' }));
      for (const f of entries) {
        const kind = f.dir ? null : mediaKind(f.name);
        const label = f.name + (f.dir ? '' : '  ·  ' + (f.size / 1048576).toFixed(1) + ' MB');
        const button = row('', () => {
          if (f.dir) { folder += '/' + f.name; draw(); return; }
          try { localStorage.setItem('anora.folder', folder); } catch { /* not essential */ }
          if (kind) preview(f, kind); else load(f);
        });
        if (kind) {
          button.className = 'om-file';
          const thumb = el('img', { className: 'om-thumb', loading: 'lazy', alt: '', src: thumbUrl(folder + '/' + f.name, 96) });
          button.append(thumb, el('span', { textContent: (kind === 'video' ? '\u25b6 ' : '') + label }));
        } else button.textContent = (f.dir ? '📁 ' : '📄 ') + label;
        card.append(button);
      }
    }
    async function load(f) {
      card.replaceChildren(el('h3', { textContent: 'Reading ' + f.name + '\u2026' }));
      try {
        const files = [await read(folder + '/' + f.name, f.name)];
        for (const side of companions(f, folder, list)) files.push(await read(side.path, side.name));
        finish(files);
      } catch (error) { card.replaceChildren(el('h3', { textContent: error.message }), row('Back', draw)); }
    }
    // Look at a picture or play a video before bringing it in.
    function preview(f, kind) {
      const path = folder + '/' + f.name;
      const view = kind === 'video'
        ? el('video', { className: 'om-preview', src: fileUrl(path), poster: thumbUrl(path, 960), controls: true, loop: true, muted: true, autoplay: true, playsInline: true })
        : el('img', { className: 'om-preview', alt: f.name, src: thumbUrl(path, 1280) });
      const info = el('p', { textContent: (f.size / 1048576).toFixed(1) + ' MB' });
      if (kind === 'video') {
        view.onloadedmetadata = () => { info.textContent += ' \u00b7 ' + view.videoWidth + '\u00d7' + view.videoHeight + ' \u00b7 ' + view.duration.toFixed(1) + ' s'; };
        view.onerror = () => { info.textContent = 'This video cannot be played on this phone.'; };
      }
      card.replaceChildren(el('h3', { textContent: f.name }), view, info, row('\u2713 Import', () => load(f)), row('\u2190 Back', draw));
    }
    document.addEventListener('visibilitychange', redraw);
    draw();
  });
}
