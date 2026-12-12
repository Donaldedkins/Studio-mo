# Anora Rigging Module

Status: first functional viewport rigging increment is connected to the existing Rigging mode. Solid octahedral bone overlays, separate selectable control widgets, a basic humanoid rig generator and controller TRS keyframes are implemented. Live weighted mesh deformation and project restoration remain pending.

## Purpose
Provide a separately maintained Rigging workspace for character, mechanical and hybrid rigs. Core logic stays under `modules/rigging/`; `app.js` contains only the import and Rigging page registration. The module does not modify the renderer, existing animation data or project serialization.

## Module boundaries
- `index.js`: public module contract, rig data operations and engine entry points.
- `core/armature.js`: bone hierarchy validation, reparenting and mirroring.
- `core/dependency-graph.js`: deterministic dependency ordering, dirty propagation, caching and cycle detection.
- `controllers/geometry.js`: reusable local wire paths for built-in and custom viewport control shapes.
- `constraints/evaluator.js`: initial transform constraint evaluators and explicit implementation status.
- `drivers/expression.js`: restricted arithmetic expression parser and driver evaluation; no JavaScript execution.
- `ui/workspace.js`: Rigging main-tab identity and subtab navigation model.
- `ui/panel.js`: first live panel set for Overview, Armature, Controllers, Constraints, Drivers, Skinning and Mechanical.
- `CHECKLIST.md`: ordered implementation and acceptance gates.
- Still to build: weighted live mesh deformation, imported armature binding, IK-to-pose application, interactive weight-paint picking, path constraints, mechanical joint solvers, undo/history and project persistence. Controller overlays are now drawn and pickable, and controller location/rotation/scale keys evaluate on the existing playback/scrub clock; they remain viewport-only.

## Rig modes
1. Character: deform bones, control bones, helper bones, skinning, IK/FK and pose controls.
2. Mechanical: rigid-part hierarchy, hinges, sliders, fixed joints, gears, rack-and-pinion and wheel/suspension relationships.
3. Hybrid: combines rigid-part motion and mesh deformation.

## Required shared systems
- Constraint stack with target, subtarget, influence, enabled/muted state and stable ordering.
- Drivers available to objects, bones, cameras, lights, materials and animation properties—not restricted to this tab.
- Dependency graph with deterministic topological evaluation, dirty propagation, cycle detection and cached results.
- Controller shapes independent of deform bones and excluded from every render/export path.
- Animation integration through the existing independent location/rotation/scale channels; do not replace or rewrite the current timeline.

## Current implementation snapshot
The viewport now displays actual solid octahedral bone geometry rather than cylinder-and-sphere placeholders. Controller widgets are separate line overlays with their own selection and TRS pivot. A basic humanoid template generates a connected skeleton and one controller per bone. Controller location, rotation and widget-scale channels can be keyed and evaluated deterministically during playback and scrubbing. The first evaluator layer currently implements Copy Location, Copy Rotation, Copy Scale, Copy Transforms, Limit Location, Limit Rotation, Limit Scale, Limit Distance and a fixed transform-copy operation. Axis toggles, influence blending, scene-object/bone/controller owners, and constraint stack edits/reordering are supported. Euler rotation blending uses the shortest angular difference. Unsupported catalogue entries are reported as unsupported instead of silently pretending to work.

The driver parser currently supports arithmetic, parentheses, unary signs, exponentiation and an allow-list of math functions. The dependency graph performs topological evaluation, caches clean results, propagates dirty state and reports cycles. The Rigging workspace model defines Constraints as a dedicated subtab. The main Anora Rigging mode now imports this module and renders its subtabs and first authoring panels. Bone/controller/constraint/driver data can be created and edited in the module state.

## Constraint coverage plan
The target catalogue is Blender-inspired, not a claim of binary/API compatibility:
- Object: Copy Location, Copy Rotation, Copy Scale, Copy Transforms, Child Of, Limit Location, Limit Rotation, Limit Scale, Limit Distance, Follow Path, Clamp To, Track To, Damped Track, Locked Track, Transformation, Action and Shrinkwrap.
- Bone: IK, Spline IK, Stretch To, Maintain Volume, Armature, Copy Location/Rotation/Scale/Transforms, Child Of, Limit Rotation/Location, Transformation and tracking constraints.
- Mechanical: Fixed, Hinge, Slider, Gear, Rack-and-Pinion, Spring and distance relationships.

Each constraint must declare whether it is implemented, its supported axes/spaces, failure cases and test coverage. Do not expose a menu item as functional until its evaluator and tests exist.

## Driver behaviour
Drivers must support named variables, explicit source-property bindings, mathematical expressions, remapping, value limits, enable/mute, readable errors and cycle detection. Use a restricted expression parser; never execute arbitrary JavaScript from a project file.

## Vehicle wheel relationship
For rolling without slip, the automatic wheel-roll contribution is signed travelled distance divided by effective wheel radius:
`wheelRollContributionRadians = (signedDistanceMetres / wheelRadiusMetres) * influence`.
Distance must be accumulated along the evaluated path, including reverse travel; do not derive it from frame number. Steering geometry should account for inside/outside wheel paths (Ackermann-style) when enabled.

The wheel-roll effect is a separate additive contribution, not a destructive replacement of manually authored wheel rotation. Each wheel driver has an enable/mute switch and an influence value from 0 to 1. Both controls can be keyframed independently: enable is stepped, while influence can interpolate smoothly. This lets an animator set influence to 0 while a car is airborne, restore it on landing, or animate partial/slipping response without interrupting the car body's path animation. The host integration must define how signed path distance is sampled consistently when scrubbing, reversing or changing paths.

## Integration contract
The host editor currently supplies scene-object selection, object IDs and the current animation frame to the first Rigging panels. The following host adapters remain to be implemented: apply evaluated constraints/drivers to live Three.js transforms, draw and pick controller overlays, bind armature bones to skinned meshes, add undo/history and project persistence, and exclude overlay geometry from all render/export paths. The panels must continue to label these capabilities as pending until those adapters are tested.

## Mobile constraints
Prefer dirty-object evaluation, cached dependency results, bounded controller geometry, no per-frame allocations in hot loops, and graceful degradation on Android 9 / OpenGL ES-class hardware.
