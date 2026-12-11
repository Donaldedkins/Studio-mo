import test from 'node:test';
import assert from 'node:assert/strict';
import { THEMES, DEFAULT_THEME, themeNames, normalizeTheme, nextTheme, themeCss, applyTheme } from '../app/src/main/assets/www/modules/ui-theme.js';

test('every theme has a CSS variable block except classic, which leaves the original look untouched', () => {
  const css = themeCss();
  for (const name of themeNames()) {
    if (name === 'classic') assert.ok(!css.includes('html[data-theme="classic"]{'));
    else assert.ok(css.includes(`html[data-theme="${name}"]{`), name);
  }
});

test('unknown or missing theme names fall back to the default', () => {
  assert.equal(normalizeTheme('nope'), DEFAULT_THEME);
  assert.equal(normalizeTheme(undefined), DEFAULT_THEME);
  assert.equal(normalizeTheme('soft-light'), 'soft-light');
});

test('nextTheme cycles through all themes and wraps', () => {
  let name = themeNames()[0];
  const seen = [];
  for (let i = 0; i < themeNames().length; i++) { seen.push(name); name = nextTheme(name); }
  assert.deepEqual(seen, themeNames());
  assert.equal(name, themeNames()[0]);
});

test('applyTheme sets the attribute on the document element', () => {
  const attrs = {};
  const doc = { documentElement: { setAttribute: (k, v) => { attrs[k] = v; } } };
  assert.equal(applyTheme('glass-mint', doc), 'glass-mint');
  assert.equal(attrs['data-theme'], 'glass-mint');
  assert.equal(applyTheme('garbage', doc), DEFAULT_THEME);
});

test('motion respects reduced-motion and never uses backdrop-filter over the 3D view', () => {
  const css = themeCss();
  assert.match(css, /prefers-reduced-motion:reduce/);
  assert.doesNotMatch(css, /backdrop-filter/);
});

test('theme never paints html/body opaque with !important, so Filament can show through', () => {
  assert.doesNotMatch(themeCss(), /body\{[^}]*background[^}]*!important/);
  assert.ok(Object.values(THEMES).every(t => t.label));
});
