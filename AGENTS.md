# Read this first (humans and AI agents)

**Anora 3D** is an Android 3D modelling, animation and rendering app. A thin Java shell (`MainActivity`, `storage/`, `render/`) hosts a WebView that runs the editor (three.js, in `app/src/main/assets/www/`). An optional native Google Filament renderer receives one small GLB per object (never the whole scene) and follows the editor live through `modules/filament-link.js`. The three.js scene is always the source of truth.

## Before you change anything
1. Read `docs/PROGRESS.md`: how far the project is, what the last build contained, what is next.
2. Read `docs/ANORA_BUILD_SCOPE.md`: which files you may change. CI blocks anything else.
3. Check the open actions and known issues in the progress log before starting.

## How to work
- `anora-trunk` is the single source of truth. Start each task on a new branch from it and merge back when tested and approved.
- Only `anora-trunk` publishes releases. Other branches build and test only.
- Fix only the problem you were asked to fix. Respect the module boundaries (`modules/`, `render/`, `storage/`, `anim.js`, `mesh.js`, `editor.js`). Never rebuild the app from scratch.
- New code goes in a small module under `app/src/main/assets/www/modules/` (or `.../java/com/studio/m0/storage/`) with a test in `tests/`. Do not keep growing `app.js`.
- Tests should check behaviour (call the code), not just search the source text.
- Never change signing keys, secrets or release settings without the owner's approval.
- Do not rewrite or delete other people's branches or releases.
- Do not push to old `anora-*` branches: several still carry an old workflow that publishes a release on every push.

## Before you push
Run these (the same checks CI runs):
```
node --experimental-default-type=module --test tests/animation.test.mjs tests/render-engine.test.mjs tests/storage.test.mjs tests/frames.test.mjs tests/monitor.test.mjs tests/render-range.test.mjs tests/import.test.mjs
node --experimental-default-type=module --check app/src/main/assets/www/app.js
```

## Every push must update the progress log
The build is blocked unless `docs/PROGRESS.md` changes in the same push. Add an entry at the TOP of the Log and update "Current state" if it changed:

```
## YYYY-MM-DD - short title (who: name or agent)
- Branch:
- Changed:
- Why:
- Tested:
- Not done / known issues:
- Next:
```
