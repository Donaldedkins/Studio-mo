import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../app/src/main/assets/www/lib/three.module.js';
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
