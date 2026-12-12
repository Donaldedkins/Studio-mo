# Goal
Fix Filament integration in Anora (Studio-mo).

# Branch / PR
- Branch: `add-agent-continuity-rules`
- PR: https://github.com/Donaldedkins/Studio-mo/pull/5 (draft; targets `main`)

# Done
(nothing yet)

# In progress
(nothing yet)

# Findings
- Filament render looks too sharp, with faceted polygons.
- Scene does not update live: no response to scene changes, HDRI rotation,
  light direction, normal mode, or material changes.
- Error: "Filament unavailable: scene snapshot exceeds 16MB mobile transfer
  limit"; viewport freezes in both render modes.
- The repo currently contains only Studio-M0.zip and .github/workflows; the
  source is not committed as normal files.
- The repo owner has newer branches touching the same Filament files; check
  them before duplicating work.

# Next steps
1. Extract Studio-M0.zip and commit the source files (remove the zip).
2. Replace full-scene snapshots with delta updates; send heavy assets once by ID.
3. Live HDRI rotation, light direction, and material updates in Filament.
4. Anti-aliasing and smooth normals.
5. Real-time ambient occlusion control (intensity and radius sliders).

# How to test
(fill in)

## Agent continuity documentation checkpoint (2026-12-12)
- Scope: documentation only. No Anora source, build, release, or feature branches were changed.
- Added durable recovery and live operation logging requirements to `CLAUDE.md` and `AGENTS.md`; these files must remain identical.
- Added root `WORKLOG.md` as the chronological, append-only operation journal.
- Agents must log meaningful actions, touched files, results/errors, tests, commit SHAs, and next steps; update HANDOFF before risky work; push coherent WIP checkpoints promptly; and clearly distinguish pushed work from local-only work.
- Recovery procedure requires the next agent to read HANDOFF and WORKLOG, inspect branch/tip/PR state, verify the last checkpoint, and resume without redoing completed work.
- Limitation explicitly documented: local-only/unpushed edits cannot be recovered after a crash or termination.
- Commits: `8b93ecc6303faf71d2edef50dbf21bd4c477fe34` (CLAUDE.md), `f90b0fa31f7b2d61b25589b7142f33c364803378` (AGENTS.md), `63e3e560693573d1b3b668d437d95eafeb76ab1b` (WORKLOG.md).
- Verification complete: `CLAUDE.md` and `AGENTS.md` are identical; `WORKLOG.md` and this handoff are present; PR #5 remains open/draft and unmerged.
- Next action for the next agent: read this file and `WORKLOG.md`, then inspect the task-specific branch and open PRs before resuming any Anora work.


## Governance optimization (2026-12-12)
- Compressed `CLAUDE.md` and `AGENTS.md` into the same concise protocol; content verified identical.
- Reduced repeated context reads and trivial logging; retained meaningful operation records, pre-risk notes, pushed WIP checkpoints, test/commit evidence and crash-recovery limits.
- Documentation-only; no Anora code or builds changed.
- Commits: `9d93baf71aff14dae59d14ab43d249775dc9a41c` (`CLAUDE.md`), `bc7bcd297da4fb588e94d4c62a4dc8978f5d9218` (`AGENTS.md`), `802bbe561947c17b90b5bd2eba5d0fe31139d9eb` (`WORKLOG.md`).
- Next action: review PR #5; do not merge without authorization.
