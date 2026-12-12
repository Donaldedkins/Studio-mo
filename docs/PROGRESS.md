# Anora 3D progress log

## 2026-12-12 - Live bone viewport picking and bone-only TRS (who: ChatGPT)
- Branch: `anora-rigging-module-trunk-2026-12-11`; draft PR #4 remains isolated and unmerged.
- Changed: added a Three.js armature overlay with visible bone bodies and joints, touch ray-picking before scene-object selection in Rigging mode, a bone pivot attached to the existing TRS gizmo, and translation/rotation/scale on the selected bone endpoints. Kept pivot transforms cumulative during drags so rotation and scale do not reset mid-gesture; removed a per-frame sync callback that would otherwise detach the active gizmo during dragging. Added a bind-to-selected-scene-object action and behavioural TRS math tests.
- Why: the module previously stored bones but had no live viewport representation or bone picking.
- Tested: pending CI behaviour, syntax, scope and Android build checks; visual/touch validation on the target phone remains required.
- Not done / known issues: live weighted mesh deformation, IK/FK solve-to-pose, bone animation channels, imported armature binding and rig project persistence are not yet connected. This is not represented as full rigging completion.
- Next: validate the test APK, then implement deformation, pose/IK and animation/storage adapters.


## 2026-12-12 - Rigging IK and skin-weight data foundation
- Branch: `anora-rigging-module-trunk-2026-12-11`; PR #4 remains isolated and unmerged.
- Added a two-bone IK positional solver with target/pole handling, reach clamping and degenerate-input checks. Added automatic inverse-distance mesh weights, normalized per-bone weight maps, programmatic paint/add/subtract operations and API-level mesh weight binding/serialization.
- Added Rigging API methods for binding, painting, normalizing and retrieving mesh weight data; added unit tests for solver geometry, normalization and serialization.
- Kept changes inside `modules/rigging/`, `tests/rigging.test.mjs` and this progress log. No renderer, live scene mesh buffers, animation timeline, project storage, Android manifest or release files changed.
- Limitation: this is a tested solver/data layer, not yet live IK posing or skinned-mesh deformation. The editor still needs a host adapter to convert solved joints into bone-local rotations, connect vertex weights to Three.js geometry, provide interactive vertex picking, and keep rig controls out of all render/export paths.
- Next verification: run the full GitHub Actions test/syntax/scope/Gradle pipeline; only after it passes should the branch APK be treated as a test candidate. On-device validation remains required.


## 2026-12-12 - Android update/install reliability repair
- Branch: `anora-rigging-module-trunk-2026-12-11`; kept separate from `anora-trunk`. No release published or overwritten.
- Diagnosis: the Android app used a fixed `versionCode 9` for every APK. Android rejects an update whose versionCode is not higher than the installed package, which explains the repeated need to uninstall. The build workflow also allowed a temporary/cached signing key or newly generated key when the permanent key secret was missing; a different signing certificate also prevents in-place updates. The current source has no in-app APK updater implementation: installs are handled by Android after downloading an APK.
- Changed `app/build.gradle`: derive versionCode/versionName from the monotonically increasing GitHub Actions run number (minimum code 10), so each CI build can upgrade the previous one.
- Changed `.github/workflows/main.yml`: require the permanent `ANORA_DEBUG_KEYSTORE_B64` signing identity and fail rather than silently generate/use a different key; verify the APK signature and print package/sdk metadata after assembly. Kept release publication restricted to `anora-trunk`.
- Verification pending: run the full CI scope/tests/build, confirm the generated APK versionCode is greater than the prior release, and compare the signing certificate to the permanent identity. Device install-over test still required; an APK signed with a legacy key from before the permanent key was introduced may require one final uninstall.
- Not changed: app features, renderer, storage, manifest, package ID, existing releases or PR merge state.

The living record of how far the project is. Read it when you arrive; add an entry before you push (see `AGENTS.md`). Newest entry first.

## Current state (updated 2026-12-12)
- Branch `anora-rigging-module-trunk-2026-12-11`: Rigging workspace integration is implemented in the existing Rigging mode and remains isolated in draft PR #4; it is not merged into `anora-trunk`.
- Latest successful integrated APK build: commit `e4338343a2e189a503871e78eac8a7e3ea4a74a3`, Actions run 48841603631. It passed tests and Gradle assembly. It predates the latest documentation-only commits; do not call it the exact latest-head build.
- Latest branch head before this repair: `aa8b34751986c890c2607e1bc6b071909e2f9ca6`. Its scope gate failed because the last documentation commit changed the Rigging README/checklist without updating this progress log. Tests before the gate passed; build was skipped.
- Releases remain restricted to `anora-trunk`; this feature branch only produces test artifacts. No release has been created or overwritten.

### Current Rigging limitations
- Constraints and wheel drivers are authored/stored in the module but are not yet applied to live Three.js transforms or existing animation curves.
- Controller wire geometry is generated but not drawn or pickable in the viewport. Armature bone overlays and bone-only TRS are now connected to the live viewport; full deformation, IK/FK and bone animation remain pending.
- Imported armatures/skinned meshes, skinning/weight painting, IK/FK, path constraints, mechanical joint solvers, undo/history, project persistence and on-device verification remain pending.

### Branch map (as of 2026-12-12)
- Branch `anora-storage-and-modules` (not yet merged, not yet tested on a device): projects now save as files in private app storage instead of WebView `localStorage`; old saved projects migrate automatically on first launch; first two modules (`modules/storage.js`, `modules/frames.js`) split out of `app.js`.
- Latest tested build: **169** (released 2026-12-09 from `anora-fix-animation-render`): fixes to keyframes, graph editor, render camera, Filament display and MP4 export. Device testing in progress: graph editor (drag a key, undo) and save/reopen keyframes.
- Source of truth: `anora-trunk`, created 2026-12-10 from the build 169 code.
- Releases: the permanent signing key secret exists (trunk published build 177 from commit 50b8f45 on 2026-12-10). Still to confirm on a phone: build 177 installs over build 169 without uninstalling (proves it is the same key).

### Branch map (as of 2026-12-10)
| Branch | Last change | Contents | In trunk? |
|---|---|---|---|
| `anora-trunk` | 2026-12-10 | Build 169 code + release safety | - |
| `anora-rigging-module-trunk-2026-12-11` | 2026-12-11 | Rigging module + first live workspace panels; draft PR #4 | no |
| `anora-fix-animation-render` | 2026-12-10 | Build 169 code (trunk was made from it) | yes |
| `anora-render-engine-isolated-2026-12-06` | 2026-12-07 | Isolated Filament experiment | check |
| `anora-mp4-render` | 2026-12-05 | MP4 export with safe cancel | check |
| `anora-multi-camera` | 2026-12-05 | Camera gizmo and lighting sync | check |
| `anora-3d-android` | 2026-12-05 | Animation workspace, compact timeline, test gate | check |
| `anora-camera-ui-refinement`, `anora-render-snapshot`, `anora-build-59`, `anora-build-96`, `blender-mobile`, `studio-03` | older | earlier work | check |
| `main` | 2026-11-28 | Old Studio M0 zip, not maintained | no |

### Open actions
1. **DONE 2026-12-10 (confirm update-over-169 works; delete `KEY_EXPORT_PASSPHRASE` if it still exists).** Save the signing key permanently. The cached key is deleted by GitHub after about 7 days without a build on `anora-fix-animation-render`. Steps: (a) Settings → Secrets and variables → Actions → New repository secret `KEY_EXPORT_PASSPHRASE` (any long passphrase). (b) Actions → "Build Anora 3D APK" → Run workflow on branch `anora-fix-animation-render` with "export signing key" ticked. (c) Download the artifact `anora-signing-key-encrypted`. (d) Decrypt: `openssl enc -d -aes-256-cbc -pbkdf2 -in anora-keystore.b64.enc -pass pass:YOUR_PASSPHRASE`. (e) Save the output as repository secret `ANORA_DEBUG_KEYSTORE_B64`. (f) Delete `KEY_EXPORT_PASSPHRASE`.
2. Other branches still carry the old workflow, which publishes a "latest" release on every push. Avoid pushing to them; move their work into trunk.
3. Branch check done 2026-12-10: every branch is already contained in trunk except `anora-render-snapshot` (1 commit, `aa92aac`, touches `app.js` only; probably superseded by the isolated render-engine work, review before deleting) and `blender-mobile` (separate Blender port experiment, unrelated to the app).

### Planned architecture work
1. Merge feature branches into `anora-trunk` one at a time, running tests after each.
2. Keep splitting `app.js` (about 100 KB) into modules under `modules/` (scene, tools, timeline, export, UI), each with behaviour tests. Done so far: storage, frame helpers. Next candidates: the duplicated MP4 export loops, then the timeline and graph editor.
3. Keep the Filament renderer isolated behind `FilamentSceneBridge`.

## Log

## 2026-12-12 - Repair progress-log gate for Rigging branch (who: ChatGPT)
- Branch: `anora-rigging-module-trunk-2026-12-11`; draft PR #4 remains open and unmerged.
- Cause found: the newest documentation-only commit changed `modules/rigging/README.md` and `CHECKLIST.md` but omitted the mandatory `docs/PROGRESS.md` update. The scope checker correctly blocked the build.
- Changed: this progress log only. No app code, checker, workflow, renderer, storage, signing or release files changed.
- Next: allow CI to validate this repair and compile the current head; then retrieve and verify the resulting APK artifact. Keep release publication disabled on this feature branch.

## 2026-12-11 - Rigging workspace UI integration (who: ChatGPT)
- Branch: `anora-rigging-module-trunk-2026-12-11`; draft PR #4 remains open and unmerged.
- Changed: connected the existing Rigging mode in `app.js` to the isolated module; added live Overview, Armature, Controllers, Constraints, Drivers, Skinning and Mechanical subpanels; wired rig/bone/controller/constraint/driver authoring and wheel-driver enable/influence keyframe controls to the module API. Updated scope policy, checklist and module documentation. No renderer, timeline, storage, manifest, signing or release changes.
- Why: owner approved integration after the isolated module foundation passed its initial test/build gate.
- Tested: integration CI run pending. The preceding module foundation run passed 8 Rigging tests and built a debug APK; this new UI wiring has not yet been tested by CI or on device.
- Not done / known issues: constraints and wheel drivers are currently authored/stored in the Rigging module but are not yet evaluated onto live Three.js object/bone transforms or the existing animation curves. Controller wire geometry is generated but not drawn/pickable in the viewport. Skinning, IK, path constraints, mechanical joint solvers, undo and project persistence are pending.
- Next: run full PR CI and Android build; inspect the APK on the target device; then implement the scene/animation adapters as separate reviewed steps.

## 2026-12-11 - Isolated Rigging module foundation (who: ChatGPT)
- Branch: `anora-rigging-module-trunk-2026-12-11` (from `anora-trunk`); draft PR is pending review and has not been merged.
- Changed: added `modules/rigging/` with the Rigging workspace manifest and subtab model (Overview, Armature, Controllers, Constraints, Drivers, Skinning, Mechanical); armature hierarchy validation/reparenting/mirroring; viewport-only controller wire geometry; initial transform constraint evaluators with scene-object owners and editable/reorderable stacks; restricted arithmetic driver parser; dependency graph with caching and cycle detection; checklist and module documentation. Added `tests/rigging.test.mjs` and wired it into CI; nested module JavaScript files are now syntax-checked recursively. The trunk workflow now also runs for pull requests targeting `anora-trunk` so this module can be validated before merge.
- Why: establish Rigging as an independent workspace module, with Constraints as a subtab, without changing the live editor or render/animation systems.
- Tested: GitHub Actions run 48836852930 passed all existing regression suites plus all 8 Rigging behaviour tests, recursive WebView module syntax checks and the scope/progress gate. Gradle :app:assembleDebug succeeded and uploaded Anora-3D-debug-apk (22,518,835 bytes; artifact expires 2026-12-25). This is a debug artifact from the feature branch, not a release and not a device-tested Rigging UI build.
- Not done / known issues: module is not registered in the live mode selector; controller geometry is not yet drawn/pickable in the viewport; IK, path constraints, mechanical joint solvers, skinning, UI panels and live scene/animation bindings are not implemented. No APK or device test for Rigging.
- Next: run the module tests and syntax checks, fix failures, then continue with constraint/driver UI and host integration only after the module foundation passes review.

## 2026-12-11 - Modern UI themes and Filament upgrade (who: Claude)
- Branch: `anora-modern-ui-filament` (from `anora-storage-and-modules`, so it also carries the storage/modules work).
- Changed: **Filament**: now shows the live scene (object moves, keyframe animation, light, camera and HDRI follow the editor; material or mesh edits refresh the scene about 0.35 s after you stop); real HDRI lighting (`render/IblBuilder.java` builds SH irradiance + a prefiltered reflection cubemap from the bundled `.hdr` files, so metals reflect the environment like the three.js view); SurfaceView by default (what Filament's glTF viewer uses; TextureView kept as "Compatible" in Render settings); async texture loading, so scene swaps do not freeze; MSAA/AA follows the viewport quality setting; optional ambient occlusion with strength stepper; light changes no longer rebuild the IBL object; no-op surface relayouts removed; native info (surface type, quality, HDRI, fps) added to the performance overlay. **UI**: `modules/ui-theme.js` adds themes (Glass Violet default, Glass Mint, Glass Rose, Soft light, Classic = old look), a theme button in the top bar and a picker in Settings, a sliding spring pill for the mode switch, a styled mode menu, cascade-in panels, spring pop-ups, staggered home cards. No backdrop blur (keeps the 3D view fast) and reduced-motion is respected.
- Why: Filament froze on a snapshot, had flat ambient light (no reflections) and rendered through a slower surface than the glTF viewer; the UI looked dated and had no motion.
- Tested: 43 Node tests pass (new: filament-live, ui-theme, updated render-engine); IBL maths checked on a plain JVM against the three bundled HDRIs (uniform sky gives irradiance 1, up/down lighting, face directions, 8 mip levels, about 0.3 s build). NOT compiled against Android/Filament here (no SDK in the sandbox) and NOT run on a phone: the CI build is the first compile.
- Not done / known issues: imported-model skeletal animation (mixers) is not live in Filament (scene refreshes when the frame changes while scrubbing); only the sun light is sent (spot/point lights not in Filament); if the HDRI looks mirrored or rotated against three.js, adjust the yaw in `FilamentRenderer.applyEnvironmentRotation`; if live moves do not show, the node-name lookup failed and the page falls back to quiet-period refreshes; custom (user-loaded) HDRIs are not sent to Filament; no dynamic resolution or bloom (to keep the look equal to three.js); long-press object menu and bottom-sheet redesign from the wishlist are not part of this build.
- Next: install the branch APK, check Filament (HDRI orientation, live move, quality, fps in the overlay), then merge to `anora-trunk` to publish.

## 2026-12-10 - Robust project storage, first modules, docs (who: Claude)
- Branch: `anora-storage-and-modules` (from `anora-trunk`).
- Changed: new `storage/ProjectStorage.java` (projects as atomic files in private app storage, id validated against path tricks) exposed to the page as `AndroidProjects`; new `modules/storage.js` (device files, falls back to localStorage in a browser, one-time migration of old saved projects, old copy kept unless every project is copied safely); new `modules/frames.js` (pixel helpers moved out of `app.js`); `app.js` uses them; scope checker allows new files under `modules/`, `storage/` and `tests/`; workflow runs the new tests and syntax-checks modules; `AGENTS.md` filled in; scope doc cleaned up.
- Why: projects lived in WebView localStorage (about 5 MB, last 12 only) and could vanish with cleared app data; `app.js` was one 2,000-line file and the scope checker blocked the planned split; `AGENTS.md` was an unfilled template.
- Tested: 29 Node tests pass (11 new behaviour tests for storage and frames); Java `ProjectStorage` compiled and checked with a small harness (write, overwrite, list, remove, path-traversal ids refused, no temp leftovers); JS syntax checks pass. NOT yet built as an APK or run on a phone.
- Not done / known issues: imported models, lights and image/video planes are still not saved inside the project (only editable meshes, cameras and animation). Signing key secret was added by the owner's collaborator after this entry was drafted (see Current state). The two MP4 export loops in `app.js` are still duplicated.
- Next: build the branch APK from CI, test save, close and reopen on the phone, then merge to trunk. Then embed imported models in saved projects.

## 2026-12-10 - Trunk branch, safe releases and progress log (who: Claude, added by hand)
- Branch: `anora-fix-animation-render`, then `anora-trunk` created from it.
- Changed: workflow (only `anora-trunk` publishes; permanent signing key from a secret, old cache as temporary fallback; one-time encrypted key export; release notes include this log's newest entry and commits since the last release), scope checker (requires a progress entry on every push), scope policy, new `AGENTS.md` and this file.
- Why: every branch could publish a "latest" build, and the signing key lived only in an expiring GitHub cache, which forces users to uninstall (and lose projects) when it changes.
- Tested: no app code changed. Existing animation and render-engine tests run on push.
- Not done / known issues: key secret not yet added (Open action 1); other branches still publish (Open action 2).
- Next: add the key secret, then merge feature branches into trunk and start splitting `app.js`.
