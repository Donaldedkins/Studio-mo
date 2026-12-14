// Puts loose texture pictures onto materials that the model file did not link (common with zipped FBX and OBJ).
import * as THREE from '../../lib/three.module.js';

const KINDS = [
  ['normalMap', /(normal|nrm|_n$)/], ['roughnessMap', /(rough|_r$)/], ['metalnessMap', /(metal|_m$)/],
  ['aoMap', /(ambientocclusion|occlusion|_ao$)/], ['emissiveMap', /(emissive|emission)/],
  ['map', /(basecolou?r|base_colou?r|albedo|diffuse|colou?r|_col$|_d$|_bc$)/],
];
const PICTURES = /\.(png|jpe?g|webp|bmp)$/i;
const flat = text => String(text).toLowerCase().replace(/\.[a-z0-9]+$/, '');

export function kindOf(name) {
  const base = flat(name);
  return KINDS.find(([, pattern]) => pattern.test(base))?.[0] || null;
}

/** {slot: file name} for one material. A picture named after the material wins over a general one. */
export function chooseTextures(materialName, names, onlyMaterial) {
  const pictures = names.filter(n => PICTURES.test(n));
  const key = flat(materialName || '').replace(/[^a-z0-9]/g, '');
  const mine = key.length > 1 ? pictures.filter(n => flat(n).replace(/[^a-z0-9]/g, '').includes(key)) : [];
  const pool = mine.length ? mine : onlyMaterial ? pictures : [];
  const out = {};
  for (const n of pool) { const kind = kindOf(n); if (kind && !out[kind]) out[kind] = n; }
  // A single unlabelled picture is the colour texture.
  if (!out.map && pool.length === 1 && !kindOf(pool[0])) out.map = pool[0];
  return out;
}

/** Waits for each picture, so the textures are complete before the model is converted and saved. */
export async function autoTextures(model, files, urls, flipY = true, load = url => new THREE.TextureLoader().loadAsync(url)) {
  const materials = new Set();
  model.traverse(n => { if (n.isMesh && n.geometry.attributes.uv) [].concat(n.material).forEach(m => materials.add(m)); });
  const names = files.map(f => f.name), cache = new Map();
  let applied = 0;
  for (const material of materials) {
    for (const [slot, name] of Object.entries(chooseTextures(material.name, names, materials.size === 1))) {
      if (material[slot] || !(slot in material)) continue;
      try {
        let texture = cache.get(name);
        if (!texture) {
          texture = await load(urls.get(name.toLowerCase()));
          texture.flipY = flipY;
          texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
          if (slot === 'map' || slot === 'emissiveMap') texture.colorSpace = THREE.SRGBColorSpace;
          cache.set(name, texture);
        }
        material[slot] = texture;
        if (slot === 'map') material.color?.set(0xffffff);
        if (slot === 'metalnessMap') material.metalness = 1;
        if (slot === 'roughnessMap') material.roughness = 1;
        if (slot === 'emissiveMap') material.emissive?.set(0xffffff);
        material.needsUpdate = true;
        applied++;
      } catch { /* a broken picture must not stop the import */ }
    }
  }
  return applied;
}
