// Editable 3D paths (car driver path and animation motion paths): drag points, tap a point to reveal its two
// curvature handles, tap the line to add a point. Works from any view; top and side views are simply the easiest.
import * as THREE from '../lib/three.module.js';
import { planeDelta } from './free-drag.js';

const V = a => a instanceof THREE.Vector3 ? a.clone() : new THREE.Vector3(...a);

/** Control offsets of point i when the user has not set them: a smooth Catmull-Rom style tangent. */
export function autoHandles(list, i, loop = false, roundness = 1) {
  const n = list.length, at = k => list[loop ? (k + n) % n : Math.min(n - 1, Math.max(0, k))];
  const t = at(i + 1).clone().sub(at(i - 1)).multiplyScalar(0.5 * roundness / 3);
  return { out: t, in: t.clone().negate() };
}
/** Cubic Bezier through `points` ([{p, ho?, hi?}], offsets in world units); getPoint/getTangent take u in 0..1 over all legs. */
export function bezierPath(points, loop = false, roundness = 1) {
  const list = points.map(x => V(x.p)), n = list.length, closed = loop && n > 2, legs = closed ? n : n - 1;
  const ctl = points.map((x, i) => { const a = autoHandles(list, i, closed, roundness); return { out: x.ho ? V(x.ho) : a.out, in: x.hi ? V(x.hi) : a.in }; });
  const leg = u => { const at = Math.min(legs - 1e-9, Math.max(0, u * legs)), k = Math.floor(at), f = at - k, j = (k + 1) % n;
    const p0 = list[k], p1 = list[k].clone().add(ctl[k].out), p2 = list[j].clone().add(ctl[j].in), p3 = list[j]; return { p0, p1, p2, p3, f }; };
  return {
    legs,
    getPoint(u) { const { p0, p1, p2, p3, f } = leg(u), m = 1 - f;
      return p0.clone().multiplyScalar(m * m * m).addScaledVector(p1, 3 * m * m * f).addScaledVector(p2, 3 * m * f * f).addScaledVector(p3, f * f * f); },
    getTangent(u) { const { p0, p1, p2, p3, f } = leg(u), m = 1 - f;
      return p1.clone().sub(p0).multiplyScalar(3 * m * m).addScaledVector(p2.clone().sub(p1), 6 * m * f).addScaledVector(p3.clone().sub(p2), 3 * f * f).normalize(); },
  };
}
export const hasHandles = points => points.some(x => x.ho || x.hi);

/** Closest sample of a screen-space polyline: { d, index (segment), f (0..1 along it) }. */
export function nearestOnPolyline(pts, x, y) {
  let best = { d: Infinity, index: -1, f: 0 };
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1], dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
    const f = L ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / L)) : 0;
    const d = Math.hypot(ax + dx * f - x, ay + dy * f - y);
    if (d < best.d) best = { d, index: i, f };
  }
  return best;
}

/**
 * adapter: {
 *   enabled(): boolean, points(): [{ p:Vector3, out:Vector3|null, in:Vector3|null }] (handles as absolute spots),
 *   line(): Vector3[] (the drawn curve), selected(): number, select(i),
 *   setPoint(i, v), setHandle(i, 'out'|'in', v), addPoint(segment, f, v) -> new index, begin(): () => void }
 */
export function createPathEditor({ dom, camera, orbit, adapter, drawLine = true, hit = 22, lineHit = 14 }) {
  const overlay = new THREE.Scene();
  const line = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x4fd8ff, depthTest: false }));
  const dots = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ size: 13, sizeAttenuation: false, vertexColors: true, depthTest: false }));
  const stems = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xffa629, depthTest: false }));
  const knobs = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ size: 15, sizeAttenuation: false, color: 0xffa629, depthTest: false }));
  line.visible = drawLine; overlay.add(line, stems, dots, knobs);
  for (const o of [line, stems, dots, knobs]) o.renderOrder = 999;
  let drag = null, shown = '';

  const view = () => dom.getBoundingClientRect();
  const toScreen = v => { const r = view(), p = v.clone().project(camera); return [(p.x + 1) / 2 * r.width, (1 - p.y) / 2 * r.height, p.z]; };
  const local = e => { const r = view(); return [e.clientX - r.left, e.clientY - r.top]; };
  const ndc = e => { const r = view(); return [(e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2]; };

  function pick(x, y) {
    const pts = adapter.points(), sel = adapter.selected();
    if (sel >= 0 && pts[sel]) for (const which of ['out', 'in']) {
      const h = pts[sel][which]; if (!h) continue;
      const s = toScreen(h); if (Math.hypot(s[0] - x, s[1] - y) < hit) return { kind: 'handle', index: sel, which, at: h };
    }
    let best = null;
    pts.forEach((q, i) => { const s = toScreen(q.p), d = Math.hypot(s[0] - x, s[1] - y); if (d < hit && (!best || d < best.d)) best = { kind: 'point', index: i, d, at: q.p }; });
    if (best) return best;
    const poly = adapter.line().map(toScreen), near = nearestOnPolyline(poly, x, y);
    if (near.index >= 0 && near.d < lineHit) return { kind: 'line', near, poly };
    return null;
  }

  dom.addEventListener('pointerdown', e => {
    if (!e.isPrimary || !adapter.enabled()) return;
    const [x, y] = local(e), h = pick(x, y); if (!h) return;
    e.stopImmediatePropagation(); orbit.enabled = false;
    try { dom.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    drag = { h, start: ndc(e), px: [e.clientX, e.clientY], moved: false, finish: null, origin: h.at?.clone() };
    if (h.kind === 'point') adapter.select(h.index);
  }, true);
  dom.addEventListener('pointermove', e => {
    if (!drag || !e.isPrimary) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.px[0], e.clientY - drag.px[1]) < 6) return;
    if (drag.h.kind === 'line') return;
    if (!drag.moved) { drag.moved = true; drag.finish = adapter.begin(); }
    e.stopImmediatePropagation();
    const delta = planeDelta(camera, drag.origin, drag.start, ndc(e)); if (!delta) return;
    const to = drag.origin.clone().add(delta);
    if (drag.h.kind === 'point') adapter.setPoint(drag.h.index, to); else adapter.setHandle(drag.h.index, drag.h.which, to);
  }, true);
  const up = e => {
    if (!drag || !e.isPrimary) return;
    const d = drag; drag = null; orbit.enabled = true; e.stopImmediatePropagation();
    if (d.moved) { d.finish?.(); return; }
    if (d.h.kind === 'line') {
      const { near, poly } = d.h, finish = adapter.begin();
      const a = adapter.line()[near.index], b = adapter.line()[near.index + 1] || a;
      const at = a.clone().lerp(b, near.f);
      const i = adapter.addPoint(near.index, near.f, at, poly.length); if (i >= 0) adapter.select(i);
      finish();
    }
  };
  dom.addEventListener('pointerup', up, true); dom.addEventListener('pointercancel', up, true);

  function refresh() {
    if (!adapter.enabled()) { shown = ''; return false; }
    const pts = adapter.points(), sel = adapter.selected(), poly = adapter.line();
    const key = JSON.stringify([pts.map(q => [q.p.toArray(), q.out?.toArray(), q.in?.toArray()]), sel, poly.length, poly[0]?.toArray(), poly[poly.length - 1]?.toArray()]);
    if (key !== shown) {
      shown = key;
      for (const [o, g] of [[line, poly], [dots, pts.map(q => q.p)]]) { o.geometry.dispose(); o.geometry = new THREE.BufferGeometry().setFromPoints(g); }
      dots.geometry.setAttribute('color', new THREE.Float32BufferAttribute(pts.flatMap((_, i) => i === sel ? [1, 0.63, 0.1] : [0.3, 0.85, 1]), 3));
      const hs = sel >= 0 && pts[sel] ? ['out', 'in'].map(w => pts[sel][w]).filter(Boolean) : [];
      const seg = []; hs.forEach(h => seg.push(pts[sel].p, h));
      stems.geometry.dispose(); stems.geometry = new THREE.BufferGeometry().setFromPoints(seg);
      knobs.geometry.dispose(); knobs.geometry = new THREE.BufferGeometry().setFromPoints(hs);
    }
    return true;
  }
  function draw(renderer) {
    if (!refresh()) return;
    const auto = renderer.autoClear; renderer.autoClear = false; renderer.render(overlay, camera); renderer.autoClear = auto;
  }
  return { draw, refresh, overlay, busy: () => !!drag };
}
