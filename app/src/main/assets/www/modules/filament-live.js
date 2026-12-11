// Live link between the editor scene (three.js, the source of truth) and the native Filament view.
// Pure logic with no DOM or Android calls, so it is covered by tests/filament-live.test.mjs.

/** glTF node name of an editor object inside the Filament snapshot. */
export const liveName = id => 'anora_' + id;

const EPS = 1e-6;

/**
 * Compares each entry's matrix with the last one sent and returns only the changed ones.
 * entries: [{ name, elements: number[16] }]. cache: Map(name -> number[16]), updated in place.
 */
export function changedTransforms(entries, cache) {
  const out = [];
  for (const { name, elements } of entries) {
    const old = cache.get(name);
    let same = !!old;
    if (old) for (let i = 0; i < 16; i++) if (Math.abs(old[i] - elements[i]) > EPS) { same = false; break; }
    if (same) continue;
    cache.set(name, Array.from(elements));
    out.push([name, Array.from(elements)]);
  }
  return out;
}

const num = v => (typeof v === 'number' ? Math.round(v * 1e5) / 1e5 : v);

/**
 * A cheap fingerprint of everything Filament needs a fresh snapshot for: which objects are in the
 * scene, their geometry versions and the main material properties. Transforms are NOT included
 * (they stream live), so moving or animating an object never triggers a re-export.
 * roots: [{ id, visible, object }] where object is a three.js Object3D (or anything with traverse()).
 */
export function sceneSignature(roots, extra = '') {
  const parts = [];
  for (const { id, visible, object } of roots) {
    parts.push('#' + id + (visible ? '+' : '-'));
    object.traverse(node => {
      if (!node.isMesh) return;
      const g = node.geometry, p = g?.attributes?.position;
      parts.push(`g${g?.id ?? ''}:${p?.version ?? ''}:${p?.count ?? ''}:${g?.index?.version ?? ''}`);
      const materials = Array.isArray(node.material) ? node.material : [node.material];
      for (const m of materials) {
        if (!m) continue;
        parts.push(['m', m.id, m.version, m.color?.getHex?.(), m.emissive?.getHex?.(), num(m.roughness), num(m.metalness),
          num(m.opacity), num(m.emissiveIntensity), m.transparent ? 1 : 0, m.side, m.map?.id, m.normalMap?.id,
          m.roughnessMap?.id, m.metalnessMap?.id, m.emissiveMap?.id, m.aoMap?.id].join(':'));
      }
    });
  }
  return parts.join('|') + '|' + extra;
}

/** Debounce helper with an injectable clock: call poke(now) on every change, ready(now) when it has been quiet. */
export function createQuietTimer(delayMs) {
  let at = null;
  return {
    poke(now) { at = now; },
    ready(now) { if (at !== null && now - at >= delayMs) { at = null; return true; } return false; },
    pending() { return at !== null; },
  };
}
