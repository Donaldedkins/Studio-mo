import { execFileSync } from 'node:child_process';
const allowed = new Set([
  'app/src/main/assets/www/app.js',
  'app/src/main/assets/www/anim.js',
  // Bevel tool and polygon limit hooks in Edit mode (owner request, 2026-12-20).
  'app/src/main/assets/www/editor.js',
  'tests/animation.test.mjs',
  'app/src/main/assets/www/index.html',
  'app/src/main/java/com/studio/m0/MainActivity.java',
  'app/src/main/java/com/studio/m0/RenderService.java',
  'app/src/main/java/com/studio/m0/render/FilamentRenderer.java',
  'app/src/main/java/com/studio/m0/render/FilamentSceneBridge.java',
  'app/build.gradle',
  // In-app file browser permissions (owner request, 2026-12-14).
  'app/src/main/AndroidManifest.xml',
  'tests/render-engine.test.mjs',
  'scripts/check-build-scope.mjs',
  'docs/ANORA_BUILD_SCOPE.md',
  '.github/workflows/main.yml',
  // Hand-off files for humans and agents (added 2026-12-10).
  'AGENTS.md',
  'docs/PROGRESS.md',
]);
// New modules and their tests may be added without a new approval. Everything else stays protected.
const allowedPrefixes = [
  'app/src/main/assets/www/modules/',
  'app/src/main/java/com/studio/m0/storage/',
  'app/src/main/java/com/studio/m0/render/',
  'tests/',
];
const isAllowed = path => allowed.has(path) || allowedPrefixes.some(prefix => path.startsWith(prefix));
const PROGRESS = 'docs/PROGRESS.md';
const [base, head] = process.argv.slice(2);
if (!base || !head) {
  console.error('Usage: node scripts/check-build-scope.mjs <base-sha> <head-sha>');
  process.exit(2);
}
const changed = execFileSync('git', ['diff', '--name-only', base, head], { encoding: 'utf8' })
  .trim().split(/\r?\n/).filter(Boolean);
const rejected = changed.filter(path => !isAllowed(path));
console.log('Changed paths:', changed.length ? changed.join(', ') : '(none)');
if (rejected.length) {
  console.error('BUILD BLOCKED: paths outside approved scope:', rejected.join(', '));
  console.error('If the owner approved them, add them here and in docs/ANORA_BUILD_SCOPE.md with a reason.');
  process.exit(1);
}
// Every build attempt that changes anything must say what changed, so the next person or agent knows how far the project is.
if (changed.length && !changed.includes(PROGRESS)) {
  console.error(`BUILD BLOCKED: ${PROGRESS} was not updated. Add a dated entry at the top of its Log (see AGENTS.md).`);
  process.exit(1);
}
console.log('Scope approved and progress log updated.');
