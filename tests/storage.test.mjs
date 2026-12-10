import test from 'node:test';
import assert from 'node:assert/strict';
import { createProjectStore, projectId, MAX_LOCAL_PROJECTS } from '../app/src/main/assets/www/modules/storage.js';

const project = (name, extra = {}) => ({ format: 'anora-project', version: 4, name, savedAt: '2026-12-10T10:00:00.000Z', objects: [{ kind: 'prim', id: 1 }], ...extra });

function fakeLocal(initial = {}, quota = Infinity) {
  const data = { ...initial };
  return {
    data,
    getItem: k => (k in data ? data[k] : null),
    setItem: (k, v) => { if (String(v).length > quota) throw new Error('QuotaExceededError'); data[k] = String(v); },
    removeItem: k => { delete data[k]; },
  };
}

// Same contract as the Java ProjectStorage class, kept in memory.
function fakeAndroid({ failWrites = false } = {}) {
  const meta = new Map(), json = new Map();
  return {
    meta, json,
    list: () => [...meta.values()].join('\n'),
    read: id => json.get(id) || '',
    write: (id, m, j) => { if (failWrites) return false; json.set(id, j); meta.set(id, m); return true; },
    remove: id => { meta.delete(id); json.delete(id); return true; },
  };
}

test('project ids are stable, file-safe and distinct for different names', () => {
  assert.equal(projectId('My Scene!'), projectId('My Scene!'));
  assert.notEqual(projectId('Scene A'), projectId('Scene B'));
  assert.notEqual(projectId('a b'), projectId('a-b'));
  for (const name of ['../../etc/passwd', 'ü ñ 日本語', '', null, 'x'.repeat(500)]) {
    assert.match(projectId(name), /^[a-z0-9][a-z0-9_-]{0,95}$/);
  }
});

test('device-file store saves, lists newest first, loads and removes', () => {
  const store = createProjectStore({ android: fakeAndroid(), local: fakeLocal() });
  assert.equal(store.kind, 'device-files');
  assert.ok(store.save(project('Older', { savedAt: '2026-12-01T00:00:00.000Z' })).ok);
  assert.ok(store.save(project('Newer', { savedAt: '2026-12-09T00:00:00.000Z' })).ok);
  assert.deepEqual(store.list().map(p => p.name), ['Newer', 'Older']);
  assert.equal(store.load(projectId('Older')).name, 'Older');
  assert.ok(store.remove(projectId('Older')));
  assert.deepEqual(store.list().map(p => p.name), ['Newer']);
  assert.throws(() => store.load(projectId('Older')), /could not be found/);
});

test('saving the same name replaces the project instead of duplicating it', () => {
  const store = createProjectStore({ android: fakeAndroid() });
  store.save(project('Same', { objects: [] }));
  store.save(project('Same', { objects: [{ id: 1 }, { id: 2 }] }));
  assert.equal(store.list().length, 1);
  assert.equal(store.load(projectId('Same')).objects.length, 2);
});

test('there is no 12-project cap on the device-file store', () => {
  const store = createProjectStore({ android: fakeAndroid() });
  for (let i = 0; i < MAX_LOCAL_PROJECTS + 8; i++) store.save(project('P' + i));
  assert.equal(store.list().length, MAX_LOCAL_PROJECTS + 8);
});

test('a failed device write is reported, not thrown, and corrupt list lines are skipped', () => {
  const failing = createProjectStore({ android: fakeAndroid({ failWrites: true }) });
  assert.deepEqual({ ok: failing.save(project('X')).ok }, { ok: false });
  const android = fakeAndroid();
  android.meta.set('bad', '{not json');
  const store = createProjectStore({ android });
  store.save(project('Good'));
  assert.deepEqual(store.list().map(p => p.name), ['Good']);
});

test('browser fallback works, keeps the 12 newest and reports a full disk', () => {
  const local = fakeLocal();
  const store = createProjectStore({ local });
  assert.equal(store.kind, 'browser-storage');
  for (let i = 0; i < MAX_LOCAL_PROJECTS + 3; i++) store.save(project('P' + i));
  assert.equal(store.list().length, MAX_LOCAL_PROJECTS);
  assert.equal(store.load(projectId('P' + (MAX_LOCAL_PROJECTS + 2))).name, 'P' + (MAX_LOCAL_PROJECTS + 2));
  const tiny = createProjectStore({ local: fakeLocal({}, 10) });
  assert.equal(tiny.save(project('Too big')).ok, false);
});

test('migration moves old localStorage projects into device files, then clears the old copy', () => {
  const key = 'anora.v04.projects';
  const old = [{ name: 'Old A', savedAt: '2026-11-01T00:00:00.000Z', data: project('Old A') }, { name: 'Old B', savedAt: '2026-11-02T00:00:00.000Z', data: project('Old B') }];
  const local = fakeLocal({ [key]: JSON.stringify(old) });
  const store = createProjectStore({ android: fakeAndroid(), local });
  assert.equal(store.migrate(), 2);
  assert.deepEqual(store.list().map(p => p.name).sort(), ['Old A', 'Old B']);
  assert.equal(local.getItem(key), null);
  assert.equal(store.migrate(), 0);
});

test('migration keeps the old copy if the device cannot be written, and never overwrites newer device files', () => {
  const key = 'anora.v04.projects';
  const old = [{ name: 'Keep me', savedAt: 'x', data: project('Keep me') }];
  const local = fakeLocal({ [key]: JSON.stringify(old) });
  assert.equal(createProjectStore({ android: fakeAndroid({ failWrites: true }), local }).migrate(), 0);
  assert.ok(local.getItem(key), 'old data must survive a failed migration');

  const android = fakeAndroid();
  const store = createProjectStore({ android, local });
  store.save(project('Keep me', { objects: [{ id: 1 }, { id: 2 }, { id: 3 }] }));
  store.migrate();
  assert.equal(store.load(projectId('Keep me')).objects.length, 3);
});
