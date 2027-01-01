# Anora 3D progress log

## 2027-01-01 - import previews, object tree, group origin, mesh detail (who: Claude)
- Branch: anora-import-preview-hierarchy-2026-12-31 (from anora-render-depth-2026-12-30)
- Changed: file browser has picture/video thumbnails and a preview window before import; files are served with their real type. Scene tree shows nesting (guides, fold button, type icons, child count, dimmed when hidden) and opens to the selected part; wider panel. Selected group shows an origin dot and has "Origin to centre/bottom". Image to Mesh: Draft/Standard/Professional quality, edge-snapped AI depth, surface detail from the picture, 1024 px normal map.
- Why: owner request 2026-12-31.
- Tested: Node tests; headless Chrome (group, move by child, tree, preview with a stand-in file bridge). Java compiles only on CI. Not phone-tested.
- Not done / known issues: video playback and thumbnails need a phone test. A single photo cannot show hidden sides; surface detail reads light as raised, so painted patterns can emboss.
- Next: phone test.

## 2026-12-30 - depth AI for Image to Mesh, Filament quality (who: Claude)
- Branch: anora-render-depth-2026-12-30 (from anora-fast-mp4-2026-12-27)
- Changed: on-device Depth Anything V2 Small (ONNX) replaces brightness guessing; mesh mode can cut the object from its background; projection mode is unlit and keeps planes flat. Filament: full-resolution AO on High/Ultra, higher shadow bias, contact shadows, screen-space reflections on Ultra, 256 px reflections on the high tier.
- Why: owner reported poor depth, the two modes looking alike, and grainy/speckled renders.
- Tested: node tests only. Java build is checked by CI. Not phone-tested.
- Not done / known issues: APK grows (model about 27 MB plus ONNX Runtime). Monocular depth is relative, not measured. The back of a mirrored model is a copy, not reconstructed.
- Next: phone test on the S8+ (memory and speed of depth AI).

## 2026-12-27 - MP4 quality and Filament encode speed (who: Claude)
- Branch: `anora-fast-mp4-2026-12-27`.
- Changed: MP4 bitrate doubled; optional "High quality MP4" (supersampling and 2048 sun shadow, Original engine, no motion blur, fast path only); Filament MP4 uses the fast encoder.
- Why: owner asked for the listed accuracy and speed gaps to be fixed.
- Tested: Node tests and syntax check only. Not run on a phone.
- Not done / known issues: motion blur speed, colour match against the old build, high quality with depth of field.
- Next: phone comparison.

## 2026-12-27 - Faster MP4 export (who: Claude)
- Branch: `anora-fast-mp4-2026-12-27` (from `anora-ux-overlap-fix-2026-12-27`).
- Changed: new `modules/video-fast.js` (WebCodecs H.264 from the canvas); `MainActivity` only muxes the chunks; `exportMp4` falls back to the classic path when unsupported.
- Why: owner reported slow rendered export and has production deadlines.
- Tested: Node tests and syntax checks. Not run on a phone; speed gain not measured.
- Not done / known issues: Filament MP4 export is unchanged. Motion blur still reads pixels back. After a fast-path failure, export again to use the classic path.
- Next: compare export time and picture on a phone.

## 2026-12-27 - Floating controls no longer cover each other (who: Claude)
- Branch: `anora-ux-overlap-fix-2026-12-27` (from `anora-bevel-uv-paint-2026-12-20`).
- Changed: new `modules/ui-layout.js` (the tool OK/Cancel bar, Timelines sheet and popups take priority; other floating controls are put away while they are open; OK/Cancel sit on the top line of the bar); side panels stop above the bottom buttons; "Close graph" button; camera pill moved below the stats; narrow-screen top bar keeps Save visible; new `tests/ui-layout.test.mjs`.
- Why: owner reported OK and other buttons hidden during loop cut, bevel and other temporary tools.
- Tested: headless Chrome at 640x360, 740x360 and 846x412 with an automated covered/cut-off button check over the modes and the tool popups; Node tests. Not tested on a phone.
- Not done / known issues: not every dialog was checked (file browser, import flows, car driver, keyer, render progress). `anora-overlap-minimize` (tuck-away tray) is still unmerged and not included.
- Next: phone test, then merge to `anora-trunk`.

## 2026-12-20 - Bevel, UV unwrap, retopologize, texture paint, polygon limit, camera-view pop-up (who: Claude)
- Branch: `anora-bevel-uv-paint-2026-12-20` (from `anora-image-to-mesh-2026-12-17`). Not merged to trunk.
- Changed: `modules/modeling/bevel.js` replaces the simple chamfer: amount with Offset/Width/Depth/Percent, segments 1-16 (1 = chamfer), shape 0-1 (0.5 round, 0.25 flat, below concave, above convex), Superellipse / Stair-step / Moulding profiles (custom point lists supported in code), clamp overlap, closed corners where several chosen edges meet; Edit-mode Bevel tool uses it (slider names for choice values). `modules/modeling/limits.js`: polygon cap raised from 20,000 to a device-based default (30k-150k by memory), adjustable 5k-250k in Edit mode ("Polygon limit", saved on the device) with a colour status line. `modules/texture/uv.js` smart UV unwrap (angle-limited islands, flattened, packed with one shared scale) and box reset; `retopo.js` isotropic remesh to a target polygon count (keeps hard edges and open borders, snaps to the original surface, optional quads, cancellable) and optionally unwraps afterwards; `paint.js` + `ui.js` texture paint in the Material tab (colour/roughness/metallic/emission slots, brush size/hardness/opacity/flow, normal/multiply/add/erase/smudge, fill, colour pick, hue/saturation/brightness/contrast/invert, load picture, texture size, undo/redo tied to Anora's Undo). UV layouts and painted textures are saved in the project. `modules/camera-jump.js`: a small "Camera view" pill at the top of the viewport when a camera is selected; vanishes after 3 s, on tap, or when the selection changes.
- Why: owner request 2026-12-20.
- Tested: 4 new test files (bevel closed-mesh and Euler checks over 1-16 segment counts, profile maths; retopology and UV; paint buffer; limits; pill timing) plus all existing tests, 205 passing; `node --check` on `app.js` and `editor.js`. Not run in a browser or on a phone.
- Not done / known issues: the new polygon limits are estimates, not measured on an S8+; Boolean keeps its own 12,000-face limit; retopologize is blocked on rigged shapes; imported models keep their own UVs (no unwrap/retopo for them yet) but can be painted; paint on very large textures is slower; bevel needs edges shared by two faces and clean fans; custom bevel profile drawing has no UI yet; Filament shows painted textures after its normal live refresh, untested.
- Build note: first CI run (50669437594) passed all tests but the scope check blocked `editor.js`; it is now allowlisted for this task (owner asked for bevel in modeling).
- Next: phone test, tune the limits from real measurements, bevel profile drawing UI.

## 2026-12-17 - Image to Mesh tab and Corridor Key style chroma key (who: Claude)
- Branch: `anora-image-to-mesh-2026-12-17` (from `anora-filament-realism-2026-12-16`). Not merged to trunk.
- Changed: new 10th mode tab "Image to Mesh" with Generate Mesh and Generate Projection Mesh (`modules/image-mesh/`: `maps.js`, `triangulate.js`, `generate.js`, `decode.js`, `ui.js`). Error-driven adaptive Delaunay triangulation inside the alpha mask (transparent PNG areas excluded), optional depth or normal map input, estimated depth when none, mirror toggle (closed solid vs open hollow shell), min/max polygon steppers plus detail tolerance, progress bar with Cancel, optional normal and depth (bump) maps on the material, result placed on the source plane's position/rotation/scale. Projection mode puts vertices on projector rays with exact pixel UVs and a projector camera. Edits keep the picture mapped (UV re-applied in `rebuild`) and the texture is saved in the project. Chroma key for image and video planes (`modules/keying/`): key colour (green/blue/custom, learn from context frames), hint frames and imported hint mattes, tolerance, softness, clip black/white, matte gamma, grow/shrink, feather, despeckle, despill with limit and brightness restore, edge decontaminate, input gamma, views (matte black and white, foreground, over checkerboard, hint, spill). Runs as a GPU shader hook on the plane material. `app.js` hooks only (imports, `importImageObject`, `rebuild`, Material tab key panel, tab entry, save/load).
- Why: owner request 2026-12-17.
- Tested: `tests/image-mesh.test.mjs` and `tests/keying.test.mjs` (added to the workflow); all 168 unit tests pass. Headless Chromium: app loads with 10 tabs and no errors, both generate modes ran on a transparent PNG, the key shader compiled and keyed a green image (matte, hint and off states checked by reading pixels). Not tested on a phone.
- Not done / known issues: depth with no map is a heuristic (silhouette balloon plus brightness relief), not AI depth estimation; the neural Corridor Key model is not bundled, the controls drive a classical keyer for now; keyed planes show in Anora Original renders, not in Filament; media planes are not saved in projects, so key settings are not either (the generated mesh is saved); TGA and TIFF are not read.
- Next: phone test on the S8+, tune default tolerances, consider a bundled depth model and the Corridor Key model.

## 2026-12-16 - Filament realism presets and HDRI lighting toggle (who: Claude)
- Branch: `anora-filament-realism-2026-12-16` (from `anora-upgrade-2026-12-15`). Not merged to trunk.
- Changed: `FilamentRenderer.setLook` / `setHdriLighting` and matching `FilamentSceneBridge` methods: tone mapper (ACES, Filmic, Neutral, Linear), bloom, MSAA 0/2/4, FXAA, AO quality, soft shadows (DPCF), dynamic resolution, and HDRI lighting on/off with a flat ambient fallback. New `modules/filament-look.js` (presets Fast, Balanced, Realistic, Max, Custom; first-run default from `navigator.deviceMemory`) and a "Realism look" + "Lighting" section in the Render panel (every value stays manual). Test `tests/filament-look.test.mjs` is added to the workflow; one source-text check in `tests/render-engine.test.mjs` now accepts `effectiveIbl()`.
- Why: owner asked for Filament renders closer to the official glTF viewer, with manual controls and presets, and HDRI that can be turned off while light objects keep working.
- Tested: all unit tests pass locally. Java is NOT compiled here (no Filament jar offline); the CI build is the first compile. First CI compile failed on `ToneMapper.PBRNeutral` (missing in 1.56, now `ToneMapper.Generic` for "neutral") and `minScale` (float, not float[]); both fixed.
- Not done: no on-phone check of speed or looks; scene lamps still do not appear in Filament beyond the existing lamp support.
- Next: install the CI APK, try each preset on the S8+, report fps and looks.

## 2026-12-16 - render pipeline upgrade, timing, Filament orientation (who: Claude)
- Branch: `anora-upgrade-2026-12-15`. Filament frames were flipped a second time after native readback, so Filament images, sequences and videos came out upside down; the extra flip is removed.
- MP4 and Filament motion blur now blend in linear light, jitter sample times per frame (no repeating ghost steps), and draw a still moment once instead of once per sample (`render-static.js`, `render-samples.js`).
- Added per-stage render timing (`render-timing.js`); the MP4 finish message reports total, per-frame time and the slowest stages.
- Tested: unit tests for jitter, linear blend, still-sample detection and timer. Speed gains are not measured on a phone yet.

## 2026-12-16 - layout and viewport hotfix, Filament lights (who: Claude)
- Branch: `anora-upgrade-2026-12-15`. Fixed regressions from the previous build: the render cover ignored its `hidden` attribute (inline `display:flex`) and stayed over the viewport, so the 3D view was black and taps were blocked; scene rows were squeezed by an old 3-column grid override so the drag handle swallowed long-presses; the ▲▼● gizmo buttons now sit under the right pad level with the TRS row; the Timelines button no longer overlaps Play. A global `[hidden]{display:none!important}` guards the rest.
- Added Filament lights: point, spot and sun lamps are sent to the native renderer (`setLamps` in `FilamentSceneBridge` / `FilamentRenderer`), up to 8 lamps, 2 shadow casters.
- Tested: all unit tests, headless phone-size layout, tap, long-press and still-render checks. Java only syntax-checked locally; not phone-tested.

## 2026-12-16 - texture-scroll keys and label cleanup (who: Claude)
- Branch: `anora-upgrade-2026-12-15`. Material key set gains `texu` / `texv` (texture scroll sideways / up) in `anim/material.js` and the channel lists in `app.js`; leftover "graph editor" comments renamed to Motion Graph. This closes the original upgrade list except what Android does not allow (per-app CPU/RAM/GPU slices and stop buttons).
- Tested: unit tests incl. texture offset; no phone test.

## 2026-12-16 - build scope fix for background render service (who: Claude)
- Branch: `anora-upgrade-2026-12-15`. Added `RenderService.java` to the approved paths in `scripts/check-build-scope.mjs` (it was blocking the previous push). No app code changed in this entry.
- Tested: scope check passes locally. The Android Java is still only syntax-checked; the CI build is its first real compile.
- Not done: texture-scroll key; per-app stop buttons (not possible on Android).

## 2026-12-16 - lights, camera blur, hierarchy drag, render upgrades (who: Claude)
- Branch: `anora-upgrade-2026-12-15`, commits 4 and 5. Not merged to trunk.
- Changed: `modules/lamps.js` (point/spot/sun lights as scene objects, saved with the project, Add light modal; Filament still uses its own sun, so scene lights show in the Anora Original viewport/renders only); left pad now lists all shapes, Camera and Light (removed from Lighting mode); `modules/dof-post.js` (depth of field for both engines: Three bokeh, Filament image blurred with Three-drawn depth; used by final renders and by the camera-view "Update render" button, Filament shows a preview card); `modules/tree-drag.js` (⠿ handle in the scene list: drop on a row to parent, on the top bar to take out of its group); `modules/render-samples.js` (blur samples 3-15, integer accumulation) and Filament motion blur for MP4 and PNG sequences; `modules/render-cover.js` (viewport covered during renders so it no longer stretches, live preview, Conceal render and Cancel render buttons under the Rendering N/M hint); hardware donut (RAM, CPU, Battery, GPU note) in the stats card.
- Tested: unit tests (`tests/graph-editor.test.mjs`), headless Chromium: app loads clean, lights add from the modal, DOF module blurs by focus distance and keeps colours. Not tested on a phone.
- Limits: Android does not expose other apps' CPU/RAM/GPU use, so there are no per-app slices or stop buttons; GPU load cannot be read.
- Native (commit 6): `RenderService.java` (foreground service with progress notification and Cancel action, optional draggable floating monitor over other apps with Cancel, long-press its X to hide it while the render continues, completion notification that opens a preview card), `AndroidRender` bridge in `MainActivity.java`, manifest permissions (foreground service, notifications, wake lock, overlay) and `singleTop`. While a render runs the page is no longer paused when Anora is backgrounded (Original engine only; Filament's surface is released in the background so Filament renders may pause until you return). The save picker waits until you are back in the app. NOT compiled or run on a device here: only a syntax check; the CI build is the first real compile.
- Not done: texture-scroll key channel; per-app stop buttons (Android does not allow it).

## 2026-12-15 - Graph Editor, Motion Graph, timelines, draggable keys, editable paths (who: Claude)
- Branch: `anora-upgrade-2026-12-15`, third commit. Not merged to trunk.
- Changed: the old curve view is now "Motion Graph" (values over time); new `modules/anim/graph-editor.js` + `easing.js` (floating Graph Editor card: segment curve, two draggable bezier handles, presets linear/ease/in/out/overshoot/anticipate/hold, scope key/channel/all axes). Timeline keys (`anim/keydrag.js`) are one tick per keying set and time, draggable (snaps to frames, moves the whole set), long-press opens the Edit/Delete menu, and keys outside the active set (e.g. position when in Rotation) are grayed. `anim/timelines.js`: "Timelines" button above the strip lists every animated owner, tap one to edit it, with a dropdown of the animated property set. `anim/material.js`: new Material key set (opacity, roughness, metalness, glow). `modules/path-edit.js`: shared path editor (drag points, tap a point for 2 handles, tap the line to add a point) used by the car driver path (handles saved as `ho`/`hi` per point, `drive/core.js` samples cubic segments only when handles exist) and by object motion paths (`anim/motion-path-edit.js`; handles bend a segment by setting each axis' bezier value handle).
- Tested: unit tests `tests/graph-editor.test.mjs`; headless Chromium load shows no console errors. Not tested on a phone: touch feel of key dragging/long press, handle picking size, motion-path handle mapping (an axis with equal start/end values cannot be bent).
- Not done: texture-scroll key channel, Add light modal and shapes in the left pad, live camera blur, drag-out-of-hierarchy, and all render items.

## 2026-12-15 - free drag, longer gizmo shapes, bigger scale handles (who: Claude)
- Branch: `anora-upgrade-2026-12-15`, second commit. Not merged to trunk.
- Changed: new `modules/free-drag.js` (in Move mode, press on the selected object, also where the gizmo overlaps it but not on a handle, and drag to carry it on the plane facing the camera; works for a multiselection; one undo step); `modules/gizmo-style.js` now also lengthens arrows, scale ends, shafts and touch pickers, grows rotate arcs from their middle (full ring at length 2), makes scale shafts span both ends and scale handles bigger; multiselect auto window 0.9 s to 1.2 s.
- Tested: unit tests (`tests/multiselect.test.mjs`). No phone test: whether a touch on the object reliably wins over orbit, and the new scale handle feel, are unverified.
- Not done: the animation, paths, light, camera-blur and render items listed in the previous entry.

## 2026-12-15 - multiselect, gizmo size/style, Motion Graph label (who: Claude)
- Branch: `anora-upgrade-2026-12-15` (from `anora-import-objects-ux`). Not merged to trunk.
- Changed: new `modules/multiselect.js` (tap a second object within 0.9 s, in the viewport or the scene list, to start multiselect; further taps add/remove; one gizmo moves, turns or sizes all; tiny right-edge "✕ Multi" button leaves it; one undo step per drag) and `modules/gizmo-style.js` (right-edge hold-to-grow/shrink ▲ ▼ buttons and a round button opening a card for colour saturation, line width, line length; saved on the device); scene list highlights multiselected rows; the isolate-animate button now reads "Motion Graph". Hooks in `app.js`, `hierarchy-ui.js`, `objects/actions.js`; test `tests/multiselect.test.mjs` and a workflow step.
- Why: owner request of 2026-12-15 (first bundle of a larger Anora upgrade list).
- Tested: unit tests (pivot maths incl. parented members, gizmo style on a stand-in gizmo). No Android device test; gizmo shaft look and the 0.9 s auto-trigger feel are unverified on a phone.
- Not done / known issues: real graph editor with handles, editable motion/car paths, draggable keys with long-press delete, rotation-only key view, Timelines list, Add light modal and shapes in the left pad, live camera blur, all render items (conceal button, Filament motion blur, 15 samples, background render overlay and notification, hardware donut), drag-out-of-hierarchy. The main graph is not yet renamed everywhere (only the isolate-animate button).
- Next: phone test this bundle, then the animation/graph bundle.

## 2026-12-14 - import and object-handling upgrade (who: Claude)
- Branch: `anora-import-objects-ux` (from `anora-rig-operating-spec`, plus the unmerged `anora-import-hierarchy-2026-12-13`). Not merged to trunk.
- Changed: zip import and name-based texture matching; stray part origins centred on import; tap picks the whole model then drills in; long-press menu (isolate, delete, properties, animate in isolation, group/ungroup, origin); editable ground; in-app file browser (`storage/FileBrowser.java`, storage permissions in the manifest); Filament object limit 48 MB to 100 MB; renderer switcher needs a 3 s hold.
- Why: owner request of 2026-12-14.
- Tested: unit tests; headless Chromium with a generated zipped model and a stand-in file bridge. No Android device test.
- Not done / known issues: TGA textures are not read; parts fused into one mesh in the source file cannot be separated; very large (near 100 MB) models are untested on a phone and may run out of memory, especially when saving the project.
- Next: phone test, then merge to `anora-trunk` on the owner's approval.

## 2026-12-13 - Widget pivot and authored-placement correction (who: ChatGPT)
- Branch: `anora-widget-pivot-restoration-2026-12-13`, based on the isolated pose-widget TRS branch; no merge to `anora-trunk`.
- Corrected the facing-controller mapping so the widget keeps its authored offset, side-to-side movement follows an arc around the bone head/root, and axial movement changes bone length without changing width/depth.
- Added automatic assignment classification: a widget centred around the middle of a bone uses enclosing/object-style control (translation moves the whole bone, rotation turns it around its centre); an offset widget uses facing/endpoint-style control. Widget scale remains independent.
- Kept the existing separate widget/bone selection, TRS2 path, keyframe state, and direct bone manipulation.
- Scope: only `modules/rig/core.js`, `mode.js`, `widgets.js`, `tests/rig.test.mjs`, and scope/progress documentation changed; no `app.js`, renderer, signing, or release changes.
- Validation pending: full Rigging tests and Android CI; device verification is still required before calling the APK complete.


## 2026-12-13 - Widget Pose Limited Motion refinement (who: ChatGPT)
- Branch: `anora-pose-widget-trs-2026-12-13`, continuing the isolated Build 382 pose-widget work; no merge to `anora-trunk`.
- Refined: forward/backward widget drag now changes a dedicated local-axis stretch channel on the assigned bone, stretching or shortening the skinned/parented object along the bone without changing its width/depth. Sideways drag remains on a forward-facing semi-spherical arc at the current length; the widget is kept at the bone tip and faces back toward the bone. The Limited Motion toggle remains default-ON, keyframable, and OFF retains the existing TRS1 movement path.
- Tests added for forward/backward length changes, left/right semi-sphere movement, forward-hemisphere protection, and axial-only stretch.
- Update mechanism report: the owner reports the update mechanism on the Build 382 artifact did not work. This change deliberately does not alter signing or update code. The repository currently has no in-app update checker; APK replacement depends on Android accepting the package update (matching application ID/signing certificate and a higher versionCode). Exact device symptom still needs confirmation.
- Validation: fresh full CI run required after this isolated edit. No Android device test yet; do not describe this as phone-verified.


## 2026-12-13 - Pose widget TRS modes (who: ChatGPT)
- Branch: `anora-pose-widget-trs-2026-12-13`, based on `anora-rig-fixes-car`; isolated and not merged.
- Changed: `modules/rig/core.js` adds TRS1 as the default and stores the selected pose target/mode; `modules/rig/mode.js` adds TRS1/TRS2 controls, preserves pose selection across sub-tabs, defaults assigned bones to their widgets, and lets TRS1 widget translation aim the bone around its pivot while widget scale remains independent. A widget in the lower/behind-pivot hemisphere cannot flip the bone downward.
- Validation: Rigging tests, all repository regression tests, WebView JavaScript syntax checks, and the first isolated APK build/signature check passed on the immediately preceding implementation commit. The latest aiming/twist refinement is queued for a fresh full validation. No Android device test yet.
- Not done: on-device feel/axis verification; no merge to trunk or release until validation and owner approval.


## 2026-12-12 - Rigging workspace integration repair
- Started from the signed `anora-trunk` head after Build 314; retained the trunk Gradle versionCode and signing workflow rather than importing conflicting versions from the stale Rigging branch.
- Ported only the Rigging module, its tests and its workspace registration into `app.js`; added CI execution of Rigging behaviour tests and syntax checks for nested module files.
- Kept the integration on `anora-rigging-integration-repair-2026-12-12` for CI and APK validation before any trunk release. Rigging UI/data foundations are now exposed in the app; live Three.js pose application, controller viewport picking, skin deformation and project persistence remain explicitly incomplete and must not be described as finished.

The living record of how far the project is. Read it when you arrive; add an entry before you push (see `AGENTS.md`). Newest entry first.

## 2026-12-12 - live rigging mode (who: Claude)
- Branch: `anora-rigging-live` (from `anora-trunk`, plus the upgrade-signing commit cb23ed9). Not merged.
- Changed: new `modules/rig/` (core, skin, overlay, mode); Rigging page replaced; hooks in `app.js` for tap, keys, save/load, duplicate and the viewport overlay.
- Why: owner asked for working rigging, weight mapping, FK/IK, a linkable constraint sub-mode, bone shapes and non-renderable rig objects.
- Tested: `tests/rig.test.mjs`; headless Chromium drive of the real page (bind, IK, gizmo drag, keys, IK to FK, paint/assign/undo, link toggle, save/reopen). No Android device test.
- Not done / known issues: bones are not drawn while the Filament viewport is active (switch to Anora Original to rig); imported models that bring their own skeleton are not posed or re-weighted; only shapes (with their rigs) are saved in projects; constraints work in bone local space; no vehicle presets, Child Of, Follow Path or Shrinkwrap; GLB export writes the posed shape without a skeleton.
- Next: phone test, then merge to `anora-trunk` on the owner's approval.

## 2026-12-13 - Blender-style bones and editable controller widgets (who: Claude)
- Branch: `anora-rigging-live`, now merged with `anora-trunk` 5866e56. Not merged to trunk.
- Changed: bone shape (balls plus eight-sided body), draw bones onto the mesh, whole-bone move/rotate/scale, uniform pose scale, controller widgets (`modules/rig/widgets.js`) with a 2D drawing window (`draw-modal.js`).
- Merge decision: the Rigging page now uses `modules/rig/`. The older `modules/rigging/` panels (Overview, Drivers, Mechanical and others) are no longer mounted in `app.js`; their files and tests are kept.
- Why: owner asked for Blender-like bones and widgets that control bones.
- Tested: unit tests; headless Chromium with touch at phone size. No Android device test.
- Not done: Android colour dialog is not used (12 fixed swatches); widget offsets are not keyframed; at 412 CSS px width the top-bar Save button is off screen (header not changed here).

## 2026-12-13 - test car, imported skeletons and split models (who: Claude)
- Branch: `anora-rig-fixes-car`.
- Changed: Car driver has "Add test car" (body, wheels, doors, ramp, wall, path); imported models with a skeleton can be posed with Anora's rig (`modules/rig/skeleton.js`, the model's own weights are kept); multi-part imports can be split into parts (`modules/drive/parts.js`); parts named wheel/tyre/door start ticked.
- Why: owner asked for a rigged preset to test the car constraints and to import other rigged models.
- Tested: unit tests; headless Chromium (test car, and a generated skinned and multi-part GLB). No Android device test, no third-party models tried.
- Not done / known issues: imported objects are still not saved in projects; a car whose wheels are one skinned mesh cannot be split; bone-animated car rigs are not converted into a car driver automatically.
- Next: phone test.

## 2026-12-13 - rig posing fixes, rig in Filament, car driver (who: Claude)
- Branch: `anora-rig-fixes-car` (from `anora-monitor-overlay-frame-range`). Not merged.
- Changed: posing binds the mesh by itself (painted weights are kept); a new skeleton opens on Pose; a selected bone always has Move/Rotate/Scale; deformation runs once per drawn frame without allocations; the weight brush reaches the triangle under the finger; in Filament mode the three.js canvas now draws bones, widgets, gizmos and camera guides on top, and a mesh being posed is drawn there until Filament has its final shape (`modules/filament-preview.js`); tap picking uses the 3D view's rectangle; new Car driver (`modules/drive/`) on Rigging > Constraints.
- Why: owner reported that posing left the mesh unchanged, rig motion was choppy, bones were invisible in Filament, weight mapping did nothing and handles needed more than selecting; asked for a car driver.
- Tested: unit tests (drive, filament preview, brush); headless Chromium drive of the real page with a stand-in Filament bridge. No Android device test.
- Not done / known issues: a mesh being posed in Filament mode is shaded by three.js until released; car parts must be separate scene objects (an imported model with wheels inside one object cannot be split); imported objects, and so their car setups, are not saved in projects; surfaces steeper than about 53 degrees count as walls; the car stops at a wall rather than steering round it.
- Next: phone test, then merge to `anora-trunk` on the owner's approval.

## 2026-12-13 - health overlay rebuilt, render frame range (who: Claude)
- Branch: `anora-monitor-overlay-frame-range` (from `anora-rigging-live` 5c0e42d). Not merged.
- Changed: the old one-line stats text is now `modules/monitor.js` + `monitor-ui.js` (pill, hints, tap-for-details card, render progress and time left); `AndroidDevice.read()` in `MainActivity` supplies memory, temperature, battery, CPU and storage; Render tab has From frame / To frame (`modules/render-range.js`) for MP4 and PNG sequence; number keypad no longer opens off screen.
- Why: owner asked for an overlay that really updates, shows device, scene and health, and gives advice as things get worse; and to render a chosen frame range.
- Tested: unit tests; headless Chromium at 846x412 with a stand-in device bridge (escalation, range 24-47 reaching the encoder). Java not compiled locally (CI does). No Android device test.
- Not done / known issues: Android gives apps no GPU load reading, so none is shown; warning thresholds are estimates for an S8+ and need tuning on the phone; PNG sequence still limited to 240 frames; the range is not saved in the project.
- Next: phone test, then merge to `anora-trunk` on the owner's approval (this includes the rigging work).

## Current state (updated 2026-12-13)
- Newest work: branch `anora-import-hierarchy-2026-12-13` (build 396 plus editable-rig import and object hierarchy); awaiting a phone test and approval to merge into `anora-trunk`.
- Branch `anora-rig-fixes-car`: rigging fixes and car driver (includes the unmerged rigging and overlay work); awaiting a phone test.
- Branch `anora-filament-live-v2` (from trunk): Filament per-object live sync, smooth shading, rotating HDRI background and live AO; awaiting CI and a phone test. See the 2026-12-12 log entry.
- Branch `anora-storage-and-modules` (not yet merged, not yet tested on a device): projects now save as files in private app storage instead of WebView `localStorage`; old saved projects migrate automatically on first launch; first two modules (`modules/storage.js`, `modules/frames.js`) split out of `app.js`.
- Latest tested build: **169** (released 2026-12-09 from `anora-fix-animation-render`): fixes to keyframes, graph editor, render camera, Filament display and MP4 export. Device testing in progress: graph editor (drag a key, undo) and save/reopen keyframes.
- Source of truth: `anora-trunk`, created 2026-12-10 from the build 169 code.
- Releases: the permanent signing key secret exists (trunk published build 177 from commit 50b8f45 on 2026-12-10). Still to confirm on a phone: build 177 installs over build 169 without uninstalling (proves it is the same key).

### Branch map (as of 2026-12-10)
| Branch | Last change | Contents | In trunk? |
|---|---|---|---|
| `anora-trunk` | 2026-12-10 | Build 169 code + release safety | - |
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

## 2026-12-14 - Rigging rebuilt to the owner's operating spec (who: Claude)
- Branch: `anora-rig-operating-spec` (from `anora-widget-pivot-restoration-2026-12-13`).
- Changed (`modules/rig/`, `tests/rig.test.mjs`): child bones only turn about their base; extrude from tip or base; per-bone FK/IK with an IK driver outside the solve; Edit bones toggle; assigning to the mesh is a manual step; assigned widgets are rigid handles, locked unless Edit widget is on; low-poly meshes get extra points while rigged (Bend detail). Removed the Limited Motion toggle.
- Why: owner's spec of 2026-12-14.
- Tested: node tests; headless browser click-through without errors. Not tested on a phone.
- Not done / known issues: touch feel of gizmos and painting needs a phone test. Imported skeleton models keep their own weights and translation.
- Next: phone test, then merge to `anora-trunk` if approved.

## 2026-12-13 - import keeps rigs and parts, object hierarchy, update check of build 396 (who: Claude)
- Branch: `anora-import-hierarchy-2026-12-13` (from `anora-pose-widget-trs-2026-12-13`, build 396). Not merged.
- Update check: build 396 and release 317 are signed with the same certificate (SHA-256 fe5ac973...) and 396 has the higher versionCode, so 396 can install over 317; no signing or Gradle change was needed. 396 is a branch artifact only (not a release). Installs of build 311 or older used throwaway keys and need one uninstall (export projects first).
- Changed: imported skeletons become ordinary Anora rigs with the model's weights (bones, weights, IK, widgets all editable); clips become Anora keys (rig: up to 8 switchable motions); each model part is its own object in the file's hierarchy; new parenting, parent-to-bone, groups, tree list, centre pivot; deleting a parent keeps its children; imported models, groups and parents are saved in projects (format version 5); shapes and cameras no longer gain a number on every reopen.
- Tested: all Node tests; headless Chromium with generated GLB (skinned + animated, multi-part) and OBJ/MTL/PNG: import, keys, pose, parent to bone, group, undo, duplicate, save, reload. NOT tested on a phone, with FBX, or with third-party models.
- Not done / known issues: morph targets (shape keys) are dropped; image/video planes are still not saved; GLB export does not write Anora keys or skeletons (imported clips are no longer passed through to the export); very dense models with long clips take a while to convert; projects with large textures get big.

## 2026-12-12 - Fix "App not installed" on upgrade (who: Claude)
- Branch: `anora-fix-upgrade-signing` (from `anora-trunk`).
- Cause: every published APK (checked 99, 101, 163, 169, 177, 183, 311) was signed with a different key. Gradle never read `~/.android/debug.keystore`; on the CI runner it looked elsewhere and generated a new key during each build. The repository secret was written but not used. versionCode was also stuck at 9.
- Changed: `app/build.gradle` takes the keystore path from `ANORA_KEYSTORE` and versionCode from the CI run number; the workflow passes both and fails the build if the APK certificate differs from the keystore certificate.
- One-time cost: builds up to 311 cannot be updated (their keys no longer exist). Uninstall once, then later builds install over each other.
- Tested: see CI on this branch.
- Not done: there is no in-app update checker (the app has no internet permission). Projects cannot be exported as project files, only the scene as GLB.
- Next: merge to `anora-trunk` after approval; confirm on the phone that the second release installs over the first.

## 2026-12-12 - Filament: per-object live sync, no 16 MB limit, smooth shading, live AO (who: Claude)
- Branch: `anora-filament-live-v2` (from `anora-trunk`, build 178 code). Not yet tested on a device.
- Problem reported from the phone: Filament looked sharp with odd polygons; scene, material, normal-map and HDRI changes did not show live; entering Filament failed with "scene snapshot exceeds 16 MB mobile transfer limit"; the viewport froze, in both render modes.
- Cause of the freeze: the whole scene was exported as ONE GLB. When that failed, the "scene changed" fingerprint was never updated, so every 0.35 s the page re-exported and re-sent the whole scene (that is the freeze and why nothing updated).
- Changed: **each editor object is now its own small GLB** (`modules/filament-link.js`, bridge `beginObject/objectChunk/finishObject/getObjectState`). Editing one object re-sends only that object after about 0.15 s of quiet; moving, animating and hiding never re-send (transforms stream per frame, hiding is a switch). Textures shrink automatically (2048 down to 64) until an object fits 12 MB, hard limit 48 MB per object. A failing object is skipped and named, backs off 1 s, 2 s, 4 s and stops after 5 tries, so it can never loop or block the rest. Loading is polled, never waited on, so the page does not freeze.
- Changed: smooth look: Filament's HDR colour buffer is now HIGH quality (the MEDIUM buffer made smooth shading band into hard polygons), the HDRI reflection filter is blurred one level more with 64 samples so bright suns stop showing as dotted copies.
- Changed: the HDRI **background now rotates** with the HDRI (it is re-sampled on a worker thread; the old picture stays until the new one is ready) and follows its intensity. Light direction, sun colour and HDRI yaw update the shading live.
- Added: **ambient occlusion** on the Render page when Filament is active: on/off, strength 0 to 4 and radius 0.05 to 1 with the +/- steppers, applied live and remembered. Shadows follow the Shadows preference.
- Tests: `tests/filament-link.test.mjs` (new, fake bridge: one object per upload, only the edited object re-sent, hide/show free, retry limit, 30 x 8 MB objects load), `tests/render-engine.test.mjs` updated, `IblBuilderCheck` gains a background-rotation check. All JS tests pass here (60) and the IBL maths check passes on a JVM; the Android build itself is checked by CI (no Android SDK here).
- Known limits: an imported model's own animation re-sends that one object while it plays (bounded, one upload at a time); a single object over 48 MB even with tiny textures is skipped with a message. Files touched: `app.js` (Filament block only), `modules/filament-live.js`, `modules/filament-link.js`, `render/FilamentRenderer.java`, `render/FilamentSceneBridge.java`, `render/IblBuilder.java`.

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
