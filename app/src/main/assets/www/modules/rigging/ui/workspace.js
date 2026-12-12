/**
 * Rigging tab navigation model. The host editor supplies rendering and scene adapters.
 * Main workspace name is "Rigging"; Constraints is a first-class subtab.
 */
export const RIGGING_TAB_ID = 'rigging';
export const RIGGING_TAB_LABEL = 'Rigging';
export const RIGGING_SUBTABS = Object.freeze([
  { id: 'overview', label: 'Overview' },
  { id: 'armature', label: 'Armature' },
  { id: 'controllers', label: 'Controllers' },
  { id: 'constraints', label: 'Constraints' },
  { id: 'drivers', label: 'Drivers' },
  { id: 'skinning', label: 'Skinning' },
  { id: 'mechanical', label: 'Mechanical' },
]);

export function createRiggingWorkspaceState() {
  let activeSubtab = 'overview';
  const listeners = new Set();
  return Object.freeze({
    get activeSubtab() { return activeSubtab; },
    selectSubtab(id) {
      if (!RIGGING_SUBTABS.some(tab => tab.id === id)) throw new Error('Unknown Rigging subtab: ' + id);
      activeSubtab = id;
      for (const listener of listeners) listener(activeSubtab);
      return activeSubtab;
    },
    subscribe(listener) {
      if (typeof listener !== 'function') throw new TypeError('Listener must be a function');
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  });
}
