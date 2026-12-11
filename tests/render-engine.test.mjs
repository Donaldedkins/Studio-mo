import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../app/src/main/assets/www/app.js', import.meta.url), 'utf8');
const nativeRenderer = readFileSync(new URL('../app/src/main/java/com/studio/m0/render/FilamentRenderer.java', import.meta.url), 'utf8');
const bridge = readFileSync(new URL('../app/src/main/java/com/studio/m0/render/FilamentSceneBridge.java', import.meta.url), 'utf8');
const html = readFileSync(new URL('../app/src/main/assets/www/index.html', import.meta.url), 'utf8');
const activity = readFileSync(new URL('../app/src/main/java/com/studio/m0/MainActivity.java', import.meta.url), 'utf8');

test('viewport selector exposes only the real Original and Filament backends', () => {
  assert.match(html, /data-engine="original"/);
  assert.match(html, /data-engine="filament"/);
  assert.match(html, /data-engine="advanced" disabled/);
  assert.match(app, /new GLTFExporter\(\)\.parseAsync/);
});

test('Filament scene transfer is bounded and native GLB loading is explicit', () => {
  assert.match(bridge, /MAX_SCENE_BYTES = 16 \* 1024 \* 1024/);
  assert.match(bridge, /target\.loadGlb\(bytes,/);
  assert.match(nativeRenderer, /assetLoader\.createAsset\(data\)/);
  assert.match(nativeRenderer, /scene\.addEntities\(asset\.getEntities\(\)\)/);
});

test('exports cannot silently fall back when Filament is selected', () => {
  assert.match(app, /if \(renderEngineState\.selected === 'filament'\) return exportFilamentImage\(catcher\)/);
  assert.match(app, /if \(renderEngineState\.selected === 'filament'\) return exportFilamentSequence\(\)/);
  assert.match(app, /if \(renderEngineState\.selected === 'filament'\) return exportFilamentMp4\(\)/);
  assert.match(app, /AndroidFilament\.captureFrameBase64\(\)/);
  assert.match(app, /await syncFilamentScene\(\)/);
  assert.match(app, /canvasRgbaBottomUp/);
});

test('native Filament camera and viewport are kept separate from the WebView authoring layer', () => {
  assert.match(nativeRenderer, /class FilamentRenderer implements Choreographer\.FrameCallback/);
  assert.match(nativeRenderer, /camera\.lookAt/);
  assert.match(app, /AndroidFilament\.setCamera/);
  assert.match(html, /filament-active/);
});


test('native Filament readback is bounded to the active surface and uses RGBA', () => {
  assert.match(nativeRenderer, /public void captureFrame\(Consumer<byte\[]> callback\)/);
  assert.match(nativeRenderer, /renderer\.readPixels\(0, 0, width, height, descriptor\)/);
  assert.match(nativeRenderer, /Texture\.Format\.RGBA/);
  assert.match(bridge, /public String captureFrameBase64\(\)/);
  assert.match(bridge, /Base64\.encodeToString\(result, Base64\.NO_WRAP\)/);
});

test('Filament exports preserve renderer selection and refuse unsupported special passes', () => {
  assert.match(app, /exportFilamentImage/);
  assert.match(app, /exportFilamentSequence/);
  assert.match(app, /exportFilamentMp4/);
  assert.match(app, /Shadow-catcher export is not yet supported by Filament/);
  assert.match(app, /Filament motion-blur MP4 is not yet supported/);
});


test('Android app startup does not eagerly initialize the optional native GPU renderer', () => {
  assert.match(app, /const renderEngineState = \{ selected: 'original' \}/);
  assert.doesNotMatch(app, /if \(renderEngineState\.selected === 'filament'\) setRenderEngine\('filament'\)/);
  assert.match(activity, /filamentBridge = new FilamentSceneBridge\(this, root\)/);
  assert.doesNotMatch(activity, /new FilamentRenderer\(/);
  assert.match(activity, /filamentBridge\.pause\(\)/);
  assert.match(activity, /filamentBridge\.resume\(\)/);
  assert.match(bridge, /private FilamentRenderer ensureRenderer\(\)/);
  assert.match(bridge, /activity\.runOnUiThread/);
  assert.match(bridge, /Filament GPU initialization failed/);
});


test('Filament snapshot export wraps cloned scene roots in a valid Three.js Scene', () => {
  assert.match(app, /import \{ clone as cloneSkeleton \} from 'three\/addons\/utils\/SkeletonUtils\.js'/);
  assert.match(app, /const snapshot = new THREE\.Scene\(\)/);
  assert.match(app, /cloneSkeleton\(root\)/);
  assert.match(app, /snapshot\.add\(copy\)/);
  assert.match(app, /parseAsync\(snapshot,/);
  assert.doesNotMatch(app, /parseAsync\(roots,/);
  assert.match(app, /16 MB mobile transfer limit/);
});

test('Filament snapshot failures expose native loader diagnostics to the viewport', () => {
  assert.match(bridge, /volatile String lastError/);
  assert.match(bridge, /public String getLastError\(\)/);
  assert.match(app, /AndroidFilament\.getLastError\(\)/);
  assert.match(bridge, /Timed out loading the GLB snapshot/);
});


test('Filament JNI libraries initialize in dependency order before engine construction', () => {
  assert.ok(nativeRenderer.indexOf('Filament.init();') >= 0);
  assert.ok(nativeRenderer.indexOf('Gltfio.init();') > nativeRenderer.indexOf('Filament.init();'));
  assert.ok(nativeRenderer.indexOf('Gltfio.init();') < nativeRenderer.indexOf('engine = Engine.create();'));
});

test('Filament camera inputs and frame capture are guarded against invalid surface state', () => {
  assert.match(nativeRenderer, /near = Math\.max\(0\.001, nearPlane\)/);
  assert.match(nativeRenderer, /far = Math\.max\(near \+ 0\.01, farPlane\)/);
  assert.match(nativeRenderer, /Math\.min\(179\.0, fovDeg\)/);
  assert.match(nativeRenderer, /!uiHelper\.isReadyToRender\(\)/);
});

test('Filament artifacts remain on the same pinned release', () => {
  const gradle = readFileSync(new URL('../app/build.gradle', import.meta.url), 'utf8');
  const versions = [...gradle.matchAll(/com\.google\.android\.filament:[^:]+:([^'"]+)/g)].map(m => m[1]);
  assert.ok(versions.length >= 2);
  assert.equal(new Set(versions).size, 1);
});


test('Filament scene snapshots apply current Anora lighting controls first', () => {
  const syncStart = app.indexOf('async function syncFilamentScene()');
  const settingsCall = app.indexOf('applySettings();', syncStart);
  const rootsSnapshot = app.indexOf('const roots = [ground,', syncStart);
  assert.ok(syncStart >= 0 && settingsCall > syncStart && settingsCall < rootsSnapshot);
});


test('Filament follows the editor live instead of freezing on a snapshot', () => {
  assert.match(app, /filamentLiveTick\(performance\.now\(\)\)/);
  assert.match(app, /AndroidFilament\.setTransforms\(JSON\.stringify\(changes\)\)/);
  assert.match(bridge, /public int setTransforms\(String json\)/);
  assert.match(nativeRenderer, /asset\.getFirstEntityByName/);
  assert.match(nativeRenderer, /tm\.setTransform\(instance, matrices\[i\]\)/);
});

test('Filament uses real HDRI lighting, SurfaceView and async loading like the glTF viewer', () => {
  assert.match(nativeRenderer, /new SurfaceView\(activity\)/);
  assert.match(nativeRenderer, /\.reflections\(texture\)/);
  assert.match(nativeRenderer, /\.irradiance\(3, ibl\.sh\)/);
  assert.match(nativeRenderer, /resourceLoader\.asyncBeginLoad\(created\)/);
  assert.match(nativeRenderer, /resourceLoader\.asyncUpdateLoad\(\)/);
  assert.match(nativeRenderer, /setMultiSampleAntiAliasingOptions/);
  assert.match(app, /AndroidFilament\.setEnvironment\(env\.name, env\.rotation/);
});

test('light changes no longer rebuild the Filament IndirectLight', () => {
  const body = nativeRenderer.slice(nativeRenderer.indexOf('public void setLighting'), nativeRenderer.indexOf('private void installFlatAmbient'));
  assert.doesNotMatch(body, /new IndirectLight\.Builder/);
  assert.match(body, /ambient\.setIntensity\(iblIntensity\)/);
});
