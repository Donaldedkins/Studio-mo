/**
 * Lightweight wire-controller geometry in local coordinates.
 * Returned points are line-strip paths; the host renderer draws them as viewport overlays.
 * They are metadata/overlay geometry only and must never enter render/export scene graphs.
 */
const TAU = Math.PI * 2;
const circle = (radius = 1, segments = 32, plane = 'xy') => {
  const points = [];
  for (let i = 0; i <= segments; i++) {
    const a = TAU * i / segments, u = Math.cos(a) * radius, v = Math.sin(a) * radius;
    points.push(plane === 'xz' ? [u, 0, v] : plane === 'yz' ? [0, u, v] : [u, v, 0]);
  }
  return points;
};
const paths = {
  cube: () => {
    const p = [[-1,-1,-1],[1,-1,-1],[1,1,-1],[-1,1,-1],[-1,-1,-1],[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1],[-1,-1,1]];
    return [p, [[1,-1,-1],[1,-1,1]], [[1,1,-1],[1,1,1]], [[-1,1,-1],[-1,1,1]]];
  },
  square: () => [[[-1,-1,0],[1,-1,0],[1,1,0],[-1,1,0],[-1,-1,0]]],
  circle: () => [circle(1, 40, 'xy')],
  sphere: () => [circle(1, 32, 'xy'), circle(1, 32, 'xz'), circle(1, 32, 'yz')],
  diamond: () => [[[0,1,0],[1,0,0],[0,-1,0],[-1,0,0],[0,1,0]]],
  arrow: () => [[[0,0,0],[0,1.4,0]], [[-0.45,0.75,0],[0,1.4,0],[0.45,0.75,0]]],
  cross: () => [[[-1,0,0],[1,0,0]], [[0,-1,0],[0,1,0]], [[0,0,-1],[0,0,1]]],
};

export function createControllerGeometry(shape, options = {}) {
  let result;
  if (shape === 'custom-curve') {
    const source = options.points;
    if (!Array.isArray(source) || source.length < 2) throw new TypeError('A custom controller needs at least two points');
    result = [source.map((p, i) => {
      if (!Array.isArray(p) || p.length !== 3 || !p.every(Number.isFinite)) throw new TypeError('Custom curve points must be finite XYZ triples');
      return p.slice();
    })];
  } else {
    const build = paths[shape];
    if (!build) throw new TypeError('Unknown controller shape: ' + shape);
    result = build();
  }
  const size = Number.isFinite(options.size) && options.size > 0 ? options.size : 1;
  const offset = options.offset || [0, 0, 0];
  if (!Array.isArray(offset) || offset.length !== 3 || !offset.every(Number.isFinite)) throw new TypeError('Controller offset must be a finite XYZ vector');
  return result.map(path => path.map(point => point.map((value, axis) => value * size + offset[axis])));
}
