import { execFileSync } from 'node:child_process';
const allowed = new Set([
  'app/src/main/assets/www/app.js',
  'app/src/main/assets/www/index.html',
  'app/src/main/assets/www/anim.js',
  'app/src/main/assets/www/mesh.js',
  'app/src/main/assets/www/editor.js',
  'tests/animation.test.mjs',
  'scripts/check-build-scope.mjs',
  '.github/workflows/main.yml',
  'docs/ANORA_BUILD_SCOPE.md',
  'app/src/main/java/com/studio/m0/MainActivity.java',
]);
const [base, head] = process.argv.slice(2);
if (!base || !head) {
  console.error('Usage: node scripts/check-build-scope.mjs <base-sha> <head-sha>');
  process.exit(2);
}
const changed = execFileSync('git', ['diff', '--name-only', base, head], { encoding: 'utf8' }).trim().split(/\r?\n/).filter(Boolean);
const rejected = changed.filter(path => !allowed.has(path));
console.log('Changed paths:', changed.length ? changed.join(', ') : '(none)');
if (rejected.length) {
  console.error('BUILD BLOCKED: paths outside approved animation scope:', rejected.join(', '));
  process.exit(1);
}
console.log('Build scope approved.');
