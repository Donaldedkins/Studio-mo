# Anora Rigging Development Checklist

Use this as the ordered implementation and release gate. A checked item means it has been implemented and tested—not merely designed.

## 0. Compartmentalization and safety
- [x] Keep all Rigging source under `app/src/main/assets/www/modules/rigging/`.
- [x] Keep the `app.js` integration limited to importing the module and rendering the Rigging page; leave existing animation files, renderers, project storage, and other modules untouched.
- [ ] Keep the work on `anora-rigging-module-trunk-2026-12-11`; do not merge into `main`, `anora-trunk`, or the Filament PR without approval.
- [x] Add module-level tests and document public interfaces.
- [x] Verify the Android debug build; on-device verification remains open.

## 1. Module foundation
- [ ] Define stable rig, bone, controller, constraint and driver IDs.
- [x] Support Character, Mechanical and Hybrid rig profiles.
- [ ] Add create / rename / duplicate / delete rig operations.
- [x] Add versioned module serialization; undo integration remains open.
- [ ] Ensure missing or unsupported data fails safely on project load.

## 2. Skeleton and mechanical hierarchy
- [x] Create armatures and bones; edit head/tail, parent and connected state through module APIs.
- [x] Mirror bones with consistent left/right naming and orientation.
- [ ] Separate deform, control and helper bones.
- [ ] Support rigid-part hierarchies and independent pivots.
- [ ] Add joint axis, rest pose and local/global transform spaces.

## 3. Controller shapes
- [x] Built-in cube, circle/ring, sphere, square, diamond, arrow and cross geometry.
- [ ] Custom curve controller creation, editing, save/reuse and assignment.
- [ ] Independent shape size, offset, rotation, color and visibility.
- [x] Click/pick controller selects its associated rig control.
- [ ] Left/right/centre color conventions and selected-state styling.
- [x] Controller overlays are hidden for still/sequence/MP4 rendering, GLB export and Filament scene snapshots.

## 4. Skinning and deformation
- [ ] Bind mesh to armature.
- [x] Automatic weights and per-bone weight groups in module data; live vertex-buffer binding remains open.
- [x] Programmatic weight painting and normalization with preserved per-vertex sums.
- [ ] Interactive viewport weight paint, smoothing, mirroring, locking and live deformation.
- [ ] Live deformation preview and joint stress tests.
- [ ] Twist bones, corrective deformation and optional facial controls.

## 5. Constraint engine
- [x] Constraint stack: add, remove, reorder, enable/mute and influence in module state.
- [ ] Target and bone-subtarget assignment; local/world/pose spaces.
- [ ] Copy Location, Rotation, Scale and Transforms.
- [ ] Child Of and maintain-offset behaviour.
- [ ] Limit Location, Rotation, Scale and Distance.
- [ ] Follow Path, Clamp To, Track To, Damped Track and Locked Track.
- [ ] Transformation, Action and Shrinkwrap.
- [x] Two-bone IK positional solver with target/pole geometry and reach clamping.
- [ ] Convert IK solutions into local bone rotations and apply to the live pose/viewport.
- [ ] Spline IK, Stretch To, Maintain Volume and Armature.
- [ ] Mechanical Fixed, Hinge, Slider, Gear, Rack-and-Pinion and Spring.
- [ ] Per-constraint tests for axes, spaces, offsets, influence, mute and invalid targets.

## 6. Driver system
- [ ] Driver editor with source/target property pickers.
- [x] Safe arithmetic expression parser (no eval / Function); named source binding UI remains open.
- [ ] Arithmetic, parentheses and documented math functions.
- [ ] Remapping, clamp/range, mute/enable and useful error messages.
- [ ] Drivers usable by objects, bones, cameras, lights, materials and animation properties.
- [ ] Dependency ordering, cycle detection and cached evaluation.
- [ ] Deterministic results when scrubbing forward, backward or jumping to a frame.

## 7. Mechanical animation acceptance
- [ ] Car root follows a curve and exposes signed travelled distance.
- [ ] Wheel rotation uses signed distance / effective radius in radians.
- [ ] Automatic wheel-roll contribution is additive and does not overwrite manual wheel animation.
- [x] Wheel-roll driver has an enable/mute switch and 0–1 influence control.
- [x] Enable and influence can be keyframed; enable uses stepped evaluation and influence supports interpolation.
- [ ] Animator can key influence to zero while airborne and restore it on landing.
- [ ] Reverse motion reverses wheel rotation; stopping stops accumulation.
- [ ] Steering controls front-wheel angles.
- [ ] Optional Ackermann geometry differentiates inner/outer wheel angles.
- [ ] Suspension and doors are independently controllable.
- [ ] Robot arm IK respects joint limits and target/pole controls.

## 8. Animation integration
- [x] Controller widgets can key independent location, rotation and scale channels and evaluate on timeline playback/scrubbing.
- [ ] Existing timeline and graph editor remain unchanged.
- [ ] Pose save/restore and reset.
- [ ] Motion paths and scrubbing evaluate drivers and constraints deterministically.
- [ ] Bake procedural results to ordinary keyframes when requested.

## 9. UI and usability
- [x] Dedicated Rigging tab with Character / Mechanical / Hybrid profile creation.
- [ ] Context-sensitive left tool pad and right properties panel.
- [x] Initial Constraint stack and Drivers panels; live evaluation binding remains open.
- [ ] Controller shape editor and reusable presets.
- [x] Basic humanoid rig generator creates a skeleton and separate controller widget for each generated bone.
- [x] Clear distinction between deform bones, controller widgets and helper data in the viewport.
- [ ] Viewport overlays never enter final renders.

## 10. Verification and release
- [x] Unit tests for hierarchy, constraints, drivers and dependency cycles.
- [ ] Regression tests for existing editing, animation, render and project save/load.
- [ ] Test low-memory scenes and large rigs on target Android hardware.
- [ ] Verify no controller overlays in every render engine and export format (hidden in the current still/sequence/MP4, GLB and Filament paths; regression verification remains open).
- [ ] Build debug APK and install/test on device.
- [ ] Record known limitations; do not mark unsupported constraint types as complete.
- [ ] Obtain approval before merging this package into `anora-trunk` and publishing a release.
