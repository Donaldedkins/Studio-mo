/**
 * Initial, dependency-free transform constraint evaluators.
 * Transform contract: { location:[x,y,z], rotation:[x,y,z], scale:[x,y,z] } in radians.
 * Host adapters are responsible for converting Three.js/world/local transforms to this contract.
 */
const IMPLEMENTED = new Set([
  'copy-location', 'copy-rotation', 'copy-scale', 'copy-transforms',
  'limit-location', 'limit-rotation', 'limit-scale', 'limit-distance', 'fixed',
]);

const vec = (value, fallback) => {
  const v = Array.isArray(value) ? value : fallback;
  if (!Array.isArray(v) || v.length !== 3 || !v.every(Number.isFinite)) throw new TypeError('Invalid transform vector');
  return v.slice();
};
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const copyTransform = t => ({
  location: vec(t?.location, [0, 0, 0]),
  rotation: vec(t?.rotation, [0, 0, 0]),
  scale: vec(t?.scale, [1, 1, 1]),
});
const axisEnabled = (settings, axis) => settings.axes?.[axis] !== false;
const blendVector = (current, target, influence, settings) =>
  current.map((v, i) => axisEnabled(settings, ['x', 'y', 'z'][i]) ? v + (target[i] - v) * influence : v);
const blendRotation = (current, target, influence, settings) => current.map((v, i) => {
  if (!axisEnabled(settings, ['x', 'y', 'z'][i])) return v;
  let delta = (target[i] - v) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return v + delta * influence;
});

function evaluateOne(current, constraint, target) {
  const settings = constraint.settings || {};
  const influence = clamp(Number.isFinite(constraint.influence) ? constraint.influence : 1, 0, 1);
  if (constraint.enabled === false || constraint.muted || influence === 0) return current;
  if (!IMPLEMENTED.has(constraint.type)) {
    return { ...current, diagnostics: [...(current.diagnostics || []), { constraintId: constraint.id, status: 'unsupported', type: constraint.type }] };
  }
  const out = copyTransform(current);
  if (['copy-location', 'copy-rotation', 'copy-scale', 'copy-transforms', 'fixed'].includes(constraint.type)) {
    if (!target) throw new Error('Constraint ' + constraint.type + ' requires a valid target');
    const t = copyTransform(target);
    if (constraint.type === 'copy-location' || constraint.type === 'copy-transforms' || constraint.type === 'fixed') {
      out.location = blendVector(out.location, t.location, influence, settings);
    }
    if (constraint.type === 'copy-rotation' || constraint.type === 'copy-transforms' || constraint.type === 'fixed') {
      out.rotation = blendRotation(out.rotation, t.rotation, influence, settings);
    }
    if (constraint.type === 'copy-scale' || constraint.type === 'copy-transforms' || constraint.type === 'fixed') {
      out.scale = blendVector(out.scale, t.scale, influence, settings);
    }
  } else if (constraint.type === 'limit-location' || constraint.type === 'limit-rotation' || constraint.type === 'limit-scale') {
    const key = constraint.type === 'limit-location' ? 'location' : constraint.type === 'limit-rotation' ? 'rotation' : 'scale';
    const min = settings.min || (key === 'scale' ? [0, 0, 0] : [-Infinity, -Infinity, -Infinity]);
    const max = settings.max || [Infinity, Infinity, Infinity];
    const limited = out[key].map((v, i) => axisEnabled(settings, ['x', 'y', 'z'][i]) ? clamp(v, min[i] ?? -Infinity, max[i] ?? Infinity) : v);
    out[key] = mix(out[key], limited, influence);
  } else if (constraint.type === 'limit-distance') {
    if (!target) throw new Error('Limit Distance requires a target');
    const origin = vec(target.location, [0, 0, 0]);
    const delta = out.location.map((v, i) => v - origin[i]);
    const distance = Math.hypot(...delta);
    const min = Math.max(0, settings.minDistance ?? 0);
    const max = Math.max(min, settings.maxDistance ?? Infinity);
    if (distance > 1e-9 && (distance < min || distance > max)) {
      const wanted = clamp(distance, min, max);
      const limited = origin.map((v, i) => v + delta[i] / distance * wanted);
      out.location = mix(out.location, limited, influence);
    }
  }
  return out;
}

export function applyConstraintStack(ownerTransform, constraints = [], resolveTarget = () => null) {
  let result = copyTransform(ownerTransform);
  const diagnostics = [];
  const ordered = constraints.slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  for (const constraint of ordered) {
    if (constraint.enabled === false || constraint.muted) continue;
    if (!IMPLEMENTED.has(constraint.type)) {
      diagnostics.push({ constraintId: constraint.id, status: 'unsupported', type: constraint.type });
      continue;
    }
    const target = constraint.targetId ? resolveTarget(constraint.targetId, constraint.subtargetId) : null;
    result = evaluateOne(result, constraint, target);
  }
  if (diagnostics.length) result.diagnostics = diagnostics;
  return result;
}

export function getConstraintImplementationStatus() {
  return Object.freeze({
    implemented: [...IMPLEMENTED],
    planned: [
      'child-of', 'follow-path', 'clamp-to', 'track-to', 'damped-track',
      'locked-track', 'transformation', 'action', 'shrinkwrap',
      'inverse-kinematics', 'spline-ik', 'stretch-to', 'maintain-volume',
      'armature', 'hinge', 'slider', 'gear', 'rack-and-pinion', 'spring',
    ],
  });
}
