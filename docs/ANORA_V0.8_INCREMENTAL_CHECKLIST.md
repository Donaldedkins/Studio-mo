# Anora 3D v0.8 incremental upgrade checklist

## Preserve — do not replace
- [x] Android project structure and minSdk 24 compatibility (Android 7.0+; target device Android 9).
- [x] Three.js/WebGL renderer and existing custom rendering path. Do not add Eevee or Cycles.
- [x] Existing modelling, primitive, material, solid and import modules.
- [x] Existing Anora dark theme, accent colour and A launcher mark.
- [x] Existing home/project/preferences screen and project-save path.
- [x] Existing quaternion animation interpolation and motion-path implementation.

## v0.8 targeted corrections committed
- [x] Viewport uses the full canvas behind overlay panels.
- [x] Scene and Options panels are independently resizable.
- [x] Animation editor has a vertical resize handle and configurable height.
- [x] Graph Editor is switched to a full-screen editor workspace instead of the compact bottom strip.
- [x] Scene rows expose visibility and parenting controls.
- [x] Undo/Redo controls use symbols.
- [x] Keyframe insert/delete operations enter the undo/redo history.
- [x] Numeric slider controls include compact decrement/increment, decimal readout and direct numeric entry.
- [x] Keep camera scene object registration and selectability; camera is keyed as an object transform through the normal object key target.

## Ten feature workstreams to implement incrementally
1. Extrude, cut and loop-cut reliability and interaction polish.
2. Bevel segment-count adjustment and topology validation.
3. Subdivision and mesh refinement.
4. Footage import robustness and image/video plane management.
5. Motion-tracking point controls and track cleanup.
6. Track-error filtering and minimum track length.
7. Camera calibration and focal-length solving controls.
8. Rigging: armature creation, bone editing and pose mode.
9. IK/FK, skin weighting and editable motion paths/graph easing.
10. Device performance diagnostics: CPU/GPU/RAM/battery and scene warnings.

## Explicitly not represented as complete yet
- Rigging, IK/FK and skin weighting remain incomplete and require dedicated implementation and device tests.
- Motion tracking/camera solving remains incomplete; footage placement is not a complete tracking system.
- Full camera visual fidelity and camera-view interaction require comparison against the user's Blender reference screenshots.
- Undo/redo coverage across every editing operation requires an audit of each tool and interaction.
- The ten workstreams above are the next planned increments, not claims that all ten were completed in this APK.

## Release acceptance
- [ ] Gradle Android debug build succeeds.
- [ ] Install and smoke-test on Android 9 device.
- [ ] Verify panel resizing, graph full-area layout, scene hide/parent, slider controls and keyframe undo/redo.
- [ ] Verify no regression in home, save/open, modelling and material workflows.
