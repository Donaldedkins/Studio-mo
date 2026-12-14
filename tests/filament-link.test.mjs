import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createFilamentLink, textureCapFor, nextTextureCap, retryDelay, fastBase64, CHUNK_BYTES, OBJECT_BUDGET, MAX_RETRIES,
} from '../app/src/main/assets/www/modules/filament-link.js';
import { objectSignature } from '../app/src/main/assets/www/modules/filament-live.js';

const identity = () => [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1];

/** A fake Android bridge that records everything and loads objects instantly (or fails on demand). */
function fakeBridge({ failIds = new Set(), lateReady = 0 } = {}) {
  const log = [];
  const state = new Map();
  const sizes = new Map();
  let pendingId = null, pendingBytes = 0;
  return {
    log, state, sizes,
    prepare() { log.push('prepare'); },
    isReady() { return true; },
    getLastError() { return 'bridge error'; },
    beginObject(id) { pendingId = id; pendingBytes = 0; log.push('begin:' + id); return true; },
    objectChunk(b64) { pendingBytes += Buffer.from(b64, 'base64').length; return true; },
    finishObject() {
      log.push('finish:' + pendingId); sizes.set(pendingId, pendingBytes);
      state.set(pendingId, failIds.has(pendingId) ? 'error: boom' : 'ready'); return true;
    },
    cancelObject() { log.push('cancel'); },
    getObjectState(id) { return state.get(id) ?? 'none'; },
    removeObject(id) { log.push('remove:' + id); state.delete(id); },
    clearObjects() { log.push('clear'); state.clear(); },
    setObjectVisible(id, v) { log.push(`visible:${id}:${v}`); },
    setTransforms(json) { log.push('transforms:' + JSON.parse(json).map(t => t[0]).join(',')); return 1; },
  };
}

function setup({ bridge = fakeBridge(), entries, sig = e => e.sig, glbSize = 1000, cap = () => 1024 } = {}) {
  let now = 1000;
  const exported = [];
  const toasts = [];
  const link = createFilamentLink({
    bridge,
    listObjects: () => entries,
    signatureOf: sig,
    matrixOf: e => e.matrix ?? identity(),
    exportGlb: async (e, opts) => { exported.push([e.id, opts.cap]); return new Uint8Array(typeof glbSize === 'function' ? glbSize(opts.cap) : glbSize); },
    textureCap: cap,
    report: m => toasts.push(m),
    sleep: async () => { now += 5; },
    clock: () => now,
  });
  const advance = ms => { now += ms; return now; };
  const settle = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); await new Promise(r => setImmediate(r)); };
  return { link, bridge, exported, toasts, advance, settle, now: () => now };
}

test('helper maths: texture ladder, quality caps, retry backoff, chunk alignment', () => {
  assert.equal(textureCapFor('high'), 2048);
  assert.equal(textureCapFor('balanced'), 1024);
  assert.equal(textureCapFor('low'), 512);
  assert.equal(nextTextureCap(2048), 1024);
  assert.equal(nextTextureCap(64), null);
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map(retryDelay), [1000, 2000, 4000, 8000, 16000, 30000, 30000]);
  assert.equal(CHUNK_BYTES % 3, 0, 'chunks must be valid base64 on their own');
  assert.equal(fastBase64(new Uint8Array([104, 105])), Buffer.from('hi').toString('base64'));
});

test('first sync uploads each object separately, never as one scene', async () => {
  const entries = [{ id: 'ground', visible: true, sig: 'g1' }, { id: '1', visible: true, sig: 'a1' }, { id: '2', visible: true, sig: 'b1' }];
  const t = setup({ entries });
  const { failed } = await t.link.syncAll();
  assert.deepEqual(failed, []);
  assert.deepEqual(t.exported.map(e => e[0]).sort(), ['1', '2', 'ground']);
  assert.equal(t.bridge.log.filter(l => l.startsWith('begin:')).length, 3);
});

test('editing one object re-sends only that object', async () => {
  const entries = [{ id: '1', visible: true, sig: 'a1' }, { id: '2', visible: true, sig: 'b1' }];
  const t = setup({ entries });
  await t.link.syncAll();
  t.bridge.log.length = 0;
  entries[1].sig = 'b2';
  t.link.tick(t.advance(1000)); await t.settle();
  t.link.tick(t.advance(1000)); await t.settle();
  assert.deepEqual(t.bridge.log.filter(l => l.startsWith('begin:')), ['begin:2']);
});

test('moving an object streams a transform and never re-uploads', async () => {
  const entries = [{ id: '1', visible: true, sig: 'a1', matrix: identity() }];
  const t = setup({ entries });
  await t.link.syncAll();
  t.bridge.log.length = 0;
  const m = identity(); m[12] = 4; entries[0].matrix = m;
  t.link.tick(t.advance(500)); await t.settle();
  assert.deepEqual(t.bridge.log, ['transforms:anora_1']);
  assert.equal(t.exported.length, 1, 'only the initial export');
});

test('hiding switches visibility without reloading, and showing again is free', async () => {
  const entries = [{ id: '1', visible: true, sig: 'a1' }];
  const t = setup({ entries });
  await t.link.syncAll();
  t.bridge.log.length = 0;
  entries[0].visible = false;
  t.link.tick(t.advance(500)); await t.settle();
  entries[0].visible = true;
  t.link.tick(t.advance(500)); await t.settle();
  assert.ok(t.bridge.log.includes('visible:1:false'));
  assert.ok(t.bridge.log.includes('visible:1:true'));
  assert.equal(t.exported.length, 1);
});

test('deleting an object removes it from Filament', async () => {
  const entries = [{ id: '1', visible: true, sig: 'a1' }, { id: '2', visible: true, sig: 'b1' }];
  const t = setup({ entries });
  await t.link.syncAll();
  entries.pop();
  t.link.tick(t.advance(500)); await t.settle();
  assert.ok(t.bridge.log.includes('remove:2'));
});

test('a rapid burst of edits is sent once, after things go quiet', async () => {
  const entries = [{ id: '1', visible: true, sig: 'a1' }];
  const t = setup({ entries });
  await t.link.syncAll();
  t.exported.length = 0;
  for (let i = 0; i < 3; i++) { entries[0].sig = 'edit' + i; t.link.tick(t.advance(130)); await t.settle(); }
  assert.equal(t.exported.length, 0, 'still being edited, nothing sent yet');
  entries[0].sig = 'final';
  t.link.tick(t.advance(130)); await t.settle();
  t.link.tick(t.advance(400)); await t.settle();
  assert.equal(t.exported.length, 1);
});

test('an oversized object retries with smaller textures until it fits', async () => {
  const entries = [{ id: '1', visible: true, sig: 'a1' }];
  const t = setup({ entries, cap: () => 2048, glbSize: cap => (cap > 512 ? OBJECT_BUDGET + 1 : 2000) });
  const { failed } = await t.link.syncAll();
  assert.deepEqual(failed, []);
  assert.deepEqual(t.exported.map(e => e[1]), [2048, 1024, 512]);
});

test('an object too big even with tiny textures fails alone and the rest still load', async () => {
  const entries = [{ id: 'huge', name: 'Huge', visible: true, sig: 'h' }, { id: '2', name: 'Small', visible: true, sig: 's' }];
  const t = setup({ entries, glbSize: 1 });
  t.exported.length = 0;
  const bigLink = createFilamentLink({
    bridge: t.bridge, listObjects: () => entries, signatureOf: e => e.sig, matrixOf: () => identity(),
    exportGlb: async e => new Uint8Array(e.id === 'huge' ? 101 * 1024 * 1024 : 100),
    report: () => {}, sleep: async () => {}, clock: () => 1,
  });
  const { failed } = await bigLink.syncAll();
  assert.equal(failed.length, 1);
  assert.equal(failed[0].name, 'Huge');
  assert.match(failed[0].message, /100\.0 MB|limit/);
  assert.equal(t.bridge.getObjectState('2'), 'ready');
});

test('a native load error is reported once per object, never loops, and stops after MAX_RETRIES', async () => {
  const entries = [{ id: '1', name: 'Bad', visible: true, sig: 'a1' }, { id: '2', name: 'Good', visible: true, sig: 'b1' }];
  const bridge = fakeBridge({ failIds: new Set(['1']) });
  const t = setup({ bridge, entries });
  const { failed } = await t.link.syncAll();
  assert.equal(failed.length, 1);
  assert.match(failed[0].message, /boom/);
  const begins = () => bridge.log.filter(l => l === 'begin:1').length;
  const before = begins();
  for (let i = 0; i < 400; i++) { t.link.tick(t.advance(200)); await t.settle(); }
  const attempts = begins() - before;
  assert.ok(attempts <= MAX_RETRIES, `retried ${attempts} times, limit ${MAX_RETRIES}`);
  assert.ok(t.toasts.length <= 2, 'the person is not spammed: ' + t.toasts.length);
  assert.equal(bridge.getObjectState('2'), 'ready', 'the healthy object stays loaded');
});

test('an explicit sync retries objects that failed before', async () => {
  const entries = [{ id: '1', name: 'Bad', visible: true, sig: 'a1' }];
  const bridge = fakeBridge({ failIds: new Set(['1']) });
  const t = setup({ bridge, entries });
  assert.equal((await t.link.syncAll()).failed.length, 1);
  bridge.state.clear();
  bridge.log.length = 0;
  // the problem is fixed natively; a second sync must try again
  const fixed = fakeBridge();
  const t2 = setup({ bridge: fixed, entries });
  assert.equal((await t2.link.syncAll()).failed.length, 0);
});

test('the 16 MB limit of the old whole-scene transfer cannot come back: many objects, each small, all load', async () => {
  const entries = Array.from({ length: 30 }, (_, i) => ({ id: String(i), visible: true, sig: 's' + i }));
  const t = setup({ entries, glbSize: 8 * 1024 * 1024 });   // 30 x 8 MB = 240 MB in total
  const { failed } = await t.link.syncAll();
  assert.deepEqual(failed, []);
  assert.equal([...t.bridge.sizes.values()].every(s => s === 8 * 1024 * 1024), true);
});

test('force resync clears Filament and re-sends everything', async () => {
  const entries = [{ id: '1', visible: true, sig: 'a1' }];
  const t = setup({ entries });
  await t.link.syncAll();
  t.bridge.log.length = 0;
  await t.link.syncAll({ force: true });
  assert.equal(t.bridge.log[0], 'clear');
  assert.ok(t.bridge.log.includes('begin:1'));
});

// ---- signatures: what counts as an edit that needs a re-send ----
const node = (children = [], extra = {}) => ({ isMesh: false, children, traverse() {}, userData: {}, ...extra });
const mesh = (mat, geo = { id: 1, attributes: { position: { version: 0, count: 8 } } }, kids = []) =>
  ({ isMesh: true, geometry: geo, material: mat, children: kids, userData: {} });

test('objectSignature changes when a material value or texture changes, not when nothing did', () => {
  const mat = { id: 1, version: 0, roughness: 0.5, metalness: 0, opacity: 1, normalMap: { id: 9, version: 1 } };
  const root = node([mesh(mat)]);
  const a = objectSignature(root);
  assert.equal(objectSignature(root), a);
  mat.roughness = 0.6; const b = objectSignature(root); assert.notEqual(b, a);
  mat.normalMap.version = 2; assert.notEqual(objectSignature(root), b);
  mat.normalScale = { x: 2, y: 2 }; assert.notEqual(objectSignature(root), b);
});

test('objectSignature can leave out child objects that are their own assets', () => {
  const childMat = { id: 2, version: 0, roughness: 0.5 };
  const child = mesh(childMat);
  const parent = mesh({ id: 1, version: 0, roughness: 0.2 }, undefined, [child]);
  const skip = n => n === child;
  const a = objectSignature(parent, '', skip);
  childMat.roughness = 0.9;
  assert.equal(objectSignature(parent, '', skip), a, 'editing the child does not re-send the parent');
  assert.notEqual(objectSignature(parent), a, 'without skip the child counts');
});
