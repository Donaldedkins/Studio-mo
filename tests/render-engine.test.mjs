import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../app/src/main/assets/www/app.js', import.meta.url), 'utf8');
const nativeRenderer = readFileSync(new URL('../app/src/main/java/com/studio/m0/render/FilamentRenderer.java', import.meta.url), 'utf8');
const bridge = readFileSync(new URL('../app/src/main/java/com/studio/m0/render/FilamentSceneBridge.java', import.meta.url), 'utf8');
const html = readFileSync(new URL('../app/src/main/assets/www/index.html', import.meta.url), 'utf8');

test('viewport selector exposes only the real Original and Filament backends', () => {
  assert.match(html, /data-engine="original"/);
  assert.match(html, /data-engine="filament"/);
  assert.match(html, /data-engine="advanced" disabled/);
  assert.match(app, /new GLTFExporter\(\)\.parseAsync/);
});

test('Filament scene transfer is bounded and native GLB loading is explicit', () => {
  assert.match(bridge, /MAX_SCENE_BYTES = 16 \* 1024 \* 1024/);
  assert.match(bridge, /renderer\.loadGlb\(bytes\)/);
  assert.match(nativeRenderer, /assetLoader\.createAsset\(data\)/);
  assert.match(nativeRenderer, /scene\.addEntities\(asset\.getEntities\(\)\)/);
});

test('exports cannot silently fall back when Filament is selected', () => {
  assert.match(app, /async function exportImage\(catcher\) \{\s*if \(renderEngineState\.selected !== 'original'\)/);
  assert.match(app, /async function exportSequence\(\) \{\s*if \(renderEngineState\.selected !== 'original'\)/);
  assert.match(app, /async function exportMp4\(\) \{\s*if \(renderEngineState\.selected !== 'original'\)/);
});

test('native Filament camera and viewport are kept separate from the WebView authoring layer', () => {
  assert.match(nativeRenderer, /class FilamentRenderer implements Choreographer\.FrameCallback/);
  assert.match(nativeRenderer, /camera\.lookAt/);
  assert.match(app, /AndroidFilament\.setCamera/);
  assert.match(html, /filament-active/);
});
