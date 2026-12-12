# Anora incremental build scope policy

## Current task (2026-12-12): Live skin binding and weighted deformation continuation
The owner explicitly requested continuation/editing of the existing Claude-side Build 331 rigging work, with a separate APK copy and no rewrite. Work is isolated on `anora-rigging-completion-2026-12-12`, based on the December 12 rigging source commit. This increment adds a live Three.js deformation adapter, normalized four-influence binding for meshes, deformation updates during timeline evaluation and controller dragging, a Skinning bind/rebind action, and regression tests. Scope remains limited to `app/src/main/assets/www/modules/rigging/`, Rigging-only hooks in `app/src/main/assets/www/app.js`, `tests/rigging.test.mjs` and progress/scope documentation. No merge, trunk release, renderer or signing changes are authorized.

## Follow-on within live skinning continuation: rig/project persistence
Rig data is now included in Anora project snapshots and restored with scene-object/mesh ID remapping. The isolated branch changes only Rigging module APIs, the Rigging viewport adapter, Rigging-only app.js hooks, Rigging tests and progress/scope documentation. Imported non-primitive scene assets remain outside the existing project-file embedding capability.

## Follow-on within live skinning continuation: two-bone IK pose application
The existing tested two-bone IK position solver is connected to the live armature: the Rigging Armature panel can choose a parent/child bone pair, enter target and pole positions in rig-local coordinates, and apply the solved pose to controller transforms. This is a one-shot pose solve, not yet a continuously evaluated IK target constraint. Same isolated branch and path boundaries apply.\n\n## Previous increment (2026-12-12): Functional Rigging controls and generated character rig
The owner asked to make Rigging usable. This increment adds Blender-style octahedral bone overlays, selectable viewport control widgets, a basic humanoid rig generator and controller location/rotation/scale keyframes evaluated against the existing timeline playback time. Allowed changes are confined to `app/src/main/assets/www/modules/rigging/`, Rigging-specific integration hooks in `app/src/main/assets/www/app.js`, `tests/rigging.test.mjs` and progress/scope documentation. It does not alter render engines, existing animation channel definitions, project storage, Android manifest, signing or release behaviour. Live weighted mesh deformation, imported armature binding, IK pose solving and project persistence remain separate work.

## Previous task (2026-12-11): Rigging module and first workspace integration
The owner first approved the isolated module foundation, then explicitly approved integration ("Integrate"). New/changed files are limited to `app/src/main/assets/www/modules/rigging/`, `app/src/main/assets/www/app.js` (Rigging import and page registration only), `tests/rigging.test.mjs`, workflow validation and progress/scope documentation. The visible Rigging mode now hosts Overview, Armature, Controllers, Constraints, Drivers, Skinning and Mechanical panels. The next isolated Rigging increment adds a tested two-bone IK position solver and automatic/manual normalized mesh-weight data APIs under the existing module prefix; live scene pose/deformation adapters remain a separate gate. The module remains compartmentalized. This integration does not alter renderer, timeline, project storage, Android manifest, resources, signing or release behaviour. Live scene transform/deformation, viewport controller drawing/picking, persistence and undo integration remain explicitly out of scope for this first UI connection. Work stays on `anora-rigging-module-trunk-2026-12-11`; do not merge until CI and device verification are reviewed.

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
