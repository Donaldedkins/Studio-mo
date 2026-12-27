import test from 'node:test';
import assert from 'node:assert/strict';
import { layoutClasses, CSS } from '../app/src/main/assets/www/modules/ui-layout.js';

test('open temporary surfaces become body classes', () => {
  assert.deepEqual(layoutClasses({ opbar: true }), { 'ui-op': true, 'ui-sheet': false, 'ui-popup': false, 'ui-weights': false });
  assert.equal(layoutClasses({ sheet: {} })['ui-sheet'], true);
  assert.equal(Object.values(layoutClasses({})).some(Boolean), false);
});

test('the tool bar puts every control that could cover it away', () => {
  const rule = CSS.split('\n').find(line => line.startsWith('body.ui-op :is('));
  for (const id of ['tsr', 'gizmoBar', 'dofUpdate', 'multiExit', 'panel', 'scenePanel']) assert.ok(rule.includes('#' + id), id);
});
