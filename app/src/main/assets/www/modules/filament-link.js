// Keeps the native Filament view in step with the editor, one object at a time.
//
// The editor (three.js) is the source of truth. Every editor object becomes its own small glTF asset in
// Filament, so editing one object only re-sends that object. Moving, animating and hiding never re-send
// anything: transforms stream every frame and visibility is a switch. Nothing here waits on the GPU thread,
// and a failure can never loop: each failing object backs off and the rest of the scene keeps working.
//
// Pure logic. Everything it touches (the Android bridge, the scene, the exporter, the clock) is passed in, so
// tests/filament-link.test.mjs drives it with a fake bridge.
import { liveName, changedTransforms } from './filament-live.js';

/** 192 KB is a multiple of 3, so every chunk is valid base64 on its own. */
export const CHUNK_BYTES = 192 * 1024;
/** Textures are shrunk until one object's GLB fits this. */
export const OBJECT_BUDGET = 12 * 1024 * 1024;
/** Same limit as FilamentSceneBridge.MAX_OBJECT_BYTES. */
export const OBJECT_HARD_LIMIT = 100 * 1024 * 1024;
export const TEXTURE_CAPS = [2048, 1024, 512, 256, 128, 64];
export const MAX_RETRIES = 5;

/** Largest texture edge to export for a viewport quality setting. */
export const textureCapFor = quality => (quality === 'high' ? 2048 : quality === 'low' ? 512 : 1024);

/** The next smaller texture size on the ladder, or null when there is none. */
export function nextTextureCap(cap) {
  const lower = TEXTURE_CAPS.filter(c => c < cap);
  return lower.length ? lower[0] : null;
}

/** Wait before retrying an object that failed `failures` times in a row (1 s, 2 s, 4 s ... at most 30 s). */
export const retryDelay = failures => Math.min(30000, 1000 * 2 ** Math.max(0, failures - 1));

/** Base64 of a byte array without building the string one byte at a time. */
export function fastBase64(bytes) {
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(bytes.length, i + step)));
  }
  return btoa(binary);
}

const mb = bytes => (bytes / 1048576).toFixed(1);

/**
 * deps:
 *  bridge            the Android bridge (AndroidFilament): prepare, isReady, beginObject, objectChunk,
 *                    finishObject, getObjectState, removeObject, setObjectVisible, setTransforms, ...
 *  listObjects()     [{ id, name, root, visible }] for everything Filament should show
 *  signatureOf(e)    fingerprint of the geometry and materials of one entry (no transform, no visibility)
 *  matrixOf(e)       the entry's world matrix, 16 numbers
 *  exportGlb(e, { cap, attempt })   Promise of the entry's GLB bytes, textures no larger than cap
 *  textureCap()      current texture size limit
 *  report(message)   show a short message to the person (rate limited here)
 */
export function createFilamentLink(deps) {
  const {
    bridge, listObjects, signatureOf, matrixOf, exportGlb,
    textureCap = () => 1024,
    report = () => {},
    sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
    clock = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
    quietMs = 150, maxWaitMs = 450, checkMs = 120, loadTimeoutMs = 30000, prepareTimeoutMs = 25000,
  } = deps;

  const shown = new Map();        // id -> signature of the copy Filament has
  const sentVisible = new Map();  // id -> last visibility sent
  const changing = new Map();     // id -> { sig, first, last }: edits waiting to be sent
  const failures = new Map();     // id -> { sig, count, nextAt, message, name }
  const transformCache = new Map();
  const toasted = new Map();
  let lastToast = -Infinity;
  let inFlight = null;
  let nextCheck = 0;
  let lastNow = 0;
  let started = false;

  function toast(message) {
    const now = clock();
    if (now - lastToast < 2500) return;
    if (now - (toasted.get(message) ?? -Infinity) < 20000) return;
    lastToast = now;
    toasted.set(message, now);
    report(message);
  }

  /** Starts the native renderer and waits for it without blocking the page. */
  async function start() {
    if (started) return;
    if (typeof bridge.prepare === 'function') bridge.prepare();
    if (typeof bridge.isReady === 'function') {
      const t0 = clock();
      while (!bridge.isReady()) {
        const error = typeof bridge.getLastError === 'function' ? bridge.getLastError() : '';
        if (error) throw new Error(error);
        if (clock() - t0 > prepareTimeoutMs) throw new Error('Timed out starting Filament');
        await sleep(30);
      }
    }
    started = true;
  }

  function streamTransforms(entries) {
    const list = [];
    for (const e of entries) if (e.visible) list.push({ name: liveName(e.id), elements: matrixOf(e) });
    const changes = changedTransforms(list, transformCache);
    if (changes.length) bridge.setTransforms(JSON.stringify(changes));
  }

  function forget(id) {
    bridge.removeObject(id);
    shown.delete(id);
    sentVisible.delete(id);
    changing.delete(id);
    failures.delete(id);
    transformCache.delete(liveName(id));
  }

  /**
   * Works out what Filament needs: switches visibility, removes deleted objects, and returns the objects whose
   * edits are ready to send (oldest first). immediate skips the quiet-period wait.
   */
  function reconcile(entries, now, immediate) {
    const present = new Set();
    const due = [];
    for (const e of entries) {
      const id = String(e.id);
      present.add(id);
      const have = shown.get(id);
      if (!e.visible) {
        changing.delete(id);
        if (have !== undefined && sentVisible.get(id) !== false) { bridge.setObjectVisible(id, false); sentVisible.set(id, false); }
        continue;
      }
      const sig = signatureOf(e);
      if (have === sig) {
        changing.delete(id);
        if (sentVisible.get(id) !== true) { bridge.setObjectVisible(id, true); sentVisible.set(id, true); }
        continue;
      }
      const fail = failures.get(id);
      if (!immediate && fail && fail.sig === sig && (fail.count >= MAX_RETRIES || now < fail.nextAt)) continue;
      let c = changing.get(id);
      if (!c) { c = { sig, first: now, last: now }; changing.set(id, c); }
      else if (c.sig !== sig) { c.sig = sig; c.last = now; }
      if (immediate || have === undefined || now - c.last >= quietMs || now - c.first >= maxWaitMs) {
        due.push({ entry: e, id, sig, order: c.first });
      }
    }
    for (const id of [...shown.keys()]) if (!present.has(id)) forget(id);
    for (const id of [...failures.keys()]) if (!present.has(id)) failures.delete(id);
    for (const id of [...changing.keys()]) if (!present.has(id)) changing.delete(id);
    return due.sort((a, b) => a.order - b.order);
  }

  async function send(id, bytes) {
    if (!bridge.beginObject(id)) throw new Error(bridge.getLastError?.() || 'Could not start the object upload');
    for (let i = 0, n = 0; i < bytes.length; i += CHUNK_BYTES, n++) {
      if (!bridge.objectChunk(fastBase64(bytes.subarray(i, Math.min(bytes.length, i + CHUNK_BYTES))))) {
        bridge.cancelObject?.();
        throw new Error(bridge.getLastError?.() || 'Object transfer failed');
      }
      if (n % 4 === 3) await sleep(0);   // let the page draw between slices of a big object
    }
    if (!bridge.finishObject()) throw new Error(bridge.getLastError?.() || 'Filament refused the object');
  }

  async function waitLoaded(id) {
    const t0 = clock();
    for (;;) {
      const state = String(bridge.getObjectState(id));
      if (state === 'ready') return;
      if (state.startsWith('error')) throw new Error(state.replace(/^error:\s*/, ''));
      const waited = clock() - t0;
      if (state === 'none' && waited > 2000) throw new Error('The upload was cancelled');
      if (waited > loadTimeoutMs) throw new Error('Filament took too long to load this object');
      await sleep(16);
    }
  }

  async function upload({ entry, id, sig }) {
    let cap = textureCap();
    let attempt = 0;
    let bytes;
    for (;;) {
      const glb = await exportGlb(entry, { cap, attempt });
      bytes = glb instanceof Uint8Array ? glb : new Uint8Array(glb);
      if (bytes.byteLength <= OBJECT_BUDGET) break;
      const lower = nextTextureCap(cap);
      if (lower === null) break;
      cap = lower;
      attempt++;
    }
    if (bytes.byteLength > OBJECT_HARD_LIMIT) {
      throw new Error(`it is ${mb(bytes.byteLength)} MB even with tiny textures (limit ${mb(OBJECT_HARD_LIMIT)} MB). Reduce its polygon count.`);
    }
    await send(id, bytes);
    await waitLoaded(id);
    shown.set(id, sig);
    sentVisible.delete(id);   // re-check visibility on the next pass
    failures.delete(id);
    changing.delete(id);
  }

  function fail(item, error) {
    const previous = failures.get(item.id);
    const count = previous && previous.sig === item.sig ? previous.count + 1 : 1;
    const message = error?.message || String(error);
    const name = item.entry.name || item.id;
    failures.set(item.id, { sig: item.sig, count, nextAt: lastNow + retryDelay(count), message, name });
    bridge.cancelObject?.();
    toast(`Filament skipped ${name}: ${message}`);
  }

  function launch(item) {
    const task = upload(item).then(() => {}, error => fail(item, error)).then(() => { inFlight = null; });
    inFlight = task;
    return task;
  }

  /** Called every frame. Cheap: streams moved transforms, and every checkMs sends at most one edited object. */
  function tick(now) {
    if (!started) return;
    lastNow = now;
    const entries = listObjects();
    streamTransforms(entries);
    if (now < nextCheck) return;
    nextCheck = now + checkMs;
    const due = reconcile(entries, now, false);
    if (!inFlight && due.length) launch(due[0]);
  }

  /**
   * Brings Filament fully up to date and waits for it: used when Filament is switched on and before every
   * export. force starts again from nothing. Resolves with the objects that could not be loaded.
   */
  async function syncAll({ force = false } = {}) {
    await start();
    if (inFlight) await inFlight;
    failures.clear();   // an explicit sync tries everything again, including objects that failed before
    if (force) {
      bridge.clearObjects();
      shown.clear(); sentVisible.clear(); changing.clear(); transformCache.clear();
    }
    for (let guard = 0; guard < 2000; guard++) {
      const due = reconcile(listObjects(), lastNow, true).filter(item => {
        const f = failures.get(item.id);
        return !(f && f.sig === item.sig);
      });
      if (!due.length) break;
      await launch(due[0]);
    }
    const entries = listObjects();
    streamTransforms(entries);
    const failed = [];
    for (const e of entries) {
      const id = String(e.id);
      const f = failures.get(id);
      if (e.visible && f && shown.get(id) !== f.sig) failed.push({ id, name: f.name, message: f.message });
    }
    return { failed };
  }

  function stats() {
    return { loaded: shown.size, waiting: changing.size, failed: failures.size, uploading: !!inFlight };
  }

  /** True once Filament holds the latest version of this object and is showing it. */
  const isCurrent = entry => shown.get(String(entry.id)) === signatureOf(entry) && sentVisible.get(String(entry.id)) === true;

  return { start, tick, syncAll, stats, isCurrent };
}
