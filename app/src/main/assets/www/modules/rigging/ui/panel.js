import { RIGGING_SUBTABS } from './workspace.js';

const IMPLEMENTED_CONSTRAINTS = Object.freeze([
  'copy-location', 'copy-rotation', 'copy-scale', 'copy-transforms',
  'limit-location', 'limit-rotation', 'limit-scale', 'limit-distance', 'fixed',
]);
const labelOf = value => String(value || '').replaceAll('-', ' ').replace(/\b\w/g, c => c.toUpperCase());
const make = (tag, props = {}, parent) => {
  const node = Object.assign(document.createElement(tag), props);
  if (parent) parent.append(node);
  return node;
};
const heading = (host, text) => make('h4', { textContent: text, style: 'margin:12px 0 6px;color:var(--accent)' }, host);
const note = (host, text) => make('p', { textContent: text, style: 'margin:5px 0;color:#9ab;font-size:12px;line-height:1.45' }, host);
const action = (host, text, fn, active = false) => make('button', {
  type: 'button', textContent: text, onclick: fn,
  style: 'margin:3px 3px 3px 0;max-width:100%;' + (active ? 'border-color:var(--accent);color:var(--accent)' : ''),
}, host);
const select = (host, values, current, onChange) => {
  const node = make('select', { style: 'display:block;width:100%;margin:5px 0;padding:8px;background:var(--surface2);color:var(--ink);border:1px solid var(--line);border-radius:7px' }, host);
  for (const [value, label] of values) node.add(new Option(label, value));
  node.value = String(current ?? '');
  node.onchange = () => onChange(node.value);
  return node;
};
const range = (host, label, value, onChange, min = 0, max = 1, step = .01) => {
  const wrap = make('label', { style: 'display:block;margin:8px 0;color:#c6d0dc;font-size:12px' }, host);
  const caption = make('span', { textContent: label + ' · ' + Number(value).toFixed(2), style: 'display:block;margin-bottom:3px' }, wrap);
  const input = make('input', { type: 'range', min, max, step, value, style: 'width:100%;accent-color:var(--accent)' }, wrap);
  input.oninput = () => { const v = Number(input.value); caption.textContent = label + ' · ' + v.toFixed(2); onChange(v); };
  return input;
};

export function renderRiggingPanel(host, api, workspace, context = {}) {
  const objects = Array.isArray(context.objects) ? context.objects : [];
  const selected = context.selected || null;
  const rig = api.activeRig;
  const refresh = () => context.onChange?.();
  const tabs = make('div', { style: 'display:flex;gap:4px;overflow-x:auto;padding:3px 0 9px;position:sticky;top:0;background:var(--surface);z-index:2' }, host);
  for (const tab of RIGGING_SUBTABS) {
    const b = action(tabs, tab.label, () => { workspace.selectSubtab(tab.id); refresh(); }, workspace.activeSubtab === tab.id);
    b.style.flex = '0 0 auto';
    b.style.fontSize = '11px';
    b.style.padding = '7px 9px';
  }

  if (!rig) {
    heading(host, 'Rigging workspace');
    note(host, 'Create a rig profile to begin. Character rigs use deform bones; Mechanical rigs organize rigid parts and their relationships; Hybrid combines both.');
    for (const [profile, label] of [['character','＋ Character rig'],['mechanical','＋ Mechanical rig'],['hybrid','＋ Hybrid rig']]) {
      action(host, label, () => { api.createRig(label.replace('＋ ','').replace(' rig',''), profile); refresh(); });
    }
    return;
  }

  heading(host, rig.name + ' · ' + labelOf(rig.profile));
  note(host, rig.bones.size + ' bones · ' + rig.controllers.size + ' controllers · ' + rig.constraints.length + ' constraints · ' + rig.drivers.length + ' drivers');
  action(host, '＋ New rig', () => {
    const profile = window.prompt('Rig profile: character, mechanical or hybrid', rig.profile);
    if (profile && ['character','mechanical','hybrid'].includes(profile)) { api.createRig('New ' + labelOf(profile), profile); refresh(); }
  });

  if (workspace.activeSubtab === 'overview') {
    heading(host, 'Workspace overview');
    note(host, 'Rigging is connected to the live viewport: bones and controller widgets can be selected, controller TRS animates, weighted mesh deformation updates, two-bone IK can pose limbs, and the active rig is saved with Anora projects.');
    action(host, 'Open Armature', () => { workspace.selectSubtab('armature'); refresh(); });
    action(host, 'Open Constraints', () => { workspace.selectSubtab('constraints'); refresh(); });
    action(host, 'Open Drivers', () => { workspace.selectSubtab('drivers'); refresh(); });
    heading(host, 'Implementation status');
    const status = api.getConstraintImplementationStatus();
    note(host, 'Implemented transform evaluators: ' + status.implemented.map(labelOf).join(', ') + '.');
    note(host, 'Continuous IK targets, IK/FK switching, imported armature retargeting, weight-paint UI and full rig edit history remain in development.');
    return;
  }

  if (workspace.activeSubtab === 'armature') {
    heading(host, 'Armature');
    action(host, 'Generate basic character rig', () => { context.generateBasicRig?.(); refresh(); }, !!context.selected);
    action(host, 'Bind to selected scene object', () => { context.bindToSelectedObject?.(); refresh(); }, !!context.selected);
    if (context.selectedBone) note(host, 'Selected bone: ' + context.selectedBone.name + ' · bone TRS is independent of the mesh.');
    else note(host, 'Bind a mesh, then tap an octahedral bone or a controller in the viewport.');
    const bones = api.getBoneHierarchy(rig.id);
    let parentId = '';
    select(host, [['','No parent'], ...bones.map(b => [b.id, b.name])], parentId, value => { parentId = value; });
    action(host, '＋ Add bone', () => {
      const name = window.prompt('Bone name', 'Bone ' + (rig.bones.size + 1));
      if (name === null) return;
      const parent = parentId ? rig.bones.get(parentId) : null;
      let head = parent ? parent.tail.slice() : [0,0,0];
      if (!parent) {
        const raw = window.prompt('Root bone head position X,Y,Z', '0,0,0');
        if (raw === null) return;
        const xyz = raw.split(',').map(Number);
        if (xyz.length !== 3 || !xyz.every(Number.isFinite)) return window.alert('Enter three valid numbers separated by commas.');
        head = xyz;
      }
      api.addBone(rig.id, { name, parentId: parentId || null, head, tail: [head[0],head[1]+0.5,head[2]], connected: !!parent, role: 'deform' });
      refresh();
    });
    action(host, '＋ Add control bone', () => {
      const name = window.prompt('Control bone name', 'Control');
      if (name === null) return;
      const parent = parentId ? rig.bones.get(parentId) : null;
      const head = parent ? parent.tail.slice() : [0,0,0];
      api.addBone(rig.id, { name, parentId: parentId || null, head, tail: [head[0],head[1]+0.5,head[2]], connected: !!parent, role: 'control' });
      refresh();
    });

    if (bones.length >= 2) {
      heading(host, 'Two-bone IK pose');
      let rootIkId=bones[0].id, midIkId=bones.find(b=>b.parentId===rootIkId)?.id||bones[1].id;
      let childSelect;
      select(host,bones.map(b=>[b.id,'Root · '+b.name]),rootIkId,v=>{
        rootIkId=v;
        const children=bones.filter(b=>b.parentId===v);
        midIkId=children[0]?.id||'';
        childSelect.replaceChildren(...children.map(b=>new Option('Child · '+b.name,b.id)));
        childSelect.value=midIkId;
      });
      childSelect=select(host,bones.filter(b=>b.parentId===rootIkId).map(b=>[b.id,'Child · '+b.name]),midIkId,v=>{midIkId=v;});
      action(host,'Solve IK to target…',()=>{
        const defaultTarget=bones.find(b=>b.id===midIkId)?.tail.join(',')||'0,1,0';
        const targetRaw=window.prompt('Target position in rig-local XYZ',defaultTarget);if(targetRaw===null)return;
        const poleRaw=window.prompt('Pole position in rig-local XYZ','0,0,1');if(poleRaw===null)return;
        const target=targetRaw.split(',').map(Number),pole=poleRaw.split(',').map(Number);
        if(target.length!==3||pole.length!==3||![...target,...pole].every(Number.isFinite))return window.alert('Enter three finite numbers for target and pole.');
        try{const result=context.solveIK?.(rootIkId,midIkId,target,pole);note(host,result?.reachable?'Target reached.':'Target outside reach; limb clamped to its reachable limit.');refresh();}
        catch(error){window.alert(error.message);}
      });
    }

    if (!bones.length) note(host, 'No bones yet. Add a root bone, then choose it as the parent for child bones.');
    for (const bone of bones) {
      const depth = bone.depth || 0;
      const row = make('div', { style: 'padding:6px 5px;margin:3px 0;border:1px solid var(--line);border-radius:6px;font-size:12px' }, host);
      row.textContent = (depth ? '↳ '.repeat(Math.min(depth, 4)) : '') + bone.name + ' · ' + bone.role;
      action(row, 'Mirror', () => { api.mirrorRigBones(rig.id, [bone.id], 'x'); refresh(); });
    }
    return;
  }

  if (workspace.activeSubtab === 'controllers') {
    heading(host, 'Controller shapes');
    const bones = api.getBoneHierarchy(rig.id);
    if (!bones.length) return note(host, 'Create at least one bone in Armature before assigning a controller.');
    let boneId = bones[0].id, shape = 'circle';
    select(host, bones.map(b => [b.id, b.name]), boneId, v => { boneId = v; });
    select(host, [['cube','Cube'],['circle','Circle / ring'],['sphere','Sphere'],['square','Square'],['diamond','Diamond'],['arrow','Arrow'],['cross','Cross']], shape, v => { shape = v; });
    action(host, '＋ Assign controller', () => { api.addController(rig.id, { boneId, shape }); refresh(); });
    for (const controller of rig.controllers.values()) {
      const row = make('div', { style: 'padding:6px;margin:3px 0;border:1px solid var(--line);border-radius:6px;font-size:12px' }, host);
      const bone = rig.bones.get(controller.boneId);
      row.textContent = (controller.name || labelOf(controller.shape)) + ' · ' + (bone?.name || 'Missing bone');
      action(row, context.selectedController?.id === controller.id ? 'Selected' : 'Select', () => { context.selectController?.(controller.id); refresh(); }, context.selectedController?.id === controller.id);
      action(row, 'Key at frame ' + (context.frame || 0), () => { api.keyframeController(rig.id, controller.id, Number(context.frame)||0); refresh(); });
      range(row, 'Widget size', controller.size, v => { controller.size=v; context.onChange?.(); }, .03, .8, .01);
    }
    note(host, 'Widgets are separate viewport-only controls. Select one to transform its associated bone; keyframe it to animate the rig.');
    return;
  }

  if (workspace.activeSubtab === 'constraints') {
    heading(host, 'Constraint stack');
    const bones = api.getBoneHierarchy(rig.id);
    let ownerType = selected ? 'object' : 'bone';
    let ownerId = selected ? String(selected.id) : (bones[0]?.id || '');
    let targetId = objects.find(o => String(o.id) !== ownerId) ? String(objects.find(o => String(o.id) !== ownerId).id) : '';
    let constraintType = 'copy-location';
    const ownerOptions = [...(selected ? [[String(selected.id), 'Selected object · ' + selected.name]] : []), ...bones.map(b => [b.id, 'Bone · ' + b.name])];
    select(host, ownerOptions, ownerId, v => { ownerId = v; ownerType = bones.some(b => b.id === v) ? 'bone' : 'object'; });
    select(host, IMPLEMENTED_CONSTRAINTS.map(t => [t, labelOf(t)]), constraintType, v => { constraintType = v; });
    select(host, [['','No target'], ...objects.filter(o => String(o.id) !== ownerId).map(o => [String(o.id), o.name])], targetId, v => { targetId = v; });
    action(host, '＋ Add constraint', () => {
      if (!ownerId) return note(host, 'Create a bone or select a scene object first.');
      api.addConstraint(rig.id, { type: constraintType, ownerId, ownerType, targetId: targetId || null });
      refresh();
    });
    const stack = rig.constraints.filter(c => c.ownerId === ownerId).sort((a,b) => a.order-b.order);
    if (!stack.length) note(host, 'No constraints on this owner yet.');
    for (const c of stack) {
      const row = make('div', { style: 'padding:8px;margin:6px 0;border:1px solid var(--line);border-radius:8px' }, host);
      make('strong', { textContent: labelOf(c.type), style: 'font-size:12px' }, row);
      action(row, c.enabled ? 'Enabled' : 'Disabled', () => { api.updateConstraint(rig.id, c.id, { enabled: !c.enabled }); refresh(); }, c.enabled);
      action(row, 'Remove', () => { api.removeConstraint(rig.id, c.id); refresh(); });
      range(row, 'Influence', c.influence, v => api.updateConstraint(rig.id, c.id, { influence: v }));
      if (c.targetId) note(row, 'Target ID: ' + c.targetId);
    }
    note(host, 'The stack and evaluator settings are editable here. Applying results to live Three.js objects, bone pose matrices and undo history is the next integration layer.');
    return;
  }

  if (workspace.activeSubtab === 'drivers' || workspace.activeSubtab === 'mechanical') {
    heading(host, workspace.activeSubtab === 'drivers' ? 'Drivers' : 'Mechanical rigging');
    if (workspace.activeSubtab === 'mechanical') note(host, 'Mechanical profile tools organize vehicle and machine rigs. Wheel roll is a module-level driver and still needs live path-distance and wheel-transform bindings.');
    const wheelDrivers = rig.drivers.filter(d => d.type === 'wheel-roll');
    let wheelId = selected ? String(selected.id) : '';
    const candidates = objects.filter(o => String(o.id) !== wheelId);
    let sourceId = candidates[0] ? String(candidates[0].id) : '';
    let radius = .35;
    if (!selected) note(host, 'Select a wheel object in the Scene list before creating a wheel-roll driver.');
    if (selected) {
      select(host, [['', 'Choose vehicle body / path source'], ...candidates.map(o => [String(o.id), o.name])], sourceId, v => { sourceId = v; });
      const radiusInput = make('label', { textContent: 'Wheel radius (scene units)', style: 'display:block;margin:8px 0;color:#c6d0dc;font-size:12px' }, host);
      const radiusField = make('input', { type: 'number', min: '.001', step: '.01', value: radius, style: 'width:100%;padding:7px;background:var(--surface2);color:var(--ink)' }, radiusInput);
      radiusField.oninput = () => { radius = Number(radiusField.value); };
      action(host, '＋ Add wheel-roll driver', () => {
        if (!sourceId) return note(host, 'Choose the vehicle body or path source first.');
        api.addWheelRollDriver(rig.id, { target: { objectId: wheelId, property: 'rotation.x' }, source: { objectId: sourceId, property: 'travelDistance' }, wheelRadius: radius });
        refresh();
      });
    }
    for (const driver of wheelDrivers) {
      const row = make('div', { style: 'padding:8px;margin:6px 0;border:1px solid var(--line);border-radius:8px' }, host);
      make('strong', { textContent: 'Wheel roll → ' + driver.target.property, style: 'font-size:12px' }, row);
      action(row, driver.enabled ? 'Effect on' : 'Effect off', () => { api.setDriverControl(rig.id, driver.id, 'enabled', !driver.enabled); refresh(); }, driver.enabled);
      range(row, 'Effect influence', driver.influence, v => api.setDriverControl(rig.id, driver.id, 'influence', v));
      const frame = Number.isFinite(context.frame) ? context.frame : 0;
      action(row, 'Key effect toggle at frame ' + frame, () => { api.keyframeDriverControl(rig.id, driver.id, 'enabled', frame, driver.enabled); refresh(); });
      action(row, 'Key influence at frame ' + frame, () => { api.keyframeDriverControl(rig.id, driver.id, 'influence', frame, driver.influence); refresh(); });
      note(row, 'Radius ' + driver.wheelRadius + ' · source ' + (driver.source?.objectId || 'unassigned'));
    }
    if (!wheelDrivers.length) note(host, 'No wheel-roll drivers have been added to this rig.');
    note(host, 'Driver controls and keyframe data are stored in the Rigging module. They do not yet write to object transforms or the existing animation curves.');
    return;
  }

  if (workspace.activeSubtab === 'skinning') {
    heading(host, 'Skinning');
    note(host, 'Automatic four-bone influence weights and live linear-blend deformation are available for the selected mesh. Bind or rebind after editing the rest pose.');
    action(host, 'Bind / Rebind selected mesh', () => { try { const result=context.bindToSelectedObject?.(); refresh(); } catch(error) { window.alert(error.message); } }, !!selected);
    for (const bone of api.getBoneHierarchy(rig.id)) note(host, bone.name + ' · deform group');
  }
}
