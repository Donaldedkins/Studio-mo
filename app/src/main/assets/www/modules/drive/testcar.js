// A ready-made car with separate wheels and doors, a ramp and a wall, for trying the car driver.
// Plain {v, f} meshes, so every part is editable and saved in the project. No DOM, no three.js.

/** A closed solid: a flat outline in (z, y), stretched from x0 to x1. Faces point outwards. */
export function prism(outline, x0, x1) {
  const n = outline.length;
  const area = outline.reduce((s, [z, y], i) => { const [z2, y2] = outline[(i + 1) % n]; return s + z * y2 - z2 * y; }, 0);
  const ring = area > 0 ? outline : outline.slice().reverse();
  const v = [...ring.map(([z, y]) => [x0, y, z]), ...ring.map(([z, y]) => [x1, y, z])];
  const f = [ring.map((_, i) => i), ring.map((_, i) => n + n - 1 - i)];
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; f.push([j, i, n + i, n + j]); }
  return { v, f };
}
const box = (x0, x1, y0, y1, z0, z1) => prism([[z0, y0], [z1, y0], [z1, y1], [z0, y1]], x0, x1);
export function merge(...meshes) {
  const v = [], f = [];
  for (const m of meshes) { const at = v.length; v.push(...m.v); f.push(...m.f.map(face => face.map(i => i + at))); }
  return { v, f };
}

// A tyre with a cross-shaped hub cap on both sides, so you can see it turning.
function wheel(radius, half) {
  const circle = Array.from({ length: 24 }, (_, i) => { const a = i / 24 * Math.PI * 2; return [Math.cos(a) * radius, Math.sin(a) * radius]; });
  const long = radius * 0.75, thin = radius * 0.14;
  return merge(prism(circle, -half, half),
    box(-half - 0.04, half + 0.04, -thin, thin, -long, long),
    box(-half - 0.035, half + 0.035, -long, long, -thin, thin));
}

/** Parts stand at the start of the path, facing +Z. */
export function testCar() {
  const at = [-3, -4], radius = 0.35;
  const part = (role, name, mesh, x, y, z, color) => ({ role, name, mesh, position: [at[0] + x, y, at[1] + z], color });
  const body = merge(box(-0.62, 0.62, 0.32, 0.8, -1.3, 1.3), prism([[-0.85, 0.8], [0.55, 0.8], [0.15, 1.3], [-0.65, 1.3]], -0.58, 0.58));
  const parts = [part('body', 'Test car body', body, 0, 0, 0, 0xd0402f)];
  for (const [name, x, z] of [['front L', 0.78, 0.85], ['front R', -0.78, 0.85], ['rear L', 0.78, -0.85], ['rear R', -0.78, -0.85]])
    parts.push(part('wheel', 'Wheel ' + name, wheel(radius, 0.13), x, radius, z, 0x4a4d55));
  for (const [name, x] of [['L', 0.645], ['R', -0.645]])
    parts.push(part('door', 'Door ' + name, box(-0.02, 0.02, 0.42, 0.79, -0.45, 0.4), x, 0, 0, 0x2f6fd0));
  parts.push({ role: 'floor', name: 'Test ramp', mesh: prism([[-1.5, -0.02], [1.5, -0.02], [0.5, 0.35], [-0.5, 0.35]], -1.2, 1.2), position: [-3, 0, -1.2], color: 0xb59a6a });
  parts.push({ role: 'wall', name: 'Test wall', mesh: box(-1.4, 1.4, 0, 1.2, -0.15, 0.15), position: [3.8, 0, -4.2], color: 0x8a8f99 });
  // The last point lies behind the wall, to show the car stopping in front of it.
  const path = [[at[0], 0, at[1]], [-3, 0, 1.2], [-1, 0, 3.6], [2, 0, 3.6], [3.8, 0, 1], [3.8, 0, -6]];
  return { parts, path, end: 168 };
}
