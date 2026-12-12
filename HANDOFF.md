# Goal
Fix Filament integration in Anora.
# Branch/PR
`add-agent-continuity-rules` / [PR #5](https://github.com/Donaldedkins/Studio-mo/pull/5) → main (open draft; do not merge).
# Status
WIP
# Verified state
Source baseline: `8f1e8f6b68b8473170ff77550ee41e58ff0c40e6`; this PR is documentation-only.
# Findings
- Filament too sharp/faceted.
- No live updates: scene, HDRI rotation, light direction, normal mode, materials.
- Snapshot error: exceeds 16MB mobile transfer limit; viewport freezes in both render modes.
- Real-time AO intensity/radius controls needed.
- main contains only `Studio-M0.zip` and `.github/workflows/main.yml`.
- PR #2 `anora-filament-fixes-2026-12-11` → `anora-trunk`: snapshot bounds, live-change fingerprints, HDRI/light alignment.
- PR #4 `anora-rigging-module-trunk-2026-12-11` → `anora-trunk`: Rigging; source is on feature branches, not main.
- `HANDOFF.md` is the sole continuity record; Git history/commit messages record operations. No separate worklog.
# Next action
Read PR #2 diff; map each listed issue to fixed or remaining; do not redo fixed items.
# Test
Inspected main tree and PR #2/#4 metadata/files. Governance edits only; no code/build tests.
