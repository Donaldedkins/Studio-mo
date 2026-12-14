// Saves imported meshes (geometry, materials, textures) inside an Anora project and reads them back.
import * as THREE from '../lib/three.module.js';

const MAPS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap', 'alphaMap'];
const TYPES = { Float32Array, Uint32Array, Uint16Array, Uint8Array, Int16Array, Int8Array };
const geometryCache = new WeakMap(), imageCache = new WeakMap();

function toBase64(array) {
  const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(text);
}
function fromBase64(text, type) {
  const raw = atob(text), bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return new TYPES[type](bytes.buffer);
}
const packArray = a => ({ type: a.constructor.name, data: toBase64(a) });

/**
 * Call while the mesh is at rest: posing moves the vertices in place, and the saved copy must be the unposed one.
 */
export function rememberGeometry(geometry) {
  if (geometryCache.has(geometry)) return geometryCache.get(geometry);
  const attributes = {};
  for (const name of ['position', 'normal', 'uv', 'uv1', 'color']) {
    const a = geometry.attributes[name];
    if (!a) continue;
    const plain = Float32Array.from({ length: a.count * a.itemSize }, (_, i) => a.getComponent(Math.floor(i / a.itemSize), i % a.itemSize));
    attributes[name] = { size: a.itemSize, data: toBase64(plain) };
  }
  const out = { attributes, groups: geometry.groups.map(g => ({ ...g })) };
  if (geometry.index) out.index = packArray(Uint32Array.from(geometry.index.array));
  geometryCache.set(geometry, out);
  return out;
}

export function geometryFrom(data) {
  const geometry = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(data.attributes)) geometry.setAttribute(name, new THREE.BufferAttribute(fromBase64(a.data, 'Float32Array'), a.size));
  if (data.index) geometry.setIndex(new THREE.BufferAttribute(fromBase64(data.index.data, data.index.type), 1));
  for (const g of data.groups || []) geometry.addGroup(g.start, g.count, g.materialIndex);
  if (!geometry.attributes.normal) geometry.computeVertexNormals();
  geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  geometryCache.set(geometry, data);
  return geometry;
}

/** Browser image encoder; tests pass their own. */
export function canvasEncoder(image, keepAlpha, limit = 2048) {
  const width = image.width || image.videoWidth, height = image.height || image.videoHeight;
  if (!width || !height) return null;
  const scale = Math.min(1, limit / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale)); canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  if (image.data) {   // raw pixel textures
    const source = document.createElement('canvas');
    source.width = width; source.height = height;
    source.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(image.data), width, height), 0, 0);
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
  } else context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return keepAlpha ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.92);
}

/** `library` collects each picture once: {textures: {}, ids: Map}. */
export const textureLibrary = () => ({ textures: {}, ids: new Map() });

function packTexture(texture, keepAlpha, library, encode) {
  const image = texture.image;
  if (!image) return null;
  const cacheKey = keepAlpha ? 'alpha' : 'solid';
  let cached = imageCache.get(image);
  if (!cached) imageCache.set(image, cached = {});
  const url = cached[cacheKey] ??= image.anoraUrl || encode(image, keepAlpha);
  if (!url) return null;
  let id = library.ids.get(url);
  if (!id) { id = 't' + (library.ids.size + 1); library.ids.set(url, id); library.textures[id] = url; }
  return { id, flipY: texture.flipY, colorSpace: texture.colorSpace, wrapS: texture.wrapS, wrapT: texture.wrapT,
    repeat: texture.repeat.toArray(), offset: texture.offset.toArray(), rotation: texture.rotation, channel: texture.channel };
}

function packMaterial(m, library, encode) {
  const out = { name: m.name, color: m.color?.getHex() ?? 0xc8c8c8, roughness: m.roughness ?? 0.5, metalness: m.metalness ?? 0,
    opacity: m.opacity, transparent: m.transparent, alphaTest: m.alphaTest, side: m.side, vertexColors: m.vertexColors,
    emissive: m.emissive?.getHex() ?? 0, emissiveIntensity: m.emissiveIntensity ?? 1, normalScale: m.normalScale?.toArray(), maps: {} };
  const alpha = m.transparent || m.alphaTest > 0;
  for (const slot of MAPS) {
    const packed = m[slot] && packTexture(m[slot], slot === 'normalMap' || (slot === 'map' && alpha), library, encode);
    if (packed) out.maps[slot] = packed;
  }
  return out;
}

function materialFrom(data, textures, images) {
  const m = new THREE.MeshPhysicalMaterial({ roughness: data.roughness, metalness: data.metalness, opacity: data.opacity,
    transparent: data.transparent, alphaTest: data.alphaTest, side: data.side, vertexColors: data.vertexColors,
    emissiveIntensity: data.emissiveIntensity });
  m.name = data.name || '';
  m.color.setHex(data.color); m.emissive.setHex(data.emissive);
  if (data.normalScale) m.normalScale.fromArray(data.normalScale);
  for (const [slot, t] of Object.entries(data.maps || {})) {
    const url = textures[t.id];
    if (!url || typeof Image === 'undefined') continue;
    let entry = images.get(url);
    if (!entry) {
      const image = new Image();
      image.anoraUrl = url;   // saving again reuses the stored picture instead of re-compressing it
      entry = { image, waiting: [] };
      image.onload = () => { for (const texture of entry.waiting) texture.needsUpdate = true; };
      image.src = url;
      images.set(url, entry);
    }
    const texture = new THREE.Texture(entry.image);
    Object.assign(texture, { flipY: t.flipY, colorSpace: t.colorSpace, wrapS: t.wrapS, wrapT: t.wrapT, rotation: t.rotation, channel: t.channel || 0 });
    texture.repeat.fromArray(t.repeat); texture.offset.fromArray(t.offset);
    if (entry.image.complete && entry.image.width) texture.needsUpdate = true; else entry.waiting.push(texture);
    m[slot] = texture;
  }
  return m;
}

/** The object's own meshes (not those of objects parented to it), relative to its root. */
export function packMeshes(root, library, encode = canvasEncoder) {
  const meshes = [];
  const walk = (node, matrix) => {
    if (node.isMesh && !node.userData?.helper) meshes.push({
      name: node.name, matrix: matrix.toArray(), geometry: rememberGeometry(node.geometry),
      materials: [].concat(node.material).map(m => packMaterial(m, library, encode)), many: Array.isArray(node.material),
    });
    for (const child of node.children) {
      if (child.userData?.anoraRoot || child.userData?.socket || child.userData?.helper) continue;
      child.updateMatrix();
      walk(child, matrix.clone().multiply(child.matrix));
    }
  };
  walk(root, new THREE.Matrix4());
  return meshes;
}

export function unpackMeshes(list, textures = {}, images = new Map()) {
  return list.map(item => {
    const materials = item.materials.map(m => materialFrom(m, textures, images));
    const mesh = new THREE.Mesh(geometryFrom(item.geometry), item.many ? materials : materials[0]);
    mesh.name = item.name || '';
    new THREE.Matrix4().fromArray(item.matrix).decompose(mesh.position, mesh.quaternion, mesh.scale);
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  });
}
