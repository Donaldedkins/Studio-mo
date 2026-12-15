// Animatable material properties of an object (all its mesh materials together).
export const MATERIAL_CHANNELS = ['opacity', 'roughness', 'metalness', 'glow'];
export const isMaterialChannel = c => MATERIAL_CHANNELS.includes(c);
function materials(root) {
  const out = new Set();
  root.traverse(c => { if (c.isMesh && !c.userData?.helper) for (const m of [].concat(c.material || [])) if (m) out.add(m); });
  return [...out];
}
export function readMaterial(root, c) {
  const m = materials(root)[0];
  if (!m) return c === 'opacity' ? 1 : 0;
  if (c === 'opacity') return m.opacity ?? 1;
  if (c === 'roughness') return m.roughness ?? 0.5;
  if (c === 'metalness') return m.metalness ?? 0;
  return m.emissive && m.emissive.getHex() !== 0 ? (m.emissiveIntensity ?? 0) : 0;
}
export function writeMaterial(root, c, v) {
  for (const m of materials(root)) {
    if (c === 'opacity') { m.opacity = v; m.transparent = v < 0.999 || m.userData?.keepTransparent === true; m.needsUpdate = true; }
    else if (c === 'roughness' && 'roughness' in m) m.roughness = Math.min(1, Math.max(0, v));
    else if (c === 'metalness' && 'metalness' in m) m.metalness = Math.min(1, Math.max(0, v));
    else if (c === 'glow' && m.emissive) { if (v > 0 && m.emissive.getHex() === 0) m.emissive.setHex(0xffffff); m.emissiveIntensity = Math.max(0, v); }
  }
}
