import { execFileSync } from 'node:child_process';
const allowed = new Set([
  'app/src/main/assets/www/app.js',
  'app/src/main/assets/www/anim.js',
  'tests/animation.test.mjs',
  'app/src/main/assets/www/index.html',
  'app/src/main/java/com/studio/m0/MainActivity.java',
  'app/src/main/java/com/studio/m0/render/FilamentRenderer.java',
  'app/src/main/java/com/studio/m0/render/FilamentSceneBridge.java',
  'app/build.gradle',
  'tests/render-engine.test.mjs',
  'scripts/check-build-scope.mjs',
  'docs/ANORA_BUILD_SCOPE.md',
  '.github/workflows/main.yml',
]);
const [base, head] = process.argv.slice(2);
if (!base || !head) {
  console.error('Usage: node scripts/check-build-scope.mjs <base-sha> <head-sha>');
  process.exit(2);
}
const changed = execFileSync('git', ['diff', '--name-only', base, head], { encoding: 'utf8' })
  .trim().split(/\r?\n/).filter(Boolean);
const rejected = changed.filter(path => !allowed.has(path));
console.log('Changed paths:', changed.length ? changed.join(', ') : '(none)');
if (rejected.length) {
  console.error('BUILD BLOCKED: paths outside approved render-engine scope:', rejected.join(', '));
  process.exit(1);
}
console.log('Render-engine scope approved.');
