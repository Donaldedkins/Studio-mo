import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { zipSync } from 'three/addons/libs/fflate.module.js';
import * as M from './mesh.js';
import { createEditor } from './editor.js';
import { createProjectStore } from './modules/storage.js';
import { bytesToBase64, flipRows, rgbaToBottomUpBase64 } from './modules/frames.js';
import { createMonitor } from './modules/monitor-ui.js';
import { resolveRange, outputTime } from './modules/render-range.js';
import { liveName, objectSignature } from './modules/filament-live.js';
import { createFilamentLink, textureCapFor } from './modules/filament-link.js';
import './modules/ui-theme.js';
import { initLayout } from './modules/ui-layout.js';
initLayout(document, { closeGraph: () => { graph.on = false; ui(); } });
import { textureLibrary } from './modules/model-data.js';
import { createRigMode } from './modules/rig/mode.js';
import { expandFiles, mainModel } from './modules/import/zip.js';
import { autoTextures } from './modules/import/textures.js';
import { browse } from './modules/files/browser.js';
import { longPress } from './modules/objects/longpress.js';
import { pickTarget } from './modules/objects/pick.js';
import { createOriginDot } from './modules/objects/origin-dot.js';
import { createObjectActions } from './modules/objects/actions.js';
import { createSceneObjects } from './modules/scene-objects.js';
import { eachOwn, parentOf, shown } from './modules/hierarchy.js';
import { renderTree, hierarchyPage } from './modules/hierarchy-ui.js';
import { createMultiSelect } from './modules/multiselect.js';
import { createGizmoStyle } from './modules/gizmo-style.js';
import { createFreeDrag } from './modules/free-drag.js';
import { createGraphEditor } from './modules/anim/graph-editor.js';
import { attachKeyDrag, moveKeysAt, dimmed } from './modules/anim/keydrag.js';
import { createTimelinesSheet, listTimelines } from './modules/anim/timelines.js';
import { SAMPLE_CHOICES, blurOffsets, createAccumulator } from './modules/render-samples.js';
import { sceneSignature } from './modules/render-static.js';
import { createRenderTimer } from './modules/render-timing.js';
const renderTimer = createRenderTimer();
import { createRenderCover } from './modules/render-cover.js';
import { fastConfig, createFastVideo } from './modules/video-fast.js';
import { createDofPost, wantsDof, bokehAperture } from './modules/dof-post.js';
import { LAMP_TYPES, COLORS, createLamp, rebuildLamp, packLamp } from './modules/lamps.js';
import { createPathEditor } from './modules/path-edit.js';
import { createMotionPathAdapter } from './modules/anim/motion-path-edit.js';
import { isMaterialChannel, readMaterial, writeMaterial } from './modules/anim/material.js';
import { createDriveMode } from './modules/drive/mode.js';
import { createImageMesh, applyImageUV } from './modules/image-mesh/ui.js';
import { createKeyPanel } from './modules/keying/ui.js';
import { createTextureTools, applyCornerUV } from './modules/texture/ui.js';
import { createCameraJump } from './modules/camera-jump.js';
import { maxFaces, setMaxFaces, polyStatus, MIN_CAP, MAX_CAP } from './modules/modeling/limits.js';
import { createFilamentPreview, drawOverFilament } from './modules/filament-preview.js';
import { lookControls, applyPreset, normalizeLook, lookArgs, hdriArgs, presetForDevice, LIGHT_DEFAULTS } from './modules/filament-look.js';
import { tracks, setKey, evaluate, EASE, exportFrameCount, closestEuler, snapshotTracks, restoreTracks } from './anim.js';

const $ = id => document.getElementById(id);
const deg = THREE.MathUtils.degToRad;

// ---------- renderer and scene ----------
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
$('view').append(renderer.domElement);

const scene = new THREE.Scene();
const greyBg = new THREE.Color(0x2a2d33);
scene.background = greyBg;
const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.05, 200);
camera.position.set(3, 2.4, 5);
const orbit = new OrbitControls(camera, renderer.domElement);
orbit.target.set(0, 0.8, 0);
// Camera objects are viewport-only wireframe gizmos; each owns an independent render camera.
let activeViewportCameraId = null, renderCameraId = null, cameraBookmark = null;
const cameraDefaults = { focal:35, iso:100, shutter:60, aperture:2.8, dof:false, focus:5, aspect:16/9 };
function cameraObjects(){return objects.filter(o=>o.kind==='camera');}
function selectedCamera(){return state.selected?.kind==='camera'?state.selected:cameraObjects()[0]||null;}
function styleCameraGizmos(){
 for(const o of cameraObjects())o.root.traverse(c=>{if(c.material?.color)c.material.color.setHex(o===state.selected?0xffa329:0x252a30);});
}
function renderCameraObject(){return cameraObjects().find(o=>o.id===renderCameraId)||cameraObjects()[0]||null;}
function makeCameraGizmo(aspect=16/9){
 const root=new THREE.Group();root.name='Camera';
 // Blender-style frustum: four clean rays terminate at the four corners of
 // the front image plane. The frame itself has only its four perimeter edges.
 const frameH=1.18,frameW=frameH*Math.max(.5,Math.min(2.5,Number(aspect)||16/9)),z=-2.4;
 const p=[
  new THREE.Vector3(-frameW/2,-frameH/2,z),
  new THREE.Vector3(frameW/2,-frameH/2,z),
  new THREE.Vector3(frameW/2,frameH/2,z),
  new THREE.Vector3(-frameW/2,frameH/2,z)
 ],origin=new THREE.Vector3(),lines=[];
 for(const q of p)lines.push(origin.clone(),q.clone());
 for(let i=0;i<4;i++)lines.push(p[i].clone(),p[(i+1)%4].clone());
 const wire=new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(lines),new THREE.LineBasicMaterial({color:0xffa329}));
 wire.userData.helper=true;
 // The orange orientation marker is vertical and coplanar with the image frame.
 const markerTip=new THREE.Vector3(0,frameH/2+Math.max(.38,frameH*.62),z);
 const geo=new THREE.BufferGeometry().setFromPoints([p[3],p[2],markerTip]);
 geo.setIndex([0,1,2]);geo.computeVertexNormals();
 const marker=new THREE.Mesh(geo,new THREE.MeshBasicMaterial({color:0xffa329,side:THREE.DoubleSide,depthWrite:false}));
 marker.userData.helper=true;root.add(wire,marker);root.traverse(x=>x.userData.helper=true);return root;
}
function rebuildCameraGizmo(o){
 const root=o.root;
 for(const child of [...root.children]){
  root.remove(child);
  child.traverse(part=>{part.geometry?.dispose();if(Array.isArray(part.material))part.material.forEach(m=>m.dispose());else part.material?.dispose();});
 }
 const fresh=makeCameraGizmo(o.cameraSettings?.aspect||16/9);
 for(const child of [...fresh.children])root.add(child);
 root.updateMatrixWorld(true);
}
function syncCameraObject(){
 const o=cameraObjects().find(x=>x.id===activeViewportCameraId);if(!o)return;
 if(gizmo.dragging&&gizmo.object===o.root){
  camera.position.copy(o.root.getWorldPosition(new THREE.Vector3()));
  camera.quaternion.copy(o.root.getWorldQuaternion(new THREE.Quaternion()));
  orbit.target.copy(camera.position).add(new THREE.Vector3(0,0,-1).applyQuaternion(camera.quaternion).multiplyScalar(5));
 }else{
  o.root.position.copy(camera.position);o.root.quaternion.copy(camera.quaternion);
  if(o.root.parent&&o.root.parent!==scene){
   o.root.parent.updateWorldMatrix(true,false);o.root.parent.worldToLocal(o.root.position);
   o.root.quaternion.premultiply(o.root.parent.getWorldQuaternion(new THREE.Quaternion()).invert());
  }
  o.root.updateMatrixWorld(true);
 }
}
function markDof(){ if(activeViewportCameraId!==null){viewDof.dirty=true;dofPreviewClear();} dofButton(); }
function dofButton(){
  let b=document.getElementById('dofUpdate');
  const o=cameraObjects().find(x=>x.id===activeViewportCameraId),show=!!o&&(viewDof.dirty||(renderEngineState.selected==='filament'&&!!o.cameraSettings?.dof));
  if(!b){b=document.createElement('button');b.id='dofUpdate';b.style.cssText='position:fixed;right:58px;bottom:150px;z-index:14;padding:8px 12px;font-size:12px;background:#b4f06a;color:#16210a;border-radius:16px;font-weight:700';b.onclick=dofUpdate;document.body.append(b);}
  b.hidden=!show;b.textContent=renderEngineState.selected==='filament'?'Update render (blur preview)':'Update render';
}
function dofUpdate(){
  const o=cameraObjects().find(x=>x.id===activeViewportCameraId);if(!o)return;
  viewDof.applied=dofSnapshot(o.cameraSettings||cameraDefaults);viewDof.dirty=false;
  if(renderEngineState.selected==='filament')dofPreviewFilament(o); else say(viewDof.applied.dof?'Depth of field updated':'Depth of field is off');
  dofButton();
}
let dofPreviewEl=null;
function dofPreviewClear(){dofPreviewEl?.remove();dofPreviewEl=null;}
async function dofPreviewFilament(o){
  const s=o.cameraSettings||cameraDefaults;
  if(!s.dof){dofPreviewClear();return say('Depth of field is off for this camera');}
  if(busy)return;busy=true;const gh=gizmoHelper.visible;gizmoHelper.visible=false;
  try{
    const aspect=s.aspect||16/9,w=640,h=Math.max(2,Math.round(w/aspect));
    const canvas=await captureFilamentCanvas(w,h);
    dofPreviewClear();dofPreviewEl=canvas;
    canvas.style.cssText='position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);max-width:70vw;max-height:60vh;z-index:12;border:2px solid #b4f06a;border-radius:6px;background:#000';
    canvas.title='Blur preview. Tap to close';canvas.onclick=dofPreviewClear;document.body.append(canvas);
    say('Blur preview ready. Tap it to close.');
  }catch(e){say('Blur preview failed: '+e.message);}
  finally{gizmoHelper.visible=gh;busy=false;syncFilamentCamera();}
}
let cameraJump=null,textureTools=null; // created once the whole page exists
function cameraView(o){
 cameraJump?.hide();
 if(!o||o.kind!=='camera')return say('Select a camera first');
 if(activeViewportCameraId!==null)syncCameraObject();
 else cameraBookmark={position:camera.position.clone(),quaternion:camera.quaternion.clone(),target:orbit.target.clone(),fov:camera.fov,aspect:camera.aspect};
 const pos=o.root.getWorldPosition(new THREE.Vector3()),quat=o.root.getWorldQuaternion(new THREE.Quaternion());
 camera.position.copy(pos);camera.quaternion.copy(quat);
 const settings=o.cameraSettings||cameraDefaults;camera.fov=2*Math.atan(36/(2*(settings.focal||35)))*180/Math.PI;camera.updateProjectionMatrix();
 orbit.target.copy(pos).add(new THREE.Vector3(0,0,-1).applyQuaternion(quat).multiplyScalar(5));
 activeViewportCameraId=o.id;viewDof.applied=dofSnapshot(settings);viewDof.dirty=false;dofPreviewClear();orbit.update();ui();say('Viewing '+o.name);
}
function exitCameraView(){
 if(activeViewportCameraId===null)return say('Already in free viewport view');
 syncCameraObject();activeViewportCameraId=null;viewDof.applied=null;viewDof.dirty=false;dofPreviewClear();
 if(cameraBookmark){camera.position.copy(cameraBookmark.position);camera.quaternion.copy(cameraBookmark.quaternion);orbit.target.copy(cameraBookmark.target);camera.fov=cameraBookmark.fov??40;camera.aspect=cameraBookmark.aspect??camera.aspect;camera.updateProjectionMatrix();cameraBookmark=null;}
 orbit.update();ui();say('Returned to free viewport');
}
function createCamera(name='Camera'){
 const root=makeCameraGizmo(cameraDefaults.aspect);root.position.copy(camera.position);root.quaternion.copy(camera.quaternion);
 const o=add(root,'camera',name);o.cameraSettings={...cameraDefaults};o.renderCamera=new THREE.PerspectiveCamera(40,1,.05,200);
 if(renderCameraId===null)renderCameraId=o.id;select(o);ui();return o;
}
function createLamp_(type,saved){
  const made=createLamp(type,saved||{});made.root.position.copy(saved?.position?new THREE.Vector3(...saved.position):camera.position.clone().add(new THREE.Vector3(0,2.5,0)).setY(type==='sun'?6:3));
  if(!saved?.position){made.root.position.x=orbit.target.x;made.root.position.z=orbit.target.z;if(type!=='point')made.root.lookAt(orbit.target.x,0,orbit.target.z);}
  if(saved?.quaternion)made.root.quaternion.fromArray(saved.quaternion);
  const o=add(made.root,'lamp',made.root.name);o.lamp=made.lamp;select(o);ui();
  if(renderEngineState.selected==='filament')say('Added '+o.name+'. Lights are shared with Filament too.');
  return o;
}
function lampPanel(o){
  title('Light');const l=o.lamp,redo=()=>{rebuildLamp(o.root,l);o.root.traverse(c=>ownerOf.set(c,o));};
  slider('Intensity',l,'intensity',0,l.type==='sun'?20:400,l.type==='sun'?.1:1,redo);
  if(l.type!=='sun')slider('Reach (0 = unlimited)',l,'distance',0,100,1,redo);
  if(l.type==='spot')slider('Cone angle',l,'angle',5,80,1,redo);
  note('Colour');panel.append(choose(COLORS.map(c=>[String(c[1]),c[0]]),String(l.color),v=>{l.color=Number(v);redo();ui();}));
}
function showLightModal(){
  document.getElementById('lightModal')?.remove();
  const wrap=document.createElement('div');wrap.id='lightModal';wrap.style.cssText='position:fixed;inset:0;z-index:30;background:#0008;display:flex;align-items:center;justify-content:center';
  const card=document.createElement('div');card.style.cssText='background:#202833;border:1px solid #b4f06a;border-radius:14px;padding:14px;width:min(320px,86vw);display:flex;flex-direction:column;gap:8px';
  const h=document.createElement('div');h.textContent='Add light';h.style.cssText='color:#b4f06a;font-weight:700';card.append(h);
  for(const [type,label,hint] of LAMP_TYPES){const b=document.createElement('button');b.style.cssText='text-align:left;padding:10px';b.innerHTML='<b>'+label+'</b><br><small style="color:#8290a2">'+hint+'</small>';b.onclick=()=>{wrap.remove();createLamp_(type);};card.append(b);}
  const x=document.createElement('button');x.textContent='Cancel';x.onclick=()=>wrap.remove();card.append(x);wrap.onclick=e=>{if(e.target===wrap)wrap.remove();};wrap.append(card);document.body.append(wrap);
}
function setRenderCamera(id){const o=cameraObjects().find(x=>x.id===Number(id));if(!o)return say('Choose a camera');renderCameraId=o.id;say('Render camera: '+o.name);ui();}
function prepareRenderCamera(width,height){
 const o=renderCameraObject();if(!o)throw new Error('Add a camera before rendering');
 const c=o.renderCamera||(o.renderCamera=new THREE.PerspectiveCamera()),s=o.cameraSettings||cameraDefaults;
 c.position.copy(o.root.getWorldPosition(new THREE.Vector3()));c.quaternion.copy(o.root.getWorldQuaternion(new THREE.Quaternion()));
 c.filmGauge=36;c.setFocalLength(s.focal||35);c.aspect=width/height;c.updateProjectionMatrix();
 renderer.toneMappingExposure=(s.iso/100)*(60/s.shutter)*(2.8/(s.aperture||2.8))**2;
 return {object:o,camera:c,settings:s};
}
function renderFinalFrame(width,height){
 applySettings();
 const {camera:renderCam}=prepareRenderCamera(width,height),hidden=[];
 for(const o of cameraObjects()){hidden.push([o.root,o.root.visible]);o.root.visible=false;}
 try{
  const {settings}=prepareRenderCamera(width,height);
  if(wantsDof(settings))dofPost.renderScene({camera:renderCam,width,height,settings:{...settings,focal:settings.focal||35}});
  else renderer.render(scene,renderCam);
 }finally{hidden.forEach(([root,visible])=>root.visible=visible);}
}

const sun = new THREE.DirectionalLight(0xffffff, 2);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
let exportShadow = 0; // shadow map size forced during a high quality export
Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 0.5, far: 30 });
sun.shadow.bias = -0.0003;
sun.shadow.normalBias = 0.02;
sun.shadow.radius = 3;
scene.add(sun);

const groundMat = new THREE.MeshStandardMaterial({ color: 0x8a8a8a, roughness: 0.9 });
const ground = new THREE.Mesh(new THREE.PlaneGeometry(14, 14).rotateX(-Math.PI / 2), groundMat);
ground.receiveShadow = true;
scene.add(ground);

const gizmo = new TransformControls(camera, renderer.domElement);
const gizmoHelper = gizmo.getHelper();
scene.add(gizmoHelper);
gizmo.addEventListener('dragging-changed', e => orbit.enabled = !e.value);
const light = { az: -50, el: 45, power: 2, warmth: 0.3, soft: 3 };
const cam = { focal: 35, iso: 100, shutter: 60, f: 2.8, dof: false, focus: 5 };
const env = { name: 'studio', intensity: 1, rotation: 0, show: false };
const prefs = Object.assign({quality:'balanced', shadows:true, resolution:'0.8', diagnostics:true, remember:true}, (()=>{try{return JSON.parse(localStorage.getItem('anora.v04.preferences')||'{}')}catch{return {}}})());
const time = { t: 0, fps: 24, frames: 120, playing: false };
const renderConfig = { fps: 30, size: '1280x720', motionBlur: false, highQuality: false, samples: 4, shadowCatcher: false, range: { from: null, to: null } };
// Always start on the known-good renderer. Native Filament requires an explicit in-session selection.
const renderEngineState = { selected: 'original' };

const state = { tab: 'Solid', selected: null, preview: true, home: true, projectName: 'Untitled Project' };
const objects = [];
const ownerOf = new WeakMap();
let nextId = 1;

// ---------- helpers ----------
let msgTimer;
function say(text) {
  const e = $('msg');
  e.textContent = text;
  e.style.display = 'block';
  clearTimeout(msgTimer);
  msgTimer = setTimeout(() => e.style.display = 'none', 4000);
}
function ask(text, choices) {
  return new Promise(done => {
    const box = $('dialog').firstElementChild;
    box.textContent = text;
    box.append(document.createElement('br'));
    for (const c of choices) {
      const b = document.createElement('button');
      b.textContent = c;
      b.onclick = () => { $('dialog').style.display = 'none'; done(c); };
      box.append(b);
    }
    $('dialog').style.display = 'flex';
  });
}
const run = async (handler, files) => {
  try { await handler(files); }
  catch (e) { console.error(e); say('Could not load: ' + e.message); }
};
// Anora's own browser on Android; the system picker elsewhere, or on request.
async function pickFiles(multiple, handler, accept) {
  if (globalThis.AndroidFiles && accept) {
    const files = await browse(AndroidFiles, { accept });
    if (!files) return;
    if (files !== 'system') return run(handler, files);
  }
  const input = $('file');
  input.multiple = multiple;
  input.value = '';
  input.onchange = () => { if (input.files.length) run(handler, [...input.files]); };
  input.click();
}
const MODEL_TYPES = ['zip', 'glb', 'gltf', 'fbx', 'obj'];
const ext = f => f.name.split('.').pop().toLowerCase();

async function saveBlob(blob, name) {
  if (!window.AndroidSaver) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    return;
  }
  AndroidSaver.begin();
  for (let i = 0; i < blob.size; i += 384 * 1024) {
    const url = await new Promise(r => {
      const reader = new FileReader();
      reader.onload = () => r(reader.result);
      reader.readAsDataURL(blob.slice(i, i + 384 * 1024));
    });
    AndroidSaver.chunk(url.slice(url.indexOf(',') + 1));
  }
  AndroidSaver.finish(name, blob.type || 'application/octet-stream');
}

// ---------- undo / redo ----------
const history = {
  done: [], undone: [],
  push(undo, redo) { this.done.push({ undo, redo }); if (this.done.length > 60) this.done.shift(); this.undone.length = 0; },
};
function undo() {
  if (editor.op) return editor.cancel();
  const step = history.done.pop();
  if (!step) return say('Nothing to undo');
  step.undo();
  history.undone.push(step);
  ui();
}
function redo() {
  if (editor.op) return say('Finish the current tool first');
  const step = history.undone.pop();
  if (!step) return say('Nothing to redo');
  step.redo();
  history.done.push(step);
  ui();
}

// ---------- objects ----------
function attach(o) {
  objects.push(o);
  scene.add(o.root);
  select(o);
}
function detach(o) {
  if (state.selected === o) select(null);
  if(o.kind==='camera'){
    if(activeViewportCameraId===o.id)exitCameraView();
    if(renderCameraId===o.id)renderCameraId=cameraObjects().find(x=>x!==o)?.id??null;
  }
  o.root.removeFromParent();o.video?.pause();eachOwn(o.root,c=>c.geometry?.dispose());objects.splice(objects.indexOf(o),1);ui();
}
// A new object that is not in the scene yet. `numbered` is off for names that come from a file.
function make(root, kind, name, numbered = false) {
  const id = nextId++;
  const o = { id, root, kind, name: numbered ? name + ' ' + id : name, mixer: null, clips: [], clip: 0, mesh: null, video: null };
  root.traverse(c => { if (c.isMesh && kind !== 'media') { c.castShadow = c.receiveShadow = true; } ownerOf.set(c, o); });
  return o;
}
function add(root, kind, name) {
  const o = make(root, kind, name, true);
  sceneObjects.prepare(o);
  attach(o);
  history.push(() => detach(o), () => attach(o));
  return o;
}
function newMaterial() { return new THREE.MeshPhysicalMaterial({ color: 0xc8c8c8, roughness: 0.35, metalness: 0, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 4 }); }
const restHeight = { Cube: 0.6, Sphere: 0.8, Cylinder: 0.7, Cone: 0.7, Prism: 0.7, Torus: 0.25, Plane: 0.01 };
function shape(data, material) {
  const { geometry, faceOfTri } = M.toGeometry(data);
  return { mesh: new THREE.Mesh(geometry, material), faceOfTri };
}
function primitive(type) {
  const data = M.primitive(type);
  const { mesh, faceOfTri } = shape(data, newMaterial());
  if (type === 'Plane') mesh.material.side = THREE.DoubleSide;
  mesh.position.y = restHeight[type];
  const o = add(mesh, 'prim', type);
  Object.assign(o, { mesh: data, faceOfTri });
  ui();
  return o;
}
let multi = null;
function select(o) {
  multi?.exit(false);
  editor.exit();
  state.selected = o;
  styleCameraGizmos();
  gizmo.detach();
  if (o) gizmo.attach(o.root);
  ui();
  cameraJump?.onSelect(o);
}
function remove(o) { sceneObjects.remove(o); }
function duplicate(o) {
  if (sceneObjects.duplicate(o)) return;
  if (o.kind !== 'prim') return say('Duplicate works on shapes and imported parts');
  const data = M.clone(o.mesh);
  const { mesh, faceOfTri } = shape(data, o.root.material.clone());
  mesh.position.copy(o.root.position).x += 0.8;
  mesh.quaternion.copy(o.root.quaternion);
  mesh.scale.copy(o.root.scale);
  const copy = add(mesh, 'prim', 'Copy');
  Object.assign(copy, { mesh: data, faceOfTri });
  if (parentOf(o, objects)) o.root.parent.add(mesh);
  rigMode.load(copy, rigMode.save(o));
  ui();
}

// Material tab: show the selected shape's material on a ball.
let ball = null;
function clearPreview() {
  if (!ball) return;
  ball.mesh.geometry.dispose();
  ball.mesh.removeFromParent();
  ball.o.root.visible = true;
  ball = null;
}
function syncPreview() {
  clearPreview();
  const o = state.selected;
  if (state.tab !== 'Material' || !state.preview || o?.kind !== 'prim' || !o.root.visible) {
    if (o && !editor.o && !gizmo.object) gizmo.attach(o.root);
    return;
  }
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.8, 48, 32), o.root.material);
  o.root.getWorldPosition(mesh.position).y = Math.max(mesh.position.y, 0.8);
  mesh.castShadow = mesh.receiveShadow = true;
  scene.add(mesh);
  o.root.visible = false;
  gizmo.detach();
  ball = { mesh, o };
}

// ---------- import ----------
async function importModel(picked) {
  if (picked.some(f => ext(f) === 'zip')) say('Unzipping…');
  const files = await expandFiles(picked);
  const main = mainModel(files);
  if (!main) throw new Error('No .glb, .gltf, .fbx or .obj model was found');
  say('Loading ' + main.name + '…');
  const urls = new Map(files.map(f => [f.name.toLowerCase(), URL.createObjectURL(f)]));
  const manager = new THREE.LoadingManager();
  manager.setURLModifier(u => {
    if (u.startsWith('data:')) return u;
    const base = decodeURIComponent(u).split(/[\\/]/).pop().toLowerCase();
    return urls.get(base) || u;
  });
  const url = urls.get(main.name.toLowerCase());
  let model, clips = [];
  const type = ext(main);
  if (type === 'glb' || type === 'gltf') {
    const g = await new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder).loadAsync(url);
    model = g.scene;
    clips = g.animations;
  } else if (type === 'fbx') {
    model = await new FBXLoader(manager).loadAsync(url);
    clips = model.animations;
  } else {
    const loader = new OBJLoader(manager);
    const mtl = files.find(f => ext(f) === 'mtl');
    if (mtl) {
      const materials = await new MTLLoader(manager).loadAsync(urls.get(mtl.name.toLowerCase()));
      materials.preload();
      loader.setMaterials(materials);
    }
    model = await loader.loadAsync(url);
    if (!mtl) model.traverse(c => { if (c.isMesh) c.material = newMaterial(); });
  }
  // Textures the file did not link are matched by name.
  await autoTextures(model, files, urls, type !== 'glb' && type !== 'gltf');
  let clip = -1;
  if (clips.length) {
    const labels = clips.slice(0, 4).map((c, i) => `${i + 1}. ${c.name || 'Animation'}`.slice(0, 28));
    const choice = await ask(`This file has ${clips.length} animation(s). Which one should become keyframes?`, [...labels, 'No animation']);
    clip = labels.indexOf(choice);
  }
  say('Preparing parts and rig…');
  await new Promise(next => setTimeout(next, 30));
  sceneObjects.importModel(model, { name: main.name.replace(/\.\w+$/, ''), clips, clip });
  applyTime();
  ui();
}

function mediaPlane(texture, w, h, name) {
  texture.colorSpace = THREE.SRGBColorSpace;
  const height = 1.8, width = height * w / h;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({
    map: texture, side: THREE.DoubleSide, transparent: true, alphaTest: 0.01, toneMapped: false }));
  mesh.position.y = height / 2;
  return add(mesh, 'media', name);
}
async function importImage([file]) {
  const url = URL.createObjectURL(file);
  const t = await new THREE.TextureLoader().loadAsync(url);
  const o = mediaPlane(t, t.image.width, t.image.height, 'Image');
  o.url = url;
  return o;
}
const importImageObject = file => importImage([file]);
async function importVideo([file]) {
  const video = document.createElement('video');
  const url = URL.createObjectURL(file);
  Object.assign(video, { src: url, muted: true, loop: true, playsInline: true, preload: 'auto' });
  await new Promise((ok, fail) => {
    video.onloadeddata = ok;
    video.onerror = () => fail(new Error('This video format is not supported'));
    video.load();
  });
  const o = mediaPlane(new THREE.VideoTexture(video), video.videoWidth, video.videoHeight, 'Video');
  o.video = video;
  o.url = url;
  if (isFinite(video.duration)) time.frames = Math.max(time.frames, Math.min(1800, Math.ceil(video.duration * time.fps)));
  applyTime();
  ui();
}

// ---------- modeling ----------
const editable = o => o && o.kind === 'prim';
function rebuild(o) {
  const { geometry, faceOfTri } = M.toGeometry(o.mesh);
  o.root.geometry.dispose();
  o.root.geometry = geometry;
  o.faceOfTri = faceOfTri;
  if (o.uvCorners) applyCornerUV(M, geometry, o); // an unwrapped layout survives edits that keep the face count
  if (o.imageMesh) applyImageUV(geometry, o.imageMesh); // edits keep the picture mapped
}
const editor = createEditor({ camera, canvas: renderer.domElement, gizmo, say, rebuild, history, ui: () => ui() });
function booleanWith(otherId, op) {
  const o = state.selected, other = objects.find(x => x.id === otherId);
  if (!editable(o) || !editable(other)) return say('Pick a second shape');
  if (editor.op) return say('Finish the current tool first');
  const before = M.clone(o.mesh), wasVisible = other.root.visible, t = performance.now();
  let result;
  try {
    o.root.updateMatrixWorld();
    other.root.updateMatrixWorld();
    const matrix = o.root.matrixWorld.clone().invert().multiply(other.root.matrixWorld);
    result = M.boolean(o.mesh, other.mesh, matrix, op);
  } catch (e) { return say(e.message); }
  const set = (data, visible) => () => { o.mesh = M.clone(data); rebuild(o); other.root.visible = visible; if (editor.o === o) editor.reset(); };
  set(result, false)();
  history.push(set(before, wasVisible), set(result, false));
  say(`Done in ${Math.round(performance.now() - t)} ms. ${other.name} is now hidden.`);
  ui();
}

const driveMode = createDriveMode({ camera, canvas: renderer.domElement, orbit, objects, state, time, ground, history, say, ui: () => ui(),
  addShape({ name, mesh: data, position, color }) {
    const material = newMaterial(); material.color.setHex(color);
    const { mesh, faceOfTri } = shape(data, material);
    mesh.position.fromArray(position);
    const o = add(mesh, 'prim', name);
    o.name = name;
    Object.assign(o, { mesh: M.clone(data), faceOfTri });
    return o;
  },
  addPart(root, name) { const o = add(root, 'model', name); o.name = name; return o; },
  removeObject: o => remove(o),
});
const rigMode = createRigMode({ drive: driveMode, camera, canvas: renderer.domElement, orbit, objects, state, history, say, ui: () => ui(), keysChanged: () => drawTimeline() });
const sceneObjects = createSceneObjects({ objects, scene, state, history, time, rigMode, make, detach, select: o => select(o), say, ui: () => ui() });
const groundSettings = { color: '#8a8a8a', size: 14, height: 0, tilt: 0, turn: 0, roughness: 0.9, metalness: 0 };
const groundDefaults = { ...groundSettings };
function applyGround() {
  const g = groundSettings, s = Math.max(0.1, g.size) / 14;
  groundMat.color.set(g.color); groundMat.roughness = g.roughness; groundMat.metalness = g.metalness;
  ground.scale.set(s, 1, s); ground.position.y = g.height;
  ground.rotation.set(g.tilt * Math.PI / 180, g.turn * Math.PI / 180, 0);
}
// Swaps the built-in floor for a Plane object, so it can be modelled, animated and grouped like anything else.
function groundToMesh() {
  objectActions.exit();
  const data = M.primitive('Plane');
  const width = Math.max(...data.v.map(v => v[0])) - Math.min(...data.v.map(v => v[0]));
  for (const v of data.v) { v[0] *= groundSettings.size / width; v[2] *= groundSettings.size / width; }
  const material = newMaterial(); material.color.set(groundSettings.color); material.side = THREE.DoubleSide;
  material.roughness = groundSettings.roughness; material.metalness = groundSettings.metalness;
  const { mesh, faceOfTri } = shape(data, material);
  mesh.position.copy(ground.position); mesh.quaternion.copy(ground.quaternion);
  let floor;
  sceneObjects.merged(() => {
    const was = ground.visible, set = v => () => { ground.visible = v; ui(); };
    set(false)(); history.push(set(was), set(false));
    floor = add(mesh, 'prim', 'Ground');
  });
  Object.assign(floor, { mesh: data, faceOfTri, name: 'Ground mesh' });
  ui(); say('The ground is now an editable mesh');
  return floor;
}
const objectActions = createObjectActions({ scene, camera, orbit, gizmo, objects, state, history, sceneObjects, ground,
  groundSettings: () => groundSettings, applyGround, groundToMesh, select: o => select(o), say, ui: () => ui(),
  leaveCameraView: () => { if (activeViewportCameraId !== null) exitCameraView(); }, openTimeline: on => setTimelineExpanded(on), addKey: () => addKey(), togglePlay: () => setPlaying(!time.playing),
  toggleGraph: () => { graph.on = !graph.on; ui(); }, transformMode: mode => setTransformMode(mode) });
multi = createMultiSelect({ scene, gizmo, state, select, history, say, ui: () => ui() });
createGizmoStyle({ gizmo });
createOriginDot({ dom: renderer.domElement, camera, state });
createFreeDrag({ dom: renderer.domElement, camera, orbit, gizmo, history,
  targets: () => multi.isActive() ? multi.members().map(o => o.root) : (state.selected?.root.visible ? [state.selected.root] : []),
  canStart: () => !!gizmo.object && !editor.o && !objectActions.placing && !rigMode.dragging() && !/Rig|Sculpt|Constraint|Camera/i.test(state.tab),
  onEnd: () => { if (multi.isActive()) multi.refresh(); } });
// Holding acts on what is selected; otherwise on the whole model under the finger.
function heldTarget(part) {
  for (let o = part; o; o = parentOf(o, objects)) if (o === state.selected) return o;
  return pickTarget(part, null, objects);
}
// Long press in the 3D view: the menu of the object under the finger, or of the ground.
longPress(renderer.domElement, target => {
  down = null; gizmo.dragging = false; gizmo.axis = null; orbit.enabled = false;
  const release = () => { orbit.enabled = true; };
  addEventListener('pointerup', release, { once: true });
  addEventListener('pointercancel', release, { once: true });
  objectActions.menu(target);
}, { ms: 550, begin: e => {
  if (editor.o || objectActions.placing || rigMode.dragging() || /Rig|Sculpt|Constraint/i.test(state.tab)) return false;
  const view = renderer.domElement.getBoundingClientRect();
  const ray = new THREE.Raycaster();
  ray.setFromCamera(new THREE.Vector2((e.clientX - view.left) / view.width * 2 - 1, 1 - (e.clientY - view.top) / view.height * 2), camera);
  const hit = ray.intersectObjects(objects.filter(o => shown(o.root)).map(o => o.root), true).find(h => shown(h.object) && h.object.visible);
  if (hit) { const part = ownerOf.get(hit.object); return part ? heldTarget(part) : false; }
  return ground.visible && ray.intersectObject(ground).length ? ground : false;
} });

rigMode.setDetailHook(o => {
  const before = M.clone(o.mesh), after = M.clone(o.mesh);
  M.subdivide(after, new Set(after.f.map((_, i) => i)));
  const set = data => () => { o.mesh = M.clone(data); rebuild(o); ui(); };
  o.mesh = after; rebuild(o);
  history.push(set(before), set(after));
});

// Undo for moving whole objects.
let moved = null;
gizmo.addEventListener('dragging-changed', e => {
  const o = state.selected;
  if (!o || gizmo.object !== o.root) return;
  const grab = () => [o.root.position.clone(), o.root.quaternion.clone(), o.root.scale.clone()];
  if (e.value) moved = grab();
  else if (moved) {
    const set = v => () => { o.root.position.copy(v[0]); o.root.quaternion.copy(v[1]); o.root.scale.copy(v[2]); };
    history.push(set(moved), set(grab()));
    moved = null;
  }
});

// Tap to select (drags are left to orbit). Double tap on empty space hides the buttons.
let down = null, emptyTap = 0;
renderer.domElement.addEventListener('pointerdown', e => down = e.isPrimary ? [e.clientX, e.clientY, gizmo.axis] : null);
renderer.domElement.addEventListener('pointerup', e => {
  if (!down || down[2] || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 8) return;
  if (!objectActions.placing && (driveMode.tap(e) || rigMode.tap(e))) return;
  const ray = new THREE.Raycaster();
  const view = renderer.domElement.getBoundingClientRect();
  ray.setFromCamera(new THREE.Vector2((e.clientX - view.left) / view.width * 2 - 1, 1 - (e.clientY - view.top) / view.height * 2), camera);
  if (objectActions.tapOrigin(ray)) return;
  const hit = ray.intersectObjects(objects.filter(o => shown(o.root)).map(o => o.root), true).find(h => shown(h.object) && h.object.visible);
  if (!hit) {
    if (e.timeStamp - emptyTap < 350) { document.body.classList.toggle('clean'); emptyTap = 0; }
    else emptyTap = e.timeStamp;
  }
  if (editor.o) return editor.tap([e.clientX, e.clientY], hit && ownerOf.get(hit.object) === editor.o ? hit : null);
  if (!hit) return;
  const part = ownerOf.get(hit.object);
  if (!part) return;
  if (state.tab === 'Camera') { cam.focus = hit.distance; ui(); say('Focus set'); return; }
  const o = pickTarget(part, state.selected, objects);
  if (multi.tap(o)) return;
  if (o !== state.selected) select(o);
});

// ---------- materials and environment ----------
const hdr = {};
const pmrem = new THREE.PMREMGenerator(renderer);
function useEnvironment(texture) {
  texture.mapping = THREE.EquirectangularReflectionMapping;
  env.texture = texture;
  scene.environment = texture;
  applyEnvironment();
}
function applyEnvironment() {
  scene.environmentIntensity = env.intensity;
  scene.environmentRotation.y = scene.backgroundRotation.y = deg(env.rotation);
  scene.background = env.show && env.texture ? env.texture : greyBg;
  scene.backgroundIntensity = env.show ? env.intensity : 1;
}
async function builtinEnvironment(name) {
  env.name = name;
  hdr[name] ||= await new HDRLoader().loadAsync('./hdri/' + name + '.hdr');
  useEnvironment(hdr[name]);
}
async function customEnvironment([file]) {
  const url = URL.createObjectURL(file), type = ext(file);
  const loader = type === 'hdr' ? new HDRLoader() : type === 'exr' ? new EXRLoader() : new THREE.TextureLoader();
  const t = await loader.loadAsync(url);
  URL.revokeObjectURL(url);
  if (type !== 'hdr' && type !== 'exr') t.colorSpace = THREE.SRGBColorSpace;
  env.name = 'custom';
  useEnvironment(t);
  ui();
}
function materialsOf(o) {
  const out = new Set();
  if (o) eachOwn(o.root, c => { if (c.isMesh && !c.userData.helper) [].concat(c.material).forEach(m => out.add(m)); });
  return [...out];
}
function loadMap(slot) {
  const o = state.selected;
  if (!o) return say('Select an object first');
  pickFiles(false, async ([file]) => {
    const url = URL.createObjectURL(file);
    const t = await new THREE.TextureLoader().loadAsync(url);
    URL.revokeObjectURL(url);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    if (slot === 'map' || slot === 'emissiveMap') t.colorSpace = THREE.SRGBColorSpace;
    // glTF models use unflipped textures.
    if (o.kind === 'model') t.flipY = false;
    for (const m of materialsOf(o)) {
      if (!m.isMeshStandardMaterial && !m.isMeshPhongMaterial) continue;
      m[slot] = t;
      if (slot === 'roughnessMap') m.roughness = 1;
      if (slot === 'metalnessMap') m.metalness = 1;
      if (slot === 'map') m.color.set(0xffffff);
      if (slot === 'emissiveMap') m.emissive.set(0xffffff);
      m.needsUpdate = true;
    }
    say('Texture applied');
    ui();
  });
}
// FBX and OBJ files use older materials; upgrade them so the sliders work.
function upgradeMaterials(o) {
  eachOwn(o.root, c => {
    if (!c.isMesh || c.userData.helper) return;
    const convert = m => {
      if (m.isMeshStandardMaterial) return m;
      const n = new THREE.MeshPhysicalMaterial({ color: m.color, map: m.map, normalMap: m.normalMap,
        transparent: m.transparent, opacity: m.opacity, side: m.side, vertexColors: m.vertexColors, roughness: 0.5 });
      n.name = m.name;
      return n;
    };
    c.material = Array.isArray(c.material) ? c.material.map(convert) : convert(c.material);
  });
}

// ---------- animation ----------
const channels = {
  object: ['px', 'py', 'pz', 'rx', 'ry', 'rz', 'sx', 'sy', 'sz', 'opacity', 'roughness', 'metalness', 'glow', 'texu', 'texv'],
  camera: ['px', 'py', 'pz', 'tx', 'ty', 'tz', 'focal', 'focus'],
  light: ['az', 'el', 'power'],
};
const keyGroups = {
  object: { transform: ['px', 'py', 'pz'], rotation: ['rx', 'ry', 'rz'], scale: ['sx', 'sy', 'sz'], material: ['opacity', 'roughness', 'metalness', 'glow', 'texu', 'texv'] },
  camera: { transform: ['px', 'py', 'pz'], aim: ['tx', 'ty', 'tz'], lens: ['focal', 'focus'] },
  light: { lighting: ['az', 'el', 'power'] },
};
let activeKeyGroup = 'transform';
const part = { p: 'position', r: 'rotation', s: 'scale' };
function readChannel(owner, c) {
  if (owner === 'camera') {
    if (c === 'focal' || c === 'focus') return cam[c];
    return (c[0] === 'p' ? camera.position : orbit.target)[c[1]];
  }
  if (owner === 'light') return light[c];
  const o = objects.find(x => x.id === +owner);
  if (isMaterialChannel(c)) return readMaterial(o.root, c);
  if (c[0] === 'q') return o.root.quaternion[c[1]];
  return o.root[part[c[0]]][c[1]];
}
function writeChannel(owner, c, v) {
  if (owner === 'camera') {
    if (c === 'focal' || c === 'focus') cam[c] = v;
    else (c[0] === 'p' ? camera.position : orbit.target)[c[1]] = v;
  } else if (owner === 'light') light[c] = v;
  else {
    const o = objects.find(x => x.id === +owner);
    if (o && isMaterialChannel(c)) writeMaterial(o.root, c, v);
    else if (o) { if (c[0] === 'q') o.root.quaternion[c[1]] = v; else o.root[part[c[0]]][c[1]] = v; }
  }
}
let keyTarget = 'object';
const ownerId = () => keyTarget === 'object' ? state.selected && String(state.selected.id) : keyTarget;
function setTransformMode(mode) {
  gizmo.setMode(mode);
  if (keyTarget === 'object') {
    activeKeyGroup = ({ translate: 'transform', rotate: 'rotation', scale: 'scale' })[mode] || activeKeyGroup;
    graph.channel = '';
    graph.key = null;
  }
}
function addKey() {
  if (rigMode.addKey(time.t)) return;
  const owner = ownerId();
  if (!owner) return say('Select an object, or set Key target to camera or light');
  const before=JSON.stringify(tracks[owner]||{});
  const activeChannels = keyGroups[keyTarget]?.[activeKeyGroup] || channels[keyTarget];
  const values = activeChannels.map(c => readChannel(owner, c));
  if (activeChannels[0] === 'rx') {
    const set = tracks[owner], before_t = set?.rx?.filter(k => k.t < time.t - 1e-4).pop();
    const object = objects.find(x => x.id === +owner);
    if (before_t && object?.root.rotation.order === 'XYZ') {
      const previous = ['rx', 'ry', 'rz'].map(c => set[c]?.length ? evaluate(set[c], before_t.t) : 0);
      values.splice(0, 3, ...closestEuler(previous, values));
    }
  }
  activeChannels.forEach((c, i) => setKey(owner, c, time.t, values[i]));
  const after=JSON.stringify(tracks[owner]||{});
  const restore=value=>()=>{if(value==='{}')delete tracks[owner];else tracks[owner]=JSON.parse(value);selectedTimelineKey=null;graph.key=null;applyTime();drawTimeline();drawGraph();};
  history.push(restore(before),restore(after));
  say('Keyframe added for ' + (keyTarget === 'object' ? state.selected.name : keyTarget));
  ui();
}
let selectedTimelineKey = null;
function deleteSelectedTimelineKey() {
  if (!selectedTimelineKey && rigMode.deleteKey(time.t, 0.5 / time.fps)) return;
  if (!selectedTimelineKey) return deleteKeyHere();
  const {owner,key,group} = selectedTimelineKey;
  if (!tracks[owner]) return;
  const target = owner==='camera'||owner==='light'?owner:'object';
  const before=JSON.stringify(tracks[owner]);
  for (const c of (keyGroups[target]?.[group]||[selectedTimelineKey.channel])) {
    const list = tracks[owner][c]; if (!list) continue;
    tracks[owner][c] = list.filter(k => Math.abs(k.t-key.t) > 1e-4);
    if (!tracks[owner][c].length) delete tracks[owner][c];
  }
  if (!Object.keys(tracks[owner]||{}).length) delete tracks[owner];
  const after=JSON.stringify(tracks[owner]||{});
  const restore=value=>()=>{if(value==='{}')delete tracks[owner];else tracks[owner]=JSON.parse(value);selectedTimelineKey=null;graph.key=null;applyTime();drawTimeline();drawGraph();};
  history.push(restore(before),restore(after));
  selectedTimelineKey = null; graph.key = null;
  applyTime(); drawTimeline(); drawGraph(); say('Selected keyframe deleted');
}
function deleteKeyHere() {
  const set = tracks[ownerId()];
  if (!set) return;
  const owner=ownerId(),before=JSON.stringify(set);
  for (const c in set) {
    set[c] = set[c].filter(k => Math.abs(k.t - time.t) > 0.5 / time.fps);
    if (!set[c].length) delete set[c];
  }
  const after=JSON.stringify(set);
  const restore=value=>()=>{tracks[owner]=JSON.parse(value);if(!Object.keys(tracks[owner]).length)delete tracks[owner];selectedTimelineKey=null;graph.key=null;applyTime();drawTimeline();drawGraph();};
  history.push(restore(before),restore(after));
  graph.key = null; selectedTimelineKey=null;
  drawTimeline(); drawGraph();
}
function evaluateObjectQuaternion(set,t,o) {
  const qx=set.qx||[], qy=set.qy||[], qz=set.qz||[], qw=set.qw||[];
  if(!qx.length) return null;
  const at=(list,time)=>list.find(k=>Math.abs(k.t-time)<1e-5)?.v;
  const make=k=>new THREE.Quaternion(at(qx,k.t),at(qy,k.t),at(qz,k.t),at(qw,k.t)).normalize();
  if(t<=qx[0].t) return make(qx[0]);
  if(t>=qx[qx.length-1].t) return make(qx[qx.length-1]);
  let i=0;while(qx[i+1].t<=t)i++;
  const a=qx[i],b=qx[i+1],u=(t-a.t)/(b.t-a.t||1),qa=make(a),qb=make(b);
  if(qa.dot(qb)<0) qb.set(-qb.x,-qb.y,-qb.z,-qb.w);
  return qa.slerp(qb,u).normalize();
}
function applyTime() {
  // Position and scale use scalar channels; rotation uses quaternion SLERP.
  for (const owner in tracks) {
    const set = tracks[owner];
    if (owner !== 'camera' && owner !== 'light') {
      const o = objects.find(x => x.id === +owner);
      if (o) {
        const value = c => set[c]?.length ? evaluate(set[c], time.t) : null;
        const px=value('px'), py=value('py'), pz=value('pz');
        if (px!==null) o.root.position.x=px;
        if (py!==null) o.root.position.y=py;
        if (pz!==null) o.root.position.z=pz;
        const rx=value('rx'), ry=value('ry'), rz=value('rz');
        if (rx!==null || ry!==null || rz!==null) {
          o.root.rotation.set(rx===null?o.root.rotation.x:rx, ry===null?o.root.rotation.y:ry, rz===null?o.root.rotation.z:rz, o.root.rotation.order);
        } else {
          // Retain compatibility with projects saved using quaternion key channels.
          const q=evaluateObjectQuaternion(set,time.t,o);
          if(q) o.root.quaternion.copy(q);
        }
        for (const mc of ['opacity','roughness','metalness','glow','texu','texv']) { const mv = value(mc); if (mv !== null) writeMaterial(o.root, mc, mv); }
        const sx=value('sx'), sy=value('sy'), sz=value('sz');
        if (sx!==null) o.root.scale.x=sx;
        if (sy!==null) o.root.scale.y=sy;
        if (sz!==null) o.root.scale.z=sz;
      }
    } else for (const c in set) writeChannel(owner, c, evaluate(set[c], time.t));
  }
  rigMode.applyTime(time.t);
  driveMode.apply();
  followActiveCamera();
  updateMotionPath();
  for (const o of objects) {
    if (o.mixer) {
      const d = o.clips[o.clip].duration || 1;
      o.mixer.setTime(time.t > 0 && time.t % d < 1e-6 ? d - 1e-4 : time.t % d);
    }
    if (o.video && o.video.duration) {
      const want = o.video.loop ? time.t % o.video.duration : time.t;
      if (!time.playing || Math.abs(o.video.currentTime - want) > 0.25) o.video.currentTime = want;
    }
  }
}
// Looking through an animated camera: the view must follow the keys, not overwrite them.
function followActiveCamera() {
  const o = objects.find(x => x.id === activeViewportCameraId);
  if (!o || (!tracks[o.id] && !parentOf(o, objects)) || gizmo.dragging) return;
  o.root.updateMatrixWorld(true);
  o.root.getWorldPosition(camera.position);
  o.root.getWorldQuaternion(camera.quaternion);
  orbit.target.set(0, 0, -5).applyQuaternion(camera.quaternion).add(camera.position);
}
function setPlaying(on) {
  time.playing = on;
  $('play').textContent = on ? 'Pause' : 'Play';
  for (const o of objects) if (o.video) {
    if (on) o.video.play().catch(() => {});
    else o.video.pause();
  }
  applyTime();
}
function setTime(t) {
  time.t = t;
  applyTime();
  syncTimeline();
  drawGraph();
  drawTimeline();
}
function syncTimeline() {
  $('scrub').max = time.frames;
  $('scrub').value = Math.round(time.t * time.fps);
  $('frame').textContent = Math.round(time.t * time.fps) + '/' + time.frames;
}
$('play').onclick = () => setPlaying(!time.playing);
$('scrub').oninput = e => { if (time.playing) setPlaying(false); setTime(e.target.value / time.fps); };
$('key').onclick = addKey;
$('deleteKey').onclick = deleteSelectedTimelineKey;
$('keyActionEdit').onclick=()=>{if(!selectedTimelineKey)return;graph.on=true;graph.channel=selectedTimelineKey.channel;graph.key=selectedTimelineKey.key;$('keyActions').hidden=true;ui();};
$('keyActionDelete').onclick=()=>{$('keyActions').hidden=true;deleteSelectedTimelineKey();};
$('keyActionClose').onclick=()=>{$('keyActions').hidden=true;};
function showTimelineKeyActions(){
 const menu=$('keyActions'),timeBox=$('time').getBoundingClientRect();
 const selected=$('keystrip').querySelector('.keytick.selected');
 if(!menu||!selected){if(menu)menu.hidden=true;return;}
 const r=selected.getBoundingClientRect();
 const left=Math.max(8,Math.min(timeBox.width-156,r.left-timeBox.left+12));
 menu.style.left=left+'px';menu.hidden=false;
}
const groupLabels={transform:'Position',rotation:'Rotation',scale:'Scale',material:'Material',aim:'Camera aim',lens:'Lens',lighting:'Light intensity'};
const graphEditor=createGraphEditor({
  begin:()=>curveEdit(),
  changed:()=>{applyTime();drawGraph();},
  getContext:()=>{
    const list=curve(),key=graph.key;
    if(!list||!key||list.indexOf(key)<0||list.indexOf(key)>=list.length-1)return null;
    return {tracks:tracks[ownerId()]||{},channel:graph.channel,key,channels:keyGroups[keyTarget]?.[activeKeyGroup]||[],label:graph.channel+' · frame '+Math.round(key.t*time.fps)};
  }});
const timelinesSheet=createTimelinesSheet({
  anchor:$('deleteKey'),fps:()=>time.fps,
  rows:()=>listTimelines(tracks,objects),
  currentOwner:()=>ownerId(),
  choose:r=>{
    const o=objects.find(x=>String(x.id)===r.owner);
    if(o){keyTarget='object';if(state.selected!==o)select(o);}else keyTarget=r.owner;
    const target=r.owner==='camera'||r.owner==='light'?r.owner:'object';
    activeKeyGroup=Object.keys(keyGroups[target]).find(g=>keyGroups[target][g].some(c=>tracks[r.owner]?.[c]?.length))||Object.keys(keyGroups[target])[0];
    graph.channel='';graph.key=null;selectedTimelineKey=null;
    drawTimeline();drawGraph();ui();
  },
  groups:()=>Object.keys(keyGroups[keyTarget]||{}).map(g=>[g,groupLabels[g]||g]),
  currentGroup:()=>activeKeyGroup,
  chooseGroup:g=>{
    activeKeyGroup=g;
    if(keyTarget==='object'){const m=({transform:'translate',rotation:'rotate',scale:'scale'})[g];if(m)gizmo.setMode(m);}
    graph.channel='';graph.key=null;drawTimeline();drawGraph();ui();
  }});
function drawTimeline(){
  graphEditor.refresh();
  const strip=$('keystrip'); if(!strip)return;
  strip.replaceChildren();
  const total=time.frames/time.fps;
  const lane=document.createElement('div');lane.className='keylane';
  let count=0;
  const currentOwner=ownerId();
  for(const owner of Object.keys(tracks)){
    const set=tracks[owner]||{};
    const target=owner==='camera'||owner==='light'?owner:'object';
    const object=objects.find(o=>String(o.id)===owner);
    for(const [group,groupChannels] of Object.entries(keyGroups[target]||{})){
      const channelsHere=groupChannels.filter(c=>set[c]?.length);
      const times=[...new Set(channelsHere.flatMap(c=>set[c].map(k=>Math.round(k.t*1e4)/1e4)))].sort((x,y)=>x-y);
      for(const t0 of times){
        const channel=channelsHere.find(c=>set[c].some(k=>Math.abs(k.t-t0)<1e-4));
        const key=set[channel].find(k=>Math.abs(k.t-t0)<1e-4);
        const mark=document.createElement('button');
        const active=group===activeKeyGroup&&owner===currentOwner;
        mark.className='keytick'+(selectedTimelineKey?.key===key?' selected':'')+(active?'':' dim');
        mark.style.left=(Math.max(0,Math.min(1,t0/total))*100)+'%';
        mark.title=(object?.name||owner)+' · '+group+' · frame '+Math.round(t0*time.fps);
        const pick=()=>{
          if(object){keyTarget='object';if(state.selected!==object)select(object);}
          else keyTarget=owner;
          selectedTimelineKey={owner,channel,key,group};
          activeKeyGroup=group;
          graph.channel=channel;graph.key=key;
        };
        let live=t0,undo=null;
        const drag=attachKeyDrag(mark,{lane,total,fps:time.fps,
          onStart:()=>{pick();undo=curveEdit();live=key.t;},
          onDrag:t=>{ if(!moveKeysAt(set,channelsHere,live,t))return false; live=t; time.t=t; applyTime(); syncTimeline(); return true; },
          onEnd:()=>{undo?.();undo=null;drawTimeline();drawGraph();ui();},
          onLong:()=>{undo=null;pick();drawTimeline();showTimelineKeyActions();}});
        mark.onclick=()=>{
          if(drag.consumed())return;
          pick();setTime(key.t);drawTimeline();drawGraph();ui();showTimelineKeyActions();
        };
        lane.append(mark);count++;
      }
    }
  }
  for(const t of rigMode.keyTimes()){
    const mark=document.createElement('button');mark.className='keytick';mark.title='Pose key · frame '+Math.round(t*time.fps);
    mark.style.left=(Math.max(0,Math.min(1,t/total))*100)+'%';mark.onclick=()=>{selectedTimelineKey=null;setTime(t);};
    lane.append(mark);count++;
  }
  if(count)strip.append(lane);
  else{const empty=document.createElement('span');empty.textContent='No keys yet';empty.style.cssText='color:#8290a2;padding:1px 5px;font-size:9px';strip.append(empty);}
}

// ---------- motion graph (values over time) ----------
const graph = { on: false, channel: '', key: null, drag: null, map: null };
const motionPath = { on: false, line: null, points: null };
function updateMotionPath() {
  const owner=ownerId(), set=owner&&tracks[owner], times=new Set();
  for (const c of ['px','py','pz']) for (const k of set?.[c]||[]) times.add(k.t);
  const sorted=[...times].sort((a,b)=>a-b);
  if(!motionPath.on||!owner||owner==='camera'||owner==='light'||sorted.length<2){
    motionPath.line?.removeFromParent(); motionPath.points?.removeFromParent();
    motionPath.line?.geometry.dispose(); motionPath.points?.geometry.dispose();
    motionPath.line=motionPath.points=null; return;
  }
  const o=objects.find(x=>x.id===+owner); if(!o)return;
  const pos=t=>new THREE.Vector3(set.px?.length?evaluate(set.px,t):o.root.position.x,set.py?.length?evaluate(set.py,t):o.root.position.y,set.pz?.length?evaluate(set.pz,t):o.root.position.z);
  const start=sorted[0],end=sorted[sorted.length-1],samples=[];
  for(let i=0;i<=100;i++)samples.push(pos(start+(end-start)*i/100));
  if(!motionPath.line){
    motionPath.line=new THREE.Line(new THREE.BufferGeometry(),new THREE.LineBasicMaterial({color:0xffa629,transparent:true,opacity:.9}));
    motionPath.points=new THREE.Points(new THREE.BufferGeometry(),new THREE.PointsMaterial({color:0xb4f06a,size:.085,sizeAttenuation:true}));
    scene.add(motionPath.line,motionPath.points);
  }
  motionPath.line.geometry.dispose();motionPath.line.geometry=new THREE.BufferGeometry().setFromPoints(samples);
  motionPath.points.geometry.dispose();motionPath.points.geometry=new THREE.BufferGeometry().setFromPoints(sorted.map(pos));
}
function curve() { return tracks[ownerId()]?.[graph.channel]; }
let motionSel = -1;
const motionEditor = createPathEditor({ dom: renderer.domElement, camera, orbit, drawLine: false, adapter: createMotionPathAdapter({
  tracks, owner: ownerId, rootOf: () => state.selected.root, evaluate, setKey, applyTime, begin: () => curveEdit(), fps: () => time.fps,
  getSel: () => motionSel, setSel: (i, t) => { motionSel = i; selectedTimelineKey = null; if (t !== undefined) setTime(t); },
  enabled: () => { const o = ownerId(); return !!(motionPath.on && o && o !== 'camera' && o !== 'light' && state.selected && tracks[o] && ['px','py','pz'].some(c => (tracks[o][c] || []).length > 1)); } }) });
function drawGraph() {
  const c = $('graph');
  c.style.display = graph.on ? 'block' : 'none';
  if (!graph.on) return;
  c.width = c.clientWidth;
  c.height = c.clientHeight;
  const g = c.getContext('2d'), list = curve();
  g.fillStyle = '#9ab';
  g.font = '12px sans-serif';
  if (!list) { g.fillText('No keyframes on this channel. Pick another channel or press +Key.', 12, 60); return; }
  const end = time.frames / time.fps;
  const referenceChannels = keyGroups[keyTarget]?.[activeKeyGroup] || [];
  const graphValues = [list, ...referenceChannels.filter(channel => channel !== graph.channel).map(channel => tracks[ownerId()]?.[channel]).filter(Boolean)].flat().map(k => k.v);
  let lo = Math.min(...graphValues), hi = Math.max(...graphValues);
  const pad = Math.max((hi - lo) * 0.3, 0.5);
  lo -= pad;
  hi += pad;
  const map = graph.drag?.map || { lo, hi, end };
  map.x = t => 20 + t / map.end * (c.width - 40);
  map.y = v => c.height - 14 - (v - map.lo) / (map.hi - map.lo) * (c.height - 28);
  graph.map = map;
  g.fillText(graph.channel + '   ' + map.lo.toFixed(1) + ' to ' + map.hi.toFixed(1), 12, 14);
  g.strokeStyle = '#fff6';
  g.beginPath(); g.moveTo(map.x(time.t), 0); g.lineTo(map.x(time.t), c.height); g.stroke();
  // Muted sibling-axis curves remain visible as reference while editing one axis.
  const siblings = keyGroups[keyTarget]?.[activeKeyGroup] || [];
  for (const channel of siblings) {
    if (channel === graph.channel) continue;
    const reference = tracks[ownerId()]?.[channel];
    if (!reference?.length) continue;
    g.strokeStyle = '#91a0b566'; g.lineWidth = 1;
    g.beginPath();
    for (let i = 0; i <= 300; i++) {
      const t = i / 300 * map.end, x = map.x(t), y = map.y(evaluate(reference, t));
      i ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.stroke();
  }
  g.strokeStyle = '#e07b39';
  g.lineWidth = 2;
  g.beginPath();
  for (let i = 0; i <= 300; i++) {
    const t = i / 300 * map.end, x = map.x(t), y = map.y(evaluate(list, t));
    i ? g.lineTo(x, y) : g.moveTo(x, y);
  }
  g.stroke();
  const dot = (p, color, r) => { g.fillStyle = color; g.beginPath(); g.arc(p[0], p[1], r, 0, 7); g.fill(); };
  for (const h of handles()) {
    g.strokeStyle = '#6cf';
    g.beginPath(); g.moveTo(...h.from); g.lineTo(...h.at); g.stroke();
    dot(h.at, '#6cf', 7);
  }
  for (const k of list) dot([map.x(k.t), map.y(k.v)], k === graph.key ? '#fff' : '#e07b39', 7);
}
function handles() {
  const list = curve(), a = graph.key, m = graph.map;
  if (!list || !a || a.mode !== 'bezier') return [];
  const b = list[list.indexOf(a) + 1];
  if (!b) return [];
  const at = i => [m.x(a.t + (b.t - a.t) * a.h[i]), m.y(a.v + (b.v - a.v) * a.h[i + 1])];
  return [{ i: 0, at: at(0), from: [m.x(a.t), m.y(a.v)], a, b }, { i: 2, at: at(2), from: [m.x(b.t), m.y(b.v)], a, b }];
}
// Undo support for every change made inside the Motion Graph and Graph Editor.
function curveEdit() {
  const owner = ownerId(), before = JSON.stringify(tracks[owner] || {});
  return () => {
    const after = JSON.stringify(tracks[owner] || {});
    if (after === before) return;
    const restore = value => () => { tracks[owner] = JSON.parse(value); selectedTimelineKey = null; graph.key = null; applyTime(); drawTimeline(); drawGraph(); };
    history.push(restore(before), restore(after));
  };
}
let finishCurveEdit = null;
function endGraphDrag() {
  graph.drag = null;
  finishCurveEdit?.();
  finishCurveEdit = null;
  drawTimeline(); drawGraph();
}
$('graph').addEventListener('pointerdown', e => {
  const list = curve();
  if (!list) return;
  finishCurveEdit = curveEdit();
  const p = [e.offsetX, e.offsetY], m = graph.map;
  const near = q => Math.hypot(q[0] - p[0], q[1] - p[1]) < 20;
  const h = handles().find(h => near(h.at));
  const k = list.find(k => near([m.x(k.t), m.y(k.v)]));
  if (h) graph.drag = { h, map: m };
  else if (k) { graph.key = k; graph.drag = { k, map: m }; }
  else graph.drag = { scrub: true, map: m };
  $('graph').setPointerCapture(e.pointerId);
  moveGraph(e, true);
});
function moveGraph(e, first) {
  const d = graph.drag;
  if (!d) return;
  const m = d.map, w = $('graph').width, ht = $('graph').height;
  const t = Math.max(0, Math.min(m.end, (e.offsetX - 20) / (w - 40) * m.end));
  const v = m.lo + (ht - 14 - e.offsetY) / (ht - 28) * (m.hi - m.lo);
  if (d.scrub) return setTime(Math.round(t * time.fps) / time.fps);
  if (d.k && !first) {
    const snapped = Math.round(t * time.fps) / time.fps;
    if (!curve().some(k => k !== d.k && Math.abs(k.t - snapped) < 1e-4)) d.k.t = snapped;
    d.k.v = v;
    curve().sort((a, b) => a.t - b.t);
  }
  if (d.h) {
    const { a, b, i } = d.h;
    a.h[i] = Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t || 1)));
    if (Math.abs(b.v - a.v) > 1e-5) a.h[i + 1] = (v - a.v) / (b.v - a.v);
  }
  applyTime();
  drawGraph();
}
$('graph').addEventListener('pointermove', e => moveGraph(e));
$('graph').addEventListener('pointerup', endGraphDrag);
$('graph').addEventListener('pointercancel', endGraphDrag);

// ---------- camera, light, rendering ----------
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bokeh = new BokehPass(scene, camera, { focus: 5, aperture: 0.002, maxblur: 0.012 });
const dofPost = createDofPost(renderer, scene);
// Camera-view blur is staged: edits show only after Update render, so dragging sliders stays smooth.
const viewDof = { applied: null, dirty: false };
const dofSnapshot = s => ({ dof: !!s.dof, focus: s.focus, aperture: s.aperture || 2.8, focal: s.focal || 35 });
const liveDof = () => activeViewportCameraId !== null ? !!viewDof.applied?.dof : cam.dof;
composer.addPass(bokeh);
composer.addPass(new OutputPass());

function applySettings() {
  camera.filmGauge = 36;
  camera.setFocalLength(cam.focal);
  // Exposure triangle, relative to ISO 100, 1/60 s, f/2.8.
  renderer.toneMappingExposure = (cam.iso / 100) * (60 / cam.shutter) * (2.8 / cam.f) ** 2;
  const vd = activeViewportCameraId !== null ? viewDof.applied : null;
  bokeh.uniforms.focus.value = vd ? vd.focus : cam.focus;
  bokeh.uniforms.aperture.value = vd ? bokehAperture(vd.aperture, vd.focal) : bokehAperture(cam.f, cam.focal);
  bokeh.uniforms.maxblur.value = 0.015;
  const a = deg(light.az), e = deg(light.el);
  sun.position.set(Math.cos(e) * Math.sin(a), Math.sin(e), Math.cos(e) * Math.cos(a)).multiplyScalar(12);
  sun.intensity = light.power;
  renderer.shadowMap.enabled = !!prefs.shadows;
  sun.shadow.mapSize.setScalar(exportShadow || (prefs.quality === 'high' ? 1024 : prefs.quality === 'low' ? 256 : 512));
  sun.color.setRGB(1, 1 - 0.12 * light.warmth, 1 - 0.5 * light.warmth);
  sun.shadow.radius = light.soft;
}
function renderFrame() {
  if (renderEngineState.selected === 'filament') {
    syncCameraObject(); syncFilamentCamera(); filamentLiveTick(performance.now());
    if (!busy) {
      // Filament draws the scene underneath; bones, widgets, handles and the mesh being posed go on top.
      const helpers = [gizmoHelper, motionPath.line, motionPath.points, ...cameraObjects().map(o => o.root)];
      drawOverFilament({ renderer, scene, camera, objects, helpers, preview: preview.objects() });
      rigMode.draw(renderer);
      driveMode.draw(renderer); motionEditor.draw(renderer);
    }
    return;
  }
  syncCameraObject();
  applySettings();
  if (liveDof() && renderEngineState.selected !== 'filament') composer.render(); else renderer.render(scene, camera);
  if (!busy) { rigMode.draw(renderer); driveMode.draw(renderer); motionEditor.draw(renderer); }
}
function filamentViewportBounds() {
  if (!window.AndroidFilament) return;
  const r = $('view').getBoundingClientRect();
  const d = window.devicePixelRatio || 1;
  AndroidFilament.setViewportRect(Math.round(r.left*d), Math.round(r.top*d),
    Math.max(1,Math.round(r.width*d)), Math.max(1,Math.round(r.height*d)));
}
function syncFilamentCamera() {
  if (!window.AndroidFilament || renderEngineState.selected !== 'filament') return;
  const eye = camera.getWorldPosition(new THREE.Vector3());
  const direction = camera.getWorldDirection(new THREE.Vector3());
  const target = eye.clone().add(direction.multiplyScalar(10));
  const up = camera.up.clone().applyQuaternion(camera.quaternion);
  const rect = $('view').getBoundingClientRect();
  AndroidFilament.setCamera(eye.x,eye.y,eye.z,target.x,target.y,target.z,
    up.x,up.y,up.z,camera.fov,rect.width/Math.max(1,rect.height),camera.near,camera.far);
}
// ---- Filament link: each object is its own small asset; transforms stream every frame ----
function loadAoOptions() {
  const base = { ao: true, aoIntensity: 1, aoRadius: 0.3, ...LIGHT_DEFAULTS };
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem('anora.filamentAo') || '{}'); } catch {}
  const opts = { ...base, ...saved };
  // First run: pick a look that suits the phone (navigator.deviceMemory is approximate, capped at 8 GB).
  if (!opts.look) applyPreset(opts, presetForDevice(navigator.deviceMemory));
  return opts;
}
const live = { link: null, qualityKey: "", envKey: '', lightKey: '', aoKey: '', nextCheck: 0, opts: loadAoOptions() };
const preview = createFilamentPreview({
  posing: o => rigMode.posing(o, time.playing),
  current: o => filamentLink().isCurrent({ id: String(o.id), name: o.name, root: o.root, visible: true, obj: o }),
});
let liveRootSet = new Set();   // every object root, refreshed by liveEntries(), so signatures skip child assets cheaply
const liveEntries = () => {
  const list = [{ id: 'ground', name: 'Ground', root: ground, visible: ground.visible !== false, obj: null }];
  for (const o of objects) if (o.kind !== 'camera' && o.kind !== 'lamp' && o.root) list.push({ id: String(o.id), name: o.name, root: o.root, visible: shown(o.root) && !objectActions.hides(o) && (busy || !preview.hides(o)), obj: o });
  liveRootSet = new Set(list.map(e => e.root));
  return list;
};
async function exportFilamentObject(entry, { cap }) {
  // Every editor object (and the ground) is exported as one named node in world space. Child objects
  // are their own assets, and editor helpers (gizmos, outlines) never go to Filament.
  scene.updateMatrixWorld(true);
  for (const o of objects) o.root.userData.__liveRoot = true;
  ground.userData.__liveRoot = true;
  let copy;
  try {
    copy = cloneSkeleton(entry.root);
    const strip = [];
    copy.traverse(n => { if (n !== copy && (n.userData?.__liveRoot || n.userData?.helper)) strip.push(n); });
    for (const n of strip) n.removeFromParent();
  } finally {
    for (const o of objects) delete o.root.userData.__liveRoot;
    delete ground.userData.__liveRoot;
  }
  delete copy.userData.__liveRoot;
  entry.root.matrixWorld.decompose(copy.position, copy.quaternion, copy.scale);
  copy.name = liveName(entry.id);
  const snapshot = new THREE.Scene();
  snapshot.add(copy);
  // Poses of animated models are baked into the copy, so no animation clips are sent.
  return new GLTFExporter().parseAsync(snapshot, { binary: true, animations: [], maxTextureSize: cap });
}
function filamentSignatureOf(entry) {
  const animated = entry.obj?.mixer ? ':t' + Math.round(time.t * time.fps) : '';
  return objectSignature(entry.root, animated + (entry.obj?.rig ? rigMode.poseSignature(entry.obj) : ''), node => liveRootSet.has(node));
}
function filamentLink() {
  return live.link ??= createFilamentLink({
    bridge: window.AndroidFilament,
    listObjects: liveEntries,
    signatureOf: filamentSignatureOf,
    matrixOf: e => e.root.matrixWorld.elements,
    exportGlb: exportFilamentObject,
    textureCap: () => textureCapFor(prefs.quality),
    report: say,
  });
}
/**
 * Brings Filament fully up to date. Objects that cannot be loaded are skipped (and named) so one bad object
 * never blocks the rest; strict makes any skipped object an error, for exports that must be complete.
 */
async function syncFilamentScene({ force = false, strict = false } = {}) {
  if (!window.AndroidFilament) throw new Error('Native Filament is available only in the Android app.');
  applySettings();
  scene.updateMatrixWorld(true);
  const { failed } = await filamentLink().syncAll({ force });
  const wanted = liveEntries().filter(e => e.visible).length;
  if (failed.length && (strict || failed.length >= wanted)) {
    throw new Error(`${failed[0].name}: ${failed[0].message}` + (failed.length > 1 ? ` (and ${failed.length - 1} more)` : ''));
  }
  if (failed.length) say(`Filament skipped ${failed.length} object(s), e.g. ${failed[0].name}: ${failed[0].message}`);
  return failed;
}
function pushFilamentAo() {
  if (!window.AndroidFilament || typeof AndroidFilament.setAmbientOcclusion !== 'function') return;
  AndroidFilament.setAmbientOcclusion(!!live.opts.ao, Number(live.opts.aoIntensity), Number(live.opts.aoRadius));
}
function pushFilamentLook() {
  if (!window.AndroidFilament) return;
  if (typeof AndroidFilament.setLook === 'function') AndroidFilament.setLook(...lookArgs(live.opts));
  if (typeof AndroidFilament.setHdriLighting === 'function') AndroidFilament.setHdriLighting(...hdriArgs(live.opts));
}
function applyFilamentLook() { saveFilamentAo(); pushFilamentLook(); }
function saveFilamentAo() {
  try { localStorage.setItem('anora.filamentAo', JSON.stringify(live.opts)); } catch {}
  pushFilamentAo();
}
function pushFilamentEnvironment(force) {
  if (!window.AndroidFilament) return;
  const envKey = [env.name, env.rotation, env.show].join('|');
  if (force || envKey !== live.envKey) {
    live.envKey = envKey;
    if (env.name && env.name !== 'custom') AndroidFilament.setEnvironment(env.name, env.rotation, !!env.show);
  }
  const qualityKey = [prefs.quality, !!prefs.shadows].join('|');
  if (force || qualityKey !== live.qualityKey) {
    live.qualityKey = qualityKey;
    AndroidFilament.setBackground(greyBg.r, greyBg.g, greyBg.b);
    AndroidFilament.setQuality(prefs.quality || 'balanced', !!live.opts.ao, Number(live.opts.aoIntensity) || 1);
    if (typeof AndroidFilament.setShadows === 'function') AndroidFilament.setShadows(!!prefs.shadows);
    pushFilamentAo();
    pushFilamentLook();
  }
}
function filamentLiveTick(now) {
  if (!window.AndroidFilament) return;
  scene.updateMatrixWorld(true);
  preview.update(objects);
  filamentLink().tick(now);
  if (now < live.nextCheck) return;
  live.nextCheck = now + 120;
  const d = sun.position.clone().normalize().negate();
  const lightKey = [d.x, d.y, d.z, sun.intensity, env.intensity, renderer.toneMappingExposure, sun.color.getHex()].map(v => typeof v === 'number' ? v.toFixed(4) : v).join('|');
  if (lightKey !== live.lightKey) { live.lightKey = lightKey; applySettings(); syncFilamentLight(); }
  pushFilamentLamps(false);
  pushFilamentEnvironment(false);
}
/** The editor's lamps as plain numbers for Filament (world position, aim direction, linear colour). */
function filamentLampsJson() {
  const out = [], pos = new THREE.Vector3(), quat = new THREE.Quaternion(), dir = new THREE.Vector3(), col = new THREE.Color();
  for (const o of objects) {
    if (o.kind !== 'lamp' || !o.root.visible) continue;
    o.root.updateWorldMatrix(true, false);
    o.root.getWorldPosition(pos); o.root.getWorldQuaternion(quat);
    dir.set(0, 0, -1).applyQuaternion(quat);
    col.set(o.lamp.color);
    const f = n => Math.round(n * 1e4) / 1e4;
    out.push({ t: o.lamp.type, p: [f(pos.x), f(pos.y), f(pos.z)], d: [f(dir.x), f(dir.y), f(dir.z)], c: [f(col.r), f(col.g), f(col.b)],
      i: f(o.lamp.intensity), r: f(o.lamp.distance || 0), a: f(o.lamp.angle || 35) });
  }
  return out.length ? JSON.stringify(out) : '';
}
function pushFilamentLamps(force) {
  if (!window.AndroidFilament || typeof AndroidFilament.setLamps !== 'function') return;
  const json = filamentLampsJson() + '|' + (prefs.shadows ? 's' : '');
  if (!force && json === live.lampsKey) return;
  live.lampsKey = json;
  AndroidFilament.setLamps(json.slice(0, json.lastIndexOf('|')));
}
function syncFilamentLight() {
  if (!window.AndroidFilament) return;
  pushFilamentLamps(true);
  applySettings();
  const d = sun.position.clone().normalize().negate();
  AndroidFilament.setLighting(d.x, d.y, d.z, sun.color.r, sun.color.g, sun.color.b,
    sun.intensity, env.intensity, renderer.toneMappingExposure);
}
async function setRenderEngine(engine) {
  if (engine === 'advanced') {
    say('Anora Advanced is still under development; Original remains active.');
    return;
  }
  if (engine === 'filament') {
    try {
      say('Preparing scene for Google Filament…');
      let surfaceKind = 'surface';
      try { surfaceKind = localStorage.getItem('anora.filamentSurface') || 'surface'; } catch {}
      if (typeof AndroidFilament?.setSurfaceKind === 'function') AndroidFilament.setSurfaceKind(surfaceKind);
      await syncFilamentScene();
      filamentViewportBounds();
      syncFilamentLight();
      AndroidFilament.setVisible(true);
      pushFilamentEnvironment(true);
      renderer.domElement.style.opacity = '1';
      document.documentElement.classList.add('filament-active');
      document.body.classList.add('filament-active');
      syncFilamentCamera();
      renderEngineState.selected = 'filament';
    } catch (error) {
      if (window.AndroidFilament) AndroidFilament.setVisible(false);
      renderer.domElement.style.opacity = '1';
      document.documentElement.classList.remove('filament-active');
      document.body.classList.remove('filament-active');
      renderEngineState.selected = 'original';
      $('renderEngineLabel').textContent = 'Anora Original';
      try { localStorage.setItem('anora.renderEngine','original'); } catch {}
      say('Filament unavailable: ' + error.message);
      return;
    }
  } else {
    if (window.AndroidFilament) AndroidFilament.setVisible(false);
    renderer.domElement.style.opacity = '1';
    document.documentElement.classList.remove('filament-active');
    document.body.classList.remove('filament-active');
    renderEngineState.selected = 'original';
  }
  try { localStorage.setItem('anora.renderEngine', renderEngineState.selected); } catch {}
  $('renderEngineLabel').textContent = renderEngineState.selected === 'filament' ? 'Google Filament' : 'Anora Original';
  $('renderEnginePad').hidden = true;
  say('Viewport renderer: ' + (renderEngineState.selected === 'filament' ? 'Google Filament' : 'Anora Original'));
}
function showRenderEnginePad() {
  $('renderEnginePad').hidden = false;
  $('renderEnginePad').style.left = '50%';
  $('renderEnginePad').style.top = '50%';
  $('renderEnginePad').style.transform = 'translate(-50%,-50%)';
}
function installRenderEngineGesture() {
  let timer = null, startX = 0, startY = 0, triggered = false;
  const raycaster = new THREE.Raycaster(), point = new THREE.Vector2();
  $('view').addEventListener('pointerdown', e => {
    triggered = false; startX = e.clientX; startY = e.clientY;
    const rect = $('view').getBoundingClientRect();
    point.set(((e.clientX-rect.left)/rect.width)*2-1, -((e.clientY-rect.top)/rect.height)*2+1);
    raycaster.setFromCamera(point,camera);
    const occupied = objects.some(o => shown(o.root) && raycaster.intersectObject(o.root,true).some(h => shown(h.object))) || (ground.visible && raycaster.intersectObject(ground).length);
    if (occupied || gizmo.dragging || rigMode.dragging()) return;
    timer = setTimeout(() => { triggered = true; orbit.enabled = false; showRenderEnginePad(); }, 3000);
  });
  $('view').addEventListener('pointermove', e => {
    if (Math.hypot(e.clientX-startX,e.clientY-startY)>9 && timer) { clearTimeout(timer); timer=null; }
  });
  const release = () => { if(timer) clearTimeout(timer); timer=null; if(triggered) orbit.enabled=true; };
  $('view').addEventListener('pointerup',release);
  $('view').addEventListener('pointercancel',release);
}

function resize(w, h, ratio) {
  ratio = Math.min(ratio, Number(prefs.resolution || 0.8) * (prefs.quality === 'high' ? 1.5 : prefs.quality === 'low' ? 0.75 : 1.15));
  renderer.setPixelRatio(ratio);
  renderer.setSize(w, h, false);
  composer.setPixelRatio(ratio);
  composer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
const renderCover = createRenderCover({ view: $('view'), canvas: renderer.domElement, native: () => window.AndroidRender });
window.anoraRenderPreview = () => renderCover.showResult();
const screenSize = () => {
  const box = $('view').getBoundingClientRect();
  resize(Math.max(1, box.width), Math.max(1, box.height), Math.min(devicePixelRatio, 1.5));
  filamentViewportBounds();
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  drawGraph();
};
addEventListener('resize', screenSize);

// ---------- export ----------
let busy = false;
const canvasBlob = canvas => new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Could not encode PNG')), 'image/png'));
function filamentRenderCamera(width,height) {
  if (!window.AndroidFilament) throw new Error('Native Filament is available only in the Android app.');
  const prepared = prepareRenderCamera(width,height);
  const c = prepared.camera;
  const eye = c.getWorldPosition(new THREE.Vector3());
  const direction = c.getWorldDirection(new THREE.Vector3());
  const target = eye.clone().add(direction.multiplyScalar(10));
  const up = c.up.clone().applyQuaternion(c.quaternion);
  AndroidFilament.setCamera(eye.x,eye.y,eye.z,target.x,target.y,target.z,
    up.x,up.y,up.z,c.fov,width/height,c.near,c.far);
}
async function captureFilamentCanvas(width,height) {
  await syncFilamentScene({ strict: true });
  filamentRenderCamera(width,height);
  // prepareRenderCamera has just set the render camera's exposure.
  const exposure = renderer.toneMappingExposure;
  const d = sun.position.clone().normalize().negate();
  pushFilamentLamps(true);
  AndroidFilament.setLighting(d.x, d.y, d.z, sun.color.r, sun.color.g, sun.color.b, sun.intensity, env.intensity, exposure);
  const encoded = AndroidFilament.captureFrameBase64();
  if (!encoded) throw new Error('Filament frame readback failed or timed out.');
  // Ask the native side for the real surface size; CSS pixels times DPR can be off by one.
  const sourceWidth = AndroidFilament.getCaptureWidth();
  const sourceHeight = AndroidFilament.getCaptureHeight();
  const binary = atob(encoded), raw = new Uint8Array(binary.length);
  for(let i=0;i<binary.length;i++) raw[i]=binary.charCodeAt(i);
  if(raw.length !== sourceWidth*sourceHeight*4) throw new Error('Filament returned an unexpected pixel buffer size.');
  const source = document.createElement('canvas');
  source.width=sourceWidth;source.height=sourceHeight;
  // On the phone this readback already starts at the top row, like a canvas, so no flip: flipping it made Filament
  // images, sequences and videos come out upside down.
  const upright = new Uint8ClampedArray(raw.buffer);
  source.getContext('2d').putImageData(new ImageData(upright,sourceWidth,sourceHeight),0,0);
  const output = document.createElement('canvas');
  output.width=width;output.height=height;
  const context=output.getContext('2d');
  context.drawImage(source,0,0,width,height);
  syncFilamentCamera();
  const prepared=prepareRenderCamera(width,height);
  if(!wantsDof(prepared.settings))return output;
  const hidden=cameraObjects().map(o=>[o.root,o.root.visible]);hidden.forEach(([r])=>r.visible=false);
  try{return dofPost.blurImage({canvas:output,camera:prepared.camera,width,height,settings:{...prepared.settings,focal:prepared.settings.focal||35}});}
  finally{hidden.forEach(([r,v])=>r.visible=v);}
}
function canvasRgbaBottomUp(canvas) {
  const {width,height}=canvas;
  return rgbaToBottomUpBase64(canvas.getContext('2d').getImageData(0,0,width,height).data,width,height);
}
async function exportFilamentImage(catcher) {
  if(catcher) return say('Shadow-catcher export is not yet supported by Filament. Choose Beauty PNG; no other renderer will be substituted.');
  busy=true;hideHelpers();
  try {
    const canvas=await captureFilamentCanvas(1920,1080);
    await saveBlob(await canvasBlob(canvas),'beauty.png');
  } catch(error) { say('Filament image export failed: '+error.message); }
  finally { syncFilamentCamera();showHelpers();busy=false; }
}
const sequenceLabel = (range, count) => count < range.frames
  ? `frames ${range.from}–${range.from + count - 1} (the ZIP limit is 240 frames; you asked for up to ${range.to})`
  : `frames ${range.from}–${range.to} (${count} images)`;
const videoLabel = (range, count, fps) => `frames ${range.from}–${range.to} as ${count} video frames, ${(count / fps).toFixed(1)} s at ${fps} FPS`
  + (count >= 1800 ? ' (cut off at the 1,800-frame limit)' : '');
// One output frame from Filament; with motion blur, several sub-frames spread over the shutter are averaged.
async function captureFilamentFrame(width, height, range, seconds, outFps) {
  const offsets = renderConfig.motionBlur ? blurOffsets(renderConfig.samples, 0.5, Math.round(seconds * outFps)) : [0];
  if (offsets.length === 1) { setTime(seconds); return captureFilamentCanvas(width, height); }
  let acc = null, out = null;
  for (const offset of offsets) {
    renderCover.check();
    setTime(Math.max(range.from / time.fps, Math.min(range.to / time.fps, seconds + offset / outFps)));
    const canvas = await captureFilamentCanvas(width, height), g = canvas.getContext('2d');
    const data = g.getImageData(0, 0, width, height).data;
    acc ||= createAccumulator(data.length, { linear: true }); out ||= canvas;
    acc.add(data);
    await new Promise(r => setTimeout(r, 0));
  }
  const final = new ImageData(acc.result(), width, height);
  out.getContext('2d').putImageData(final, 0, 0);
  return out;
}
async function exportFilamentSequence() {
  const range=resolveRange(renderConfig.range,time.frames),count=Math.min(range.frames,240);
  if(await ask(`Render ${sequenceLabel(range,count)} at 1280×720 using Google Filament?`,['Render','Cancel'])!=='Render')return;
  setPlaying(false);busy=true;hideHelpers();renderCover.begin(count,'filament');
  const files={},old=time.t;
  try {
    for(let i=0;i<count;i++){
      renderCover.check();
      const canvas=await captureFilamentFrame(1280,720,range,(range.from+i)/time.fps,time.fps);
      renderCover.showCanvas(canvas);
      monitor.progress(i+1,count);
      files['frame_'+String(range.from+i).padStart(4,'0')+'.png']=new Uint8Array(await (await canvasBlob(canvas)).arrayBuffer());
      say('Filament rendering '+(i+1)+' / '+count);
      await new Promise(resolve=>setTimeout(resolve,0));
    }
    await saveBlob(new Blob([zipSync(files,{level:0})],{type:'application/zip'}),'frames.zip');
  } catch(error) { renderCover.markFailed();say('Filament sequence export failed: '+error.message); }
  finally { renderCover.end();setTime(old);syncFilamentCamera();showHelpers();busy=false;monitor.progress(); }
}
async function exportFilamentMp4() {
  if(!window.AndroidSaver||typeof AndroidSaver.startVideo!=='function')return say('MP4 export requires the Anora Android video encoder.');
  if(renderConfig.shadowCatcher)return say('Filament shadow-catcher MP4 is not yet supported; disable Shadow catcher. No fallback renderer will be used.');
  const [width,height]=renderConfig.size.split('x').map(Number);
  const fps=Math.max(1,Math.min(60,Number(renderConfig.fps)||30));
  const range=resolveRange(renderConfig.range,time.frames),count=exportFrameCount(range.frames,time.fps,fps);
  if(!renderCameraObject())return say('Add a camera before rendering MP4.');
  if(await ask(`Render ${videoLabel(range,count,fps)} at ${width}×${height} with Google Filament?`,['Render MP4','Cancel'])!=='Render MP4')return;
  setPlaying(false);busy=true;hideHelpers();renderCover.begin(count,'filament');
  const old=time.t;let started=false,failed=null,fast=null;
  try {
    const bitrate=videoBitrate(width,height,fps);
    const config=await fastConfig(width,height,fps,bitrate);
    if(!(config?AndroidSaver.startChunkVideo(width,height,fps):AndroidSaver.startVideo(width,height,fps,bitrate)))throw new Error('Android could not start the MP4 encoder.');
    started=true;
    if(config)fast=createFastVideo(config);
    for(let frame=0;frame<count;frame++){
      renderCover.check();
      monitor.progress(frame+1,count);
      const canvas=await captureFilamentFrame(width,height,range,outputTime(range,frame,time.fps,fps),fps);
      renderCover.showCanvas(canvas);
      if(fast)await fast.addCanvas(canvas);
      else if(!AndroidSaver.addVideoFrame(canvasRgbaBottomUp(canvas)))throw new Error('MP4 encoder rejected frame '+(frame+1)+'.');
      say('Filament MP4 · '+(frame+1)+' / '+count);
      await new Promise(resolve=>setTimeout(resolve,0));
    }
    if(fast)await fast.finish();
    if(!AndroidSaver.finishVideo())throw new Error('MP4 finalization failed.');
    started=false;say('Filament MP4 ready. Choose a location to save it.');
  } catch(error) {
    failed=error;renderCover.markFailed();
    if(fast&&!/cancelled/i.test(error.message))fast.close();
    if(started&&AndroidSaver.cancelVideo)AndroidSaver.cancelVideo();
    say('Filament MP4 export failed: '+error.message);
  } finally {
    renderCover.end();setTime(old);syncFilamentCamera();showHelpers();busy=false;monitor.progress();
  }
  if(!failed)say('Filament MP4 ready. Save it using the Android file picker.');
}

function hideHelpers() {
  editor.exit();
  clearPreview();
  gizmoHelper.visible = false;
  if (motionPath.line) motionPath.line.visible = motionPath.points.visible = false;
}
function showHelpers() {
  gizmoHelper.visible = true;
  if (motionPath.line) motionPath.line.visible = motionPath.points.visible = true;
  screenSize();
  ui();
}
async function exportImage(catcher) {
  if (renderEngineState.selected === 'filament') return exportFilamentImage(catcher);
  busy = true;
  hideHelpers();
  resize(1920, 1080, 1);
  const restore = [], bg = scene.background;
  try {
    if (catcher) {
      scene.background = null;
      renderer.setClearColor(0, 0);
      ground.material = new THREE.ShadowMaterial({ opacity: 0.6 });
      for (const o of objects) for (const m of materialsOf(o)) {
        restore.push([m, m.colorWrite]);
        m.colorWrite = false;
      }
    }
    applySettings();renderFinalFrame(1920,1080);
    const blob = await new Promise(r => renderer.domElement.toBlob(r, 'image/png'));
    if (!blob) throw new Error('Could not encode PNG');
    await saveBlob(blob, catcher ? 'shadow_catcher.png' : 'beauty.png');
  } catch(error) { say('Image export failed: '+error.message); }
  finally {
    if (catcher) {
      ground.material = groundMat;
      scene.background = bg;
      restore.forEach(([m, v]) => m.colorWrite = v);
      renderer.setClearColor(0x000000,1);
    }
    showHelpers();
    busy = false;
  }
}
async function exportSequence() {
  if (renderEngineState.selected === 'filament') return exportFilamentSequence();
  const range = resolveRange(renderConfig.range, time.frames), count = Math.min(range.frames, 240);
  if (await ask(`Render ${sequenceLabel(range, count)} at 1280×720? This can take several minutes.`, ['Render', 'Cancel']) !== 'Render') return;
  setPlaying(false);
  busy = true;
  hideHelpers();
  renderCover.begin(count);
  const files = {}, old = time.t;
  try {
    resize(1280, 720, 1);
    for (let i = 0; i < count; i++) {
      renderCover.check();
      setTime((range.from + i) / time.fps);
      await Promise.all(objects.filter(o => o.video?.seeking).map(o => new Promise(r => {
        o.video.addEventListener('seeked', r, { once: true });
        setTimeout(r, 1000);
      })));
      objects.forEach(o => { if (o.video) o.root.material.map.needsUpdate = true; });
      renderFinalFrame(1280,720);
      renderCover.showCanvas(renderer.domElement);
      const blob=await new Promise(r=>renderer.domElement.toBlob(r,'image/png'));
      if(!blob)throw new Error('PNG encoding failed on frame '+(i+1));
      files['frame_' + String(range.from + i).padStart(4, '0') + '.png'] = new Uint8Array(await blob.arrayBuffer());
      say('Rendering ' + (i + 1) + '/' + count);
      monitor.progress(i + 1, count);
      await new Promise(r => setTimeout(r));
    }
    await saveBlob(new Blob([zipSync(files, { level: 0 })], { type: 'application/zip' }), 'frames.zip');
  } catch(error) { renderCover.markFailed();say('Sequence export failed: '+error.message); }
  finally { renderCover.end();setTime(old);showHelpers();busy=false;monitor.progress(); }
}
const videoBitrate=(width,height,fps)=>Math.max(4000000,Math.min(24000000,Math.round(width*height*fps*0.18)));
function setExportShadow(size){
  exportShadow=size;applySettings();sun.shadow.map?.dispose();sun.shadow.map=null;
}
async function exportMp4() {
  if (renderEngineState.selected === 'filament') return exportFilamentMp4();
  if (!window.AndroidSaver || typeof AndroidSaver.startVideo !== 'function') {
    return say('MP4 export requires the Anora Android video encoder.');
  }
  const [width,height]=renderConfig.size.split('x').map(Number);
  const fps=Math.max(1,Math.min(60,Number(renderConfig.fps)||30));
  const range=resolveRange(renderConfig.range,time.frames),count=exportFrameCount(range.frames,time.fps,fps);
  if (!renderCameraObject()) return say('Add and select a render camera first.');
  if (await ask(`Render ${videoLabel(range,count,fps)} at ${width}×${height} as MP4?`,['Render MP4','Cancel'])!=='Render MP4') return;
  setPlaying(false);
  busy=true;
  hideHelpers();
  renderCover.begin(count);
  const oldTime=time.t, oldPixelRatio=renderer.getPixelRatio(), oldSize=renderer.getSize(new THREE.Vector2());
  const oldBackground=scene.background, oldClearAlpha=renderer.getClearAlpha(), oldClearColor=renderer.getClearColor(new THREE.Color()).clone();
  const shadowRestore=[];
  let started=false, failed=null, fast=null;
  try {
    renderer.setPixelRatio(1);
    renderer.setSize(width,height,false);
    if(renderConfig.shadowCatcher){
      scene.background=null;
      renderer.setClearColor(0x000000,1);
      ground.material=new THREE.ShadowMaterial({opacity:0.65});
      for(const o of objects) for(const m of materialsOf(o)){shadowRestore.push([m,m.colorWrite]);m.colorWrite=false;}
    }
    const bitrate=videoBitrate(width,height,fps);
    const config=await fastConfig(width,height,fps,bitrate);
    if(!(config?AndroidSaver.startChunkVideo(width,height,fps):AndroidSaver.startVideo(width,height,fps,bitrate))) throw new Error('Android could not start the MP4 encoder.');
    started=true;
    if(config)fast=createFastVideo(config);
    let sharp=null,scale=1;
    if(renderConfig.highQuality&&fast&&!renderConfig.motionBlur){
      scale=Math.max(1,Math.min(2,2560/width));
      sharp=Object.assign(document.createElement('canvas'),{width,height}).getContext('2d');
      sharp.imageSmoothingQuality='high';
      renderer.setSize(Math.round(width*scale),Math.round(height*scale),false);
      setExportShadow(2048);
    }
    const gl=renderer.getContext();
    const pixels=new Uint8Array(width*height*4);
    const sampleCount=renderConfig.motionBlur?renderConfig.samples:1;
    const accum=createAccumulator(pixels.length,{linear:true}),finalPixels=new Uint8ClampedArray(pixels.length);
    const base64=bytesToBase64;
    renderTimer.reset();
    for(let frame=0;frame<count;frame++){
      renderCover.check();accum.reset();renderTimer.frame();
      const samples=sampleCount>1?blurOffsets(sampleCount,0.5,frame):[0];
      const direct=fast&&sampleCount===1;
      let lastSig=null,pending=0;
      const flush=()=>{if(pending)renderTimer.run('blend',()=>accum.add(pixels,pending));pending=0;};
      for(const offset of samples){
        time.t=Math.max(range.from/time.fps,Math.min(range.to/time.fps,outputTime(range,frame,time.fps,fps)+offset/fps));
        renderTimer.run('animate',()=>applyTime());
        const anyVideo=objects.some(o=>o.video);
        const sig=anyVideo?null:renderTimer.run('check',()=>sceneSignature(scene));
        if(sig!==null&&sig===lastSig){pending++;continue;}        // the picture would be identical: draw it once
        flush();lastSig=sig;
        for(const o of objects) if(o.video?.seeking) await new Promise(resolve=>{
          const done=()=>resolve();o.video.addEventListener('seeked',done,{once:true});setTimeout(done,700);
        });
        objects.forEach(o=>{if(o.video)o.root.material.map.needsUpdate=true;});
        renderTimer.run('draw',()=>renderFinalFrame(Math.round(width*scale),Math.round(height*scale)));
        if(direct){ // hand the canvas to the encoder before anything yields
          renderCover.showCanvas(renderer.domElement);
          sharp?.drawImage(renderer.domElement,0,0,width,height);
          await fast.addCanvas(sharp?sharp.canvas:renderer.domElement);
          continue;
        }
        renderTimer.run('readback',()=>gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,pixels));
        pending=1;
      }
      if(!direct){
        flush();
        renderTimer.run('blend',()=>accum.result(finalPixels));
        renderCover.showPixels(finalPixels,width,height);
        if(fast)await fast.addPixels(finalPixels);
        else if(!renderTimer.run('encode',()=>AndroidSaver.addVideoFrame(base64(finalPixels))))throw new Error('MP4 encoder rejected frame '+(frame+1)+'.');
      }
      say('Encoding MP4 · '+(frame+1)+' / '+count);
      monitor.progress(frame+1,count);
      await new Promise(resolve=>setTimeout(resolve,0));
    }
    if(fast)await fast.finish();
    if(!AndroidSaver.finishVideo())throw new Error('MP4 finalization failed.');
    started=false;
    say('MP4 encoded'+(fast?' (fast path). ':' (classic path). ')+renderTimer.text()+' Choose a location to save it.');
  } catch(e) {
    failed=e;renderCover.markFailed();
    if(fast && !/cancelled/i.test(e?.message))fast.close();
    if(started && AndroidSaver.cancelVideo) AndroidSaver.cancelVideo();
    say('Video render failed: '+(e?.message||e));
  } finally {
    time.t=oldTime;applyTime();if(exportShadow)setExportShadow(0);
    shadowRestore.forEach(([m,v])=>m.colorWrite=v);
    if(renderConfig.shadowCatcher){ground.material=groundMat;scene.background=oldBackground;renderer.setClearColor(oldClearColor,oldClearAlpha);}
    renderer.setPixelRatio(oldPixelRatio);
    renderer.setSize(oldSize.x,oldSize.y,false);
    renderCover.end();
    showHelpers();
    busy=false;
    monitor.progress();
  }
  if(!failed) say('MP4 ready. Save it using the Android file picker.');
}

async function exportGLB() {
  // Children travel inside their parents, so only top-level objects are handed to the exporter.
  const list = objects.filter(o => o.kind !== 'media' && o.root.visible && !parentOf(o, objects));
  if (!list.length) return say('Nothing to export');
  editor.exit();
  clearPreview();
  const data = await new GLTFExporter().parseAsync(list.map(o => o.root), { binary: true, animations: list.flatMap(o => o.clips) });
  ui();
  await saveBlob(new Blob([data], { type: 'model/gltf-binary' }), 'scene.glb');
}

// ---------- interface ----------
const panel = $('panel');
function el(tag, props = {}) {
  const e = Object.assign(document.createElement(tag), props);
  panel.append(e);
  return e;
}
const title = text => {
  const heading=el('h4',{textContent:text,tabIndex:0,role:'button','aria-expanded':'true'});
  const collapse=()=>{
    const hidden=heading.classList.toggle('collapsed');
    heading.setAttribute('aria-expanded',String(!hidden));
    for(let next=heading.nextElementSibling;next&&next.tagName!=='H4';next=next.nextElementSibling)next.hidden=hidden;
  };
  heading.onclick=collapse;
  heading.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();collapse();}};
  return heading;
};
const note = text => el('div', { textContent: text, style: 'color:#9ab;margin:4px 0' });
const button = (text, fn, on) => el('button', { textContent: text, onclick: fn, className: on ? 'on' : '' });
const toggle = (text, obj, key, after) => button(text, () => { obj[key] = !obj[key]; after?.(); ui(); }, obj[key]);
function slider(text, obj, key, min, max, step, after) {
  const label = el('label', { textContent: text });
  label.className = 'numeric-control';
  const row = document.createElement('div'); row.className = 'numeric-row';
  const precision = Math.min(6, (String(step).split('.')[1] || '').length);
  const clampValue = value => {
    const bounded = Math.max(Number(min), Math.min(Number(max), Number(value)));
    return Number(bounded.toFixed(precision));
  };
  const show = () => { valueButton.textContent = Number(obj[key]).toFixed(precision); };
  const change = delta => { obj[key] = clampValue(Number(obj[key]) + delta * Number(step)); show(); after?.(); };
  const makeStep = (symbol, delta, titleText) => {
    const b = document.createElement('button'); b.className = 'numeric-step'; b.type = 'button';
    b.textContent = symbol; b.title = titleText; b.setAttribute('aria-label', titleText);
    let holdTimer = null, repeatTimer = null, repeated = false;
    const stop = () => { clearTimeout(holdTimer); clearInterval(repeatTimer); holdTimer = repeatTimer = null; };
    b.addEventListener('pointerdown', e => {
      e.preventDefault(); repeated = false;
      holdTimer = setTimeout(() => { repeated = true; change(delta); repeatTimer = setInterval(() => change(delta), 85); }, 360);
      b.setPointerCapture?.(e.pointerId);
    });
    const finish = () => { if (!holdTimer && !repeatTimer) return; const didRepeat = repeated; stop(); if (!didRepeat) change(delta); };
    b.addEventListener('pointerup', finish); b.addEventListener('pointercancel', finish); b.addEventListener('lostpointercapture', finish);
    b.addEventListener('contextmenu', e => e.preventDefault());
    row.append(b); return b;
  };
  makeStep('▼', -1, 'Decrease (hold to repeat)');
  const valueButton = document.createElement('button');
  valueButton.type = 'button'; valueButton.className = 'numeric-value';
  valueButton.title = 'Tap to enter a number';
  valueButton.onclick = () => openNumericPad(obj, key, min, max, step, show, after);
  row.append(valueButton);
  makeStep('▲', 1, 'Increase (hold to repeat)');
  label.append(row); show();
}
function openNumericPad(obj, key, min, max, step, refresh, after) {
  const pad = $('numericPad'), field = $('numericPadValue'), keys = $('numericPadKeys');
  let draft = String(obj[key]);
  field.value = draft; keys.replaceChildren(); pad.classList.add('open');
  const paint = () => field.value = draft || '0';
  const add = value => { if(value==='.' && draft.includes('.')) return; if(value==='−'){if(Number(min)>=0)return;draft=draft.startsWith('-')?draft.slice(1):'-'+draft; } else draft += value; paint(); };
  for (const value of ['7','8','9','4','5','6','1','2','3','−','0','.','⌫','C']) {
    const b=document.createElement('button'); b.type='button'; b.textContent=value;
    b.onclick=()=>{if(value==='⌫')draft=draft.slice(0,-1);else if(value==='C')draft='';else add(value);paint();};
    keys.append(b);
  }
  const close=()=>pad.classList.remove('open');
  $('numericPadCancel').onclick=close;
  $('numericPadApply').onclick=()=>{
    const parsed=Number(draft);
    if(Number.isFinite(parsed) && draft.trim()!==''){
      const decimals=Math.min(6,Math.max((String(step).split('.')[1]||'').length,(draft.split('.')[1]||'').length));
      obj[key]=Number(Math.max(Number(min),Math.min(Number(max),parsed)).toFixed(decimals));
      refresh(); after?.();
    }
    close();
  };
}
function choose(options, current, fn) {
  const s = el('select');
  for (const [value, text] of options) s.add(new Option(text, value));
  s.value = current;
  s.onchange = () => fn(s.value);
  return s;
}

let booleanTarget = 0;
const basePages = {
  Scene(opts = {}) {
    if (!opts.noAdd) {
    title('Add');
    for (const t of ['Cube', 'Sphere', 'Cylinder', 'Cone', 'Torus', 'Prism', 'Plane']) button(t, () => primitive(t));
    button('＋ Light…', showLightModal);
    button('3D file…', () => pickFiles(true, importModel, MODEL_TYPES));
    button('Image plane…', () => pickFiles(false, importImage, ['png','jpg','jpeg','webp','bmp','gif']));
    button('Video plane…', () => pickFiles(false, importVideo, ['mp4','webm','mkv','mov','3gp']));button('＋ Camera',()=>createCamera('Camera'));
    note('For .gltf or .obj, select the model together with its .bin, .mtl and textures.');
    }
    title('Objects');
    for (const o of objects) button(o.name + (o.root.visible ? '' : ' (hidden)'), () => select(o), o === state.selected);
    const o = state.selected;
    if (!o) return;
    title('Selected');
    if (o.kind === 'lamp') lampPanel(o);
    button('Show / hide', () => {
      o.root.visible = !o.root.visible;
      if (o.root.visible) gizmo.attach(o.root); else gizmo.detach();
      ui();
    });
    button('Duplicate', () => duplicate(o));
    button('Delete', () => remove(o));
    title('Transform');
    const transformValues={
      px:o.root.position.x,py:o.root.position.y,pz:o.root.position.z,
      rx:THREE.MathUtils.radToDeg(o.root.rotation.x),ry:THREE.MathUtils.radToDeg(o.root.rotation.y),rz:THREE.MathUtils.radToDeg(o.root.rotation.z),
      sx:o.root.scale.x,sy:o.root.scale.y,sz:o.root.scale.z
    };
    for(const [label,key,axis,min,max,step] of [
      ['Location X','px','position',-1000,1000,.01],['Location Y','py','position',-1000,1000,.01],['Location Z','pz','position',-1000,1000,.01],
      ['Rotation X','rx','rotation',-360,360,.1],['Rotation Y','ry','rotation',-360,360,.1],['Rotation Z','rz','rotation',-360,360,.1],
      ['Scale X','sx','scale',.001,100,.01],['Scale Y','sy','scale',.001,100,.01],['Scale Z','sz','scale',.001,100,.01]
    ]) slider(label,transformValues,key,min,max,step,()=>{
      const component=key[1];
      if(axis==='position')o.root.position[component]=transformValues[key];
      else if(axis==='rotation')o.root.rotation[component]=deg(transformValues[key]);
      else o.root.scale[component]=transformValues[key];
      o.root.updateMatrixWorld(true);
    });
    if (o.clips.length) {
      title('Imported animation');
      choose(o.clips.map((c, i) => [i, c.name || 'Clip ' + (i + 1)]), o.clip, v => {
        o.clip = +v;
        o.mixer.stopAllAction();
        o.mixer.clipAction(o.clips[o.clip]).play();
        time.frames = Math.max(time.frames, Math.ceil(o.clips[o.clip].duration * time.fps));
        setTime(0);
      });
    }
    if (o.video) toggle('Loop video', o.video, 'loop');
  },
  Model() {
    const o = state.selected;
    if (!editable(o)) return note('Select a shape added from the Scene tab.');
    if (!o.root.visible) return note('Show this object first (Scene tab).');
    editor.enter(o);
    title('Select');
    for (const [text, mode] of [['Point', 'vertex'], ['Edge', 'edge'], ['Face', 'face']])
      button(text, () => { editor.setMode(mode); ui(); }, editor.mode === mode);
    button('All', editor.all);
    button('None', editor.none);
    button('Grow', editor.grow);
    button('Edge loop', editor.loopSelect);
    note('Tap to add or remove. Move, turn or size the selection with T R S. On a face, the blue arrow pulls straight out.');
    title('Tools');
    button('Extrude', editor.extrude);
    button('Inset', editor.inset);
    button('Bevel', editor.bevel);
    button('Loop cut', editor.loopCut);
    button('Slice', editor.slice);
    button('Subdivide', () => { const f = editor.faces(); if (!f.size) return say('Select faces first'); editor.run(m => { editor.mode = 'face'; return M.subdivide(m, f); }); ui(); });
    button('Merge', () => { const v = editor.verts(); editor.run(m => M.merge(m, v)); });
    button('Delete faces', () => { const f = editor.faces(); if (!f.size) return say('Select faces first'); editor.run(m => M.deleteFaces(m, f)); });
    title('Polygon limit');
    {
      const faces = o.mesh.f.length, cap = { n: maxFaces() }, st = polyStatus(faces, cap.n);
      note(`${faces.toLocaleString()} of ${cap.n.toLocaleString()} polygons · ${st.text}`).style.color = st.color;
      slider('Polygon limit', cap, 'n', MIN_CAP, MAX_CAP, 1000, () => { setMaxFaces(cap.n); ui(); });
      button('Use the device default limit', () => { setMaxFaces(null); ui(); });
      note('Tools stop instead of crashing when a result would go over the limit. Raise it only if your phone stays smooth; Booleans keep their own 12,000-face limit.');
    }
    title('Boolean');
    const others = objects.filter(x => x !== o && editable(x));
    if (!others.length) return note('Add a second shape (Scene tab), overlap it, then select this one again.');
    if (!others.some(x => x.id === booleanTarget)) booleanTarget = others[others.length - 1].id;
    choose(others.map(x => [x.id, x.name]), booleanTarget, v => booleanTarget = +v);
    for (const [text, op] of [['Subtract', 'subtract'], ['Union', 'union'], ['Intersect', 'intersect']])
      button(text, () => booleanWith(booleanTarget, op));
  },
  Material() {
    title('Environment (HDRI)');
    choose([['studio', 'Studio'], ['sunset', 'Sunset'], ['outdoor', 'Quarry daylight'], ...(env.name === 'custom' ? [['custom', 'Custom']] : [])],
      env.name, v => { if (v !== 'custom') builtinEnvironment(v); });
    button('Load HDRI…', () => pickFiles(false, customEnvironment, ['hdr','exr','png','jpg','jpeg']));
    toggle('Show as background', env, 'show', applyEnvironment);
    slider('Strength', env, 'intensity', 0, 3, 0.05, applyEnvironment);
    slider('Rotation', env, 'rotation', -180, 180, 1, applyEnvironment);
    const o = state.selected;
    if (o?.kind === 'media') return keyPanel({ title, note, button, toggle, slider, choose, panel }, o);
    if (!o) return note('Select a shape or model to edit its material.');
    if (o.kind === 'prim') toggle('Preview on a ball', state, 'preview');
    upgradeMaterials(o);
    const mats = materialsOf(o), m = mats[0];
    if (!m) return;
    const all = fn => () => mats.forEach(x => { fn(x); x.needsUpdate = true; });
    title('Material');
    const hsl = m.color.getHSL({}, THREE.SRGBColorSpace);
    const tint = () => mats.forEach(x => x.color.setHSL(hsl.h, hsl.s, hsl.l, THREE.SRGBColorSpace));
    slider('Colour hue', hsl, 'h', 0, 1, 0.01, tint);
    slider('Colour saturation', hsl, 's', 0, 1, 0.01, tint);
    slider('Colour lightness', hsl, 'l', 0, 1, 0.01, tint);
    const v = { rough: m.roughness, metal: m.metalness, spec: m.specularIntensity ?? 1, normal: m.normalScale?.x ?? 1, glow: m.emissiveIntensity, repeat: m.map?.repeat.x ?? 1 };
    slider('Roughness', v, 'rough', 0, 1, 0.01, all(x => x.roughness = v.rough));
    slider('Metallic', v, 'metal', 0, 1, 0.01, all(x => x.metalness = v.metal));
    slider('Specular', v, 'spec', 0, 1, 0.01, all(x => { if ('specularIntensity' in x) x.specularIntensity = v.spec; }));
    slider('Normal strength', v, 'normal', 0, 3, 0.05, all(x => x.normalScale.set(v.normal, v.normal)));
    slider('Texture tiling', v, 'repeat', 0.5, 8, 0.5, all(x => {
      for (const s of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap']) x[s]?.repeat.set(v.repeat, v.repeat);
    }));
    title('Textures');
    for (const [text, slot] of [['Colour', 'map'], ['Normal', 'normalMap'], ['Roughness', 'roughnessMap'], ['Metallic', 'metalnessMap'], ['Emission', 'emissiveMap']])
      button(text + (m[slot] ? ' ✓' : ''), () => loadMap(slot));
    button('Remove textures', () => {
      all(x => { x.map = x.normalMap = x.roughnessMap = x.metalnessMap = x.emissiveMap = null; x.emissive.set(0); })();
      ui();
    });
    textureTools.page({ title, note, button, toggle, slider, choose }, o);
  },
  Light() {
    slider('Direction', light, 'az', -180, 180, 1);
    slider('Height', light, 'el', 5, 89, 1);
    slider('Intensity', light, 'power', 0, 8, 0.1);
    slider('Warmth', light, 'warmth', 0, 1, 0.05);
    slider('Shadow softness', light, 'soft', 0, 10, 0.5);
    toggle('Ground plane', ground, 'visible');
  },
  Camera() {
    title('Cameras');button('＋ Add camera',()=>createCamera('Camera'));
    const list=cameraObjects();if(!list.length){note('No cameras in this scene.');return;}
    const o=selectedCamera();for(const c of list)button((c.id===renderCameraId?'★ ':'')+c.name,()=>select(c),c===o);
    if(!o)return;title('Camera view');button(activeViewportCameraId===o.id?'Currently in this view':'Enter camera view',()=>cameraView(o));
    if(activeViewportCameraId!==null)button('Exit to free viewport',exitCameraView);
    button('Set as render camera',()=>setRenderCamera(o.id),renderCameraId===o.id);button('Delete camera',()=>remove(o));
    const s=o.cameraSettings||(o.cameraSettings={...cameraDefaults});
    title('Image frame');
    panel.append(choose([['1.7777778','16:9 Landscape'],['1.3333333','4:3'],['1','1:1 Square'],['0.5625','9:16 Portrait']],String(s.aspect||16/9),v=>{s.aspect=Number(v);rebuildCameraGizmo(o);ui();}));
    title('Lens');slider('Focal length (mm)',s,'focal',14,200,1,markDof);
    title('Exposure');slider('ISO',s,'iso',50,1600,50);slider('Shutter (1/x s)',s,'shutter',15,500,5);slider('Aperture f/',s,'aperture',1.4,16,.1,markDof);
    title('Depth of field');toggle('Depth of field',s,'dof',markDof);slider('Focus distance',s,'focus',.5,20,.1,markDof);
    if(activeViewportCameraId!==null)note('In camera view the blur updates when you press Update render (bottom right of the view).');
    note('Camera gizmos are viewport-only guides and are hidden from final renders.');
  },
  Animate() {
    title('Key target');
    choose([['object', 'Selected object'], ['camera', 'Viewport view (not rendered)'], ['light', 'Light']], keyTarget, v => {
      keyTarget = v;
      activeKeyGroup = Object.keys(keyGroups[keyTarget])[0];
      graph.key = null; graph.channel = '';
      ui();
    });
    title('Keying set');
    choose(Object.keys(keyGroups[keyTarget]).map(k => [k, ({transform:'Position / Transform',rotation:'Rotation',scale:'Scale',material:'Material (opacity, roughness, metal, glow, texture scroll)',aim:'Camera aim',lens:'Lens',lighting:'Lighting (light intensity)'})[k] || k]), activeKeyGroup, v => {
      activeKeyGroup = v;
      if (keyTarget === 'object') {
        const mode = ({transform:'translate',rotation:'rotate',scale:'scale'})[v];
        if (mode) gizmo.setMode(mode);
      }
      graph.key = null; graph.channel = '';
      ui();
    });
    button('+ Keyframe · ' + activeKeyGroup, addKey);
    button('Delete selected key', deleteSelectedTimelineKey);
    button('Delete keys at current frame', deleteKeyHere);
    slider('Length (frames)', time, 'frames', 24, Math.max(600, time.frames), 1, syncTimeline);
    title('Animation editors');
    button(graph.on ? 'Close Motion Graph' : 'Open Motion Graph (values over time)', () => { graph.on = !graph.on; ui(); }, graph.on);
    button(graphEditor.isOpen() ? 'Close Graph Editor' : 'Open Graph Editor (easing, interpolation)', () => { graphEditor.toggle(); ui(); }, graphEditor.isOpen());
    button('All timelines…', () => timelinesSheet.open());
    button(motionPath.on ? 'Hide 3D motion path' : 'Show 3D motion path', () => { motionPath.on = !motionPath.on; updateMotionPath(); ui(); }, motionPath.on);
    note('The Motion Graph shares the lower workspace with the compact keyframe strip. Position, rotation and scale are edited independently and combined during playback.');
    const groupChannels = keyGroups[keyTarget]?.[activeKeyGroup] || [];
    const set = Object.keys(tracks[ownerId()] || {}).filter(c => groupChannels.includes(c));
    if (!set.length) return note('No keys in this property group yet. Set a value at a frame and press +Keyframe.');
    if (!set.includes(graph.channel)) { graph.channel = set[0]; graph.key = null; }
    choose(set.map(c => [c, c]), graph.channel, v => { graph.channel = v; graph.key = null; drawGraph(); });
    note('Other axes in this property group appear as muted reference curves. Each axis keeps its own keys and timing.');
    for (const [text, mode] of [['Smooth', 'bezier'], ['Linear', 'linear'], ['Step', 'constant']]) button(text, () => {
      if (!graph.key) return say('Tap a point on the graph first');
      const done = curveEdit();
      graph.key.mode = mode;
      graph.key.h = EASE.slice();
      done();
      applyTime();
      drawGraph();
    });
  },
  Export() {
    button('Image (1080p)', () => exportImage(false));
    button('Shadow catcher PNG', () => exportImage(true));
    button('PNG sequence (zip)', exportSequence);
    button('Model (GLB)', exportGLB);
    note('Save project stores editable primitive meshes and scene transforms in an Anora project file. Imported models and video assets should also be exported separately as GLB or source media.');
  },
};
function frameRangeControls() {
  const now = resolveRange(renderConfig.range, time.frames), shown = { from: now.from, to: now.to };
  let summary;
  const describe = () => {
    const r = resolveRange(renderConfig.range, time.frames);
    summary.textContent = `Renders frames ${r.from} to ${r.to} · ${r.frames} frames · ${(r.frames / time.fps).toFixed(2)} s`;
  };
  slider('From frame', shown, 'from', 0, time.frames, 1, () => { renderConfig.range.from = shown.from; describe(); });
  slider('To frame', shown, 'to', 0, time.frames, 1, () => { renderConfig.range.to = shown.to; describe(); });
  summary = note('');
  describe();
  button('Use whole animation', () => { renderConfig.range = { from: null, to: null }; ui(); });
  note('Applies to MP4 and PNG sequence. For frames past ' + time.frames + ', raise Length (frames) in Animation.');
}
textureTools = createTextureTools({ M, state, say, ui: () => ui(), rebuild, history, dom: renderer.domElement, camera, orbit, gizmo, select, materialsOf, pickFiles, panel,
  hasRig: o => !!o.rig, editable, undo: () => undo(), editorBusy: () => !!editor.op });
cameraJump = createCameraJump({ enter: cameraView, inView: o => activeViewportCameraId === o.id });
const imageMesh = createImageMesh({ M, state, objects, say, pickFiles, newMaterial, shape, add, ui, createCamera, importImageObject });
const keyPanel = createKeyPanel({ say, pickFiles, ui });
const pages = {
  'Material': basePages.Material,
  'Solid': function() {
    title('Viewport display');
    const o = state.selected;
    toggle('Ground plane', ground, 'visible');
    if (o) {
      const mats = materialsOf(o);
      button('Solid shading', () => { mats.forEach(m => { if ('wireframe' in m) m.wireframe = false; }); ui(); });
      button('Wireframe', () => { mats.forEach(m => { if ('wireframe' in m) m.wireframe = true; }); ui(); });
      button('Duplicate object', () => duplicate(o));
      button('Focus selected', () => { const b = new THREE.Box3().setFromObject(o.root); orbit.target.copy(b.getCenter(new THREE.Vector3())); });
    } else note('Select an object in Scene mode to inspect its viewport display.');
    hierarchyPage({ o, objects, api: sceneObjects, select, title, note, button, choose });
  },
  'Edit / Modelling': basePages.Model,
  'Sculpt': function() {
    title('Sculpt workspace');
    note('The current mesh engine does not yet include brush-based sculpting. Draw, Clay, Crease, Smooth and remesh brushes still need to be implemented.');
    note('Use Edit / Modelling for the available polygon selection, extrusion, inset, bevel, loop cut and subdivision tools.');
  },
  'Rigging': function() {
    rigMode.page({ title, note, button, toggle, slider, choose });
    const o = state.selected;
    if (o?.motions?.length > 1) {
      title('Imported motions');
      choose([['', 'Apply a motion…'], ...o.motions.map((m, i) => [String(i), m.name])], '', v => { if (v !== '') sceneObjects.applyMotion(o, +v); });
    }
  },
  'Motion Tracking': function() {
    title('Camera tracking');
    button('Import footage…', () => pickFiles(false, importVideo, ['mp4','webm','mkv','mov','3gp']));
    note('Footage can currently be placed as a video plane in the 3D scene.');
    title('Tracking workflow');
    note('Feature tracking, camera solving, lens calibration and cleanup are not yet implemented. This panel is reserved for that workflow.');
  },
  'Animation': basePages.Animate,
  'Render': function() {
    title('Viewport render engine');
    note('Active engine: ' + (renderEngineState.selected === 'filament' ? 'Google Filament' : 'Anora Original'));
    button('Choose viewport render engine',showRenderEnginePad);
    if (renderEngineState.selected === 'filament') {
      note('Filament follows the editor live: moving, animating, lights, camera and HDRI update as you work. Material, normal-map and mesh edits re-send only the object you changed, a moment after you stop.');
      toggle('Ambient occlusion',live.opts,'ao',saveFilamentAo);
      if (live.opts.ao) { slider('AO strength',live.opts,'aoIntensity',0,4,0.1,saveFilamentAo); slider('AO radius',live.opts,'aoRadius',0.05,1,0.05,saveFilamentAo); }
      lookControls({ title, note, button, toggle, slider, choose }, live.opts, applyFilamentLook, n => panel.append(n), ui);
      note('Surface mode (applies after restarting the app)');
      panel.append(choose([['surface','Fast · SurfaceView'],['texture','Compatible · TextureView']],(()=>{try{return localStorage.getItem('anora.filamentSurface')||'surface'}catch{return 'surface'}})(),v=>{try{localStorage.setItem('anora.filamentSurface',v)}catch{}}));
      button('Reload Filament scene',()=>syncFilamentScene({force:true}).then(syncFilamentLight).catch(e=>say('Filament refresh failed: '+e.message)));
    }
    title('Active render camera');const list=cameraObjects();
    if(!list.length){note('Rendering is disabled until a camera is added.');button('＋ Add camera',()=>createCamera('Camera'));return;}
    const active=renderCameraObject();panel.append(choose(list.map(c=>[c.id,c.name]),active.id,v=>setRenderCamera(v)));
    note('All final output is rendered through this active camera. Camera gizmos and viewport controls are excluded.');
    button('Enter active camera view',()=>cameraView(active));if(activeViewportCameraId!==null)button('Exit camera view',exitCameraView);
    title('Frame range');
    frameRangeControls();
    title('Video output · MP4');
    note('Frame rate');panel.append(choose([[12,'12 FPS'],[24,'24 FPS'],[25,'25 FPS'],[30,'30 FPS'],[48,'48 FPS'],[60,'60 FPS']],renderConfig.fps,v=>renderConfig.fps=Number(v)));
    note('Output aspect ratio / resolution');panel.append(choose([['1280x720','16:9 · 720p'],['1920x1080','16:9 · 1080p'],['720x1280','9:16 · 720p'],['1080x1080','1:1 · 1080'],['960x720','4:3 · 720p']],renderConfig.size,v=>renderConfig.size=v));
    if(window.AndroidRender&&!AndroidRender.canOverlay())button('Allow floating render monitor (over other apps)',()=>AndroidRender.askOverlay());
    note('Renders keep going if you leave Anora; a notification shows progress and opens the finished render.');
    toggle('Motion blur',renderConfig,'motionBlur');
    toggle('High quality MP4 (slower)',renderConfig,'highQuality');
    if(renderConfig.motionBlur){note('Blur samples per frame (more = smoother, slower)');panel.append(choose(SAMPLE_CHOICES.map(n=>[n,n+' samples']),renderConfig.samples,v=>renderConfig.samples=Number(v)));}
    toggle('Shadow catcher output',renderConfig,'shadowCatcher');
    note('Light catcher: not yet supported by Anora’s current WebGL render pipeline. It is intentionally not exposed as a working control.');
    button('Render animation · MP4',exportMp4,true);
    note('Video export is limited to 1,800 frames per render. Longer scenes can be rendered in sections.');
    title('Still and image sequence');
    button('Render still image (1080p)',()=>exportImage(false));button('Shadow catcher PNG',()=>exportImage(true));button('PNG sequence (ZIP)',exportSequence);
    title('Lighting');note('Use Material mode for environment lighting controls.');
  },
  'Lighting': function() { basePages.Scene({ noAdd: true }); title('Lighting'); basePages.Light(); title('Camera'); basePages.Camera(); },
  'Image to Mesh': function() { imageMesh.page({ title, note, button, toggle, slider, choose }); }
};
$('renderEngineLabel').textContent = renderEngineState.selected === 'filament' ? 'Google Filament' : 'Anora Original';
$('renderEngineClose').addEventListener('click', () => $('renderEnginePad').hidden = true);
for (const b of $('renderEnginePad').querySelectorAll('[data-engine]')) {
  b.addEventListener('click', () => setRenderEngine(b.dataset.engine));
}
installRenderEngineGesture();

for (const name of Object.keys(pages)) {
  const b = document.createElement('button');
  b.textContent = name;
  b.onclick = () => {
    if (state.tab === name) panel.hidden = !panel.hidden;
    else { state.tab = name; panel.hidden = false; panel.scrollTop = 0; }
    ui();
  };
  $('tabs').append(b);
  $('modeSelect').add(new Option(name,name));
}
$('modeSelect').onchange=e=>{state.tab=e.target.value;panel.hidden=false;panel.scrollTop=0;ui();};
for(const b of $('quickModes').children)b.onclick=()=>{state.tab=b.dataset.quick;panel.hidden=false;ui();};
function toggleVisible(o){
  const before=o.root.visible;const apply=v=>()=>{o.root.visible=v;ui();};
  apply(!before)();history.push(apply(before),apply(!before));
}
function renderScenePanel(){
  renderTree({host:$('sceneObjects'),objects,state,select:o=>{if(!multi.tap(o))select(o);},marked:o=>multi.has(o),toggleVisible,setParent:sceneObjects.setParent,say,redraw:renderScenePanel,hold:o=>objectActions.menu(o)});
  const floor=document.createElement('button');floor.textContent=ground.visible?'▭ Ground':'▭ Ground (hidden)';floor.style.width='100%';
  floor.onclick=()=>objectActions.groundProperties();longPress(floor,()=>objectActions.menu(ground));
  $('sceneObjects').append(floor);
  const host=$('scenePanel');host.querySelectorAll('.iso').forEach(n=>n.remove());
  const extra=document.createElement('div');extra.className='iso';objectActions.panel(extra);if(extra.childElementCount)host.prepend(extra);
}
$('sceneAddCube').onclick=()=>primitive('Cube');
$('sceneAddSphere').onclick=()=>primitive('Sphere');
for(const b of document.querySelectorAll('#scenePanel [data-add]'))b.onclick=()=>primitive(b.dataset.add);
$('sceneAddCamera').onclick=()=>createCamera('Camera');
$('sceneAddLight').onclick=showLightModal;
$('sceneImport').onclick=()=>pickFiles(true,importModel,MODEL_TYPES);
$('sceneAddGroup').onclick=()=>sceneObjects.group(state.selected&&state.selected.kind!=='camera'?[state.selected]:[]);
let timelineExpanded = false;
let timelineDrag = null;
function setTimelineExpanded(expanded, height) {
  timelineExpanded = !!expanded;
  document.body.classList.toggle('timeline-expanded', timelineExpanded);
  if(!timelineExpanded && $('keyActions')) $('keyActions').hidden=true;
  const h = timelineExpanded ? Math.max(126, Math.min(innerHeight * .48, Number(height) || 138)) : 44;
  document.documentElement.style.setProperty('--timeline-height', h + 'px');
  if (graph.on) drawGraph();
  screenSize();
}
$('timeToggle').onclick = () => setTimelineExpanded(!timelineExpanded);
$('time').addEventListener('pointerdown', e => {
  if (e.target.closest('button,input,select,canvas')) return;
  const box=$('time').getBoundingClientRect();
  timelineDrag={startY:e.clientY,startHeight:box.height,pointerId:e.pointerId};
  $('time').setPointerCapture(e.pointerId);
  e.preventDefault();
});
$('time').addEventListener('pointermove', e => {
  if(!timelineDrag || timelineDrag.pointerId!==e.pointerId) return;
  const height=Math.max(44,Math.min(innerHeight*.48,timelineDrag.startHeight+timelineDrag.startY-e.clientY));
  setTimelineExpanded(height>58,height);
});
const stopTimelineDrag=()=>{timelineDrag=null;};
$('time').addEventListener('pointerup',stopTimelineDrag);
$('time').addEventListener('pointercancel',stopTimelineDrag);
setTimelineExpanded(false);
function ui() {
  const scroll = panel.scrollTop;
  if (editor.o && (state.tab !== 'Edit / Modelling' || editor.o !== state.selected)) {
    editor.exit();
    if (state.selected) gizmo.attach(state.selected.root);
  }
  syncPreview();
  textureTools?.sync();
  panel.replaceChildren();
  for (const b of $('tabs').children) b.className = b.textContent === state.tab ? 'on' : '';
  $('modeSelect').value=state.tab;
  for(const b of $('quickModes').children)b.classList.toggle('on',b.dataset.quick===state.tab);
  pages[state.tab]();
  if (rigMode.sync()) gizmo.detach();
  else if (!gizmo.object && state.selected?.root.visible && !editor.o) gizmo.attach(state.selected.root);
  renderScenePanel();
  dofButton();
  panel.scrollTop = scroll;
  document.body.classList.toggle('nopanel', panel.hidden);
  for (const b of $('tsr').children) b.className = b.dataset.mode === gizmo.mode ? 'on' : '';
  syncTimeline();
  drawTimeline();
  $('time').style.display = 'flex';
  document.body.classList.toggle('timeline-expanded', timelineExpanded);
  document.body.classList.toggle('graph-open', graph.on);
  drawGraph();
  screenSize();
}


// ---------- Anora v04 home, projects and preferences ----------
const homeScreen = $('homeScreen');
function homeView(section='main') {
  state.home = true;
  homeScreen.hidden = false;
  $('homeMain').hidden = section !== 'main';
  $('homeSettings').hidden = section !== 'settings';
  document.body.classList.add('atHome');
  $('homebtn').textContent = '⌂ Home';
  setPlaying(false);
  if (section === 'main') renderRecentProjects();
}
function editorView() {
  state.home = false;
  homeScreen.hidden = true;
  document.body.classList.remove('atHome');
  screenSize();
  ui();
}
// Android keeps projects as files in private storage; a plain browser falls back to localStorage.
const projects = createProjectStore({ android: window.AndroidProjects, local: (() => { try { return window.localStorage; } catch { return null; } })() });
try { projects.migrate(); } catch (e) { console.warn('Project migration skipped', e); }
function projectSnapshot() {
  const library=textureLibrary();
  const data={
    format:'anora-project', version:5, animation:snapshotTracks(), name:state.projectName, savedAt:new Date().toISOString(),
    settings:{ground:{...groundSettings,visible:ground.visible},light:{...light},camera:{...cam},environment:{...env},time:{t:time.t,fps:time.fps,frames:time.frames},renderCameraId},
    objects:objects.filter(o=>o.kind!=='media').map(o=>o.kind==='model'||o.kind==='group'?({...sceneObjects.pack(o,library),drive:driveMode.save(o)}):o.kind==='lamp'?({...sceneObjects.common(o),kind:'lamp',id:o.id,name:o.name,lamp:packLamp(o),position:o.root.position.toArray(),quaternion:o.root.quaternion.toArray()}):o.kind==='camera'?({
      ...sceneObjects.common(o),kind:'camera',id:o.id,name:o.name,position:o.root.position.toArray(),quaternion:o.root.quaternion.toArray(),isRenderCamera:o.id===renderCameraId,cameraSettings:{...(o.cameraSettings||cameraDefaults)}
    }):({
      ...sceneObjects.common(o),kind:'prim',id:o.id,name:o.name,mesh:M.clone(o.mesh),rig:rigMode.save(o),drive:driveMode.save(o),imageMesh:imageMesh.pack(o),tex:textureTools.pack(o),
      position:o.root.position.toArray(),rotation:o.root.rotation.toArray(),scale:o.root.scale.toArray(),
      material: {color:o.root.material.color?.getHex?.() ?? 0xc8c8c8,roughness:o.root.material.roughness ?? .4,metalness:o.root.material.metalness ?? 0}
    }))
  };
  data.textures=library.textures;
  return data;
}
async function saveAnoraProject(download=true) {
  const data=projectSnapshot();
  const skipped=objects.filter(o=>o.kind==='media').length;
  const json=JSON.stringify(data);
  let stored = true;
  if (prefs.remember) stored = projects.save(data).ok;
  if (!stored) say('Could not keep this project on the device. Use Save to export the project file.');
  if (stored || download) { savedStep = history.done[history.done.length - 1]; unsavedSince = null; }
  if (download) await saveBlob(new Blob([json],{type:'application/json'}),(data.name||'Anora-Project').replace(/[^a-z0-9_-]/gi,'_')+'.anora.json');
  else if (stored) say('Project saved on this device');
  renderRecentProjects();
  if(skipped) say('Saved. '+skipped+' image/video plane(s) are not embedded; add those again after opening.');
}
function restoreProject(data) {
  objectActions.exit();
  if (!data || data.format!=='anora-project' || !Array.isArray(data.objects)) throw new Error('This is not a valid Anora project file');
  sceneObjects.flatten();
  for (const o of [...objects]) detach(o);
  const images=new Map();
  renderCameraId=null;activeViewportCameraId=null;cameraBookmark=null;
  history.done.length=0; history.undone.length=0;
  const restored = [];
  let restoredRenderCameraId = null;
  const idMap = new Map();
  for (const item of data.objects) {
    if(item.kind==='model'||item.kind==='group'){const o=sceneObjects.unpack(item,data.textures||{},images);idMap.set(String(item.id),o.id);restored.push(o);continue;}
    if(item.kind==='lamp'){const l=createLamp_(item.lamp.type,{...item.lamp,position:item.position,quaternion:item.quaternion});if(item.name)l.name=item.name;idMap.set(String(item.id),l.id);restored.push(l);continue;}
    if(item.kind==='camera'){const c=createCamera(item.name||'Camera');if(item.name)c.name=item.name;c.root.position.fromArray(item.position||[3,2.4,5]);c.root.quaternion.fromArray(item.quaternion||[0,0,0,1]);idMap.set(String(item.id),c.id);c.cameraSettings={...cameraDefaults,...item.cameraSettings};rebuildCameraGizmo(c);if(item.isRenderCamera)restoredRenderCameraId=c.id;restored.push(c);continue;}
    const material=newMaterial();
    if(item.material){material.color.setHex(item.material.color);material.roughness=item.material.roughness;material.metalness=item.material.metalness;}
    const built=shape(item.mesh,material);
    const o=add(built.mesh,'prim',item.name||'Mesh');
    if(item.name)o.name=item.name;
    Object.assign(o,{mesh:M.clone(item.mesh),faceOfTri:built.faceOfTri});
    idMap.set(String(item.id),o.id);
    o.root.position.fromArray(item.position||[0,0,0]);
    o.root.rotation.fromArray(item.rotation||[0,0,0]);
    o.root.scale.fromArray(item.scale||[1,1,1]);
    rigMode.load(o,item.rig);
    if(item.imageMesh)imageMesh.unpack(o,item.imageMesh);
    if(item.tex)textureTools.unpack(o,item.tex);
    restored.push(o);
  }
  sceneObjects.relink(data.objects, idMap);
  // Car drivers name other objects, so they are linked once everything exists again.
  for (const item of data.objects) if (item.drive) driveMode.load(objects.find(o => o.id === idMap.get(String(item.id))), item.drive, idMap);
  if(data.settings){Object.assign(light,data.settings.light||{});Object.assign(cam,data.settings.camera||{});Object.assign(env,data.settings.environment||{});Object.assign(time,data.settings.time||{});}
  renderCameraId=restoredRenderCameraId??cameraObjects()[0]?.id??null;
  renderConfig.range={from:null,to:null};
  const {visible:floorShown=true,...floor}=data.settings?.ground||{};Object.assign(groundSettings,groundDefaults,floor);ground.visible=floorShown;applyGround();
  state.projectName=data.name||'Imported Project';
  // The permanent scene camera is not project content; an empty project still needs a starter mesh.
  if(!cameraObjects().length)createCamera('Camera');
  if(!restored.some(o=>o.kind!=='camera'))restored.push(primitive('Cube'));
  restoreTracks(data.animation, idMap);
  history.done.length=0; history.undone.length=0;
  select(restored[0]); applyTime(); applySettings(); editorView(); say('Opened '+state.projectName);
}
function renderRecentProjects() {
  const host=$('recentProjects'); host.replaceChildren();
  const items=projects.list();
  if(!items.length){const p=document.createElement('div');p.className='homecard';p.textContent='No saved projects yet. Create a project and save it to see it here.';host.append(p);return;}
  for(const item of items.slice(0,8)){
    const row=document.createElement('div');row.className='projectrow';
    const info=document.createElement('div');info.textContent=item.name||'Untitled Project';
    const small=document.createElement('small');small.textContent=item.savedAt?new Date(item.savedAt).toLocaleString():'Saved on this device';info.append(small);
    const actions=document.createElement('div');const open=document.createElement('button');open.textContent='Open';open.onclick=()=>{try{restoreProject(projects.load(item.id))}catch(e){say(e.message)}};
    const del=document.createElement('button');del.textContent='×';del.title='Remove from recent';del.onclick=()=>{projects.remove(item.id);renderRecentProjects()};
    actions.append(open,del);row.append(info,actions);host.append(row);
  }
}
function newAnoraProject() {
  // Avoid native prompt(): Android WebView may not provide a JavaScript dialog handler.
  // Keep the dedicated scene camera; clear only user-created content.
  sceneObjects.flatten();
  for (const o of [...objects]) if (o.kind !== 'camera') detach(o);
  history.done.length=0; history.undone.length=0;
  restoreTracks({});
  time.t=0;time.frames=120;renderConfig.range={from:null,to:null};
  state.projectName='Untitled Project';
  state.selected=null;
  primitive('Cube');
  history.done.length=0; history.undone.length=0;
  editorView();
  say('New scene created — Cube is ready');
}
function openAnoraProject() {
  pickFiles(false,async ([file])=>{
    if(!file.name.toLowerCase().endsWith('.json')) throw new Error('Choose an .anora.json project file');
    const data=JSON.parse(await file.text());restoreProject(data);
    if(prefs.remember)projects.save(data);
  });
}
function showPreferences() {
  $('qualityPref').value=prefs.quality;
  $('shadowPref').checked=!!prefs.shadows;
  $('dprPref').value=String(prefs.resolution);
  $('diagnosticsPref').checked=!!prefs.diagnostics;
  $('autosavePref').checked=!!prefs.remember;
  homeView('settings');
}
$('homebtn').onclick=()=>homeView('main');
$('newProject').onclick=newAnoraProject;
$('newScene').onclick=newAnoraProject;
$('openProject').onclick=openAnoraProject;
$('openProject2').onclick=openAnoraProject;
$('settingsBtn').onclick=showPreferences;
$('settingsBack').onclick=()=>homeView('main');
$('savePrefs').onclick=()=>{
  prefs.quality=$('qualityPref').value;prefs.shadows=$('shadowPref').checked;
  prefs.resolution=$('dprPref').value;prefs.diagnostics=$('diagnosticsPref').checked;
  prefs.remember=$('autosavePref').checked;
  localStorage.setItem('anora.v04.preferences',JSON.stringify(prefs));
  screenSize();applySettings();homeView('main');say('Preferences applied');
};
window.anoraHandleBack=()=>{if(!state.home){homeView('main');return true;}return false;};

// ---------- quick buttons and stats ----------
for (const b of $('tsr').children) b.onclick = () => {
  if (!b.dataset.mode) return addKey();
  gizmo.setMode(b.dataset.mode);
  rigMode.setGizmoMode(b.dataset.mode);
  ui();
};
$('undo').onclick = undo;
$('redo').onclick = redo;

$('saveproject').onclick = () => saveAnoraProject(true);
$('addquick').onclick = () => primitive('Cube');
$('paneltoggle').onclick = () => { panel.hidden = !panel.hidden; screenSize(); };
const left = [...document.querySelectorAll('#lefttools button[data-mode]')];
for (const b of left) b.onclick = () => { setTransformMode(b.dataset.mode); rigMode.setGizmoMode(b.dataset.mode); ui(); };
document.querySelector('#lefttools button:first-child').onclick = () => {
  if (state.selected) gizmo.attach(state.selected.root);
  say('Object selection active');
};
window.addEventListener('resize', () => { if(!state.home) screenSize(); });

// ---------- health overlay (modules/monitor.js + monitor-ui.js) ----------
let webBattery = null;
navigator.getBattery?.().then(b => webBattery = b);
let glLost = false, savedStep, unsavedSince = null;
renderer.domElement.addEventListener('webglcontextlost', () => { glLost = true; });
renderer.domElement.addEventListener('webglcontextrestored', () => { glLost = false; });
function deviceReadings() {
  if (window.AndroidDevice) return JSON.parse(AndroidDevice.read());
  return webBattery ? { battery: Math.round(webBattery.level * 100), charging: webBattery.charging } : null;
}
function sceneReadings() {
  let tris = 0, verts = 0, meshes = 0, hidden = 0, heaviest = null, keys = rigMode.keyTimes().length;
  const materials = new Set();
  for (const o of objects) {
    if (o.kind === 'camera' || o.kind === 'lamp') continue;
    if (!o.root.visible) { hidden++; continue; }
    let own = 0;
    eachOwn(o.root, c => {
      if (!c.isMesh || c.userData.helper || !c.geometry.attributes.position) return;
      own += (c.geometry.index?.count ?? c.geometry.attributes.position.count) / 3;
      verts += c.geometry.attributes.position.count;
      meshes++;
      for (const m of [].concat(c.material)) materials.add(m);
    });
    tris += own;
    keys += o.clips?.length || 0;
    if (!heaviest || own > heaviest.tris) heaviest = { name: o.name, tris: own };
  }
  for (const channels of Object.values(tracks)) for (const list of Object.values(channels)) keys += list.length;
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  return {
    objects: objects.length, hidden, tris, verts, meshes, materials: materials.size, heaviest, keys,
    textures: renderer.info.memory.textures, cameras: cameraObjects().length, shadowsOff: !prefs.shadows,
    timeline: `${time.frames} frames · ${time.fps} fps`, viewport: `${size.x} × ${size.y}`,
  };
}
function monitorReadings() {
  const step = history.done[history.done.length - 1];
  if (step === savedStep || !step) unsavedSince = null;
  else unsavedSince ??= performance.now();
  const filament = renderEngineState.selected === 'filament';
  return {
    scene: sceneReadings(), tab: state.tab, dof: cam.dof, shadows: !!prefs.shadows, quality: prefs.quality, busy, glLost,
    engine: filament ? 'Filament · ' + (window.AndroidFilament?.getInfo?.() || '') : 'Anora Original',
    unsavedMinutes: unsavedSince === null ? 0 : (performance.now() - unsavedSince) / 60000,
  };
}
let nativeStart = 0;
const monitor = createMonitor({ host: $('stats'), renderActions: { conceal: () => renderCover.toggleConceal(), concealed: () => renderCover.isConcealed(), cancel: () => { renderCover.cancel(); say('Cancelling render…'); } }, probe: monitorReadings, device: deviceReadings,
  enabled: () => !!prefs.diagnostics && !state.home });
{
  const baseProgress = monitor.progress.bind(monitor);
  monitor.progress = (done, total) => {
    baseProgress(done, total);
    try {
      if (!window.AndroidRender || !total) return;
      if (done <= 1) nativeStart = performance.now();
      const sec = done > 1 ? (performance.now() - nativeStart) / 1000 / (done - 1) * (total - done) : 0;
      AndroidRender.progress(done, total, sec >= 60 ? Math.ceil(sec / 60) + ' min' : sec >= 1 ? Math.ceil(sec) + ' s' : '');
    } catch { /* not in the Android app */ }
  };
}

// ---------- start ----------
// Never block the Android WebView startup on an optional HDR environment asset.
// The editor and scene must become usable even when HDR loading is slow or unavailable.
// Register the camera rig as a genuine scene object so it can be selected, transformed and keyed.
const cameraSceneObject=createCamera('Camera');
cameraSceneObject.root.position.set(3,2.4,5);
// A camera looks down -Z. Object3D.lookAt on a Group would point +Z at the target instead.
cameraSceneObject.root.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(cameraSceneObject.root.position,new THREE.Vector3(0,.8,0),cameraSceneObject.root.up));cameraSceneObject.root.updateMatrixWorld(true);
renderCameraId=cameraSceneObject.id;
history.done.length = 0;
screenSize();
let last = performance.now();
homeView('main');
renderer.setAnimationLoop(now => {
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  if (busy) return;
  monitor.frame();
  if (time.playing) {
    const end = time.frames / time.fps;
    time.t += dt;
    if (time.t >= end) time.t %= end;
    applyTime();
    syncTimeline();
    if (graph.on) drawGraph();
  }
  orbit.update();syncCameraObject();renderFrame();
});
builtinEnvironment('studio').catch(e => say('Studio environment unavailable; using default lighting.'));
window.studio = { rigMode, objects, state, time, tracks, cam, select, primitive, booleanWith, addKey, setTime, undo, redo, editor, gizmo, camera, history, M };
