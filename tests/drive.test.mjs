import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../app/src/main/assets/www/lib/three.module.js';
import { testCar } from '../app/src/main/assets/www/modules/drive/testcar.js';
import { partsOf, detachPart } from '../app/src/main/assets/www/modules/drive/parts.js';
import { adoptSkeleton, poseSkeleton } from '../app/src/main/assets/www/modules/rig/skeleton.js';
import * as R from '../app/src/main/assets/www/modules/rig/core.js';
import * as D from '../app/src/main/assets/www/modules/drive/core.js';

const wheels = [[0.75, 0.8], [-0.75, 0.8], [0.75, -0.8], [-0.75, -0.8]].map(([x, z]) => ({ x, z, radius: 0.3 }));
const box = new THREE.Box3(new THREE.Vector3(-0.9, 0, -1.2), new THREE.Vector3(0.9, 1, 1.2));
const path = (...points) => D.samplePath(points.map(p => ({ p, speed: 1, turn: 0 })));
const block = (name, size, at, tilt = 0) => {
  const root = new THREE.Mesh(new THREE.BoxGeometry(...size));
  root.position.set(...at); root.rotation.x = tilt;
  return D.collectSurfaces([{ name, root }]);
};
const at = m => new THREE.Vector3().setFromMatrixPosition(m);

test('the car follows the path and faces along it', () => {
  const { frames, blocked } = D.bake({ samples: path([0, 0, 0], [0, 0, 10]), wheels, box });
  assert.equal(blocked, null);
  const end = D.poseAt(frames, 1);
  assert.ok(Math.abs(at(end.matrix).z - 10) < 1e-6);
  assert.ok(Math.abs(D.poseAt(frames, 0.5).s - 5) < 0.05);
});

test('the car stops before a wall and never enters it', () => {
  const { walls, floors } = block('Wall', [8, 2, 0.2], [0, 1, 6]);
  const { frames, blocked } = D.bake({ samples: path([0, 0, 0], [0, 0, 10]), wheels, box, walls, floors });
  assert.equal(blocked.name, 'Wall');
  const front = at(D.poseAt(frames, 1).matrix).z + 1.2;
  assert.ok(front <= 5.9 && front > 5.7, String(front));
});

test('wheels climb a ramp and never sink below it', () => {
  const ramp = block('Ramp', [6, 0.2, 8], [0, 0.5, 7], -0.2);
  const { frames, blocked } = D.bake({ samples: path([0, 0, 0], [0, 0, 9]), wheels, box, floors: ramp.floors });
  assert.equal(blocked, null);
  for (let u = 0; u <= 1.0001; u += 0.02) {
    const pose = D.poseAt(frames, u);
    wheels.forEach((w, i) => {
      const centre = at(D.wheelMatrix(pose, w, new THREE.Matrix4().makeTranslation(w.x, w.radius, w.z), i));
      const ground = D.heightAt(ramp.floors, centre.x, centre.z, centre.y + 0.3);
      assert.ok(centre.y >= ground + w.radius - 0.03, `u=${u} wheel ${i}: ${centre.y} over ${ground}`);
    });
  }
  assert.ok(at(D.poseAt(frames, 1).matrix).y > 0.5);
});

test('wheels roll with distance and front wheels steer into a bend', () => {
  const { frames } = D.bake({ samples: path([0, 0, 0], [0, 0, 6], [6, 0, 9]), wheels, box });
  assert.ok(frames.some(f => f.steer > 0.05));
  const pose = D.poseAt(frames, 0.2), w = wheels[2];
  const rolled = D.wheelMatrix(pose, w, new THREE.Matrix4().makeTranslation(w.x, w.radius, w.z), 2);
  const up = new THREE.Vector3(0, 1, 0).transformDirection(rolled);
  assert.ok(Math.abs(up.y - Math.cos(pose.s / w.radius)) < 1e-2);
});

test('a slower point takes longer to pass', () => {
  const samples = D.samplePath([{ p: [0, 0, 0], speed: 0.2 }, { p: [0, 0, 5], speed: 2 }, { p: [0, 0, 10], speed: 2 }]);
  const { frames } = D.bake({ samples, wheels, box });
  assert.ok(D.poseAt(frames, 0.5).s < 5);
});

test('a door swings outwards from its front hinge', () => {
  const pose = { matrix: new THREE.Matrix4() };
  for (const x of [0.9, -0.9]) {
    const rear = new THREE.Vector3(x, 0.5, -0.5).applyMatrix4(D.doorMatrix(pose, { x, front: 0.5 }, new THREE.Matrix4(), 1));
    assert.ok(Math.abs(rear.x) > 0.9);
  }
});

test('the test car is closed, faces outwards and drives its path as far as the wall', () => {
  const preset = testCar();
  const made = preset.parts.map(part => {
    let volume = 0;
    const edges = new Map();
    for (const face of part.mesh.f) {
      face.forEach((a, i) => { const k = [a, face[(i + 1) % face.length]].sort().join(); edges.set(k, (edges.get(k) || 0) + 1); });
      for (let i = 2; i < face.length; i++) {
        const [a, b, c] = [face[0], face[i - 1], face[i]].map(n => new THREE.Vector3(...part.mesh.v[n]));
        volume += a.dot(b.cross(c)) / 6;
      }
    }
    assert.ok(volume > 0, part.name);
    assert.ok([...edges.values()].every(n => n === 2), part.name);
    const geometry = new THREE.BufferGeometry().setFromPoints(part.mesh.f.flatMap(f => f.slice(2).flatMap((_, i) => [f[0], f[i + 1], f[i + 2]])).map(n => new THREE.Vector3(...part.mesh.v[n])));
    const root = new THREE.Mesh(geometry);
    root.position.set(...part.position);
    return { ...part, root };
  });
  const surfaces = D.collectSurfaces(made.filter(x => x.role === 'floor' || x.role === 'wall'));
  const car = made.filter(x => x.role === 'wheel').map(x => ({ x: x.position[0] - preset.path[0][0], z: x.position[2] - preset.path[0][2], radius: 0.35 }));
  const { frames, blocked } = D.bake({ samples: D.samplePath(preset.path.map(p => ({ p }))), wheels: car, box, ...surfaces });
  assert.equal(blocked.name, 'Test wall');
  assert.ok(Math.max(...frames.map(f => at(f.matrix).y)) > 0.3, 'climbs the ramp');
});

test('an imported model splits into parts that stay where they were', () => {
  const root = new THREE.Group(), fit = new THREE.Group(), car = new THREE.Group();
  fit.scale.setScalar(0.5);
  root.add(fit); fit.add(car);
  for (const [name, x] of [['Body', 0], ['Wheel', 4]]) { const m = new THREE.Mesh(new THREE.BoxGeometry()); m.name = name; m.position.x = x; car.add(m); }
  const pieces = partsOf(root);
  assert.deepEqual(pieces.map(p => p.name), ['Body', 'Wheel']);
  const part = detachPart(root, pieces[1]);
  part.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(part);
  assert.ok(Math.abs(box.getCenter(new THREE.Vector3()).x - 2) < 1e-6 && Math.abs(box.max.x - box.min.x - 0.5) < 1e-6);
});

test('posing an adopted skeleton moves the imported bones, and no pose changes nothing', () => {
  const root = new THREE.Group(), a = new THREE.Bone(), b = new THREE.Bone(), c = new THREE.Bone();
  root.add(a); a.add(b); b.add(c);
  a.rotation.z = 0.3; b.position.y = 1; c.position.y = 1;
  const rig = R.createRig(), links = adoptSkeleton(rig, root);
  const tip = () => { root.updateMatrixWorld(true); return c.getWorldPosition(new THREE.Vector3()); };
  const before = tip();
  poseSkeleton(rig, links, root, R.solveRig(rig).matrices);
  assert.ok(tip().distanceTo(before) < 1e-6);
  R.poseOf(rig, rig.bones[1].id).r = [0, 0, Math.PI / 2];
  poseSkeleton(rig, links, root, R.solveRig(rig).matrices);
  assert.ok(tip().distanceTo(before) > 1);
});
