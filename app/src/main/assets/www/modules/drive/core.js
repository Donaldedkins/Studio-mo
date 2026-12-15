// Car driver maths: a path, a speed profile and a car that follows the surfaces under its wheels.
// No DOM; covered by tests/drive.test.mjs.
//
// The "car frame" sits on the ground at the middle of the wheels, +Z forward and +Y up.
import * as THREE from '../../lib/three.module.js';

import { bezierPath, hasHandles } from '../path-edit.js';
const V = a => new THREE.Vector3().fromArray(a);
const UP = new THREE.Vector3(0, 1, 0);
const STEP = 0.05, MAX_SAMPLES = 2400;
/** A triangle whose normal points less than this upwards is a wall, otherwise something to drive on. */
const WALL = 0.6;
export const clamp01 = v => Math.max(0, Math.min(1, v));

export const EASES = {
  linear: u => u,
  smooth: u => u * u * (3 - 2 * u),
  in: u => u * u,
  out: u => 1 - (1 - u) * (1 - u),
};

/** points: [{ p: [x,y,z], speed, turn }]. roundness 0 gives straight legs, 1 the widest curves. */
export function samplePath(points, roundness = 1, loop = false) {
  if (points.length < 2) return [];
  const list = points.map(x => V(x.p));
  const closed = loop && list.length > 2;
  const curve = hasHandles(points) ? bezierPath(points, closed, roundness) : new THREE.CatmullRomCurve3(list, closed, 'catmullrom', 0.5 * roundness);
  const legs = closed ? list.length : list.length - 1;
  const rough = list.reduce((s, p, i) => s + (i ? p.distanceTo(list[i - 1]) : 0), 0);
  const count = Math.min(MAX_SAMPLES, Math.max(legs * 8, Math.ceil(rough / STEP)));
  const out = [];
  let s = 0, clock = 0;
  for (let i = 0; i <= count; i++) {
    const u = i / count, at = u * legs, leg = Math.min(legs - 1, Math.floor(at)), f = at - leg;
    const a = points[leg], b = points[(leg + 1) % points.length];
    const p = curve.getPoint(u);
    const dir = curve.getTangent(Math.min(0.9999, Math.max(0.0001, u)));
    const speed = Math.max(0.1, (a.speed ?? 1) + ((b.speed ?? 1) - (a.speed ?? 1)) * f);
    if (i) {
      const ds = Math.hypot(p.x - out[i - 1].p.x, p.z - out[i - 1].p.z);
      s += ds; clock += ds / speed;
    }
    out.push({ p, s, clock, heading: Math.atan2(dir.x, dir.z), turn: (a.turn || 0) + ((b.turn || 0) - (a.turn || 0)) * f });
  }
  return out;
}

/** World triangles of meshes, split into floors (drive on) and walls (stop at). */
export function collectSurfaces(entries) {
  const floors = [], walls = [];
  for (const { name, root } of entries) {
    root.updateMatrixWorld(true);
    root.traverse(node => {
      if (!node.isMesh || node.userData?.helper) return;
      const position = node.geometry.attributes.position, index = node.geometry.index;
      const count = index ? index.count : position.count;
      for (let i = 0; i + 2 < count; i += 3) {
        const t = new THREE.Triangle(...[0, 1, 2].map(k => new THREE.Vector3()
          .fromBufferAttribute(position, index ? index.getX(i + k) : i + k).applyMatrix4(node.matrixWorld)));
        const normal = t.getNormal(new THREE.Vector3());
        const box = new THREE.Box3().setFromPoints([t.a, t.b, t.c]);
        (Math.abs(normal.y) >= WALL ? floors : walls).push({ t, box, name });
      }
    });
  }
  return { floors, walls };
}

const ray = new THREE.Ray(new THREE.Vector3(), new THREE.Vector3(0, -1, 0)), hit = new THREE.Vector3();
/** Height of the highest floor under (x, z) that is not above `from`; `base` is the scene ground (or null). */
export function heightAt(floors, x, z, from, base = 0) {
  ray.origin.set(x, from, z);
  let best = base === null ? -Infinity : base;
  for (const f of floors) {
    if (x < f.box.min.x - 1e-6 || x > f.box.max.x + 1e-6 || z < f.box.min.z - 1e-6 || z > f.box.max.z + 1e-6 || f.box.min.y > from) continue;
    if (ray.intersectTriangle(f.t.a, f.t.b, f.t.c, false, hit) && hit.y > best) best = hit.y;
  }
  return best === -Infinity ? null : best;
}

/** First wall the car's box (car frame coordinates) touches at this pose, or null. */
export function wallHit(walls, box, frame) {
  const inverse = frame.clone().invert(), world = box.clone().applyMatrix4(frame), t = new THREE.Triangle();
  for (const w of walls) {
    if (!world.intersectsBox(w.box)) continue;
    t.a.copy(w.t.a).applyMatrix4(inverse); t.b.copy(w.t.b).applyMatrix4(inverse); t.c.copy(w.t.c).applyMatrix4(inverse);
    if (box.intersectsTriangle(t)) return w.name;
  }
  return null;
}

/** Least squares plane y = y0 + sx*x + sz*z through the wheel contact points. */
export function fitPlane(points) {
  const n = points.length || 1;
  const mean = k => points.reduce((s, p) => s + p[k], 0) / n;
  const mx = mean(0), my = mean(1), mz = mean(2);
  let xx = 0, zz = 0, xz = 0, xy = 0, zy = 0;
  for (const [x, y, z] of points) {
    const a = x - mx, b = y - my, c = z - mz;
    xx += a * a; zz += c * c; xz += a * c; xy += a * b; zy += c * b;
  }
  const det = xx * zz - xz * xz;
  let sx = 0, sz = 0;
  if (det > 1e-9) { sx = (xy * zz - zy * xz) / det; sz = (zy * xx - xy * xz) / det; }
  else if (zz > 1e-9) sz = zy / zz;
  else if (xx > 1e-9) sx = xy / xx;
  return { y0: my - sx * mx - sz * mz, sx, sz };
}

export function frameMatrix(x, y, z, yaw, pitch = 0, roll = 0) {
  const q = new THREE.Quaternion().setFromAxisAngle(UP, yaw)
    .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, 0, roll, 'XZY')));
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, 1, 1));
}

/**
 * Drives the path once and records every step, so playback and scrubbing are exact and cheap.
 * wheels: [{ x, z, radius }] in the car frame. box: car body bounds in the car frame.
 * Stops short of the first wall the car would touch.
 */
export function bake({ samples, wheels, box, floors = [], walls = [], base = 0 }) {
  const frames = [];
  let blocked = null;
  if (!samples.length || !wheels.length) return { frames, blocked };
  const radius = Math.max(...wheels.map(w => w.radius));
  const front = wheels.filter(w => w.z > 0), rear = wheels.filter(w => w.z <= 0);
  const mean = list => list.reduce((s, w) => s + w.z, 0) / (list.length || 1);
  const wheelbase = front.length && rear.length ? mean(front) - mean(rear) : radius * 4;
  // Raised off the floor by a wheel radius, so kerbs a wheel can climb do not count as walls.
  const body = box.clone();
  body.min.y = Math.max(body.min.y, radius);
  body.max.y = Math.max(body.max.y, body.min.y + 0.05);
  let heights = wheels.map(() => null), startInside = null;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i], yaw = s.heading + s.turn, cos = Math.cos(yaw), sin = Math.sin(yaw);
    const grounds = wheels.map((w, k) => {
      const x = s.p.x + w.x * cos + w.z * sin, z = s.p.z - w.x * sin + w.z * cos;
      // Look down from just above where this wheel was, so bridges overhead are ignored.
      const from = (heights[k] ?? s.p.y) + Math.max(w.radius, 0.3);
      return heightAt(floors, x, z, from, base) ?? heights[k] ?? s.p.y;
    });
    heights = grounds;
    const plane = fitPlane(wheels.map((w, k) => [w.x, grounds[k], w.z]));
    const under = heightAt(floors, s.p.x, s.p.z, plane.y0 + radius, base);
    const y = Math.max(plane.y0, under ?? -Infinity);
    const matrix = frameMatrix(s.p.x, y, s.p.z, yaw, -Math.atan(plane.sz), Math.atan(plane.sx));
    const name = wallHit(walls, body, matrix);
    if (name) {
      if (i === 0) startInside = name;
      else if (name !== startInside) { blocked = { name, distance: frames.at(-1).s }; break; }
    } else startInside = null;
    const next = samples[Math.min(samples.length - 1, i + 3)], prev = samples[Math.max(0, i - 3)];
    let bend = next.heading - prev.heading;
    bend = Math.atan2(Math.sin(bend), Math.cos(bend));
    const run = next.s - prev.s;
    const steer = run > 1e-4 ? Math.max(-0.6, Math.min(0.6, Math.atan(wheelbase * bend / run))) : 0;
    frames.push({ s: s.s, clock: s.clock, matrix, steer, grounds });
  }
  return { frames, blocked, startInside };
}

/** The baked state at progress u (0 to 1 of the drive's time). */
export function poseAt(frames, u) {
  if (!frames.length) return null;
  const want = clamp01(u) * frames.at(-1).clock;
  let lo = 0, hi = frames.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (frames[mid].clock <= want) lo = mid; else hi = mid; }
  const a = frames[lo], b = frames[hi], f = b.clock > a.clock ? clamp01((want - a.clock) / (b.clock - a.clock)) : 0;
  const parts = m => { const p = new THREE.Vector3(), q = new THREE.Quaternion(); m.decompose(p, q, new THREE.Vector3()); return [p, q]; };
  const [pa, qa] = parts(a.matrix), [pb, qb] = parts(b.matrix);
  const mix = (x, y) => x + (y - x) * f;
  return {
    matrix: new THREE.Matrix4().compose(pa.lerp(pb, f), qa.slerp(qb, f), new THREE.Vector3(1, 1, 1)),
    s: mix(a.s, b.s), steer: mix(a.steer, b.steer), grounds: a.grounds.map((g, i) => mix(g, b.grounds[i])),
  };
}

const about = (point, q) => new THREE.Matrix4().makeTranslation(point.x, point.y, point.z)
  .multiply(new THREE.Matrix4().makeRotationFromQuaternion(q))
  .multiply(new THREE.Matrix4().makeTranslation(-point.x, -point.y, -point.z));

/** World matrix of a wheel: rolled by distance, steered if it is a front wheel, resting on its own ground. */
export function wheelMatrix(pose, wheel, rest, index) {
  const centre = new THREE.Vector3(wheel.x, wheel.radius, wheel.z);
  const turn = new THREE.Quaternion().setFromAxisAngle(UP, wheel.z > 0 ? pose.steer : 0)
    .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), pose.s / wheel.radius));
  const out = pose.matrix.clone().multiply(about(centre, turn)).multiply(rest);
  // Independent suspension: the wheel centre sits one radius above the surface under it.
  const now = centre.clone().applyMatrix4(pose.matrix);
  out.elements[13] += pose.grounds[index] + wheel.radius - now.y;
  return out;
}

/** A door hinged on its front vertical edge, swung outwards by `angle` radians. */
export function doorMatrix(pose, door, rest, angle) {
  const hinge = new THREE.Vector3(door.x, 0, door.front);
  const q = new THREE.Quaternion().setFromAxisAngle(UP, door.x >= 0 ? -angle : angle);
  return pose.matrix.clone().multiply(about(hinge, q)).multiply(rest);
}
