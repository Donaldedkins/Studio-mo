/**
 * Armature authoring primitives, independent of the renderer.
 * Bone coordinates are armature-local XYZ triples.
 */
const finiteVector = (v, label) => {
  if (!Array.isArray(v) || v.length !== 3 || !v.every(Number.isFinite)) throw new TypeError(label + ' must be a finite XYZ vector');
  return v.slice();
};
const id = (() => { let n = 0; return () => 'bone-' + Date.now().toString(36) + '-' + (++n).toString(36); })();

export function createBone(options = {}) {
  const head = finiteVector(options.head || [0, 0, 0], 'head');
  const tail = finiteVector(options.tail || [0, 1, 0], 'tail');
  if (Math.hypot(tail[0]-head[0], tail[1]-head[1], tail[2]-head[2]) < 1e-8) {
    throw new RangeError('A bone must have non-zero length');
  }
  return {
    id: options.id || id(),
    name: String(options.name || 'Bone'),
    parentId: options.parentId || null,
    head, tail,
    connected: !!options.connected,
    role: ['deform', 'control', 'helper'].includes(options.role) ? options.role : 'deform',
    roll: Number.isFinite(options.roll) ? options.roll : 0,
  };
}

export function validateBoneHierarchy(bones) {
  const map = bones instanceof Map ? bones : new Map(bones.map(b => [b.id, b]));
  const state = new Map(), order = [], stack = [];
  const visit = boneId => {
    const s = state.get(boneId) || 0;
    if (s === 2) return;
    if (s === 1) throw new Error('Bone parent cycle: ' + [...stack, boneId].join(' -> '));
    const bone = map.get(boneId);
    if (!bone) throw new Error('Missing bone: ' + boneId);
    state.set(boneId, 1); stack.push(boneId);
    if (bone.parentId) {
      if (!map.has(bone.parentId)) throw new Error('Missing parent bone: ' + bone.parentId);
      visit(bone.parentId);
    }
    stack.pop(); state.set(boneId, 2); order.push(boneId);
  };
  for (const boneId of map.keys()) visit(boneId);
  return order;
}

export function reparentBone(bones, boneId, parentId, connected = false) {
  const map = bones instanceof Map ? bones : new Map(bones.map(b => [b.id, b]));
  const bone = map.get(boneId);
  if (!bone) throw new Error('Bone not found: ' + boneId);
  if (parentId && !map.has(parentId)) throw new Error('Parent bone not found: ' + parentId);
  const before = bone.parentId;
  bone.parentId = parentId || null;
  bone.connected = !!connected && !!parentId;
  try {
    validateBoneHierarchy(map);
    if (bone.connected) bone.head = map.get(parentId).tail.slice();
  } catch (error) {
    bone.parentId = before;
    throw error;
  }
  return bone;
}

export function mirrorBones(bones, selectedIds, axis = 'x') {
  const map = bones instanceof Map ? bones : new Map(bones.map(b => [b.id, b]));
  if (!['x', 'y', 'z'].includes(axis)) throw new TypeError('Mirror axis must be x, y or z');
  const index = { x: 0, y: 1, z: 2 }[axis];
  const selected = [...selectedIds].map(key => map.get(key)).filter(Boolean);
  const created = new Map();
  const mirroredName = name => {
    if (name.endsWith('.L')) return name.slice(0, -2) + '.R';
    if (name.endsWith('.R')) return name.slice(0, -2) + '.L';
    if (name.endsWith('_L')) return name.slice(0, -2) + '_R';
    if (name.endsWith('_R')) return name.slice(0, -2) + '_L';
    return name + '.R';
  };
  for (const source of selected) {
    const head = source.head.slice(), tail = source.tail.slice();
    head[index] *= -1; tail[index] *= -1;
    created.set(source.id, createBone({
      name: mirroredName(source.name),
      head, tail, role: source.role, roll: -source.roll,
      connected: false,
    }));
  }
  for (const source of selected) {
    const copy = created.get(source.id);
    copy.parentId = created.get(source.parentId)?.id || source.parentId || null;
    if (source.connected && copy.parentId) {
      const parent = created.get(source.parentId);
      if (parent) copy.head = parent.tail.slice();
    }
    map.set(copy.id, copy);
  }
  validateBoneHierarchy(map);
  return [...created.values()];
}

export function hierarchyOrder(bones) {
  const map = bones instanceof Map ? bones : new Map(bones.map(b => [b.id, b]));
  return validateBoneHierarchy(map).map(key => map.get(key));
}
