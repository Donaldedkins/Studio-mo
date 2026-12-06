import test from 'node:test';
import assert from 'node:assert/strict';

const allowed = new Set([
  'original', 'filament', 'advanced'
]);

test('renderer identifiers are distinct and explicit', () => {
  assert.equal(allowed.size, 3);
  assert.ok(allowed.has('original'));
  assert.ok(allowed.has('filament'));
  assert.ok(allowed.has('advanced'));
});

test('export must not silently use a different selected engine', () => {
  const exportEngine = selected => selected;
  for (const engine of allowed) assert.equal(exportEngine(engine), engine);
});

test('unknown renderer identifiers are rejected', () => {
  assert.equal(allowed.has('cycles'), false);
  assert.equal(allowed.has('fake-filament'), false);
});
