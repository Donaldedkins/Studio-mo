// Opens zipped models: unpacks them and hands the importer ordinary files (model, textures, .bin, .mtl).
import { unzipSync } from '../../lib/jsm/libs/fflate.module.js';

export const UNPACKED_LIMIT = 400 * 1024 * 1024;
const MODEL_ORDER = ['glb', 'gltf', 'fbx', 'obj'];
export const extOf = name => String(name).split('.').pop().toLowerCase();

function unpack(bytes, out, depth, budget) {
  const entries = unzipSync(bytes, {
    filter: f => {
      if (f.name.endsWith('/') || /(^|\/)(__MACOSX|\._)/.test(f.name)) return false;
      budget.left -= f.originalSize;
      if (budget.left < 0) throw new Error('This zip is too large to unpack on a phone');
      return true;
    },
  });
  for (const [path, data] of Object.entries(entries)) {
    // Some stores zip the textures inside a second zip.
    if (extOf(path) === 'zip' && depth < 2) unpack(data, out, depth + 1, budget);
    else out.push(new File([data], path.split('/').pop()));
  }
}

/** Zip files are replaced by their contents; other files pass through. */
export async function expandFiles(files, limit = UNPACKED_LIMIT) {
  const out = [], budget = { left: limit };
  for (const file of files) {
    if (extOf(file.name) === 'zip') unpack(new Uint8Array(await file.arrayBuffer()), out, 0, budget);
    else out.push(file);
  }
  return out;
}

/** The model to load: best format first, then the biggest file. */
export function mainModel(files) {
  return files.filter(f => MODEL_ORDER.includes(extOf(f.name)))
    .sort((a, b) => MODEL_ORDER.indexOf(extOf(a.name)) - MODEL_ORDER.indexOf(extOf(b.name)) || b.size - a.size)[0];
}
