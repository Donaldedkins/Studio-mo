# Anora incremental build scope policy

## Current task
Isolated render-engine integration experiment based on Build 96. The user approved ten paths on branch `anora-render-engine-isolated-2026-12-06`, including the workflow safeguard.

## Added for the animation / graph / render fix task
The owner asked for fixes to animation, keyframes, the graph editor, Filament and MP4 export. `app/src/main/assets/www/anim.js` and `tests/animation.test.mjs` were added to the allowlist for that task. `mesh.js`, `editor.js`, the manifest and resources remain protected.

## Exact allowlist
- `app/src/main/assets/www/anim.js`
- `tests/animation.test.mjs`
- `app/build.gradle`
- `app/src/main/assets/www/app.js`
- `app/src/main/assets/www/index.html`
- `app/src/main/java/com/studio/m0/MainActivity.java`
- `app/src/main/java/com/studio/m0/render/FilamentRenderer.java`
- `app/src/main/java/com/studio/m0/render/FilamentSceneBridge.java`
- `tests/render-engine.test.mjs`
- `scripts/check-build-scope.mjs`
- `docs/ANORA_BUILD_SCOPE.md`
- `.github/workflows/main.yml`

No other path is authorised. The allowlist checker rejects every other changed path.

## Protected compartments
All other files and directories remain protected, including manifest, resources, signing, Gradle wrapper, settings.gradle, project/import/export modules, stylesheets, existing APKs and all other branches. Do not merge or publish over an existing release.

## Renderer architecture and constraints
- Preserve the existing Three.js renderer as Anora Original.
- Filament must be the genuine Google Filament Android runtime, not a Three.js preset or UI label.
- The Anora scene remains authoritative. Filament receives GLB snapshots through the isolated scene bridge.
- Engine selection must not silently change the engine used for final still, sequence or MP4 output. Do not claim export parity until a native render readback/capture path is implemented and tested.
- The Advanced engine is not considered implemented until it has an independently measured rendering pipeline. Do not label an unimplemented preset as a separate engine.
- No changes to the protected Android manifest, SDK, resources or release/signing configuration.
- The isolated render-engine branch may build and test, but its workflow must never publish an APK or move the latest-release pointer.

## Validation gates
1. Run render-engine regression tests and existing animation regression tests.
2. Run JavaScript syntax checks.
3. Run the exact changed-file allowlist check against base and head commits.
4. Resolve Gradle dependency and Java compilation issues before claiming a successful build.
5. Test on-device surface lifecycle, scene synchronisation, switching, RGBA readback orientation, memory and all supported export paths.
6. Review the exact diff. Do not merge or publish an APK without separate explicit approval.

- Native Filament is now lazy-initialized only after explicit engine selection. Normal app launch and Anora Original remain independent of native Filament/GPU initialization; initialization failures are returned to the UI as a renderer-unavailable state. Activity pause/resume/dispose are forwarded only when the optional renderer exists.
