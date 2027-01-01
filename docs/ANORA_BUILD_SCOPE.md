# Anora incremental build scope policy

## Current task (2027-01-01): import previews, object tree, group origin, mesh detail
Requested by the owner on 2026-12-31. `modules/files/browser.js`, `storage/FileBrowser.java`, `MainActivity.java` (thumbnail and file type only), `modules/hierarchy-ui.js`, new `modules/objects/origin-dot.js` and `modules/image-mesh/detail.js`, `image-mesh` generate/ui/depth-ai, `index.html`, `app.js` hook, new test and its workflow step. No signing, Gradle, manifest or release changes.

## Current task (2026-12-30): depth AI for Image to Mesh, Filament quality
Requested by the owner on 2026-12-30. New `render/DepthBridge.java`, `modules/image-mesh/depth-ai.js`; hooks in `MainActivity.java`; `app/build.gradle` adds `onnxruntime-android`; the workflow downloads the depth model before the build; quality settings in `FilamentRenderer.java`. No signing or release changes. Branch builds and tests only.

## Current task (2026-12-20): bevel, texture tools, polygon limit, camera-view pop-up
Requested by the owner on 2026-12-20. New modules `modules/modeling/` (`bevel.js`, `limits.js`), `modules/texture/` (`uv.js`, `retopo.js`, `paint.js`, `ui.js`), `modules/camera-jump.js`; tests `bevel`, `retopo-uv`, `paint-limits`, `camera-jump`; small hooks in `app.js` and `editor.js` (`editor.js` added to the allowlist for this task: the Bevel tool and polygon-limit check live there; only those few lines changed); the workflow runs the new tests. No signing, Gradle, manifest or release changes. Branch builds and tests only.

## Current task (2026-12-17): Image to Mesh tab and chroma key
Requested by the owner on 2026-12-17. New modules `modules/image-mesh/` and `modules/keying/`, tests `tests/image-mesh.test.mjs` and `tests/keying.test.mjs`; small hooks in `app.js`; the workflow runs the new tests. No signing, Gradle, manifest or release changes. Branch builds and tests only.

## Current task (2026-12-16): Filament realism presets
Requested by the owner on 2026-12-16. New `modules/filament-look.js`, test `tests/filament-look.test.mjs`; edits to `FilamentRenderer.java`, `FilamentSceneBridge.java`, `app.js` (Render panel hooks), `tests/render-engine.test.mjs` (one check) and the workflow (runs the new test). No signing, Gradle or release changes. Branch builds and tests only.

## Current task (2026-12-15): multiselect, gizmo controls, Motion Graph, Graph Editor, timelines, editable paths
Also touches `modules/drive/core.js` and `modules/drive/mode.js` (editable car path handles), `modules/monitor-ui.js` (render buttons, hardware donut) and `index.html` (left pad buttons, list grid).
Requested by the owner on 2026-12-15. New modules `modules/multiselect.js`, `modules/gizmo-style.js`, `modules/free-drag.js`, `modules/lamps.js`, `modules/dof-post.js`, `modules/tree-drag.js`, `modules/render-samples.js`, `modules/render-cover.js`, `modules/path-edit.js`, `modules/anim/*`, test `tests/multiselect.test.mjs`; small hooks in `app.js`, `modules/hierarchy-ui.js`, `modules/objects/actions.js`; workflow runs the new test. Native: new `RenderService.java`, `MainActivity.java` bridge and `AndroidManifest.xml` permissions/service for background renders. No signing, Gradle or release changes. Branch builds and tests only.

## Current task (2026-12-13): model import, editable rigs and object hierarchy
Requested by the owner on 2026-12-13 ("fix import features ... rig survives and is editable ... parts hierarchy ... parenting or influence or grouping", and check that build 396 updates cleanly). New modules `modules/import/`, `modules/hierarchy.js`, `hierarchy-ui.js`, `scene-objects.js`, `model-data.js`, test `tests/import.test.mjs`; hooks in `app.js`, `index.html` (Group button), `modules/rig/skin.js` and `mode.js`, the workflow (runs the new test). No signing, Gradle, manifest or release-setting changes. Based on build 396; do not merge to `anora-trunk` without the owner's approval.

## Current task (2026-12-14): import and object-handling upgrade
Requested by the owner on 2026-12-14: zip import with textures and rigs, kept hierarchy, group/ungroup, set origin, long-press object menu (isolate, delete, properties, animate in isolation), editable ground, in-app file browser, 100 MB object limit, 3 s hold for the renderer switcher. Adds `AndroidManifest.xml` to the allowlist for storage permissions used by the file browser. New modules under `modules/import/`, `modules/objects/`, `modules/files/`, `storage/FileBrowser.java`; `app.js` hooks. No signing or release changes.

## Current task (2026-12-13): widget pose limited motion
Requested by the owner on 2026-12-13. Focused extension of the isolated pose-widget TRS work: add a default-ON Limited Motion toggle in the Widget Pose subtab; forward/backward widget translation changes the bone's axial stretch (and therefore the length of its skinned/parented object), while sideways translation swings the widget on a forward-facing semi-spherical arc. Keep the widget facing the bone tip, retain normal TRS1 movement when OFF, and keyframe the toggle state. Only `modules/rig/core.js`, `modules/rig/mode.js`, `tests/rig.test.mjs`, and this task's progress/scope notes are in scope. No update-system, signing, APK, other branch, or release changes are authorized by this task. Keep branch builds isolated; do not merge to `anora-trunk`.

## Current task (2026-12-13): pose widget TRS modes
Requested by the owner on 2026-12-13. Isolated edit to the existing live Rigging module: `modules/rig/core.js` and `modules/rig/mode.js`, plus `tests/rig.test.mjs` and this task's progress/scope notes. Add persistent TRS1/TRS2 widget pose modes and preserve pose target selection across sub-tabs. No other app modules, APKs, branches or releases are in scope. Branch builds and tests only; do not merge to `anora-trunk` without explicit approval.

## Current task (2026-12-13): rig fixes and car driver
Requested by the owner on 2026-12-13. New modules `modules/drive/`, `modules/filament-preview.js` with tests; fixes in `modules/rig/` and `modules/filament-link.js`; `app.js` hooks and tap-position fix; workflow runs the new tests. No new allowlist paths.

## Current task (2026-12-13): health overlay and render frame range
Requested by the owner on 2026-12-13. New modules `modules/monitor.js`, `monitor-ui.js`, `render-range.js` with tests; `app.js` wiring; a read-only `AndroidDevice` bridge in `MainActivity.java`; `index.html` keypad position; workflow runs the new tests. No new allowlist paths.

## Current task (2026-12-13): widget pivot restoration
Requested by the owner on 2026-12-13. Scope is limited to `app/src/main/assets/www/modules/rig/core.js`, `mode.js`, `widgets.js`, `tests/rig.test.mjs`, and this scope/progress documentation. Preserve the existing Rigging mode, direct bone editing, automatic weights, skinning, IK, TRS2, animation channels, rendering and signing. The default TRS1 widget behavior distinguishes a controller surrounding the bone from an offset facing controller; facing-controller lateral motion pivots from the bone head and axial motion stretches only along the bone. Widget scale remains independent. Build and test on this isolated branch only; do not merge or publish a release without explicit approval.

## Current task (2026-12-12): live rigging mode
Requested by the owner on 2026-12-12: non-renderable bones with solid/wire appearances, working rigging, FK/IK and weight mapping, a constraint sub-mode that can be linked or unlinked, and simple bone shapes. New code: `modules/rig/` (plus `evaluator.js` and `geometry.js` carried over from the unmerged rigging branch). `app.js` edits are hooks only; the workflow runs `tests/rig.test.mjs`. No new paths outside the allowlist.

## Current task (2026-12-11): modern UI and Filament upgrade
Requested by the owner on 2026-12-10/11 ("a new upgrade build with a more modern UI with smooth UI animations", Filament as smooth as the glTF viewer). New prefix allowed: `app/src/main/java/com/studio/m0/render/` (new `IblBuilder.java`). Also edited from the allowlist: `FilamentRenderer.java`, `FilamentSceneBridge.java`, `app.js`, the workflow (new tests), the checker. New modules: `modules/filament-live.js`, `modules/ui-theme.js`. Nothing in `mesh.js`, `editor.js`, the manifest or resources changed. Branch builds and tests only; releases still come from `anora-trunk` after approval.

## Current task (2026-12-10): robust storage and first modules
Approved by the owner on 2026-12-10 ("do all of them"). New files under these prefixes may be added and changed without further approval; the checker allows them by prefix:
- `app/src/main/assets/www/modules/` (new web modules; first ones: `storage.js`, `frames.js`)
- `app/src/main/java/com/studio/m0/storage/` (`ProjectStorage.java`: projects as files in private app storage)
- `tests/` (any new test file)
Also edited from the allowlist: `app.js` (now imports the modules), `MainActivity.java` (registers `AndroidProjects`), the workflow (runs the new tests) and the checker itself. `mesh.js`, `editor.js`, the manifest and resources remain protected.

## Current task (2026-12-10): trunk, safe releases and hand-off log
Approved by the owner's collaborator on 2026-12-10. Applied to `anora-fix-animation-render` (the build 169 code) and to the new branch `anora-trunk` created from it. No app code changed.
- `anora-trunk` is the single branch that publishes installable releases. Branches carrying this workflow build and test only and never move the latest-release pointer.
- Releases are signed with a permanent key from the repository secret `ANORA_DEBUG_KEYSTORE_B64`. Until it exists, trunk builds but does not publish, so testers never get an APK that refuses to update. The old cache key is only a temporary fallback.
- `AGENTS.md` and `docs/PROGRESS.md` joined the allowlist. Every push that changes anything must also update `docs/PROGRESS.md`, or the build is blocked.

## Earlier task: isolated render-engine experiment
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
- `AGENTS.md`
- `docs/PROGRESS.md`

No other path is authorised. The checker rejects every other changed path, and any change that does not also update `docs/PROGRESS.md`.

## Protected compartments
All other files and directories remain protected, including manifest, resources, Gradle wrapper, settings.gradle, project/import/export modules, stylesheets, existing APKs and all other branches. Signing changes are limited to the approved 2026-12-10 move to a permanent repository-secret key. Do not publish over an existing release.

## Renderer architecture and constraints
- Preserve the existing Three.js renderer as Anora Original.
- Filament must be the genuine Google Filament Android runtime, not a Three.js preset or UI label.
- The Anora scene remains authoritative. Filament receives GLB snapshots through the isolated scene bridge.
- Engine selection must not silently change the engine used for final still, sequence or MP4 output. Do not claim export parity until a native render readback/capture path is implemented and tested.
- The Advanced engine is not implemented until it has an independently measured rendering pipeline. Do not label an unimplemented preset as a separate engine.
- No changes to the protected Android manifest, SDK or resources.
- Only `anora-trunk` may publish an APK or move the latest-release pointer.

## Validation gates
1. Run render-engine and animation regression tests.
2. Run JavaScript syntax checks.
3. Run the changed-file allowlist check, including the progress-log rule.
4. Resolve Gradle dependency and Java compilation issues before claiming a successful build.
5. Test on-device surface lifecycle, scene synchronisation, switching, RGBA readback orientation, memory and all supported export paths.
6. Review the exact diff. Merge into `anora-trunk` only with explicit approval.

- Native Filament is lazy-initialized only after explicit engine selection. Normal launch and Anora Original stay independent of native Filament/GPU initialization; failures reach the UI as a renderer-unavailable state. Activity pause/resume/dispose are forwarded only when the optional renderer exists.


## Current task (2026-12-12): Rigging workspace integration repair
The Rigging module from PR #4 is being ported selectively onto the current signed `anora-trunk` head. Only the dedicated `modules/rigging/` source, its unit tests, the Rigging page registration in `app.js`, CI test/syntax coverage, and progress/scope documentation are in scope. Preserve the current `.github/workflows/main.yml` signing and release gates and `app/build.gradle` ANORA_VERSION_CODE logic; do not import those files from the older Rigging branch. Live pose/mesh/viewport adapters remain incomplete and must be listed as limitations.
