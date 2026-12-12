import { reparentBone, mirrorBones, hierarchyOrder } from './core/armature.js';
import { createControllerGeometry } from './controllers/geometry.js';
import { applyConstraintStack, getConstraintImplementationStatus } from './constraints/evaluator.js';
import { DependencyGraph } from './core/dependency-graph.js';
import { compileDriverExpression, evaluateDriver } from './drivers/expression.js';
import { solveTwoBoneIK } from './pose/ik.js';
import { computeAutomaticWeights, normalizeWeightMap, paintWeights } from './skinning/weights.js';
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
function sampleVectorKeys(keys, frame, fallback) {
  if (!Array.isArray(keys) || !keys.length) return fallback.slice();
  const sorted = keys.slice().sort((a,b) => a.frame-b.frame);
  if (frame <= sorted[0].frame) return sorted[0].value.slice();
  const last = sorted[sorted.length-1];
  if (frame >= last.frame) return last.value.slice();
  for (let i=0;i<sorted.length-1;i++) {
    const a=sorted[i], b=sorted[i+1];
    if (frame<a.frame || frame>b.frame) continue;
    const t=(frame-a.frame)/(b.frame-a.frame || 1);
    return a.value.map((v,j)=>v+(b.value[j]-v)*t);
  }
  return fallback.slice();
}

/** Signed rolling angle in radians. Positive distance rolls forward; negative reverses. */
export function wheelRotationFromDistance(signedDistance, wheelRadius) {
  if (!Number.isFinite(signedDistance)) throw new TypeError('Distance must be finite');
  if (!Number.isFinite(wheelRadius) || wheelRadius <= 0) throw new RangeError('Wheel radius must be greater than zero');
  return signedDistance / wheelRadius;
}

/** Evaluate the automatic wheel-roll contribution without replacing manual wheel animation. */
export function evaluateWheelRollContribution(signedDistance, wheelRadius, { enabled = true, influence = 1 } = {}) {
  if (!enabled) return 0;
  if (!Number.isFinite(influence)) throw new TypeError('Driver influence must be finite');
  return wheelRotationFromDistance(signedDistance, wheelRadius) * clamp(influence, 0, 1);
}

/** Sample sorted or unsorted animation keys deterministically; enabled channels use stepped values. */
export function sampleDriverChannel(keys, frame, fallback, interpolation = 'linear') {
  if (!Number.isFinite(frame)) throw new TypeError('Frame must be finite');
  if (!Array.isArray(keys) || keys.length === 0) return fallback;
  const sorted = keys.slice().sort((a, b) => a.frame - b.frame);
  if (frame <= sorted[0].frame) return sorted[0].value;
  const last = sorted[sorted.length - 1];
  if (frame >= last.frame) return last.value;
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i], b = sorted[i + 1];
    if (frame < a.frame || frame > b.frame) continue;
    if (interpolation === 'step' || a.interpolation === 'step' || b.interpolation === 'step' || b.frame === a.frame) return a.value;
    const t = (frame - a.frame) / (b.frame - a.frame);
    return a.value + (b.value - a.value) * t;
  }
  return fallback;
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
      bones: new Map(), controllers: new Map(), constraints: [], drivers: [], skinBindings: new Map(),
      metadata: { schemaVersion: RIGGING_MODULE_VERSION },
      dependencyGraph: new DependencyGraph(),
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

  function reparentRigBone(rigId, boneId, parentId, connected = false) {
    const rig = requireRig(rigId);
    const bone = reparentBone(rig.bones, boneId, parentId, connected);
    notify('bone-reparented', { rigId: rig.id, boneId, parentId: parentId || null });
    return bone;
  }

  function mirrorRigBones(rigId, boneIds, axis = 'x') {
    const rig = requireRig(rigId);
    const mirrored = mirrorBones(rig.bones, boneIds, axis);
    notify('bones-mirrored', { rigId: rig.id, boneIds: mirrored.map(b => b.id), axis });
    return mirrored;
  }

  function getBoneHierarchy(rigId) {
    return hierarchyOrder(requireRig(rigId).bones);
  }

  function addController(rigId, options = {}) {
    const rig = requireRig(rigId);
    if (!rig.bones.has(options.boneId)) throw new Error('Controller must reference an existing bone');
    const shape = options.shape || ControllerShape.CIRCLE;
    if (!allShapes.has(shape)) throw new TypeError('Unsupported controller shape: ' + shape);
    const id = makeId('controller');
    const bone = rig.bones.get(options.boneId);
    bone.restHead = bone.restHead || bone.head.slice();
    bone.restTail = bone.restTail || bone.tail.slice();
    const initialSize = Number.isFinite(options.size) && options.size > 0 ? options.size : 0.16;
    const initialOffset = vector3(options.offset), initialRotation = vector3(options.rotation);
    const controller = {
      id, name: String(options.name || bone.name + ' Control'), boneId: options.boneId, shape,
      size: initialSize, baseSize: initialSize,
      color: String(options.color || '#ff9f43'),
      offset: initialOffset, baseOffset: initialOffset.slice(),
      rotation: initialRotation, baseRotation: initialRotation.slice(),
      visible: options.visible !== false,
      customCurve: shape === ControllerShape.CUSTOM_CURVE ? (options.customCurve || []) : null,
      keyframes: { location: [], rotation: [], scale: [] },
    };
    rig.controllers.set(id, controller);
    notify('controller-added', { rigId: rig.id, controllerId: id });
    return controller;
  }

  function getControllerGeometry(rigId, controllerId) {
    const rig = requireRig(rigId);
    const controller = rig.controllers.get(controllerId);
    if (!controller) throw new Error('Controller not found');
    return createControllerGeometry(controller.shape, {
      size: controller.size, offset: controller.offset, points: controller.customCurve,
    });
  }

  function keyframeController(rigId, controllerId, frame) {
    const rig = requireRig(rigId), controller = rig.controllers.get(controllerId);
    if (!controller) throw new Error('Controller not found');
    if (!Number.isFinite(frame)) throw new TypeError('Frame must be finite');
    const put = (channel, value) => {
      const keys = controller.keyframes[channel];
      const key = { frame, value: Array.isArray(value) ? value.slice() : value, interpolation: 'linear' };
      const index = keys.findIndex(k => k.frame === frame);
      if (index >= 0) keys[index] = key; else keys.push(key);
      keys.sort((a,b) => a.frame-b.frame);
    };
    put('location', controller.offset);
    put('rotation', controller.rotation);
    put('scale', [controller.size, controller.size, controller.size]);
    notify('controller-keyed', { rigId: rig.id, controllerId, frame });
    return controller.keyframes;
  }

  function evaluateRigAnimation(rigId, frame) {
    const rig = requireRig(rigId);
    if (!Number.isFinite(frame)) throw new TypeError('Frame must be finite');
    for (const controller of rig.controllers.values()) {
      const keys = controller.keyframes || {};
      controller.offset = sampleVectorKeys(keys.location, frame, controller.baseOffset || [0,0,0]);
      controller.rotation = sampleVectorKeys(keys.rotation, frame, controller.baseRotation || [0,0,0]);
      const scale = sampleVectorKeys(keys.scale, frame, [controller.baseSize || controller.size || 0.16]);
      controller.size = Math.max(0.02, Number(scale[0]) || 0.16);
    }
    notify('rig-animation-evaluated', { rigId: rig.id, frame });
    return rig.controllers.size;
  }

  function generateBasicCharacterRig(rigId, dimensions = {}) {
    const rig = requireRig(rigId);
    if (rig.bones.size) throw new Error('This rig already contains bones');
    const height = Math.max(0.2, Number(dimensions.height) || 2);
    const width = Math.max(0.1, Number(dimensions.width) || height * 0.45);
    const depth = Math.max(0.1, Number(dimensions.depth) || height * 0.2);
    const center = vector3(dimensions.center, [0,0,0]);
    const x=center[0], y=center[1]-height/2, z=center[2];
    const hip=y+height*.52, chest=y+height*.73, neck=y+height*.86, crown=y+height*.98;
    const bone=(name,head,tail,parentId=null,connected=false)=>{
      const b=addBone(rig.id,{name,head,tail,parentId,connected,role:'deform'});
      addController(rig.id,{boneId:b.id,shape:'circle',size:Math.max(.07,width*.11),color:'#ff9f43'});
      return b;
    };
    const pelvis=bone('Pelvis',[x,hip,z],[x,chest,z]);
    const spine=bone('Spine',[x,chest,z],[x,neck,z],pelvis.id,true);
    bone('Neck and Head',[x,neck,z],[x,crown,z],spine.id,true);
    for (const side of [-1,1]) {
      const suffix=side<0?'L':'R', sx=x+side*width*.18, ex=x+side*width*.36, wx=x+side*width*.49;
      const shoulder=bone('Upper Arm.'+suffix,[sx,chest-height*.035,z],[ex,chest-height*.13,z],spine.id,false);
      bone('Forearm.'+suffix,[ex,chest-height*.13,z],[wx,chest-height*.23,z],shoulder.id,true);
      const hx=x+side*width*.105, knee=y+height*.29, ankle=y+height*.075;
      const thigh=bone('Thigh.'+suffix,[hx,hip,z],[hx+side*width*.025,knee,z],pelvis.id,false);
      const shin=bone('Shin.'+suffix,[hx+side*width*.025,knee,z],[hx+side*width*.025,ankle,z],thigh.id,true);
      bone('Foot.'+suffix,[hx+side*width*.025,ankle,z],[hx+side*width*.025,ankle,z+depth*.45],shin.id,true);
    }
    rig.metadata.generated='basic-humanoid-template';
    rig.metadata.generatedFor=dimensions.objectName||null;
    notify('basic-rig-generated',{rigId:rig.id,boneCount:rig.bones.size,controllerCount:rig.controllers.size});
    return rig;
  }

  function addConstraint(rigId, options = {}) {
    const rig = requireRig(rigId);
    if (!allConstraintTypes.has(options.type)) throw new TypeError('Unknown constraint type: ' + options.type);
    if (typeof options.ownerId !== 'string' || !options.ownerId) {
      throw new Error('Constraint owner requires a scene-object, bone or controller ID');
    }
    const ownerType = options.ownerType || (rig.bones.has(options.ownerId) ? 'bone' : rig.controllers.has(options.ownerId) ? 'controller' : 'object');
    if (!['object', 'bone', 'controller'].includes(ownerType)) throw new TypeError('Unsupported constraint owner type');
    const constraint = {
      id: makeId('constraint'), type: options.type, ownerId: options.ownerId, ownerType,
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

  function updateConstraint(rigId, constraintId, patch = {}) {
    const rig = requireRig(rigId);
    const constraint = rig.constraints.find(c => c.id === constraintId);
    if (!constraint) throw new Error('Constraint not found');
    if (patch.influence !== undefined) {
      if (!Number.isFinite(patch.influence)) throw new TypeError('Constraint influence must be finite');
      constraint.influence = clamp(patch.influence, 0, 1);
    }
    if (patch.enabled !== undefined) constraint.enabled = !!patch.enabled;
    if (patch.muted !== undefined) constraint.muted = !!patch.muted;
    if (patch.targetId !== undefined) constraint.targetId = patch.targetId || null;
    if (patch.subtargetId !== undefined) constraint.subtargetId = patch.subtargetId || null;
    if (patch.settings !== undefined) constraint.settings = { ...patch.settings };
    if (patch.order !== undefined) {
      if (!Number.isInteger(patch.order)) throw new TypeError('Constraint order must be an integer');
      const oldIndex = rig.constraints.indexOf(constraint);
      rig.constraints.splice(oldIndex, 1);
      const nextIndex = clamp(patch.order, 0, rig.constraints.length);
      rig.constraints.splice(nextIndex, 0, constraint);
      rig.constraints.forEach((item, index) => item.order = index);
    }
    notify('constraint-updated', { rigId: rig.id, constraintId });
    return constraint;
  }

  function bindMeshWeights(rigId, meshId, positions, options = {}) {
    const rig = requireRig(rigId);
    if (typeof meshId !== 'string' || !meshId) throw new TypeError('Mesh binding requires a stable mesh ID');
    const bones = hierarchyOrder(rig.bones);
    if (!bones.length) throw new Error('Create at least one bone before binding a mesh');
    const values = Array.from(positions || []);
    const weights = computeAutomaticWeights(values, bones, options);
    const binding = { meshId, vertexCount: values.length / 3, positions: values, weights };
    rig.skinBindings.set(meshId, binding);
    notify('mesh-weights-bound', { rigId: rig.id, meshId, vertexCount: binding.vertexCount });
    return { meshId, vertexCount: binding.vertexCount, boneCount: weights.size };
  }

  function paintMeshWeights(rigId, meshId, boneId, vertexIndices, value, mode = 'replace') {
    const rig = requireRig(rigId), binding = rig.skinBindings.get(meshId);
    if (!binding) throw new Error('Mesh weight binding not found: ' + meshId);
    if (!rig.bones.has(boneId)) throw new Error('Bone not found: ' + boneId);
    paintWeights(binding.weights, boneId, vertexIndices, value, mode);
    notify('mesh-weights-painted', { rigId: rig.id, meshId, boneId, count: vertexIndices.length, mode });
    return binding.weights;
  }

  function normalizeMeshWeights(rigId, meshId) {
    const rig = requireRig(rigId), binding = rig.skinBindings.get(meshId);
    if (!binding) throw new Error('Mesh weight binding not found: ' + meshId);
    normalizeWeightMap(binding.weights, binding.vertexCount);
    notify('mesh-weights-normalized', { rigId: rig.id, meshId });
    return binding.weights;
  }

  function getMeshWeights(rigId, meshId) {
    const binding = requireRig(rigId).skinBindings.get(meshId);
    if (!binding) return null;
    return new Map([...binding.weights].map(([id, values]) => [id, new Float32Array(values)]));
  }

  function getSkinBinding(rigId, meshId) {
    const binding = requireRig(rigId).skinBindings.get(meshId);
    if (!binding) return null;
    return { meshId: binding.meshId, vertexCount: binding.vertexCount, positions: binding.positions.slice() };
  }

  function addDriver(rigId, options = {}) {
    const rig = requireRig(rigId);
    if (!options.target || typeof options.target.property !== 'string') {
      throw new TypeError('Driver requires a target object/property binding');
    }
    if (typeof options.expression !== 'string' || !options.expression.trim()) {
      throw new TypeError('Driver requires a non-empty expression');
    }
    compileDriverExpression(options.expression); // Validate with the restricted parser before storing.
    const driver = {
      id: makeId('driver'),
      target: { ...options.target },
      variables: Array.isArray(options.variables) ? options.variables.map(v => ({ ...v })) : [],
      expression: options.expression,
      enabled: options.enabled !== false,
      muted: !!options.muted,
      influence: clamp(Number.isFinite(options.influence) ? options.influence : 1, 0, 1),
      influenceKeys: [],
      enabledKeys: [],
      clamp: options.clamp ? { min: options.clamp.min, max: options.clamp.max } : null,
    };
    rig.drivers.push(driver);
    notify('driver-added', { rigId: rig.id, driverId: driver.id });
    return driver;
  }

  function addWheelRollDriver(rigId, options = {}) {
    const rig = requireRig(rigId);
    if (!options.target || typeof options.target.property !== 'string') {
      throw new TypeError('Wheel driver requires a target object/property binding');
    }
    const radius = options.wheelRadius;
    if (!Number.isFinite(radius) || radius <= 0) throw new RangeError('Wheel radius must be greater than zero');
    const driver = {
      id: makeId('wheel-driver'),
      type: 'wheel-roll',
      target: { ...options.target },
      source: options.source ? { ...options.source } : null,
      wheelRadius: radius,
      enabled: options.enabled !== false,
      muted: false,
      influence: clamp(Number.isFinite(options.influence) ? options.influence : 1, 0, 1),
      enabledKeys: [],
      influenceKeys: [],
      expression: 'signedDistance / wheelRadius',
    };
    rig.drivers.push(driver);
    notify('wheel-driver-added', { rigId: rig.id, driverId: driver.id });
    return driver;
  }

  function setDriverControl(rigId, driverId, property, value) {
    const rig = requireRig(rigId);
    const driver = rig.drivers.find(d => d.id === driverId);
    if (!driver) throw new Error('Driver not found');
    if (property === 'enabled') driver.enabled = !!value;
    else if (property === 'influence') {
      if (!Number.isFinite(value)) throw new TypeError('Influence must be finite');
      driver.influence = clamp(value, 0, 1);
    } else throw new TypeError('Only enabled and influence are animatable driver controls');
    notify('driver-control-changed', { rigId: rig.id, driverId, property, value: driver[property] });
    return driver;
  }

  function keyframeDriverControl(rigId, driverId, property, frame, value, interpolation) {
    const rig = requireRig(rigId);
    const driver = rig.drivers.find(d => d.id === driverId);
    if (!driver) throw new Error('Driver not found');
    if (!Number.isFinite(frame)) throw new TypeError('Frame must be finite');
    if (property === 'enabled') {
      value = !!value;
      interpolation = 'step';
    } else if (property === 'influence') {
      if (!Number.isFinite(value)) throw new TypeError('Influence must be finite');
      value = clamp(value, 0, 1);
      interpolation = interpolation === 'step' ? 'step' : 'linear';
    } else throw new TypeError('Only enabled and influence can be keyed');
    const keys = property === 'enabled' ? driver.enabledKeys : driver.influenceKeys;
    const existing = keys.findIndex(k => k.frame === frame);
    const key = { frame, value, interpolation };
    if (existing >= 0) keys[existing] = key;
    else keys.push(key);
    keys.sort((a, b) => a.frame - b.frame);
    notify('driver-control-keyed', { rigId: rig.id, driverId, property, frame, value });
    return key;
  }

  function evaluateWheelRollDriver(rigId, driverId, signedDistance, frame) {
    const rig = requireRig(rigId);
    const driver = rig.drivers.find(d => d.id === driverId && d.type === 'wheel-roll');
    if (!driver) throw new Error('Wheel-roll driver not found');
    const enabled = !!sampleDriverChannel(driver.enabledKeys, frame, driver.enabled, 'step');
    const influence = clamp(sampleDriverChannel(driver.influenceKeys, frame, driver.influence, 'linear'), 0, 1);
    return evaluateWheelRollContribution(signedDistance, driver.wheelRadius, {
      enabled: enabled && !driver.muted,
      influence,
    });
  }

  function evaluateConstraints(rigId, ownerId, transform, resolveTarget) {
    const rig = requireRig(rigId);
    const stack = rig.constraints.filter(c => c.ownerId === ownerId);
    return applyConstraintStack(transform, stack, resolveTarget);
  }

  function evaluatePropertyDriver(rigId, driverId, variables, frame) {
    const rig = requireRig(rigId);
    const driver = rig.drivers.find(d => d.id === driverId && d.type !== 'wheel-roll');
    if (!driver) throw new Error('Property driver not found');
    return evaluateDriver(driver, variables, frame);
  }

  function getDependencyGraph(rigId) {
    return requireRig(rigId).dependencyGraph;
  }


  function restoreSerialized(data, meshIdMap = new Map()) {
    state.rigs.clear();
    state.activeRigId = null;
    if (data == null) { notify('rigs-restored', { rigId: null }); return null; }
    if (!data || !Array.isArray(data.bones) || !Array.isArray(data.controllers) || !profiles.has(data.profile)) {
      throw new TypeError('Invalid serialized rig data');
    }
    const bones = new Map(data.bones.map(source => {
      const bone = { ...source, head: vector3(source.head), tail: vector3(source.tail) };
      if (source.restHead) bone.restHead = vector3(source.restHead);
      if (source.restTail) bone.restTail = vector3(source.restTail);
      return [bone.id, bone];
    }));
    hierarchyOrder(bones);
    const controllers = new Map(data.controllers.map(source => [source.id, {
      ...source,
      offset: vector3(source.offset), rotation: vector3(source.rotation),
      baseOffset: vector3(source.baseOffset || source.offset),
      baseRotation: vector3(source.baseRotation || source.rotation),
      keyframes: JSON.parse(JSON.stringify(source.keyframes || { location: [], rotation: [], scale: [] })),
    }]));
    const skinBindings = new Map((data.skinBindings || []).map(source => {
      const meshId = meshIdMap instanceof Map ? (meshIdMap.get(source.meshId) || source.meshId) : (meshIdMap[source.meshId] || source.meshId);
      const weights = new Map((source.weights || []).map(group => [group.boneId, new Float32Array(group.values)]));
      return [meshId, { meshId, vertexCount: source.vertexCount, positions: Array.from(source.positions || []), weights }];
    }));
    const rig = {
      id: String(data.id || makeId('rig')), name: String(data.name || 'Rig'), profile: data.profile,
      bones, controllers, constraints: JSON.parse(JSON.stringify(data.constraints || [])),
      drivers: JSON.parse(JSON.stringify(data.drivers || [])), skinBindings,
      metadata: { ...(data.metadata || {}), schemaVersion: RIGGING_MODULE_VERSION },
      dependencyGraph: new DependencyGraph(),
    };
    state.rigs.set(rig.id, rig);
    state.activeRigId = rig.id;
    notify('rig-restored', { rigId: rig.id, boneCount: bones.size, controllerCount: controllers.size, skinBindingCount: skinBindings.size });
    return rig;
  }

  function serialize(rigId = state.activeRigId) {
    const rig = requireRig(rigId);
    return {
      version: RIGGING_MODULE_VERSION,
      id: rig.id, name: rig.name, profile: rig.profile,
      bones: [...rig.bones.values()].map(b => ({ ...b, head: b.head.slice(), tail: b.tail.slice() })),
      controllers: [...rig.controllers.values()].map(c => ({ ...c, offset: c.offset.slice(), rotation: c.rotation.slice(), baseOffset: c.baseOffset.slice(), baseRotation: c.baseRotation.slice(), keyframes: JSON.parse(JSON.stringify(c.keyframes)) })),
      constraints: rig.constraints.map(c => ({ ...c, settings: { ...c.settings } })),
      drivers: rig.drivers.map(d => ({ ...d, target: { ...d.target }, variables: d.variables.map(v => ({ ...v })) })),
      skinBindings: [...rig.skinBindings.values()].map(b => ({ meshId: b.meshId, vertexCount: b.vertexCount, positions: b.positions.slice(), weights: [...b.weights].map(([id, values]) => ({ boneId: id, values: Array.from(values) })) })),
      metadata: { ...rig.metadata },
    };
  }

  return Object.freeze({
    state, createRig, getRig, removeRig, setActiveRig,
    addBone, removeBone, reparentRigBone, mirrorRigBones, getBoneHierarchy,
    addController, getControllerGeometry, keyframeController, evaluateRigAnimation, generateBasicCharacterRig,
    addConstraint, updateConstraint, removeConstraint, addDriver,
    addWheelRollDriver, setDriverControl, keyframeDriverControl, evaluateWheelRollDriver,
    bindMeshWeights, paintMeshWeights, normalizeMeshWeights, getMeshWeights, getSkinBinding, solveTwoBoneIK,
    evaluateConstraints, evaluatePropertyDriver, getDependencyGraph, getConstraintImplementationStatus, serialize, restoreSerialized,
    wheelRotationFromDistance, evaluateWheelRollContribution, sampleDriverChannel,
    get activeRig() { return getRig(); },
    // Deliberately false until evaluators, UI, render exclusion and integration tests land.
    get readyForEditorIntegration() { return false; },
  });
}
