// Image-to-mesh: the "Image to Mesh" tab (Generate Mesh and Generate Projection Mesh) and the object it creates.
import * as THREE from '../../lib/three.module.js';
import { generate, DEFAULTS, WORKING_RES, uvOf, projectorDistance } from './generate.js';
import { estimateDepth } from './depth-ai.js';
import { decodeImage, depthFromPicture, canvasFromRGBA, IMAGE_TYPES } from './decode.js';

/** Re-applies the image UVs to a geometry (planar for Generate Mesh, perspective for Generate Projection Mesh). Edits keep the texture. */
export function applyImageUV(geometry, p) {
  const pos = geometry.attributes.position, uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) { const [u, v] = uvOf(pos.getX(i), pos.getY(i), pos.getZ(i), p); uv[i * 2] = u; uv[i * 2 + 1] = v; }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

const tex = (canvas, srgb) => { const t = new THREE.CanvasTexture(canvas); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };

/** Projection meshes show the picture as projected light: no scene lighting or reflections on top. */
function asProjected(m) {
  m.color.set(0x000000); m.emissive.set(0xffffff); m.emissiveMap = m.map;
  m.roughness = 1; m.metalness = 0; m.specularIntensity = 0; m.envMapIntensity = 0;
}

export const QUALITY = {
  Draft: { res: 256, tol: 2.5, maxTris: 8000, detail: 0, aiSize: 392, normal: false },
  Standard: { res: 420, tol: 1.4, maxTris: 30000, detail: 0.5, aiSize: 518, normal: true },
  Professional: { res: 640, tol: 0.8, maxTris: 60000, detail: 1, aiSize: 700, normal: true }
};

export function createImageMesh(ctx) {
  const { M, state, objects, say, pickFiles, newMaterial, shape, add, ui, createCamera, importImageObject } = ctx;
  const s = {
    kind: 'mesh',                      // 'mesh' | 'projection'
    source: null,                      // { name, img, planeId }
    depth: null, depthName: '', normal: null, normalName: '',
    opts: { ...DEFAULTS, minTris: 100, maxTris: 60000, tol: 0.8, res: 640, detail: 1 },
    quality: 'Professional',
    mirror: { mesh: true, projection: false },
    hideSource: true, aiDepth: true, unlit: true, addNormalMap: true, addDepthMap: false, projectorCamera: true,
    busy: false, cancel: false, last: ''
  };
  const progress = (() => {
    let box = null, bar, label;
    return {
      show(onCancel) {
        box = document.createElement('div');
        box.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:60;background:#111c;backdrop-filter:blur(6px);padding:14px 16px;border-radius:12px;min-width:240px;color:#fff;font:13px system-ui;box-shadow:0 6px 24px #0008';
        label = document.createElement('div'); label.textContent = 'Starting…'; label.style.marginBottom = '8px';
        const track = document.createElement('div'); track.style.cssText = 'height:8px;border-radius:4px;background:#fff3;overflow:hidden';
        bar = document.createElement('div'); bar.style.cssText = 'height:100%;width:0;background:#4da3ff;transition:width .1s'; track.append(bar);
        const cancel = document.createElement('button'); cancel.textContent = 'Cancel'; cancel.style.marginTop = '10px'; cancel.onclick = onCancel;
        box.append(label, track, cancel); document.body.append(box);
      },
      set(f, text) { if (!box) return; bar.style.width = Math.round(Math.min(1, Math.max(0, f)) * 100) + '%'; label.textContent = `${text} · ${Math.round(f * 100)}%`; },
      hide() { box?.remove(); box = null; }
    };
  })();

  const selectedPlane = () => { const o = state.selected; return o && o.kind === 'media' && !o.video && o.url ? o : null; };

  async function loadSource(plane) {
    s.source = { name: plane.name, img: await decodeImage(plane.url), planeId: plane.id };
  }
  async function pickSource() {
    pickFiles(false, async ([file]) => {
      const plane = await importImageObject(file);
      await loadSource(plane);
      ui();
    }, IMAGE_TYPES);
  }
  function pickMap(which) {
    pickFiles(false, async ([file]) => {
      const img = await decodeImage(file, 2048);
      if (which === 'depth') { s.depth = depthFromPicture(img); s.depthName = file.name; } else { s.normal = img; s.normalName = file.name; }
      ui();
    }, IMAGE_TYPES);
  }

  async function run() {
    if (s.busy) return;
    const plane = selectedPlane() || objects.find(o => o.id === s.source?.planeId);
    if (!plane) return say('Select an image plane (or pick an image) first');
    s.busy = true; s.cancel = false; ui();
    progress.show(() => { s.cancel = true; });
    try {
      if (!s.source || s.source.planeId !== plane.id) await loadSource(plane);
      const kind = s.kind, o = { ...s.opts, mode: kind, mirror: s.mirror[kind] };
      if (kind === 'projection') o.res = Math.max(WORKING_RES.projection, o.res);
      const src = s.source.img;
      let ai = null;
      if (s.aiDepth && !s.depth && !s.normal) {
        progress.set(0.02, 'AI is reading depth');
        const size = QUALITY[s.quality].aiSize;
        // a phone short of memory can still manage the smaller network input
        try { ai = await estimateDepth(src.canvas, size).catch(e => { if (size <= 518) throw e; return estimateDepth(src.canvas, 518); }); } catch (e) { console.warn(e); say('Depth AI failed, using brightness: ' + e.message); }
        if (s.cancel) throw new Error('Cancelled');
      }
      if (ai) o.invertDepth = false;
      const r = await generate({ rgba: src.rgba, w: src.w, h: src.h, depth: s.depth || ai || undefined, depthSource: ai ? 'from depth AI' : undefined, inverseDepth: !!ai, normal: s.depth ? undefined : s.normal || undefined, options: o },
        { onProgress: (f, t) => progress.set(f, t), shouldStop: () => s.cancel });
      progress.set(0.95, 'Creating object');
      await new Promise(r2 => setTimeout(r2));
      build(plane, src, r, kind);
      s.last = `${r.stats.triangles.toLocaleString()} triangles · depth ${r.stats.depthSource}`;
      say('Mesh created: ' + s.last);
    } catch (e) {
      if (e.message !== 'Cancelled') { console.error(e); say('Mesh failed: ' + e.message); } else say('Cancelled');
    } finally { progress.hide(); s.busy = false; ui(); }
  }

  function build(plane, src, r, kind) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(r.positions, 3));
    g.setIndex(new THREE.BufferAttribute(r.indices, 1));
    const data = M.fromGeometry(g);
    g.dispose();
    const material = newMaterial();
    material.color.set(0xffffff);
    material.map = tex(src.canvas, true);
    material.side = s.mirror[kind] ? THREE.FrontSide : THREE.DoubleSide;
    const maps = r.maps;
    if (s.addNormalMap && kind === 'mesh') { material.normalMap = tex(canvasFromRGBA(maps.normalRGBA, maps.w, maps.h), false); material.normalScale.set(1, 1); }
    if (s.addDepthMap) { material.bumpMap = tex(canvasFromRGBA(maps.depthRGBA, maps.w, maps.h), false); material.bumpScale = 1; }
    const unlit = kind === 'projection' && s.unlit;
    if (unlit) asProjected(material);
    const built = shape(data, material);
    const name = kind === 'projection' ? 'Projection Mesh' : 'Image Mesh';
    const o = add(built.mesh, 'prim', name);
    Object.assign(o, { mesh: data, faceOfTri: built.faceOfTri, imageMesh: { ...r.params, unlit, normalMap: s.addNormalMap && kind === 'mesh', bumpMap: s.addDepthMap } });
    applyImageUV(o.root.geometry, o.imageMesh);
    // exactly where the image was, with the same orientation
    plane.root.updateWorldMatrix(true, false);
    o.root.position.copy(plane.root.position); o.root.quaternion.copy(plane.root.quaternion); o.root.scale.copy(plane.root.scale);
    if (s.hideSource) plane.root.visible = false;
    if (kind === 'projection' && s.projectorCamera) {
      const cam = createCamera('Projector');
      const p = new THREE.Vector3(0, 0, r.params.D).applyQuaternion(plane.root.quaternion).multiply(plane.root.scale).add(plane.root.position);
      cam.root.position.copy(p); cam.root.quaternion.copy(plane.root.quaternion);
      cam.cameraSettings.focal = Math.round(12 / Math.tan(r.params.fov * Math.PI / 360));
      cam.cameraSettings.aspect = r.params.width / r.params.height;
    }
    state.selected = o;
    return o;
  }

  /** Project saving: keeps the settings and the texture so an edited mesh still shows its picture after reopening. */
  function pack(o) {
    if (!o.imageMesh) return undefined;
    const m = o.root.material, out = { params: o.imageMesh };
    try {
      out.color = m.map?.image?.toDataURL ? m.map.image.toDataURL('image/jpeg', 0.9) : undefined;
      if (m.normalMap?.image?.toDataURL) out.normal = m.normalMap.image.toDataURL('image/png');
      if (m.bumpMap?.image?.toDataURL) out.bump = m.bumpMap.image.toDataURL('image/png');
      out.side = m.side;
    } catch (e) { console.warn('Image mesh texture not saved', e); }
    return out;
  }
  function unpack(o, saved) {
    if (!saved?.params) return;
    o.imageMesh = saved.params;
    applyImageUV(o.root.geometry, o.imageMesh);
    const m = o.root.material, loader = new THREE.TextureLoader();
    m.color.set(0xffffff);
    if (saved.params.unlit) asProjected(m);
    if (saved.side !== undefined) m.side = saved.side;
    const load = (url, key, srgb) => url && loader.load(url, t => { if (srgb) t.colorSpace = THREE.SRGBColorSpace; m[key] = t; if (key === 'map' && saved.params.unlit) m.emissiveMap = t; m.needsUpdate = true; });
    load(saved.color, 'map', true); load(saved.normal, 'normalMap', false); load(saved.bump, 'bumpMap', false);
  }

  function page(h) {
    const { title, note, button, toggle, slider } = h;
    title('Image to Mesh');
    button('Generate Mesh', () => { if (s.kind !== 'mesh') s.opts.tol = QUALITY[s.quality].tol; s.kind = 'mesh'; ui(); }, s.kind === 'mesh');
    button('Generate Projection Mesh', () => { if (s.kind !== 'projection') s.opts.tol = 0.6; s.kind = 'projection'; ui(); }, s.kind === 'projection');
    note(s.kind === 'mesh'
      ? 'Builds the lowest-polygon editable mesh that still follows the picture. Flat areas stay as big faces; detailed areas get more.'
      : 'Builds a mesh for projection mapping. Every vertex sits on the projector ray through its pixel, so from the projector position the textured mesh matches the picture exactly.');
    title('Image');
    const plane = selectedPlane();
    note(plane ? 'Selected image plane: ' + plane.name : s.source ? 'Image: ' + s.source.name : 'Select an image plane in the scene, or pick an image.');
    button('Pick image…', pickSource);
    note('PNG, JPG, WebP, BMP, GIF, AVIF, HDR, EXR. Transparent areas are left out of the mesh.');
    title('Optional maps');
    if (s.depth) { button('Remove depth map (' + s.depthName + ')', () => { s.depth = null; ui(); }); toggle('Depth map: black is near', s.opts, 'invertDepth'); }
    else button('Add depth map…', () => pickMap('depth'));
    if (s.normal) { button('Remove normal map (' + s.normalName + ')', () => { s.normal = null; ui(); }); toggle('DirectX normal map (flip green)', s.opts, 'flipNormalY'); }
    else button('Add normal map…', () => pickMap('normal'));
    note(s.depth || s.normal ? (s.depth ? 'Using your depth map for the shape.' : 'Using your normal map for the shape.') : 'No map needed: the on-device AI reads depth from the picture. Your own depth or normal map overrides it.');
    title('Quality');
    for (const [name, q] of Object.entries(QUALITY)) button(name, () => {
      s.quality = name; s.addNormalMap = q.normal;
      Object.assign(s.opts, { res: q.res, detail: q.detail, maxTris: q.maxTris, minTris: Math.min(s.opts.minTris, q.maxTris), tol: s.kind === 'mesh' ? q.tol : 0.6 });
      ui();
    }, s.quality === name);
    title('Shape');
    if (s.kind === 'mesh') slider('Surface detail from the picture', s.opts, 'detail', 0, 2, 0.1);
    toggle('Read depth with on-device AI', s, 'aiDepth');
    if (s.kind === 'mesh') toggle('Cut object out from background', s.opts, 'cutout');
    else toggle('Show picture as projected (no extra lighting)', s, 'unlit');
    const mirror = { get on() { return s.mirror[s.kind]; }, set on(v) { s.mirror[s.kind] = v; } };
    toggle(s.kind === 'mesh' ? 'Mirror (same detail on the back, closed solid)' : 'Mirror (same detail on the back; off = hollow shell)', mirror, 'on');
    slider('Depth amount (× image height)', s.opts, 'thickness', 0.02, 1.5, 0.02);
    if (!s.depth && !s.normal) slider('Relief from brightness (-1 auto)', s.opts, 'relief', -1, 1, 0.1);
    if (s.kind === 'projection') slider('Projector field of view (°)', s.opts, 'fov', 15, 90, 1);
    title('Polygon count');
    slider('Minimum polygons', s.opts, 'minTris', 0, 200000, 50, () => { if (s.opts.maxTris < s.opts.minTris) s.opts.maxTris = s.opts.minTris; });
    slider('Maximum polygons', s.opts, 'maxTris', 20, 200000, 50, () => { if (s.opts.minTris > s.opts.maxTris) s.opts.minTris = s.opts.maxTris; });
    slider('Detail tolerance (px, lower = more)', s.opts, 'tol', 0.05, 8, 0.05);
    note('Detailed images use as many polygons as needed, between your minimum and maximum. Set both equal to force an exact count.');
    title('Texture and maps');
    note('The picture is always the colour texture.');
    toggle('Also add a normal map', s, 'addNormalMap');
    toggle('Also add a depth (bump) map', s, 'addDepthMap');
    toggle('Hide the source image plane', s, 'hideSource');
    if (s.kind === 'projection') toggle('Add a projector camera', s, 'projectorCamera');
    title('Generate');
    button(s.busy ? 'Generating…' : s.kind === 'mesh' ? 'Generate Mesh' : 'Generate Projection Mesh', run, true);
    if (s.last) note('Last result: ' + s.last);
    if (s.kind === 'projection') note(`Projector distance ${projectorDistance(DEFAULTS.height, s.opts.fov).toFixed(2)} units in front of the image, centred on it.`);
  }

  return { page, pack, unpack, state: s, run };
}
