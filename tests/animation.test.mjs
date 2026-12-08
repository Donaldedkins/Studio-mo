import test from 'node:test';
import assert from 'node:assert/strict';
import { tracks, setKey, evaluate, channelsForGroup, groupForChannel } from '../app/src/main/assets/www/anim.js';

test('position and rotation groups retain independent keys at identical frames', () => {
  const owner = 'regression-object';
  for (const [c,v] of [['px',0],['py',0],['pz',0],['rx',0],['ry',0],['rz',0]]) setKey(owner,c,0,v);
  for (const [c,v] of [['px',12],['py',0],['pz',26],['rx',0],['ry',12],['rz',26]]) setKey(owner,c,3,v);
  assert.deepEqual(channelsForGroup('object','transform'), ['px','py','pz']);
  assert.deepEqual(channelsForGroup('object','rotation'), ['rx','ry','rz']);
  assert.equal(groupForChannel('object','rz'), 'rotation');
  assert.equal(tracks[owner].px.length, 2);
  assert.equal(tracks[owner].rz.length, 2);
  assert.equal(tracks[owner].px[1].t, 3);
  assert.equal(tracks[owner].rz[1].t, 3);
  assert.ok(evaluate(tracks[owner].pz, 1.5) > 0);
  assert.ok(evaluate(tracks[owner].ry, 1.5) > 0);
  delete tracks[owner];
});

test('same-frame edit replaces only the selected property curve key', () => {
  const owner = 'same-frame-object';
  setKey(owner,'px',0,5);
  setKey(owner,'rx',0,1);
  setKey(owner,'rx',0,2);
  assert.equal(tracks[owner].px[0].v,5);
  assert.equal(tracks[owner].rx[0].v,2);
  delete tracks[owner];
});

test('MP4 length follows timeline duration at any output frame rate', async () => {
  const { exportFrameCount } = await import('../app/src/main/assets/www/anim.js');
  assert.equal(exportFrameCount(120, 24, 24), 120);
  assert.equal(exportFrameCount(120, 24, 30), 150);
  assert.equal(exportFrameCount(120, 24, 12), 60);
  assert.equal(exportFrameCount(9000, 24, 60), 1800);
});

test('rotation keys stay continuous across wrapped Euler angles', async () => {
  const { closestEuler } = await import('../app/src/main/assets/www/anim.js');
  const rad = d => d * Math.PI / 180;
  const deg = a => a.map(v => Math.round(v * 180 / Math.PI));
  assert.deepEqual(deg(closestEuler([0, rad(80), 0], [rad(180), rad(80), rad(180)])), [0, 100, 0]);
  assert.deepEqual(deg(closestEuler([0, 0, rad(170)], [0, 0, rad(-170)])), [0, 0, 190]);
});

test('saved animation follows objects to their new ids', async () => {
  const { snapshotTracks, restoreTracks } = await import('../app/src/main/assets/www/anim.js');
  restoreTracks({});
  setKey('7', 'px', 0, 1); setKey('light', 'power', 0, 2);
  const saved = JSON.parse(JSON.stringify(snapshotTracks()));
  restoreTracks(saved, new Map([['7', 31]]));
  assert.deepEqual(Object.keys(tracks).sort(), ['31', 'light']);
  assert.equal(tracks['31'].px[0].v, 1);
});
