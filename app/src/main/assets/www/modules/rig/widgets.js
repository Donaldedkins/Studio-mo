// Controller widgets: non-renderable wire shapes that stand in for bones.
// Widget space: +Y runs along the bone, XZ is the plane across it, radius about 1.
import * as THREE from '../../lib/three.module.js';

export const WIDGET_SHAPES = [['circle', 'Circle'], ['bent', 'Bent circle'], ['square', 'Square'], ['cube', 'Cube'], ['arrow', 'Arrow'], ['sphere', 'Sphere'], ['diamond', 'Diamond'], ['root', 'Root arrows']];
export const WIDGET_COLOURS = ['#e8c21e', '#e23b3b', '#3b7bff', '#3fc45a', '#b35cff', '#ff8a1f', '#46d9e8', '#f2f4f8', '#ff5fa8', '#9ad13c', '#12a08a', '#8a93a6'];

const ring = (n, at) => Array.from({ length: n + 1 }, (_, i) => at(i / n * Math.PI * 2));

const SHAPES = {
  circle: () => [ring(48, a => [Math.cos(a), 0, Math.sin(a)])],
  bent: () => [ring(56, a => [Math.cos(a), 0.55 * Math.cos(a) ** 2 - 0.28, Math.sin(a)])],
  square: () => [[[-1, 0, -1], [1, 0, -1], [1, 0, 1], [-1, 0, 1], [-1, 0, -1]]],
  cube: () => {
    const face = y => [[-1, y, -1], [1, y, -1], [1, y, 1], [-1, y, 1], [-1, y, -1]];
    return [face(-1), face(1), ...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z]) => [[x, -1, z], [x, 1, z]])];
  },
  arrow: () => [[[-0.25, -1, 0], [0.25, -1, 0], [0.25, 0.2, 0], [0.65, 0.2, 0], [0, 1.1, 0], [-0.65, 0.2, 0], [-0.25, 0.2, 0], [-0.25, -1, 0]]],
  sphere: () => [ring(32, a => [Math.cos(a), 0, Math.sin(a)]), ring(32, a => [Math.cos(a), Math.sin(a), 0]), ring(32, a => [0, Math.sin(a), Math.cos(a)])],
  diamond: () => [[[0, 0, 1], [1, 0, 0], [0, 0, -1], [-1, 0, 0], [0, 0, 1]], [[1, 0, 0], [0, 1, 0], [-1, 0, 0], [0, -1, 0], [1, 0, 0]]],
  // A ring broken by four outward arrowheads, the usual character root control.
  root: () => {
    const paths = [];
    for (let k = 0; k < 4; k++) {
      const turn = ([x, z]) => { const a = k * Math.PI / 2; return [x * Math.cos(a) - z * Math.sin(a), 0, x * Math.sin(a) + z * Math.cos(a)]; };
      const arc = Array.from({ length: 11 }, (_, i) => { const a = 0.17 + i / 10 * (Math.PI / 2 - 0.34); return [Math.cos(a), Math.sin(a)]; });
      paths.push(arc.map(turn));
      paths.push([arc[0], [1.02, 0.17], [1.02, 0.32], [1.45, 0], [1.02, -0.32], [1.02, -0.17], [Math.cos(-0.17), Math.sin(-0.17)]].map(turn));
    }
    return paths;
  },
};

// ---------- hand-drawn shapes ----------
function distanceToSegment(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
  return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t);
}
export function simplify(points, tolerance) {
  if (points.length < 3) return points.slice();
  let worst = 0, index = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const d = distanceToSegment(points[i], points[0], points.at(-1));
    if (d > worst) { worst = d; index = i; }
  }
  if (worst <= tolerance) return [points[0], points.at(-1)];
  return [...simplify(points.slice(0, index + 1), tolerance).slice(0, -1), ...simplify(points.slice(index), tolerance)];
}

// Turn a freehand trace into a tidy stroke: corner points, closed if the ends meet.
export function tidyStroke(raw, { curved = false, mirrorX = false, mirrorY = false } = {}) {
  let points = simplify(raw, curved ? 0.035 : 0.07).map(p => [...p]);
  const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  let length = 0;
  for (let i = 1; i < raw.length; i++) length += gap(raw[i], raw[i - 1]);
  const closed = raw.length > 5 && length > 0.6 && gap(raw[0], raw.at(-1)) < 0.16;
  if (closed) {
    // A loop's first and last point coincide, so simplify it as two halves.
    const half = Math.floor(raw.length / 2), tolerance = curved ? 0.035 : 0.07;
    points = [...simplify(raw.slice(0, half + 1), tolerance).slice(0, -1), ...simplify(raw.slice(half), tolerance).slice(0, -1)].map(p => [...p]);
  }
  if (!curved) for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]], dx = Math.abs(b[0] - a[0]), dy = Math.abs(b[1] - a[1]);
    if (dy < dx * 0.14) b[1] = a[1]; else if (dx < dy * 0.14) b[0] = a[0];
  }
  // Ends near a mirror line snap onto it so the two halves join exactly.
  for (const p of points) {
    if (mirrorX && Math.abs(p[0]) < 0.08) p[0] = 0;
    if (mirrorY && Math.abs(p[1]) < 0.08) p[1] = 0;
  }
  return { points, curved, closed, mirrorX, mirrorY };
}

export function strokeCurve(stroke) {
  const { points, curved, closed } = stroke;
  if (points.length < 2) return [];
  if (!curved || points.length < 3) return closed ? [...points, points[0]] : points;
  const curve = new THREE.CatmullRomCurve3(points.map(([u, v]) => new THREE.Vector3(u, v, 0)), closed, 'centripetal');
  return curve.getPoints(points.length * 10).map(p => [p.x, p.y]);
}

export function strokeCopies(stroke) {
  const signs = [[1, 1]];
  if (stroke.mirrorX) signs.push([-1, 1]);
  if (stroke.mirrorY) signs.push(...signs.map(([x, y]) => [x, -y]));
  const line = strokeCurve(stroke);
  return signs.map(([sx, sy]) => line.map(([u, v]) => [u * sx, v * sy]));
}

const PLANES = { top: (u, v) => [u, 0, -v], front: (u, v) => [u, v, 0], side: (u, v) => [0, v, -u] };

export function widgetPaths(widget) {
  if (widget.shape !== 'custom') return (SHAPES[widget.shape] || SHAPES.circle)();
  return (widget.strokes || []).flatMap(stroke => strokeCopies(stroke).filter(line => line.length > 1).map(line => line.map(([u, v]) => (PLANES[stroke.view] || PLANES.top)(u, v))));
}

// ---------- placement ----------
export function* pointsOf(meshes) { for (const mesh of meshes) yield* mesh.points; }

// Radius that clears the mesh around the middle of a bone, so a new ring sits outside the limb.
export function wrapSize(bone, points, fallback) {
  const head = new THREE.Vector3(...bone.head), axis = new THREE.Vector3(...bone.tail).sub(head);
  const length = axis.length();
  axis.normalize();
  const out = [], v = new THREE.Vector3();
  for (const p of points) {
    const along = v.set(...p).sub(head).dot(axis);
    if (along >= -length * 0.1 && along <= length * 1.1) out.push(v.addScaledVector(axis, -along).length());
  }
  if (!out.length) return fallback;
  out.sort((a, b) => a - b);
  // Ignore far-off geometry such as the other side of a wide torso.
  return Math.max(fallback, Math.min(out[Math.floor(out.length / 4)] * 1.3, length * 1.5));
}
export function localMatrix(widget) {
  return new THREE.Matrix4().compose(new THREE.Vector3().fromArray(widget.pos),
    new THREE.Quaternion().setFromEuler(new THREE.Euler().fromArray(widget.rot)), new THREE.Vector3().fromArray(widget.scale));
}
// Matrix in rig space; an assigned widget rides on its bone.
export function widgetMatrix(widget, matrices) {
  const parent = widget.bone && matrices.get(widget.bone);
  return parent ? parent.clone().multiply(localMatrix(widget)) : localMatrix(widget);
}
export function placeWidget(widget, rigSpace, matrices) {
  const local = rigSpace.clone(), parent = widget.bone && matrices.get(widget.bone);
  if (parent) local.premultiply(parent.clone().invert());
  const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  local.decompose(p, q, s);
  widget.pos = p.toArray();
  widget.rot = new THREE.Euler().setFromQuaternion(q).toArray().slice(0, 3);
  widget.scale = s.toArray().map(v => Math.max(0.01, Math.abs(v)));
}
// Classify a controller by its authored placement at assignment time.
// A controller centred around the middle of the bone is an enclosing/object-style control;
// a controller offset from the bone is a facing/endpoint-style control.
export function classifyWidgetControlMode(position, head, tail) {
  const p = new THREE.Vector3(...position), a = new THREE.Vector3(...head), b = new THREE.Vector3(...tail);
  const axis = b.clone().sub(a), length = axis.length();
  if (length < 1e-8) return 'facing';
  const t = p.clone().sub(a).dot(axis) / (length * length);
  const closest = a.addScaledVector(axis, Math.max(0, Math.min(1, t)));
  const nearAxis = p.distanceTo(closest) <= length * 0.12;
  return t >= 0.2 && t <= 0.8 && nearAxis ? 'surround' : 'facing';
}

// Attach (boneId) or free (null) without the widget jumping on screen. One widget per bone.
export function assignWidget(rig, widget, boneId, matrices) {
  if (boneId) for (const other of rig.widgets) if (other !== widget && other.bone === boneId) assignWidget(rig, other, null, matrices);
  const where = widgetMatrix(widget, matrices);
  if (boneId) {
    const bone = rig.bones.find(b => b.id === boneId);
    const matrix = matrices.get(boneId);
    if (bone && matrix) {
      const head = new THREE.Vector3().setFromMatrixPosition(matrix);
      const boneLength = Math.hypot(...bone.tail.map((v, i) => v - bone.head[i]));
      const tail = new THREE.Vector3(0, boneLength, 0).applyMatrix4(matrix);
      const position = new THREE.Vector3().setFromMatrixPosition(where);
      widget.controlMode = classifyWidgetControlMode(position.toArray(), head.toArray(), tail.toArray());
    } else widget.controlMode = 'facing';
  } else widget.controlMode = null;
  widget.bone = boneId;
  placeWidget(widget, where, matrices);
}
