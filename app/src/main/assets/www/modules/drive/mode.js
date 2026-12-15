// Car driver constraint: pick a body, wheels and doors, tap a path, and the car drives it.
import * as THREE from '../../lib/three.module.js';
import * as D from './core.js';
import { testCar } from './testcar.js';
import { partsOf, hasSkin, detachPart } from './parts.js';
import { createPathEditor, autoHandles } from '../path-edit.js';

const clone = data => JSON.parse(JSON.stringify(data));
const M4 = a => new THREE.Matrix4().fromArray(a);

export function createDriveMode({ camera, canvas, orbit, objects, state, time, ground, history, say, ui, addShape, addPart, removeObject }) {
  const baked = new WeakMap();   // body object -> { key, frames, blocked }
  const overlay = new THREE.Scene();
  const line = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x4fd8ff, depthTest: false }));
  const dots = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ size: 11, sizeAttenuation: false, vertexColors: true, depthTest: false }));
  overlay.add(line, dots);
  let open = false, bodyId = null, drawing = false, moving = false, point = 0, setup = null, drawn = '';

  const find = id => objects.find(o => String(o.id) === String(id));
  const body = () => find(bodyId);
  const meshObjects = () => objects.filter(o => o.kind !== 'camera' && o.kind !== 'media');

  const boundsIn = (root, inverse) => {
    const box = new THREE.Box3(), p = new THREE.Vector3();
    root.updateMatrixWorld(true);
    root.traverse(n => {
      if (!n.isMesh || n.userData?.helper) return;
      const m = inverse.clone().multiply(n.matrixWorld), position = n.geometry.attributes.position;
      for (let i = 0; i < position.count; i++) box.expandByPoint(p.fromBufferAttribute(position, i).applyMatrix4(m));
    });
    return box;
  };

  function setWorld(o, world) {
    const parent = o.root.parent;
    if (parent) { parent.updateMatrixWorld(true); world = parent.matrixWorld.clone().invert().multiply(world); }
    world.decompose(o.root.position, o.root.quaternion, o.root.scale);
    o.root.updateMatrixWorld(true);
  }

  // Record where every part sits relative to the car frame, from the car as it is placed right now.
  function attach(o, parts) {
    const wheels = parts.wheels.map(find).filter(Boolean);
    const centres = wheels.map(w => boundsIn(w.root, new THREE.Matrix4()));
    const all = centres.reduce((a, b) => a.union(b), new THREE.Box3());
    const centre = all.getCenter(new THREE.Vector3());
    const spread = k => Math.max(...centres.map(b => b.getCenter(new THREE.Vector3())[k])) - Math.min(...centres.map(b => b.getCenter(new THREE.Vector3())[k]));
    // Cars are longer than they are wide, so the longer wheel spacing is front to back.
    const heading = parts.heading ?? (spread('x') > spread('z') ? Math.PI / 2 : 0);
    const base = D.frameMatrix(centre.x, all.min.y, centre.z, heading), inverse = base.clone().invert();
    const rel = x => { x.root.updateMatrixWorld(true); return inverse.clone().multiply(x.root.matrixWorld).toArray(); };
    const whole = boundsIn(o.root, inverse);
    for (const w of wheels) whole.union(boundsIn(w.root, inverse));
    return {
      base: base.toArray(), heading, bodyRel: rel(o),
      box: [whole.min.toArray(), whole.max.toArray()],
      wheels: wheels.map(w => {
        const b = boundsIn(w.root, inverse), c = b.getCenter(new THREE.Vector3());
        return { id: String(w.id), x: c.x, z: c.z, radius: Math.max(0.02, (b.max.y - b.min.y) / 2), rel: rel(w) };
      }),
      doors: parts.doors.map(find).filter(Boolean).map(x => {
        const b = boundsIn(x.root, inverse), c = b.getCenter(new THREE.Vector3());
        return { id: String(x.id), x: c.x, front: b.max.z, rel: rel(x) };
      }),
    };
  }

  // Put the parts back where they were when the car was set up.
  function rest(o) {
    const d = o.drive;
    if (!d) return;
    const base = M4(d.base);
    setWorld(o, base.clone().multiply(M4(d.bodyRel)));
    for (const part of [...d.wheels, ...d.doors]) { const x = find(part.id); if (x) setWorld(x, base.clone().multiply(M4(part.rel))); }
  }

  const colliders = o => o.drive.colliders.map(find).filter(x => x && x !== o && x.root.visible);
  function result(o) {
    const d = o.drive;
    const solid = colliders(o);
    const key = JSON.stringify([d.points, d.roundness, d.loop, d.ground, d.wheels, d.box, solid.map(x => [x.id, x.root.matrixWorld.elements, x.root.children.length, x.root.geometry?.uuid, x.root.geometry?.attributes.position.version])]);
    let r = baked.get(o);
    if (r?.key === key) return r;
    const surfaces = D.collectSurfaces(solid.map(x => ({ name: x.name, root: x.root })));
    r = { key, ...D.bake({
      samples: D.samplePath(d.points, d.roundness, d.loop), wheels: d.wheels,
      box: new THREE.Box3(new THREE.Vector3(...d.box[0]), new THREE.Vector3(...d.box[1])),
      floors: surfaces.floors, walls: surfaces.walls, base: d.ground && ground.visible ? ground.position.y : null,
    }) };
    baked.set(o, r);
    return r;
  }

  function drive(o) {
    const d = o.drive;
    if (!d || d.points.length < 2) return;
    const frame = time.t * time.fps;
    const u = D.EASES[d.ease](D.clamp01((frame - d.start) / Math.max(1, d.end - d.start)));
    const pose = D.poseAt(result(o).frames, u);
    if (!pose) return;
    setWorld(o, pose.matrix.clone().multiply(M4(d.bodyRel)));
    d.wheels.forEach((w, i) => { const x = find(w.id); if (x) setWorld(x, D.wheelMatrix(pose, w, M4(w.rel), i)); });
    // Doors swing open over half a second once the car has stopped.
    const swing = d.doorsOpen ? D.clamp01((frame - d.end) / Math.max(1, time.fps / 2)) * d.doorAngle * Math.PI / 180 : 0;
    for (const door of d.doors) { const x = find(door.id); if (x) setWorld(x, D.doorMatrix(pose, door, M4(door.rel), swing)); }
  }
  const apply = () => { for (const o of objects) if (o.drive) drive(o); };

  // ---------- editing with undo ----------
  function put(o, data) {
    rest(o);
    if (data) o.drive = clone(data); else delete o.drive;
    baked.delete(o); drawn = '';
    drive(o); ui();
  }
  function commit(o, fn) {
    const before = o.drive ? clone(o.drive) : null;
    fn();
    const after = o.drive ? clone(o.drive) : null;
    history.push(() => put(o, before), () => put(o, after));
    drive(o); ui();
  }

  // Several actions that undo with one press.
  function together(fn) {
    const mark = history.done[history.done.length - 1];
    fn();
    const steps = history.done.splice(history.done.indexOf(mark) + 1);
    if (steps.length) history.push(() => { for (const s of [...steps].reverse()) s.undo(); }, () => { for (const s of steps) s.redo(); });
  }
  const start = (parts, end) => ({ version: 1, ...parts, points: [{ p: new THREE.Vector3().setFromMatrixPosition(M4(parts.base)).toArray(), speed: 1, turn: 0 }],
    colliders: [], ground: true, loop: false, roundness: 1, ease: 'smooth', start: 0, end, doorsOpen: false, doorAngle: 70 });

  function addTestCar() {
    const preset = testCar();
    together(() => {
      const made = preset.parts.map(part => ({ role: part.role, o: addShape(part) }));
      const ids = role => made.filter(x => x.role === role).map(x => String(x.o.id));
      const o = made.find(x => x.role === 'body').o;
      time.frames = Math.max(time.frames, preset.end);
      commit(o, () => {
        o.drive = start(attach(o, { wheels: ids('wheel'), doors: ids('door'), heading: 0 }), preset.end);
        o.drive.points = preset.path.map(p => ({ p: [...p], speed: 1, turn: 0 }));
        o.drive.colliders = [...ids('floor'), ...ids('wall')];
        o.drive.doorsOpen = true;
      });
      bodyId = String(o.id); setup = null; point = 0;
    });
    ui();
    say('Test car added. Press Play.');
  }

  function split(o) {
    const pieces = partsOf(o.root);
    if (!pieces.length) return say('This model is a single piece and cannot be split');
    together(() => {
      for (const piece of pieces) addPart(detachPart(o.root, piece), piece.name || 'Part');
      removeObject(o);
    });
    bodyId = null; setup = null; ui();
    say('Split into ' + pieces.length + ' parts');
  }

  // ---------- tapping the path ----------
  const ray = new THREE.Raycaster();
  function tap(e) {
    const o = body();
    if (!open || state.tab !== 'Rigging' || !o?.drive || !(drawing || moving)) return false;
    const view = canvas.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2((e.clientX - view.left) / view.width * 2 - 1, 1 - (e.clientY - view.top) / view.height * 2), camera);
    const d = o.drive;
    const car = new Set([String(o.id), ...d.wheels.map(w => w.id), ...d.doors.map(x => x.id)]);
    const targets = meshObjects().filter(x => !car.has(String(x.id)) && x.root.visible).map(x => x.root);
    if (ground.visible) targets.push(ground);
    const found = ray.intersectObjects(targets, true)[0];
    const at = found?.point || ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
    if (!at) { say('Tap on the ground or a surface'); return true; }
    commit(o, () => {
      if (moving) { d.points[point].p = at.toArray(); moving = false; }
      else { d.points.push({ p: at.toArray(), speed: 1, turn: 0 }); point = d.points.length - 1; }
    });
    return true;
  }

  // ---------- panel ----------
  function page({ title, note, button, slider, choose }) {
    open = true; drawn = '';
    const list = meshObjects();
    title('Car driver');
    button('＋ Add test car', addTestCar);
    if (!find(bodyId)) bodyId = String((list.find(o => o.drive) || state.selected || list[0])?.id ?? '');
    if (!list.length) return note('Add the car body and wheels to the scene first.');
    note('Car body');
    choose(list.map(o => [String(o.id), o.name]), bodyId, v => { bodyId = v; setup = null; drawing = moving = false; point = 0; ui(); });
    const o = body();
    if (!o) return;
    if (!o.drive || setup) return setupPage(o, list, { title, note, button });
    const d = o.drive;

    title('Path');
    note(d.points.length < 2 ? 'Turn on Draw path, then tap the ground or a surface where the car should go.' : d.points.length + ' points. The car follows them in order.');
    button(drawing ? '✓ Finish drawing' : '✎ Draw path', () => { drawing = !drawing; moving = false; ui(); }, drawing);
    if (d.points.length > 1) {
      choose(d.points.map((_, i) => [String(i), i ? 'Point ' + (i + 1) : 'Start']), String(point = Math.min(point, d.points.length - 1)), v => { point = +v; drawn = ''; ui(); });
      const p = d.points[point];
      if (point) {
        button(moving ? 'Tap the new spot…' : 'Move point', () => { moving = !moving; drawing = false; ui(); }, moving);
        button('Delete point', () => commit(o, () => { d.points.splice(point, 1); point--; }));
        button('Add point before', () => commit(o, () => { const a = d.points[point - 1]; d.points.splice(point, 0, { p: a.p.map((v, i) => (v + d.points[point].p[i]) / 2), speed: a.speed, turn: a.turn }); }));
      }
      const view = { x: p.p[0], z: p.p[2], speed: p.speed, turn: p.turn * 180 / Math.PI, roundness: d.roundness };
      const edit = () => { p.speed = view.speed; p.turn = view.turn * Math.PI / 180; d.roundness = view.roundness; if (point) { p.p[0] = view.x; p.p[2] = view.z; } drawn = ''; drive(o); };
      if (point) { slider('Point X', view, 'x', -50, 50, 0.1, edit); slider('Point Z', view, 'z', -50, 50, 0.1, edit); }
      slider('Speed here (×)', view, 'speed', 0.1, 4, 0.1, edit);
      slider('Turn car here (°)', view, 'turn', -180, 180, 5, edit);
      slider('Curve roundness', view, 'roundness', 0, 1, 0.1, edit);
      button('Loop path', () => commit(o, () => { d.loop = !d.loop; }), d.loop);
      button('Clear path', () => commit(o, () => { d.points.length = 1; point = 0; rest(o); }));
    }

    title('Timing');
    const t = { start: d.start, end: d.end, frames: time.frames };
    slider('Start frame', t, 'start', 0, 2000, 1, () => { d.start = t.start; d.end = Math.max(d.end, d.start + 1); drive(o); });
    slider('Arrive frame', t, 'end', 1, 2000, 1, () => { d.end = Math.max(d.start + 1, t.end); time.frames = Math.max(time.frames, d.end); drive(o); });
    for (const [key, name] of [['smooth', 'Ease in and out'], ['linear', 'Steady'], ['in', 'Speed up'], ['out', 'Slow down']]) button(name, () => commit(o, () => { d.ease = key; }), d.ease === key);
    if (d.points.length > 1) {
      const r = result(o), length = r.frames.at(-1)?.s || 0;
      note(`${length.toFixed(1)} units in ${((d.end - d.start) / time.fps).toFixed(1)} s. Press Play to watch.`);
      if (r.blocked) note(`⚠ The car stops after ${r.blocked.distance.toFixed(1)} units: it would hit ${r.blocked.name}.`);
      if (r.startInside) note(`⚠ The car starts touching ${r.startInside}. Move one of them apart.`);
    }

    title('Solid objects');
    note('The car drives over floors and ramps, and stops at walls.');
    button('Scene ground', () => commit(o, () => { d.ground = !d.ground; }), d.ground);
    const car = new Set([String(o.id), ...d.wheels.map(w => w.id), ...d.doors.map(x => x.id)]);
    for (const x of list.filter(x => !car.has(String(x.id)))) {
      const id = String(x.id), on = d.colliders.includes(id);
      button(x.name, () => commit(o, () => { d.colliders = on ? d.colliders.filter(c => c !== id) : [...d.colliders, id]; }), on);
    }

    if (d.doors.length) {
      title('Doors');
      button('Open when stopped', () => commit(o, () => { d.doorsOpen = !d.doorsOpen; }), d.doorsOpen);
      const view = { angle: d.doorAngle };
      slider('Door angle', view, 'angle', 10, 100, 5, () => { d.doorAngle = view.angle; drive(o); });
    }

    title('Car');
    note('The arrow of travel is the path. If the car drives sideways or backwards, turn its front.');
    button('Turn front 90°', () => commit(o, () => {
      rest(o);
      const parts = { wheels: d.wheels.map(w => w.id), doors: d.doors.map(x => x.id), heading: (d.heading + Math.PI / 2) % (Math.PI * 2) };
      Object.assign(d, attach(o, parts));
    }));
    button('Change wheels / doors', () => { drawing = moving = false; setup = { wheels: new Set(d.wheels.map(w => w.id)), doors: new Set(d.doors.map(x => x.id)) }; ui(); });
    button('Remove car driver', () => commit(o, () => { rest(o); delete o.drive; drawing = moving = false; }));
  }

  function setupPage(o, list, { title, note, button }) {
    if (!setup) {
      // Parts named like wheels and doors start ticked.
      const named = pattern => new Set(list.filter(x => x !== o && pattern.test(x.name)).map(x => String(x.id)));
      setup = o.drive ? { wheels: new Set(), doors: new Set() } : { wheels: named(/wheel|tyre|tire/i), doors: named(/door/i) };
    }
    if (o.kind === 'model' && partsOf(o.root).length) {
      note('This imported model is made of several parts. Split it to pick its wheels and doors.');
      button('Split into parts', () => split(o), true);
    } else if (o.kind === 'model' && hasSkin(o.root)) note('This model is skinned to a skeleton, so its wheels cannot be separated here.');
    note('Place the car the way it should start, with the wheels under it. Wheels and doors must be separate scene objects.');
    const others = list.filter(x => x !== o);
    for (const [key, heading] of [['wheels', 'Wheels'], ['doors', 'Doors (optional)']]) {
      title(heading);
      const taken = setup[key === 'wheels' ? 'doors' : 'wheels'];
      for (const x of others.filter(x => !taken.has(String(x.id)))) {
        const id = String(x.id);
        button(x.name, () => { if (!setup[key].delete(id)) setup[key].add(id); ui(); }, setup[key].has(id));
      }
    }
    button('Attach car driver', () => {
      if (setup.wheels.size < 2) return say('Choose at least two wheels');
      commit(o, () => {
        const old = o.drive;
        if (old) rest(o);
        const parts = attach(o, { wheels: [...setup.wheels], doors: [...setup.doors], heading: old?.heading });
        const car = new Set([String(o.id), ...setup.wheels, ...setup.doors]);
        o.drive = old ? { ...old, ...parts, colliders: old.colliders.filter(id => !car.has(id)) }
          : start(parts, time.frames);
        setup = null;
      });
    }, setup.wheels.size >= 2);
    if (o.drive) button('Cancel', () => { setup = null; ui(); });
  }

  // ---------- path overlay (viewport only, never rendered) ----------
  const pathOn = () => { const o = body(); return !!(open && state.tab === 'Rigging' && o?.drive && !setup); };
  const editor = createPathEditor({ dom: canvas, camera, orbit, adapter: {
    enabled: pathOn,
    selected: () => point,
    select: i => { point = i; ui(); },
    line: () => { const d = body().drive; return D.samplePath(d.points, d.roundness, d.loop).map(s => s.p.clone().add(new THREE.Vector3(0, 0.03, 0))); },
    points: () => {
      const d = body().drive, list = d.points.map(x => new THREE.Vector3(...x.p));
      return d.points.map((x, i) => {
        const auto = autoHandles(list, i, d.loop && list.length > 2, d.roundness), lift = new THREE.Vector3(0, 0.03, 0);
        const p = list[i].clone().add(lift);
        return { p, out: p.clone().add(x.ho ? new THREE.Vector3(...x.ho) : auto.out), in: p.clone().add(x.hi ? new THREE.Vector3(...x.hi) : auto.in) };
      });
    },
    setPoint: (i, v) => { body().drive.points[i].p = [v.x, v.y - 0.03, v.z]; },
    setHandle: (i, which, v) => {
      const x = body().drive.points[i], p = new THREE.Vector3(...x.p).add(new THREE.Vector3(0, 0.03, 0)), off = v.clone().sub(p).toArray();
      const mine = which === 'out' ? 'ho' : 'hi', other = which === 'out' ? 'hi' : 'ho';
      x[mine] = off; if (!x[other]) x[other] = off.map(n => -n);   // first edit stays smooth; later each handle is free
    },
    addPoint: (index, f, v) => {
      const d = body().drive, legs = d.loop && d.points.length > 2 ? d.points.length : d.points.length - 1;
      const count = Math.max(1, D.samplePath(d.points, d.roundness, d.loop).length - 1);
      const leg = Math.min(legs - 1, Math.floor((index + f) / count * legs)), a = d.points[leg], b = d.points[(leg + 1) % d.points.length];
      d.points.splice(leg + 1, 0, { p: [v.x, v.y - 0.03, v.z], speed: ((a.speed ?? 1) + (b.speed ?? 1)) / 2, turn: ((a.turn || 0) + (b.turn || 0)) / 2 });
      return leg + 1;
    },
    begin: () => {
      const o = body(), before = clone(o.drive);
      return () => { const after = clone(o.drive); history.push(() => put(o, before), () => put(o, after)); drive(o); ui(); };
    },
  } });
  function draw(renderer) { if (pathOn()) editor.draw(renderer); }

  return {
    page, tap, apply, draw,
    close() { open = false; drawing = moving = false; setup = null; },
    save: o => o.drive ? clone(o.drive) : undefined,
    load(o, data, idMap) {
      if (!o || data?.version !== 1) return;
      const map = id => String(idMap.get(String(id)) ?? '');
      const d = clone(data);
      for (const part of [...d.wheels, ...d.doors]) part.id = map(part.id);
      d.wheels = d.wheels.filter(w => w.id);
      d.doors = d.doors.filter(w => w.id);
      d.colliders = d.colliders.map(map).filter(Boolean);
      o.drive = d;
    },
  };
}
