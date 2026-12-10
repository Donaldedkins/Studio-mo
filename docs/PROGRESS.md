# Anora 3D progress log

The living record of how far the project is. Read it when you arrive; add an entry before you push (see `AGENTS.md`). Newest entry first.

## Current state (updated 2026-12-10)
- Latest tested build: **169** (released 2026-12-09 from `anora-fix-animation-render`): fixes to keyframes, graph editor, render camera, Filament display and MP4 export. Device testing in progress: graph editor (drag a key, undo) and save/reopen keyframes.
- Source of truth: `anora-trunk`, created 2026-12-10 from the build 169 code.
- Releases: trunk builds will not publish until the permanent signing key secret is added (Open action 1).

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
1. **Save the signing key permanently (one time, soon).** The cached key is deleted by GitHub after about 7 days without a build on `anora-fix-animation-render`. Steps: (a) Settings → Secrets and variables → Actions → New repository secret `KEY_EXPORT_PASSPHRASE` (any long passphrase). (b) Actions → "Build Anora 3D APK" → Run workflow on branch `anora-fix-animation-render` with "export signing key" ticked. (c) Download the artifact `anora-signing-key-encrypted`. (d) Decrypt: `openssl enc -d -aes-256-cbc -pbkdf2 -in anora-keystore.b64.enc -pass pass:YOUR_PASSPHRASE`. (e) Save the output as repository secret `ANORA_DEBUG_KEYSTORE_B64`. (f) Delete `KEY_EXPORT_PASSPHRASE`.
2. Other branches still carry the old workflow, which publishes a "latest" release on every push. Avoid pushing to them; move their work into trunk.
3. Check which feature branches are already contained in build 169 before merging anything.

### Planned architecture work
1. Merge feature branches into `anora-trunk` one at a time, running tests after each.
2. Split `app.js` (about 100 KB) into modules (scene, tools, timeline, export, UI, storage) with tests guarding each split.
3. Keep the Filament renderer isolated behind `FilamentSceneBridge`.

## Log

## 2026-12-10 - Trunk branch, safe releases and progress log (who: Claude, added by hand)
- Branch: `anora-fix-animation-render`, then `anora-trunk` created from it.
- Changed: workflow (only `anora-trunk` publishes; permanent signing key from a secret, old cache as temporary fallback; one-time encrypted key export; release notes include this log's newest entry and commits since the last release), scope checker (requires a progress entry on every push), scope policy, new `AGENTS.md` and this file.
- Why: every branch could publish a "latest" build, and the signing key lived only in an expiring GitHub cache, which forces users to uninstall (and lose projects) when it changes.
- Tested: no app code changed. Existing animation and render-engine tests run on push.
- Not done / known issues: key secret not yet added (Open action 1); other branches still publish (Open action 2).
- Next: add the key secret, then merge feature branches into trunk and start splitting `app.js`.
