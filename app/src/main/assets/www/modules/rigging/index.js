/**
 * Anora Rigging module boundary and data-model foundation.
 *
 * This package is intentionally dormant until the host editor explicitly integrates it.
 * It owns rig data and safe authoring operations; it does not mutate app.js, renderers,
 * project storage, the existing animation timeline, or the live editor UI.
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

const allConstraintTypes = new Set(Object.values(ConstraintCatalog).flat());
const allShapes = new Set(Object.values(ControllerShape));
const profiles = new Set(Object.values(RigProfile));
let idCounter = 0;
const makeId = prefix => prefix + '-' + Date.now().toString(36) + '-' + (++idCounter).toString(36);
const vector3 = (value, fallback = [0, 0, 0]) => {
  const v = Array.isArray(value) ? value : fallback;
  if (v.length !== 3 || !v.every(Number.isFinite)) throw new TypeError('Expected a finite [x, y, z] vector');
  return v.slice();
};
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

/** Signed rolling angle in radians. Positive distance rolls forward; negative reverses. */
export function wheelRotationFromDistance(signedDistance, wheelRadius) {
  if (!Number.isFinite(signedDistance)) throw new TypeError('Distance must be finite');
  if (!Number.isFinite(wheelRadius) || wheelRadius <= 0) throw new RangeError('Wheel radius must be greater than zero');
  return signedDistance / wheelRadius;
}

/**
 * Create a module-owned rig data container. Host services are injected later at integration.
 * The returned API only changes module-owned data and emits events through onChange.
 */
export function createRiggingModule({ onChange = () => {} } = {}) {
  const state = {
    version: RIGGING_MODULE_VERSION,
    rigs: new Map(),
    activeRigId: null,
    status: 'dormant',
  };

  const notify = (type, payload = {}) => onChange({ module: 'rigging', type, ...payload });
  const requireRig = id => {
    const rig = state.rigs.get(id || state.activeRigId);
    if (!rig) throw new Error('Rig not found');
    return rig;
  };

  function createRig(name, profile = RigProfile.CHARACTER) {
    if (!profiles.has(profile)) throw new TypeError('Unsupported rig profile: ' + profile);
    const id = makeId('rig');
    const rig = {
      id, name: String(name || 'Rig'), profile,
      bones: new Map(), controllers: new Map(), constraints: [], drivers: [],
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

  function addBone(rigId, options = {}) {
    const rig = requireRig(rigId);
    const parentId = options.parentId || null;
    if (parentId && !rig.bones.has(parentId)) throw new Error('Parent bone not found');
    const id = makeId('bone');
    const bone = {
      id, name: String(options.name || 'Bone'), parentId,
      head: vector3(options.head), tail: vector3(options.tail, [0, 1, 0]),
      connected: !!options.connected,
      role: ['deform', 'control', 'helper'].includes(options.role) ? options.role : 'deform',
      rotationOrder: options.rotationOrder || 'XYZ',
      metadata: {},
    };
    if (bone.connected && parentId) bone.head = rig.bones.get(parentId).tail.slice();
    rig.bones.set(id, bone);
    notify('bone-added', { rigId: rig.id, boneId: id });
    return bone;
  }

  function removeBone(rigId, boneId, { removeChildren = false } = {}) {
    const rig = requireRig(rigId);
    if (!rig.bones.has(boneId)) return false;
    const children = [...rig.bones.values()].filter(b => b.parentId === boneId);
    if (children.length && !removeChildren) throw new Error('Bone has children; choose removeChildren to delete the branch');
    for (const child of children) removeBone(rig.id, child.id, { removeChildren: true });
    for (const [id, controller] of rig.controllers) if (controller.boneId === boneId) rig.controllers.delete(id);
    rig.bones.delete(boneId);
    notify('bone-removed', { rigId: rig.id, boneId });
    return true;
  }

  function addController(rigId, options = {}) {
    const rig = requireRig(rigId);
    if (!rig.bones.has(options.boneId)) throw new Error('Controller must reference an existing bone');
    const shape = options.shape || ControllerShape.CIRCLE;
    if (!allShapes.has(shape)) throw new TypeError('Unsupported controller shape: ' + shape);
    const id = makeId('controller');
    const controller = {
      id, boneId: options.boneId, shape,
      size: Number.isFinite(options.size) && options.size > 0 ? options.size : 1,
      color: String(options.color || '#ff9f43'),
      offset: vector3(options.offset),
      rotation: vector3(options.rotation),
      visible: options.visible !== false,
      customCurve: shape === ControllerShape.CUSTOM_CURVE ? (options.customCurve || []) : null,
    };
    rig.controllers.set(id, controller);
    notify('controller-added', { rigId: rig.id, controllerId: id });
    return controller;
  }

  function addConstraint(rigId, options = {}) {
    const rig = requireRig(rigId);
    if (!allConstraintTypes.has(options.type)) throw new TypeError('Unknown constraint type: ' + options.type);
    if (!options.ownerId || (!rig.bones.has(options.ownerId) && !rig.controllers.has(options.ownerId))) {
      throw new Error('Constraint owner must be a bone or controller in this rig');
    }
    const constraint = {
      id: makeId('constraint'), type: options.type, ownerId: options.ownerId,
      targetId: options.targetId || null, subtargetId: options.subtargetId || null,
      influence: clamp(Number.isFinite(options.influence) ? options.influence : 1, 0, 1),
      enabled: options.enabled !== false, muted: !!options.muted,
      order: rig.constraints.length, settings: { ...(options.settings || {}) },
    };
    rig.constraints.push(constraint);
    notify('constraint-added', { rigId: rig.id, constraintId: constraint.id, type: constraint.type });
    return constraint;
  }

  function removeConstraint(rigId, constraintId) {
    const rig = requireRig(rigId);
    const index = rig.constraints.findIndex(c => c.id === constraintId);
    if (index < 0) return false;
    rig.constraints.splice(index, 1);
    rig.constraints.forEach((c, i) => c.order = i);
    notify('constraint-removed', { rigId: rig.id, constraintId });
    return true;
  }

  function addDriver(rigId, options = {}) {
    const rig = requireRig(rigId);
    if (!options.target || typeof options.target.property !== 'string') {
      throw new TypeError('Driver requires a target object/property binding');
    }
    if (typeof options.expression !== 'string' || !options.expression.trim()) {
      throw new TypeError('Driver requires a non-empty expression');
    }
    const driver = {
      id: makeId('driver'),
      target: { ...options.target },
      variables: Array.isArray(options.variables) ? options.variables.map(v => ({ ...v })) : [],
      expression: options.expression,
      enabled: options.enabled !== false,
      muted: !!options.muted,
      clamp: options.clamp ? { min: options.clamp.min, max: options.clamp.max } : null,
    };
    rig.drivers.push(driver);
    notify('driver-added', { rigId: rig.id, driverId: driver.id });
    return driver;
  }

  function serialize(rigId = state.activeRigId) {
    const rig = requireRig(rigId);
    return {
      version: RIGGING_MODULE_VERSION,
      id: rig.id, name: rig.name, profile: rig.profile,
      bones: [...rig.bones.values()].map(b => ({ ...b, head: b.head.slice(), tail: b.tail.slice() })),
      controllers: [...rig.controllers.values()].map(c => ({ ...c, offset: c.offset.slice(), rotation: c.rotation.slice() })),
      constraints: rig.constraints.map(c => ({ ...c, settings: { ...c.settings } })),
      drivers: rig.drivers.map(d => ({ ...d, target: { ...d.target }, variables: d.variables.map(v => ({ ...v })) })),
      metadata: { ...rig.metadata },
    };
  }

  return Object.freeze({
    state, createRig, getRig, removeRig, setActiveRig,
    addBone, removeBone, addController, addConstraint, removeConstraint, addDriver, serialize,
    wheelRotationFromDistance,
    get activeRig() { return getRig(); },
    // Deliberately false until evaluators, UI, render exclusion and integration tests land.
    get readyForEditorIntegration() { return false; },
  });
}
