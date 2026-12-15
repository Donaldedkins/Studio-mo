// Scene lights: point, spot and sun as ordinary scene objects (kind 'lamp'), each with a small viewport-only symbol.
import * as THREE from '../lib/three.module.js';

export const LAMP_TYPES = [['point', 'Point', 'Shines in every direction, like a bulb'], ['spot', 'Spotlight', 'A cone of light that points where the symbol faces'], ['sun', 'Sun', 'Parallel light from far away, casts the sharpest shadows']];
export const LAMP_DEFAULTS = { point: { intensity: 40, distance: 0 }, spot: { intensity: 80, distance: 0, angle: 35 }, sun: { intensity: 2.5, distance: 0 } };
export const COLORS = [['Warm', 0xffd9a8], ['White', 0xffffff], ['Cool', 0xbcd8ff], ['Red', 0xff5a4f], ['Green', 0x6adf7a], ['Blue', 0x5a8bff]];

function symbol(type, color) {
  const g = new THREE.Group(), mat = new THREE.LineBasicMaterial({ color, depthTest: false }), pts = [];
  const ring = (r, z = 0) => { for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2, b = (i + 1) / 24 * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, z), new THREE.Vector3(Math.cos(b) * r, Math.sin(b) * r, z)); } };
  if (type === 'point') { ring(0.22); const q = new THREE.Group(); for (const [x, y, z] of [[0.4, 0, 0], [0, 0.4, 0], [0, 0, 0.4], [-0.4, 0, 0], [0, -0.4, 0], [0, 0, -0.4]]) pts.push(new THREE.Vector3(x * 0.6, y * 0.6, z * 0.6), new THREE.Vector3(x, y, z)); }
  else if (type === 'spot') { ring(0.2); ring(0.7, -1.4); for (const [x, y] of [[0.2, 0], [-0.2, 0], [0, 0.2], [0, -0.2]]) pts.push(new THREE.Vector3(x, y, 0), new THREE.Vector3(x * 3.5, y * 3.5, -1.4)); }
  else { ring(0.28); for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * 0.38, Math.sin(a) * 0.38, 0), new THREE.Vector3(Math.cos(a) * 0.6, Math.sin(a) * 0.6, 0)); } pts.push(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -1.6)); }
  const lines = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), mat);
  lines.userData.helper = true; lines.renderOrder = 998; g.add(lines);
  const pick = new THREE.Mesh(new THREE.SphereGeometry(0.3, 8, 6), new THREE.MeshBasicMaterial({ visible: false }));   // easy to tap
  pick.userData.helper = true; g.add(pick);
  g.userData.helper = true; return g;
}

/** Returns { root, lamp } where lamp = { type, color, intensity, distance, angle } is the data to save. */
export function createLamp(type, overrides = {}) {
  const lamp = { type, color: 0xffffff, ...LAMP_DEFAULTS[type], ...overrides };
  const root = new THREE.Group(); root.name = LAMP_TYPES.find(t => t[0] === type)[1];
  rebuildLamp(root, lamp); return { root, lamp };
}
export function rebuildLamp(root, lamp) {
  for (const c of [...root.children]) { c.traverse(n => { n.geometry?.dispose?.(); }); root.remove(c); }
  const color = new THREE.Color(lamp.color);
  let light;
  if (lamp.type === 'point') light = new THREE.PointLight(color, lamp.intensity, lamp.distance || 0, 2);
  else if (lamp.type === 'spot') {
    light = new THREE.SpotLight(color, lamp.intensity, lamp.distance || 0, THREE.MathUtils.degToRad(lamp.angle || 35), 0.3, 2);
    light.target.position.set(0, 0, -5); root.add(light.target);
  } else { light = new THREE.DirectionalLight(color, lamp.intensity); light.target.position.set(0, 0, -5); root.add(light.target); }
  light.castShadow = lamp.type !== 'point';
  if (light.shadow) { light.shadow.mapSize.set(1024, 1024); light.shadow.bias = -0.0005; if (lamp.type === 'sun') Object.assign(light.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12, near: 0.1, far: 60 }); }
  light.userData.lamp = true; root.add(light, symbol(lamp.type, color));
  return light;
}
export function packLamp(o) { return { type: o.lamp.type, color: o.lamp.color, intensity: o.lamp.intensity, distance: o.lamp.distance, angle: o.lamp.angle }; }
