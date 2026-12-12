## 2026-12-12 - Rigging continuation from Claude's Build 331 (who: ChatGPT)
- Branch: `anora-rigging-completion-2026-12-12`, created from the December 12 Claude-side rigging source commit. Claude's original branch, commits and Build 331 remain unchanged.
- Preserved: octahedral bones, separately selectable controller widgets, basic humanoid rig generation, controller TRS keyframes, and existing armature/weight/IK foundations.
- Added live CPU linear-blend skinning in the Three.js viewport. Bind/Rebind captures owner-local rest positions, calculates normalized automatic weights with up to four influences, caches per-vertex influences, and deforms the mesh from bone pose matrices during timeline evaluation and controller dragging. Per-mesh safety ceiling: 150,000 vertices.
- Added a one-shot two-bone IK pose action in the Armature subtab. It accepts rig-local target and pole coordinates and applies the solver output to controller transforms, then refreshes skin deformation.
- Tests added for defensive skin-binding snapshots and weighted vertex matrix blending. Existing rigging tests cover automatic weights and IK reach.
- Remaining: continuous IK target constraints and IK/FK, imported armature binding/retargeting, weight-paint UI, rig/project save-and-restore, undo/redo integration, and Android device performance/touch validation.
- Build: current branch Actions run must pass syntax, scope, tests, Android compile and APK signature checks before an installable artifact is claimed.
