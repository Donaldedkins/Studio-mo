## 2026-12-12 - IK selector refinement (who: ChatGPT)
- The IK child-bone dropdown now refreshes when the selected root bone changes; the default target starts at the selected child's endpoint.
- Separate development branch and Claude's original Build 331 remain preserved.
- Latest Android validation is queued behind the prior branch build.

## 2026-12-12 - Rig control selection, undo and stable pose values (who: ChatGPT)
- Viewport taps now select controller widgets independently from octahedral bones.
- Bone/controller TRS drag commits are recorded in Anora's existing undo/redo stack.
- Controller drag and one-shot IK pose updates now refresh base TRS values, preventing unkeyed poses from snapping back on the next timeline evaluation.
- Generated rigs record their owning scene object so rig overlays can return to the correct mesh after project restore.
- Remaining: continuous IK targets/IK-FK, imported armature retargeting, weight-paint UI, undo for all rig authoring operations, and Android device verification.

## 2026-12-12 - Rig control selection and drag undo (who: ChatGPT)
- Fixed viewport picking so controller widgets are actually selectable separately from bones.
- Added undo/redo snapshots for bone and controller TRS drags using Anora's existing history stack. Undo restores the armature overlay and recomputes weighted mesh deformation.
- Basic generated rig now records its owning scene object for project restoration.
- Branch remains separate from Claude's Build 331 source.
- Remaining: continuous IK targets/IK-FK, imported armature retargeting, weight-paint UI, undo for all rig authoring operations, and device verification.

## 2026-12-12 - Rig save/restore integration (who: ChatGPT)
- Added serialized rig restoration for bones, controllers, independent controller keyframe channels, constraints, drivers and skin weights.
- Anora project snapshots now include the active rig. Project restore remaps scene-object and mesh identifiers before restoring skin bindings, then reconnects the rig to the restored scene mesh.
- Starting a new project clears the previous rig state. Added a round-trip regression test for bones, controller keyframes and mesh weights.
- Still outstanding: continuous IK target constraints/IK-FK, imported armature retargeting, weight-paint UI, full undo/redo, plus Android performance and touch testing.
- Build/test: pending latest isolated Actions run; no APK claimed until Android build and artifact validation succeed.

