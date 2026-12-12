## 2026-12-12 - Rig save/restore integration (who: ChatGPT)
- Added serialized rig restoration for bones, controllers, independent controller keyframe channels, constraints, drivers and skin weights.
- Anora project snapshots now include the active rig. Project restore remaps scene-object and mesh identifiers before restoring skin bindings, then reconnects the rig to the restored scene mesh.
- Starting a new project clears the previous rig state. Added a round-trip regression test for bones, controller keyframes and mesh weights.
- Still outstanding: continuous IK target constraints/IK-FK, imported armature retargeting, weight-paint UI, full undo/redo, plus Android performance and touch testing.
- Build/test: pending latest isolated Actions run; no APK claimed until Android build and artifact validation succeed.

