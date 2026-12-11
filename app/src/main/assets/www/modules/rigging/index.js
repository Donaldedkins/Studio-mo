/**
 * Anora Rigging module boundary.
 *
 * This package is intentionally dormant until the host editor explicitly integrates it.
 * It does not import app.js internals or mutate the existing editor.
 */
export const RIGGING_MODULE_VERSION = 1;

export const RigProfile = Object.freeze({
  CHARACTER: 'character',
  MECHANICAL: 'mechanical',
  HYBRID: 'hybrid',
});

export const ControllerShape = Object.freeze({
  CUBE: 'cube',
  CIRCLE: 'circle',
  SPHERE: 'sphere',
  SQUARE: 'square',
  DIAMOND: 'diamond',
  ARROW: 'arrow',
  CROSS: 'cross',
  CUSTOM_CURVE: 'custom-curve',
});

export const ConstraintCatalog = Object.freeze({
  object: [
    'copy-location', 'copy-rotation', 'copy-scale', 'copy-transforms',
    'child-of', 'limit-location', 'limit-rotation', 'limit-scale',
    'limit-distance', 'follow-path', 'clamp-to', 'track-to',
    'damped-track', 'locked-track', 'transformation', 'action', 'shrinkwrap',
  ],
  bone: [
    'inverse-kinematics', 'spline-ik', 'stretch-to', 'maintain-volume',
    'armature', 'copy-location', 'copy-rotation', 'copy-scale',
    'copy-transforms', 'child-of', 'limit-rotation', 'limit-location',
    'transformation', 'damped-track', 'track-to', 'locked-track',
  ],
  mechanical: [
    'fixed', 'hinge', 'slider', 'gear', 'rack-and-pinion', 'spring', 'distance',
  ],
});

/**
 * Create a module-owned data container. Host services are injected later at integration.
 * No global editor state is read or changed here.
 */
export function createRiggingModule({ onChange = () => {} } = {}) {
  const state = {
    version: RIGGING_MODULE_VERSION,
    rigs: new Map(),
    activeRigId: null,
    status: 'dormant',
  };

  const notify = (type, payload = {}) => onChange({ module: 'rigging', type, ...payload });

  function createRig(name, profile = RigProfile.CHARACTER) {
    if (!Object.values(RigProfile).includes(profile)) {
      throw new TypeError('Unsupported rig profile: ' + profile);
    }
    const id = 'rig-' + makeId();
    const rig = {
      id,
      name: String(name || 'Rig'),
      profile,
      bones: new Map(),
      controllers: new Map(),
      constraints: [],
      drivers: [],
      metadata: { schemaVersion: RIGGING_MODULE_VERSION },
    };
    state.rigs.set(id, rig);
    state.activeRigId = id;
    notify('rig-created', { rigId: id, profile });
    return rig;
  }

  function getRig(id = state.activeRigId) {
    return id ? state.rigs.get(id) || null : null;
  }

  function removeRig(id = state.activeRigId) {
    if (!id || !state.rigs.has(id)) return false;
    state.rigs.delete(id);
    if (state.activeRigId === id) state.activeRigId = null;
    notify('rig-removed', { rigId: id });
    return true;
  }

  function setActiveRig(id) {
    if (id !== null && !state.rigs.has(id)) throw new Error('Rig not found: ' + id);
    state.activeRigId = id;
    notify('active-rig-changed', { rigId: id });
  }

  return Object.freeze({
    state,
    createRig,
    getRig,
    removeRig,
    setActiveRig,
    get activeRig() { return getRig(); },
    get readyForEditorIntegration() { return false; },
  });
}

let idCounter = 0;
function makeId() {
  idCounter = (idCounter + 1) % Number.MAX_SAFE_INTEGER;
  return Date.now().toString(36) + '-' + idCounter.toString(36);
}
