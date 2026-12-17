// Chroma key for image and video planes, modelled on the Corridor Key workflow: a key colour, an optional alpha HINT
// (rough matte from hint frames), a refined matte (clip, gamma, grow/shrink, feather, despeckle), despill with luminance
// restore, edge decontamination, and inspection views (matte in black and white, foreground, comparison over a checkerboard).
// The built-in engine is classical (runs live on the GPU, offline). It is shaped so a neural Corridor Key model can later
// replace `rawAlpha` without changing the controls.
//
// This file: the math twice (JS reference for tests and for building hints, GLSL for the live view) and the material hook.
import * as THREE from '../../lib/three.module.js';

export const KEY_DEFAULTS = {
  on: false,
  key: [0.0, 0.8, 0.2],        // key colour, display (sRGB) 0..1
  tolerance: 0.14,             // chroma distance below which a pixel is fully background
  softness: 0.12,              // width of the soft transition
  hintStrength: 0.8,           // how much a hint overrides the raw key (0 = ignore hint)
  clipBlack: 0.0, clipWhite: 1.0, matteGamma: 1.0,
  grow: 0,                     // px; negative shrinks
  feather: 0,                  // px blur on the matte
  despeckle: 0,                // 0 = off; removes isolated specks
  despill: 0.8, spillMode: 0.5, // spill: 0 = average of the other channels, 1 = their maximum
  lumaRestore: 0.5,            // gives back the brightness that despill removed
  decontaminate: 0.6,          // removes key colour mixed into semi-transparent edges
  inputGamma: 1.0,
  view: 0                      // see VIEWS
};
export const VIEWS = ['Final', 'Matte (black and white)', 'Foreground', 'Original', 'Over checkerboard', 'Hint', 'Spill'];

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / ((b - a) || 1e-6))); return t * t * (3 - 2 * t); };
const clamp01 = v => Math.min(1, Math.max(0, v));
const chroma = c => [-0.1687 * c[0] - 0.3313 * c[1] + 0.5 * c[2], 0.5 * c[0] - 0.4187 * c[1] - 0.0813 * c[2]]; // Cb, Cr
const dominant = k => (k[1] >= k[0] && k[1] >= k[2]) ? 1 : (k[2] >= k[0] && k[2] >= k[1]) ? 2 : 0;

/** Raw (unrefined) alpha of a display-space colour against the key. 0 = key colour, 1 = foreground. */
export function rawAlpha(c, p) {
  const a = chroma(c), b = chroma(p.key);
  const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
  return smooth(p.tolerance, p.tolerance + p.softness, d);
}
/** Despill: pulls the dominant key channel down to a limit made from the other two. Returns [rgb, amountRemoved]. */
export function despill(c, p) {
  const d = dominant(p.key), o = [0, 1, 2].filter(i => i !== d);
  const avg = (c[o[0]] + c[o[1]]) / 2, mx = Math.max(c[o[0]], c[o[1]]);
  const limit = avg + (mx - avg) * p.spillMode;
  const out = c.slice(), removed = Math.max(0, c[d] - limit) * p.despill;
  out[d] = c[d] - removed;
  for (const i of o) out[i] = clamp01(out[i] + removed * 0.5 * p.lumaRestore);
  return [out, removed];
}
/** Whole pipeline for one pixel (no neighbourhood operations). hint: 0..1 or undefined. */
export function keyPixel(rgb, p, hint) {
  const g = rgb.map(v => Math.pow(clamp01(v), 1 / p.inputGamma));
  let a = rawAlpha(g, p);
  if (hint !== undefined) {
    const h = clamp01(hint);
    if (h <= 0.02) a = a * (1 - p.hintStrength);
    else if (h >= 0.98) a = a + (1 - a) * p.hintStrength;
  }
  a = clamp01((a - p.clipBlack) / ((p.clipWhite - p.clipBlack) || 1e-6));
  a = Math.pow(a, 1 / p.matteGamma);
  let [fg] = despill(g, p);
  if (a < 0.999 && p.decontaminate > 0) {
    const k = p.key, inv = 1 - a;
    fg = fg.map((v, i) => clamp01((v - inv * k[i] * p.decontaminate) / Math.max(a, 0.05)));
  }
  return { alpha: a, fg };
}

/** Learns the key colour from sample frames: the median chroma of pixels that lean toward the prior (green or blue). */
export function estimateKeyColor(frames, prior = 'green') {
  const reds = [], greens = [], blues = [];
  const idx = prior === 'blue' ? 2 : 1;
  for (const { rgba, w, h } of frames) {
    const step = Math.max(1, Math.floor(Math.sqrt(w * h / 6000)));
    for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) {
      const i = (y * w + x) * 4, c = [rgba[i], rgba[i + 1], rgba[i + 2]];
      const others = [0, 1, 2].filter(k => k !== idx);
      if (c[idx] > 60 && c[idx] > 1.25 * Math.max(c[others[0]], c[others[1]])) { reds.push(c[0]); greens.push(c[1]); blues.push(c[2]); }
    }
  }
  if (reds.length < 20) return null;
  const med = a => { a.sort((x, y) => x - y); return a[a.length >> 1] / 255; };
  return [med(reds), med(greens), med(blues)];
}

/** Rough matte for a frame (the "hint"): coarse key, shrunk and softened. Float32 w*h, 0..1. */
export function autoHint(rgba, w, h, p) {
  const loose = { ...p, tolerance: p.tolerance * 1.6, softness: p.softness * 1.5 };
  let a = new Float32Array(w * h);
  for (let i = 0; i < a.length; i++) a[i] = rawAlpha([rgba[i * 4] / 255, rgba[i * 4 + 1] / 255, rgba[i * 4 + 2] / 255], loose) > 0.5 ? 1 : 0;
  const passes = (src, mode, r) => { // min/max over a (2r+1) square
    const out = new Float32Array(src.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let v = mode ? 0 : 1;
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        const q = src[Math.min(h - 1, Math.max(0, y + dy)) * w + Math.min(w - 1, Math.max(0, x + dx))];
        v = mode ? Math.max(v, q) : Math.min(v, q);
      }
      out[y * w + x] = v;
    }
    return out;
  };
  a = passes(passes(a, 0, 2), 1, 2); // open: removes specks
  return a;
}

// ---------- GPU ----------
const GLSL = /* glsl */`
uniform vec3 uKey; uniform float uTol, uSoft, uHintK, uClipB, uClipW, uMatteG, uGrow, uFeather, uDespeckle, uDespill, uSpillMode, uLuma, uDecon, uInGamma;
uniform int uView, uHasHint, uDom; uniform vec2 uTexel; uniform sampler2D tHint;
vec2 keyChroma(vec3 c){ return vec2(-0.1687*c.r-0.3313*c.g+0.5*c.b, 0.5*c.r-0.4187*c.g-0.0813*c.b); }
vec3 keyDisp(vec2 uv){ vec3 l = texture2D(map, uv).rgb; return pow(clamp(l,0.0,1.0), vec3(1.0/2.2)); }
float keyRaw(vec2 uv){
  vec3 c = pow(keyDisp(uv), vec3(1.0/uInGamma));
  float d = length(keyChroma(c)-keyChroma(uKey));
  return smoothstep(uTol, uTol+uSoft, d);
}
float keyHint(vec2 uv){ return uHasHint==1 ? texture2D(tHint, uv).r : -1.0; }
float keyHinted(vec2 uv){
  float a = keyRaw(uv); float h = keyHint(uv);
  if (h >= 0.0) { if (h <= 0.02) a *= (1.0-uHintK); else if (h >= 0.98) a += (1.0-a)*uHintK; }
  return a;
}
float keyMatte(vec2 uv, out float rawCentre){
  float a = keyHinted(uv); rawCentre = a;
  if (abs(uGrow) > 0.01) {
    float r = abs(uGrow); float m = a;
    for (int i=0;i<8;i++){ float t = float(i)*0.785398; vec2 o = vec2(cos(t),sin(t))*r*uTexel; float q = keyHinted(uv+o); m = uGrow>0.0 ? max(m,q) : min(m,q); }
    a = m;
  }
  if (uFeather > 0.01) {
    float s = a; for (int i=0;i<8;i++){ float t = float(i)*0.785398; s += keyHinted(uv+vec2(cos(t),sin(t))*uFeather*uTexel); } a = s/9.0;
  }
  if (uDespeckle > 0.001) {
    float s = 0.0; for (int i=0;i<8;i++){ float t = float(i)*0.785398; s += keyHinted(uv+vec2(cos(t),sin(t))*2.0*uTexel); }
    a *= smoothstep(0.0, uDespeckle, s/8.0);
  }
  a = clamp((a-uClipB)/max(uClipW-uClipB,1e-4),0.0,1.0);
  return pow(a, 1.0/uMatteG);
}
vec3 keySpill(vec3 c, out float removed){
  int d = uDom; float r0=c.r,g0=c.g,b0=c.b;
  float o1 = d==0?g0:r0, o2 = d==2?g0:b0;
  float avg=(o1+o2)*0.5, mx=max(o1,o2), lim=avg+(mx-avg)*uSpillMode;
  float dv = d==0?r0:(d==1?g0:b0);
  removed = max(0.0, dv-lim)*uDespill;
  vec3 o = c; float add = removed*0.5*uLuma;
  if (d==0){ o.r-=removed; o.g=clamp(o.g+add,0.0,1.0); o.b=clamp(o.b+add,0.0,1.0);}
  else if (d==1){ o.g-=removed; o.r=clamp(o.r+add,0.0,1.0); o.b=clamp(o.b+add,0.0,1.0);}
  else { o.b-=removed; o.r=clamp(o.r+add,0.0,1.0); o.g=clamp(o.g+add,0.0,1.0);}
  return o;
}
vec4 keyColour(vec2 uv){
  float raw; float a = keyMatte(uv, raw);
  vec3 orig = keyDisp(uv); vec3 c = pow(orig, vec3(1.0/uInGamma));
  float removed; vec3 fg = keySpill(c, removed);
  if (a < 0.999 && uDecon > 0.0) fg = clamp((fg - (1.0-a)*uKey*uDecon)/max(a,0.05), 0.0, 1.0);
  vec3 outc; float outa = a;
  if (uView==1) { outc = vec3(a); outa = 1.0; }
  else if (uView==2) { outc = fg; outa = 1.0; }
  else if (uView==3) { outc = orig; outa = 1.0; }
  else if (uView==4) { vec2 cell = floor(uv/(uTexel*16.0)); float chk = mod(cell.x+cell.y,2.0); vec3 bg = mix(vec3(0.35),vec3(0.6),chk); outc = mix(bg, fg, a); outa = 1.0; }
  else if (uView==5) { float h = keyHint(uv); outc = h<0.0 ? vec3(0.0) : vec3(h); outa = 1.0; }
  else if (uView==6) { outc = vec3(removed*4.0); outa = 1.0; }
  else { outc = fg; }
  return vec4(pow(clamp(outc,0.0,1.0), vec3(2.2)), outa);
}
`;

const dummyHint = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
dummyHint.needsUpdate = true;

/** Installs (or updates) the keyer on a media plane. o.key holds the settings; o.keyHints holds hint frames. */
export function installKey(o) {
  const mesh = o.root, mat = mesh.material;
  if (!o.key) o.key = { ...KEY_DEFAULTS };
  if (!o.keyHints) o.keyHints = [];
  if (!mat.userData.keyer) {
    const u = {
      uKey: { value: new THREE.Vector3() }, uTol: { value: 0 }, uSoft: { value: 0 }, uHintK: { value: 0 }, uClipB: { value: 0 }, uClipW: { value: 1 }, uMatteG: { value: 1 },
      uGrow: { value: 0 }, uFeather: { value: 0 }, uDespeckle: { value: 0 }, uDespill: { value: 0 }, uSpillMode: { value: 0 }, uLuma: { value: 0 }, uDecon: { value: 0 }, uInGamma: { value: 1 },
      uView: { value: 0 }, uHasHint: { value: 0 }, uDom: { value: 1 }, uTexel: { value: new THREE.Vector2(1 / 1024, 1 / 1024) }, tHint: { value: dummyHint }
    };
    mat.userData.keyer = { uniforms: u, enabled: false };
    mat.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, u);
      shader.fragmentShader = shader.fragmentShader.replace('#include <map_pars_fragment>', '#include <map_pars_fragment>\n' + GLSL)
        .replace('#include <map_fragment>', '#ifdef USE_MAP\n if (mat_keyOn) diffuseColor = keyColour(vMapUv); else {\n vec4 sampledDiffuseColor = texture2D( map, vMapUv ); diffuseColor *= sampledDiffuseColor; }\n#endif');
      shader.fragmentShader = shader.fragmentShader.replace('uniform vec3 uKey;', 'uniform bool mat_keyOn; uniform vec3 uKey;');
      u.mat_keyOn = shader.uniforms.mat_keyOn = { value: mat.userData.keyer.enabled };
    };
    mat.customProgramCacheKey = () => 'anora-key';
    mat.needsUpdate = true;
    // pick the hint frame nearest in time before each draw
    const prior = mesh.onBeforeRender;
    mesh.onBeforeRender = function (...args) { pickHint(o); prior?.apply(this, args); };
  }
  syncKey(o);
}

function pickHint(o) {
  const u = o.root.material.userData.keyer?.uniforms;
  if (!u) return;
  const hints = o.keyHints || [];
  if (!o.key?.on || !hints.length) { u.uHasHint.value = 0; return; }
  const t = o.video ? o.video.currentTime : 0;
  let best = hints[0];
  for (const h of hints) if (Math.abs(h.time - t) < Math.abs(best.time - t)) best = h;
  u.tHint.value = best.texture; u.uHasHint.value = 1;
}

/** Copies o.key into the shader uniforms. Call after every settings change. */
export function syncKey(o) {
  const mat = o.root.material, k = mat.userData.keyer;
  if (!k) return;
  const p = { ...KEY_DEFAULTS, ...o.key }, u = k.uniforms, img = mat.map?.image;
  const was = k.enabled; k.enabled = !!p.on;
  if (u.mat_keyOn) u.mat_keyOn.value = k.enabled;
  u.uKey.value.set(...p.key); u.uTol.value = p.tolerance; u.uSoft.value = p.softness; u.uHintK.value = p.hintStrength;
  u.uClipB.value = p.clipBlack; u.uClipW.value = p.clipWhite; u.uMatteG.value = Math.max(0.05, p.matteGamma);
  u.uGrow.value = p.grow; u.uFeather.value = p.feather; u.uDespeckle.value = p.despeckle; u.uDespill.value = p.despill; u.uSpillMode.value = p.spillMode;
  u.uLuma.value = p.lumaRestore; u.uDecon.value = p.decontaminate; u.uInGamma.value = Math.max(0.2, p.inputGamma); u.uView.value = p.view; u.uDom.value = dominant(p.key);
  const w = img?.videoWidth || img?.naturalWidth || img?.width || 1024, h = img?.videoHeight || img?.naturalHeight || img?.height || 1024;
  u.uTexel.value.set(1 / w, 1 / h);
  mat.transparent = true; mat.alphaTest = 0.01;
  if (was !== k.enabled) mat.needsUpdate = true;
  pickHint(o);
}

export function addHint(o, time, floatField, w, h) {
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) { const v = Math.round(clamp01(floatField[i]) * 255); data.set([v, v, v, 255], i * 4); }
  const texture = new THREE.DataTexture(data, w, h);
  texture.flipY = true; texture.minFilter = texture.magFilter = THREE.LinearFilter; texture.needsUpdate = true;
  o.keyHints = (o.keyHints || []).filter(x => Math.abs(x.time - time) > 1e-3);
  o.keyHints.push({ time, texture, w, h });
  syncKey(o);
}
