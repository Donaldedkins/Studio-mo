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