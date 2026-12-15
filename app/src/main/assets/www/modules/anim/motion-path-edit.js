// Adapter that lets modules/path-edit.js edit an object's motion path. A point is the object's position at a key time;
// moving it rewrites the px/py/pz keys there. A handle bends the segment by setting each axis' bezier value handle,
// so the path curves in space while the keys keep their frames. Handles sitting exactly on a key are drawn pulled a
// third of the way toward the neighbouring key, so they can be grabbed; dragging is relative so nothing jumps.
import * as THREE from '../../lib/three.module.js';

const AXES = ['px', 'py', 'pz'], EPS = 1e-4;
const keyAt = (list, t) => list?.find(k => Math.abs(k.t - t) < EPS);
const nextOf = (list, k) => list[list.indexOf(k) + 1];
const prevOf = (list, k) => list[list.indexOf(k) - 1];

export function motionTimes(set) {
  const times = new Set(); for (const c of AXES) for (const k of set?.[c] || []) times.add(Math.round(k.t * 1e4) / 1e4);
  return [...times].sort((a, b) => a - b);
}

export function createMotionPathAdapter({ tracks, owner, rootOf, evaluate, setKey, applyTime, begin, getSel, setSel, fps, enabled, samples = 100 }) {
  const set = () => tracks[owner()], times = () => motionTimes(set());
  const pos = t => {
    const s = set(), r = rootOf(), v = new THREE.Vector3();
    AXES.forEach((c, i) => v.setComponent(i, s?.[c]?.length ? evaluate(s[c], t) : r.position.getComponent(i)));
    return v;
  };
  const fallback = {};    // `${i}:out|in` -> offset used for display only
  function shown(i, which) {
    const s = set(), ts = times(), t = ts[i], P = pos(t), out = which === 'out';
    const other = pos(ts[i + (out ? 1 : -1)] ?? t), h = P.clone();
    let any = false;
    AXES.forEach((c, n) => {
      const list = s?.[c], a = out ? keyAt(list, t) : prevOf(list || [], keyAt(list, t) || {}), b = out ? (a && nextOf(list, a)) : keyAt(list, t);
      if (!a || !b || a.mode !== 'bezier') return;
      any = true; h.setComponent(n, a.v + (b.v - a.v) * a.h[out ? 1 : 3]);
    });
    if (!any || !ts[i + (out ? 1 : -1)] && ts[i + (out ? 1 : -1)] !== 0) { fallback[`${i}:${which}`] = new THREE.Vector3(); return any ? h : null; }
    const f = h.distanceTo(P) < 0.02 ? other.clone().sub(P).multiplyScalar(1 / 3) : new THREE.Vector3();
    fallback[`${i}:${which}`] = f; return h.add(f);
  }
  return {
    enabled,
    selected: () => getSel(),
    select: i => setSel(i, times()[i]),
    line() { const ts = times(); if (ts.length < 2) return []; const out = []; for (let n = 0; n <= samples; n++) out.push(pos(ts[0] + (ts[ts.length - 1] - ts[0]) * n / samples)); return out; },
    points() { return times().map((t, i) => ({ p: pos(t), out: shown(i, 'out'), in: shown(i, 'in') })); },
    setPoint(i, v) { const t = times()[i], s = set(); AXES.forEach((c, n) => { const k = keyAt(s?.[c], t); if (k) k.v = v.getComponent(n); else setKey(owner(), c, t, v.getComponent(n)); }); applyTime(); },
    setHandle(i, which, v) {
      const s = set(), t = times()[i], out = which === 'out', H = v.clone().sub(fallback[`${i}:${which}`] || new THREE.Vector3());
      AXES.forEach((c, n) => {
        const list = s?.[c], a = out ? keyAt(list, t) : prevOf(list || [], keyAt(list, t) || {}), b = out ? (a && nextOf(list, a)) : keyAt(list, t);
        if (!a || !b || Math.abs(b.v - a.v) < EPS) return;
        a.mode = 'bezier'; a.h ||= [0.42, 0, 0.58, 1];
        a.h[out ? 1 : 3] = (H.getComponent(n) - a.v) / (b.v - a.v);
      });
      applyTime();
    },
    addPoint(index, f, v) {
      const ts = times(), t0 = ts[0], t1 = ts[ts.length - 1], raw = t0 + (index + f) / samples * (t1 - t0), t = Math.round(raw * fps()) / fps();
      if (ts.some(x => Math.abs(x - t) < EPS)) return -1;
      AXES.forEach((c, n) => setKey(owner(), c, t, v.getComponent(n)));
      applyTime(); return times().findIndex(x => Math.abs(x - t) < EPS);
    },
    begin,
  };
}
