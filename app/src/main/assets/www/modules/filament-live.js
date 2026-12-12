// Live link between the editor scene (three.js, the source of truth) and the native Filament view.
// Pure logic with no DOM or Android calls, so it is covered by tests/filament-live.test.mjs.

/** glTF node name of an editor object inside its Filament asset. */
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
 * A cheap fingerprint of everything that needs ONE object's Filament asset re-sent: its geometry and
 * vertex attributes, its materials (values and texture state) and which child meshes are visible.
 * The object's own transform and visibility are NOT included (they stream live, or switch without a
 * reload), so moving, animating or hiding an object never triggers a re-export.
 * object is a three.js Object3D (or anything with traverse()). extra lets the page add state the
 * object tree does not show, such as the frame of an imported animation.
 */
export function objectSignature(object, extra = '', skip = null) {
  const parts = [];
  // skip(node) lets the page leave out child objects that are their own Filament assets, so editing a child
  // never re-sends its parent.
  const walk = node => {
    if (node !== object && skip && skip(node)) return;
    if (node.isMesh && !node.userData?.helper) {
      const g = node.geometry;
      const p = g?.attributes?.position;
      const n = g?.attributes?.normal;
      const index = g?.index;
      parts.push([
        'g', g?.id, p?.version, p?.count, index?.version, index?.count,
        n?.version, n?.count, g?.attributes?.uv?.version, g?.attributes?.uv?.count,
        node.visible === false ? 0 : 1,
      ].join(':'));
      const materials = Array.isArray(node.material) ? node.material : [node.material];
      for (const m of materials) {
        if (!m) continue;
        parts.push([
          'm', m.id, m.version, m.color?.getHex?.(), m.emissive?.getHex?.(),
          num(m.roughness), num(m.metalness), num(m.opacity), num(m.emissiveIntensity),
          m.transparent ? 1 : 0, m.side, m.wireframe ? 1 : 0, m.flatShading ? 1 : 0, m.vertexColors ? 1 : 0,
          num(m.alphaTest),
          vectorSignature(m.normalScale),
          textureSignature(m.map), textureSignature(m.normalMap),
          textureSignature(m.roughnessMap), textureSignature(m.metalnessMap),
          textureSignature(m.emissiveMap), textureSignature(m.aoMap),
          textureSignature(m.alphaMap), textureSignature(m.bumpMap),
        ].join(':'));
      }
    }
    for (const child of node.children || []) walk(child);
  };
  walk(object);
  return parts.join('|') + '|' + extra;
}

/**
 * Fingerprint of the whole scene: which objects exist, whether they are visible, and each object's
 * signature. roots: [{ id, visible, object }].
 */
export function sceneSignature(roots, extra = '') {
  const parts = [];
  for (const { id, visible, object } of roots) {
    parts.push('#' + id + (visible ? '+' : '-') + objectSignature(object));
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
