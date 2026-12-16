import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../app/src/main/assets/www/lib/three.module.js';
import { evaluate } from '../app/src/main/assets/www/anim.js';
import { PRESETS, applyPreset, presetOf, setHandle, targetKeys, segmentSamples } from '../app/src/main/assets/www/modules/anim/easing.js';
import { moveKeysAt, frameTime, dimmed } from '../app/src/main/assets/www/modules/anim/keydrag.js';
import { listTimelines } from '../app/src/main/assets/www/modules/anim/timelines.js';
import { readMaterial, writeMaterial, isMaterialChannel } from '../app/src/main/assets/www/modules/anim/material.js';

const key = (t, v) => ({ t, v, mode: 'bezier', h: [0.42, 0, 0.58, 1] });

test('presets set the interpolation and are recognised again', () => {
  const k = key(0, 0);
  for (const p of PRESETS) { applyPreset(k, p); assert.equal(presetOf(k), p.id); }
  setHandle(k, 0, 0.3, 0.9); assert.equal(presetOf(k), 'custom');
});
test('handles are clamped in time and may overshoot in value', () => {
  const k = key(0, 0); setHandle(k, 2, 5, 1.5); assert.deepEqual([k.h[2], k.h[3]], [1, 1.5]);
  setHandle(k, 0, -1, -9); assert.deepEqual([k.h[0], k.h[1]], [0, -1]);
});
test('overshoot preset goes past the end value and hold keeps the start', () => {
  const a = key(0, 0), b = key(1, 10); applyPreset(a, PRESETS.find(p => p.id === 'over'));
  assert.ok(Math.max(...segmentSamples(a).map(p => p[1])) > 1);
  assert.ok(evaluate([a, b], 0.6) > 0);
  applyPreset(a, PRESETS.find(p => p.id === 'hold')); assert.equal(evaluate([a, b], 0.7), 0);
});
test('scope picks the keys an edit reaches', () => {
  const tracks = { px: [key(0, 0), key(1, 1), key(2, 2)], py: [key(0, 0), key(1, 1)] };
  assert.equal(targetKeys('key', { tracks, channel: 'px', key: tracks.px[1], channels: ['px', 'py'] }).length, 1);
  assert.equal(targetKeys('channel', { tracks, channel: 'px', key: tracks.px[0], channels: ['px', 'py'] }).length, 2);
  assert.equal(targetKeys('set', { tracks, channel: 'px', key: tracks.px[0], channels: ['px', 'py'] }).length, 3);
});
test('dragging a key moves its whole group, refuses collisions, keeps order', () => {
  const set = { px: [key(0, 0), key(1, 1), key(2, 2)], py: [key(1, 5)], ry: [key(1, 9)] };
  assert.equal(moveKeysAt(set, ['px', 'py'], 1, 2), false);
  assert.equal(moveKeysAt(set, ['px', 'py'], 1, 1.5), true);
  assert.deepEqual(set.px.map(k => k.t), [0, 1.5, 2]); assert.equal(set.py[0].t, 1.5); assert.equal(set.ry[0].t, 1, 'other keying sets stay put');
  assert.equal(moveKeysAt(set, ['px', 'py'], 1.5, 0.25), true); assert.deepEqual(set.px.map(k => k.t), [0, 0.25, 2]);
});
test('frame snapping and grayed keys', () => {
  assert.equal(frameTime(150, 100, 200, 5, 24), 1.25);
  assert.equal(frameTime(-50, 100, 200, 5, 24), 0);
  assert.equal(dimmed('px', ['rx', 'ry', 'rz']), true); assert.equal(dimmed('ry', ['rx', 'ry', 'rz']), false);
});
test('timelines list every animated owner, objects first', () => {
  const rows = listTimelines({ camera: { px: [key(0, 0)] }, 3: { px: [key(1, 0), key(2, 1)] }, 4: {} }, [{ id: 3, name: 'Car' }]);
  assert.deepEqual(rows.map(r => r.label), ['Car', 'Viewport camera']);
  assert.equal(rows[0].keys, 2); assert.equal(rows[0].last, 2);
});
test('material channels read and write opacity, roughness, metalness, glow', () => {
  const root = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ roughness: 0.4 }));
  assert.ok(isMaterialChannel('glow') && !isMaterialChannel('px'));
  writeMaterial(root, 'opacity', 0.5); assert.equal(root.material.opacity, 0.5); assert.equal(root.material.transparent, true);
  writeMaterial(root, 'roughness', 3); assert.equal(root.material.roughness, 1);
  writeMaterial(root, 'glow', 2); assert.equal(readMaterial(root, 'glow'), 2);
  writeMaterial(root, 'opacity', 1); assert.equal(root.material.transparent, false);
  const tex = new THREE.Texture(); root.material.map = tex;
  writeMaterial(root, 'texu', 0.25); writeMaterial(root, 'texv', -0.5);
  assert.equal(readMaterial(root, 'texu'), 0.25); assert.equal(readMaterial(root, 'texv'), -0.5); assert.equal(tex.wrapS, THREE.RepeatWrapping);
  assert.ok(isMaterialChannel('texu') && isMaterialChannel('texv'));
});

import { bezierPath, autoHandles, nearestOnPolyline, hasHandles } from '../app/src/main/assets/www/modules/path-edit.js';
import { samplePath } from '../app/src/main/assets/www/modules/drive/core.js';
import { createMotionPathAdapter, motionTimes } from '../app/src/main/assets/www/modules/anim/motion-path-edit.js';
import { setKey } from '../app/src/main/assets/www/anim.js';

test('handle path passes through every point and handles bend it', () => {
  const pts = [{ p: [0, 0, 0] }, { p: [10, 0, 0] }, { p: [20, 0, 0] }];
  const c = bezierPath(pts), near = (v, x) => Math.abs(v.x - x) < 1e-6;
  assert.ok(near(c.getPoint(0), 0) && near(c.getPoint(0.5), 10) && near(c.getPoint(1), 20));
  assert.ok(Math.abs(c.getPoint(0.25).z) < 1e-9, 'straight when no handle is bent');
  const bent = bezierPath([{ p: [0, 0, 0], ho: [3, 0, 6] }, pts[1], pts[2]]);
  assert.ok(bent.getPoint(0.25).z > 0.5, 'dragging the out handle sideways curves the first leg');
  assert.ok(near(bent.getPoint(0.5), 10));
  assert.ok(hasHandles([{ p: [0, 0, 0], hi: [1, 0, 0] }]) && !hasHandles(pts));
});
test('car path sampling accepts handles and keeps start and end', () => {
  const pts = [{ p: [0, 0, 0], speed: 1 }, { p: [10, 0, 0], speed: 1, ho: [2, 0, 4] }, { p: [20, 0, 0], speed: 1 }];
  const s = samplePath(pts);
  assert.ok(Math.hypot(...s[0].p.toArray()) < 1e-6 && Math.abs(s[s.length - 1].p.x - 20) < 1e-6);
  assert.ok(s.some(x => Math.abs(x.p.z) > 0.5));
});
test('auto handles are smooth and equal-opposite; polyline picking finds the nearest segment', () => {
  const list = [new THREE.Vector3(0, 0, 0), new THREE.Vector3(5, 0, 0), new THREE.Vector3(10, 5, 0)];
  const h = autoHandles(list, 1); assert.ok(h.out.distanceTo(h.in.clone().negate()) < 1e-9 && h.out.x > 0);
  const n = nearestOnPolyline([[0, 0], [100, 0], [100, 100]], 100, 40);
  assert.equal(n.index, 1); assert.ok(Math.abs(n.f - 0.4) < 1e-9 && n.d === 0);
});
test('motion path adapter moves points by their keys, adds points on the line, bends with handles', async () => {
  const { tracks, evaluate, setKey } = await import('../app/src/main/assets/www/anim.js');
  for (const k of Object.keys(tracks)) delete tracks[k];
  for (const [t, v] of [[0, [0, 0, 0]], [2, [10, 4, 0]]]) ['px', 'py', 'pz'].forEach((c, i) => setKey('7', c, t, v[i]));
  const root = new THREE.Object3D(); let sel = -1, applied = 0, ended = 0;
  const A = createMotionPathAdapter({ tracks, owner: () => '7', rootOf: () => root, evaluate, setKey, applyTime: () => applied++, begin: () => () => ended++, getSel: () => sel, setSel: i => sel = i, fps: () => 24, enabled: () => true });
  assert.deepEqual(motionTimes(tracks['7']), [0, 2]);
  assert.equal(A.points().length, 2); assert.equal(A.line().length, 101);
  A.setPoint(1, new THREE.Vector3(12, 4, 3));
  assert.deepEqual(['px', 'py', 'pz'].map(c => tracks['7'][c][1].v), [12, 4, 3]);
  const before = A.points()[0].out.clone();
  assert.ok(before.distanceTo(A.points()[0].p) > 0.1, 'a handle sitting on its key is drawn pulled out so it can be grabbed');
  A.setHandle(0, 'out', before.clone().add(new THREE.Vector3(0, 0, 0)));
  assert.equal(tracks['7'].px[0].h[1], 0, 'grabbing without moving changes nothing');
  A.setHandle(0, 'out', new THREE.Vector3(8, 4, 0));
  assert.ok(Math.abs(tracks['7'].px[0].h[1] - 4 / 12) < 1e-9, 'relative to the pulled-out display spot');
  const mid = A.addPoint(49, 0.5, new THREE.Vector3(6, 5, 1));
  assert.equal(mid, 1); assert.deepEqual(motionTimes(tracks['7']), [0, 1, 2]);
  assert.equal(A.addPoint(49, 0.5, new THREE.Vector3()), -1, 'no second key on the same frame');
  A.select(2); assert.equal(sel, 2); assert.ok(applied > 0);
});

import { canDrop } from '../app/src/main/assets/www/modules/tree-drag.js';
import * as H from '../app/src/main/assets/www/modules/hierarchy.js';
test('drag rules: no dropping onto itself, its own child, or taking out what has no parent', () => {
  const scene = new THREE.Scene(), mk = id => { const o = { id, root: new THREE.Group() }; scene.add(o.root); return o; };
  const car = mk(1), wheel = mk(2), other = mk(3), objects = [car, wheel, other];
  assert.equal(canDrop(wheel, null, objects), false, 'nothing to take out of');
  H.link(wheel, car, { scene, objects });
  assert.equal(canDrop(wheel, null, objects), true);
  assert.equal(canDrop(car, wheel, objects), false, 'a group cannot go inside its own child');
  assert.equal(canDrop(wheel, car, objects), false, 'already there');
  assert.equal(canDrop(wheel, other, objects), true);
  assert.equal(canDrop(car, car, objects), false);
});

import { createLamp, rebuildLamp, packLamp, LAMP_TYPES } from '../app/src/main/assets/www/modules/lamps.js';
test('lamps: point, spot and sun build the right light, rebuild after edits, and save/restore', () => {
  assert.deepEqual(LAMP_TYPES.map(t => t[0]), ['point', 'spot', 'sun']);
  const kinds = { point: 'isPointLight', spot: 'isSpotLight', sun: 'isDirectionalLight' };
  for (const [type, flag] of Object.entries(kinds)) {
    const { root, lamp } = createLamp(type);
    const light = root.children.find(c => c[flag]); assert.ok(light, type);
    assert.ok(root.children.some(c => c.userData.helper), 'symbol is marked as helper so renders skip it');
    lamp.intensity = 7; lamp.color = 0xff0000; rebuildLamp(root, lamp);
    const again = root.children.find(c => c[flag]); assert.equal(again.intensity, 7); assert.equal(again.color.getHex(), 0xff0000);
    assert.equal(root.children.filter(c => c[flag]).length, 1, 'no duplicate lights after rebuild');
    const saved = packLamp({ lamp }); assert.equal(createLamp(type, saved).lamp.intensity, 7);
  }
});

import { blurOffsets, createAccumulator, SAMPLE_CHOICES, MAX_SAMPLES } from '../app/src/main/assets/www/modules/render-samples.js';
test('blur samples: up to 15, centred on the frame, evenly spread over the shutter', () => {
  assert.deepEqual(blurOffsets(1), [0]);
  assert.deepEqual(blurOffsets(3), [-0.25, 0, 0.25], 'same as the old 3-sample blur');
  assert.equal(blurOffsets(15).length, 15); assert.equal(blurOffsets(99).length, MAX_SAMPLES);
  assert.ok(SAMPLE_CHOICES.includes(10) && SAMPLE_CHOICES.includes(15));
  const o = blurOffsets(10); assert.ok(Math.abs(o[0] + o[9]) < 1e-12 && Math.abs(o[9] - 0.25) < 1e-12);
});
test('accumulator averages exactly, rounds, and resets', () => {
  const a = createAccumulator(4); a.add([0, 255, 10, 11]); a.add([255, 255, 11, 12]); a.add([255, 0, 11, 11]);
  assert.deepEqual([...a.result()], [170, 170, 11, 11]);
  a.reset(); a.add([5, 5, 5, 5]); assert.deepEqual([...a.result()], [5, 5, 5, 5]);
});

test('Filament lamp payload: world position, aim direction, linear colour, hidden lamps skipped', async () => {
  const { readFileSync } = await import('node:fs');
  const THREE = await import('../app/src/main/assets/www/lib/three.module.js');
  const src = readFileSync(new URL('../app/src/main/assets/www/app.js', import.meta.url), 'utf8');
  const body = src.match(/function filamentLampsJson\(\) \{[\s\S]*?\n\}\n/)[0];
  const make = (type, visible) => { const root = new THREE.Group(); root.position.set(1, 2, 3); root.rotation.y = Math.PI / 2; root.visible = visible; return { kind: 'lamp', root, lamp: { type, color: 0xffffff, intensity: 40, distance: 0, angle: 35 } }; };
  const objects = [make('spot', true), make('point', false), { kind: 'model', root: new THREE.Group() }];
  const run = new Function('THREE', 'objects', body + '; return filamentLampsJson();');
  const list = JSON.parse(run(THREE, objects));
  assert.equal(list.length, 1);
  assert.equal(list[0].t, 'spot');
  assert.deepEqual(list[0].p, [1, 2, 3]);
  assert.ok(Math.abs(list[0].d[0] + 1) < 1e-3 && Math.abs(list[0].d[2]) < 1e-3, 'a lamp turned 90 degrees about Y aims along -X');
  assert.deepEqual(list[0].c, [1, 1, 1]);
  assert.equal(run(THREE, []), '');
});

test('Regression: nothing may stay covering the viewport or ignore the hidden attribute', async () => {
  const { readFileSync } = await import('node:fs');
  const html = readFileSync(new URL('../app/src/main/assets/www/index.html', import.meta.url), 'utf8');
  const cover = readFileSync(new URL('../app/src/main/assets/www/modules/render-cover.js', import.meta.url), 'utf8');
  assert.match(html, /\[hidden\]\{display:none!important\}/);
  assert.match(cover, /display:none;/, 'the render cover starts hidden');
  assert.doesNotMatch(cover, /cover\.hidden/, 'inline display:flex would override the hidden attribute');
  assert.match(html, /\.scene-row\{grid-template-columns:20px minmax\(0,1fr\) 26px 26px!important/, 'scene rows keep room for the drag handle');
});

test('Jittered blur offsets keep even coverage but differ per frame; unseeded stays evenly spaced', async () => {
  const { blurOffsets } = await import('../app/src/main/assets/www/modules/render-samples.js');
  const a = blurOffsets(8, 0.5, 3), b = blurOffsets(8, 0.5, 4);
  assert.notDeepEqual(a, b);
  assert.deepEqual(blurOffsets(8, 0.5, 3), a, 'same frame, same pattern');
  a.forEach((v, i) => { const lo = (i / 8 - 0.5) * 0.5, hi = ((i + 1) / 8 - 0.5) * 0.5; assert.ok(v >= lo && v <= hi, 'inside its own slice'); });
  assert.equal(blurOffsets(1, 0.5, 9)[0], 0);
  assert.deepEqual(blurOffsets(3), [-0.25, 0, 0.25]);
});

test('Linear-light accumulator: black+white blends brighter than the byte average; weight equals repeats', async () => {
  const { createAccumulator } = await import('../app/src/main/assets/www/modules/render-samples.js');
  const black = Uint8Array.of(0, 0, 0, 255), white = Uint8Array.of(255, 255, 255, 255);
  const lin = createAccumulator(4, { linear: true }); lin.add(black); lin.add(white);
  const out = lin.result(); assert.ok(out[0] > 170 && out[0] < 195, 'about 188, not 128: ' + out[0]); assert.equal(out[3], 255);
  const plain = createAccumulator(4); plain.add(black); plain.add(white); assert.equal(plain.result()[0], 128);
  const a = createAccumulator(4, { linear: true }), b = createAccumulator(4, { linear: true });
  a.add(white, 3); a.add(black); for (let i = 0; i < 3; i++) b.add(white); b.add(black);
  assert.deepEqual([...a.result()], [...b.result()]);
  const same = createAccumulator(4, { linear: true }); same.add(Uint8Array.of(77, 120, 200, 255), 5);
  assert.deepEqual([...same.result()].slice(0, 3).map(v => Math.abs(v)), [77, 120, 200].map((v, i) => [...same.result()][i]));
  assert.ok(Math.abs(same.result()[0] - 77) <= 1 && Math.abs(same.result()[1] - 120) <= 1 && Math.abs(same.result()[2] - 200) <= 1, 'one colour stays the same colour');
});

test('Scene signature spots motion and groups still samples', async () => {
  const { sceneSignature, groupRuns } = await import('../app/src/main/assets/www/modules/render-static.js');
  const scene = new THREE.Scene(), box = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  scene.add(box); scene.updateMatrixWorld(true);
  const still = sceneSignature(scene); assert.equal(sceneSignature(scene), still);
  box.position.x = 1; scene.updateMatrixWorld(true); const moved = sceneSignature(scene); assert.notEqual(moved, still);
  box.material.opacity = 0.5; assert.notEqual(sceneSignature(scene), moved);
  assert.deepEqual(groupRuns(['a', 'a', 'b', 'b', 'b', 'a']), [{ index: 0, weight: 2 }, { index: 2, weight: 3 }, { index: 5, weight: 1 }]);
});

test('Render timer adds stage times and reports shares', async () => {
  const { createRenderTimer } = await import('../app/src/main/assets/www/modules/render-timing.js');
  let t = 0; const timer = createRenderTimer(() => t);
  timer.run('draw', () => { t += 300; }); timer.run('readback', () => { t += 100; }); timer.frame(); timer.frame();
  const r = timer.report(); assert.equal(r.total, 400); assert.equal(r.stages[0].name, 'draw'); assert.equal(r.stages[0].percent, 75);
  assert.match(timer.text(), /draw 75%/);
});

test('Regression: Filament readback is used as-is (flipping it made renders upside down)', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../app/src/main/assets/www/app.js', import.meta.url), 'utf8');
  const fn = src.match(/async function captureFilamentCanvas[\s\S]*?\nfunction canvasRgbaBottomUp/)[0];
  assert.doesNotMatch(fn, /flipRows\(/);
});
