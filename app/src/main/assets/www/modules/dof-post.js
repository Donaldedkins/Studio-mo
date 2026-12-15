// Depth of field for both render engines. Three renders its own scene through a bokeh pass; Filament's finished image
// is blurred using a depth image drawn by Three from the same camera (Filament has no depth-of-field of its own).
import * as THREE from '../lib/three.module.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

/** Bokeh strength from the camera's aperture (f-number) and focal length, same law the viewport always used. */
export const bokehAperture = (f, focal) => 0.006 / (f * f) * (focal / 35) * 3;
export const wantsDof = s => !!(s && s.dof);

const COPY = {
  uniforms: { tSource: { value: null } },
  vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
  fragmentShader: 'uniform sampler2D tSource;varying vec2 vUv;void main(){gl_FragColor=texture2D(tSource,vUv);}',
};

export function createDofPost(renderer, scene) {
  const hidden = [];
  const hideHelpers = () => scene.traverse(o => { if (o.userData?.helper && o.visible) { o.visible = false; hidden.push(o); } });
  const showHelpers = () => { for (const o of hidden.splice(0)) o.visible = true; };
  const withSize = (w, h, fn) => {
    const size = renderer.getSize(new THREE.Vector2()), ratio = renderer.getPixelRatio();
    renderer.setPixelRatio(1); renderer.setSize(w, h, false);
    try { return fn(); } finally { renderer.setPixelRatio(ratio); renderer.setSize(size.x, size.y, false); }
  };
  // Composers hold GPU buffers, so keep one per size and camera and only retune it per frame.
  const cache = new Map();
  const tune = (bokeh, s) => { bokeh.uniforms.focus.value = s.focus; bokeh.uniforms.aperture.value = bokehAperture(s.aperture || 2.8, s.focal || 35); bokeh.uniforms.maxblur.value = 0.015; };
  const composerFor = (kind, camera, width, height, s, fromImage) => {
    const key = kind + width + 'x' + height + ':' + camera.uuid; let c = cache.get(key);
    if (!c) {
      for (const [k, old] of cache) if (k.startsWith(kind)) { old.composer.dispose?.(); cache.delete(k); }
      const composer = new EffectComposer(renderer); composer.setPixelRatio(1); composer.setSize(width, height);
      let copy = null;
      if (fromImage) { copy = new ShaderPass(new THREE.ShaderMaterial({ uniforms: { tSource: { value: null } }, vertexShader: COPY.vertexShader, fragmentShader: COPY.fragmentShader })); composer.addPass(copy); }
      else composer.addPass(new RenderPass(scene, camera));
      const bokeh = new BokehPass(scene, camera, { focus: s.focus, aperture: 0.002, maxblur: 0.015 });
      composer.addPass(bokeh); composer.addPass(new OutputPass());
      c = { composer, bokeh, copy }; cache.set(key, c);
    }
    tune(c.bokeh, s); return c;
  };
  return {
    /** Draws the scene seen by `camera` with depth of field straight to the renderer's canvas, at width x height. */
    renderScene({ camera, width, height, settings }) {
      const { composer } = composerFor('scene', camera, width, height, settings, false);
      hideHelpers();
      try { composer.render(); } finally { showHelpers(); }
    },
    /** Blurs a finished image (a canvas from another renderer) using the scene's depth from `camera`. Returns a new canvas. */
    blurImage({ canvas, camera, width, height, settings }) {
      const out = document.createElement('canvas'); out.width = width; out.height = height;
      const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; texture.minFilter = texture.magFilter = THREE.LinearFilter; texture.generateMipmaps = false;
      const toneMapping = renderer.toneMapping;
      renderer.toneMapping = THREE.NoToneMapping;      // the picture is already display-referred
      withSize(width, height, () => {
        const { composer, copy } = composerFor('image', camera, width, height, settings, true);
        copy.uniforms.tSource.value = texture;
        hideHelpers();
        try { composer.render(); out.getContext('2d').drawImage(renderer.domElement, 0, 0, width, height); }
        finally { showHelpers(); texture.dispose(); renderer.toneMapping = toneMapping; }
      });
      return out;
    },
    dispose() { for (const c of cache.values()) c.composer.dispose?.(); cache.clear(); },
  };
}
