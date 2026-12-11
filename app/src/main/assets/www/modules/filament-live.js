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

const vectorSignature = v => v
  ? [num(v.x), num(v.y), num(v.z), num(v.w)].filter(x => x !== undefined).join(',')
  : '';

/** Texture state that can change Filament output without changing the material object itself. */
const textureSignature = t => {
  if (!t) return '';
  return [
    t.id, t.version, t.source?.version, t.image?.version, t.image?.data?.version,
    t.mapping, t.channel, t.wrapS, t.wrapT,
    vectorSignature(t.repeat), vectorSignature(t.offset), vectorSignature(t.center),
    num(t.rotation), t.matrixAutoUpdate ? 1 : 0, t.colorSpace, t.flipY ? 1 : 0,
  ].join(',');
};

/**
 * A cheap fingerprint of everything Filament needs a fresh snapshot for: scene membership,
 * geometry/vertex attributes, material values, texture pixels and texture sampling state.
 * Transforms are NOT included (they stream live), so moving or animating an object never
 * triggers a re-export.
 * roots: [{ id, visible, object }] where object is a three.js Object3D (or anything with traverse()).
 */
export function sceneSignature(roots, extra = '') {
  const parts = [];
  for (const { id, visible, object } of roots) {
    parts.push('#' + id + (visible ? '+' : '-'));
    object.traverse(node => {
      if (!node.isMesh) return;
      const g = node.geometry;
      const p = g?.attributes?.position;
      const n = g?.attributes?.normal;
      const index = g?.index;
      parts.push([
        'g', g?.id, p?.version, p?.count, index?.version, index?.count,
        n?.version, n?.count, g?.attributes?.uv?.version, g?.attributes?.uv?.count,
      ].join(':'));
      const materials = Array.isArray(node.material) ? node.material : [node.material];
      for (const m of materials) {
        if (!m) continue;
        parts.push([
          'm', m.id, m.version, m.color?.getHex?.(), m.emissive?.getHex?.(),
          num(m.roughness), num(m.metalness), num(m.opacity), num(m.emissiveIntensity),
          m.transparent ? 1 : 0, m.side, m.wireframe ? 1 : 0,
          vectorSignature(m.normalScale), vectorSignature(m.normalMap?.repeat),
          textureSignature(m.map), textureSignature(m.normalMap),
          textureSignature(m.roughnessMap), textureSignature(m.metalnessMap),
          textureSignature(m.emissiveMap), textureSignature(m.aoMap),
          textureSignature(m.alphaMap), textureSignature(m.bumpMap),
          textureSignature(m.displacementMap), textureSignature(m.envMap),
        ].join(':'));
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
