// Project storage for Anora 3D.
// On Android, projects are files in the app's private storage (no 5 MB limit, survive
// WebView cache clears). In a plain browser, or if the Android side is missing, the
// store falls back to localStorage. This module has no DOM or three.js dependency so it
// can be tested in Node.

export const MAX_LOCAL_PROJECTS = 12;
const LEGACY_KEY = 'anora.v04.projects';

/** Stable, file-safe id for a project name. Same name always gives the same id. */
export function projectId(name) {
  const text = String(name || 'Untitled Project');
  let hash = 5381;
  for (let i = 0; i < text.length; i++) hash = ((hash * 33) ^ text.charCodeAt(i)) >>> 0;
  const slug = text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'project';
  return `${slug}-${hash.toString(36)}`;
}

const metaOf = (data, id) => ({ id, name: data.name || 'Untitled Project', savedAt: data.savedAt || new Date().toISOString() });

export function createProjectStore({ android = null, local = null, key = LEGACY_KEY } = {}) {
  const native = android && typeof android.write === 'function' && typeof android.list === 'function' ? android : null;

  const readLocal = () => {
    try { const items = JSON.parse(local?.getItem(key) || '[]'); return Array.isArray(items) ? items : []; }
    catch { return []; }
  };
  const writeLocal = items => {
    try { local.setItem(key, JSON.stringify(items.slice(0, MAX_LOCAL_PROJECTS))); return true; }
    catch { return false; }
  };

  const store = {
    kind: native ? 'device-files' : (local ? 'browser-storage' : 'none'),

    /** Newest first. Returns {id, name, savedAt} only, never the project data. */
    list() {
      let items;
      if (native) {
        items = String(native.list() || '').split('\n').map(line => {
          try { const m = JSON.parse(line); return m && m.id ? m : null; } catch { return null; }
        }).filter(Boolean);
      } else {
        items = readLocal().filter(p => p && p.data).map(p => ({ id: projectId(p.name), name: p.name, savedAt: p.savedAt }));
      }
      return items.sort((a, b) => String(b.savedAt || '').localeCompare(String(a.savedAt || '')));
    },

    load(id) {
      if (native) {
        const text = native.read(id);
        if (!text) throw new Error('This project could not be found on the device.');
        return JSON.parse(text);
      }
      const hit = readLocal().find(p => projectId(p.name) === id);
      if (!hit) throw new Error('This project could not be found on the device.');
      return hit.data;
    },

    /** Returns {ok, id}. Never throws, so a storage problem cannot lose the user's edit session. */
    save(data) {
      const id = projectId(data?.name);
      try {
        if (native) {
          const ok = native.write(id, JSON.stringify(metaOf(data, id)), JSON.stringify(data));
          return { ok: ok === true, id };
        }
        if (!local) return { ok: false, id };
        const items = readLocal().filter(p => projectId(p.name) !== id);
        items.unshift({ name: data.name, savedAt: data.savedAt, data });
        return { ok: writeLocal(items), id };
      } catch { return { ok: false, id }; }
    },

    remove(id) {
      try {
        if (native) return native.remove(id) === true;
        if (!local) return false;
        return writeLocal(readLocal().filter(p => projectId(p.name) !== id));
      } catch { return false; }
    },

    /**
     * One-time move of projects saved by older builds (localStorage) into device files.
     * The old copy is removed only after every project reads back identically.
     * Returns the number of projects moved.
     */
    migrate() {
      if (!native || !local) return 0;
      const old = readLocal().filter(p => p && p.data && p.name);
      if (!old.length) return 0;
      const have = new Set(store.list().map(p => p.id));
      let moved = 0, allSafe = true;
      for (const p of old) {
        const id = projectId(p.name);
        if (have.has(id)) continue; // a device copy already exists; never overwrite it
        const result = store.save({ ...p.data, name: p.name, savedAt: p.savedAt || p.data.savedAt });
        if (!result.ok) { allSafe = false; continue; }
        try { store.load(id); moved++; } catch { allSafe = false; }
      }
      if (allSafe) { try { local.removeItem(key); } catch { /* leave it; harmless */ } }
      return moved;
    },
  };
  return store;
}
