# Anora 3D progress log

The living record of how far the project is. Read it when you arrive; add an entry before you push (see `AGENTS.md`). Newest entry first.

## Current state (updated 2026-12-12)
- Branch `anora-rigging-module-trunk-2026-12-11`: Rigging workspace integration is implemented in the existing Rigging mode and remains isolated in draft PR #4; it is not merged into `anora-trunk`.
- Latest successful integrated APK build: commit `e4338343a2e189a503871e78eac8a7e3ea4a74a3`, Actions run 48841603631. It passed tests and Gradle assembly. It predates the latest documentation-only commits; do not call it the exact latest-head build.
- Latest branch head before this entry: `aa8b34751986c890c2607e1bc6b071909e2f9ca6`. Its scope gate failed because the last documentation commit changed the Rigging README/checklist without also updating this progress log. The code tests before the gate passed; build was skipped.
- Releases remain restricted to `anora-trunk`; this feature branch only produces test artifacts. No release has been created or overwritten.

### Current Rigging limitations
- Constraints and wheel drivers are authored/stored in the module but not yet applied to live Three.js transforms or existing animation curves.
- Controller wire geometry is generated but not drawn or pickable in the viewport.
- Imported armatures/skinned meshes, skinning/weight painting, IK/FK, path constraints, mechanical joint solvers, undo/history, project persistence and on-device verification remain pending.

## Log

## 2026-12-12 - Repair progress-log gate for Rigging branch (who: ChatGPT)
- Branch: `anora-rigging-module-trunk-2026-12-11`; draft PR #4 remains open and unmerged.
- Cause found: the newest documentation-only commit changed `modules/rigging/README.md` and `CHECKLIST.md` but omitted the mandatory `docs/PROGRESS.md` update. The scope checker correctly blocked the build.
- Changed: this progress log only. No app code, checker, workflow, renderer, storage, signing or release files changed.
- Next: let the branch CI re-run the scope gate and compile the current head; then retrieve and verify the resulting APK artifact. Keep release publication disabled on this feature branch.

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
- Tested: GitHub Actions run 48836852930 passed all existing regression suites plus all 8 Rigging behaviour tests, recursive WebView module syntax checks and the scope/progress gate. Gradle `:app:assembleDebug` succeeded and uploaded Anora-3D-debug-apk. This is a debug artifact from the feature branch, not a release and not a device-tested Rigging UI build.
- Not done / known issues: module is not registered in the live mode selector; controller geometry is not yet drawn/pickable in the viewport; IK, path constraints, mechanical joint solvers, skinning, UI panels and live scene/animation bindings are not implemented. No APK or device test for Rigging.
- Next: run the module tests and syntax checks, fix failures, then continue with constraint/driver UI and host integration only after the module foundation passes review.
