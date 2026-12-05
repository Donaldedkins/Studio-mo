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
