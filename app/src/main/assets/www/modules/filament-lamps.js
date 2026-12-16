// Anora scene lamps (point / spot / sun) turned into the small JSON the native Filament view follows.
// Pure logic: the page passes plain numbers in, so tests/filament-lamps.test.mjs can run it without three.js.

/** Direction a lamp shines: its local -Z axis rotated by the world quaternion [x, y, z, w]. */
export function forwardFromQuaternion([x, y, z, w]) {
  // Rotating (0, 0, -1) by q.
  return [-(2 * (x * z + w * y)), -(2 * (y * z - w * x)), -(1 - 2 * (x * x + y * y))];
}

const round = v => Math.round(v * 1e4) / 1e4;

/**
 * lamps: [{ id, type, color (0xRRGGBB), intensity, distance, angle, visible, position: [x,y,z], quaternion: [x,y,z,w] }]
 * Hidden lamps are left out, so hiding a lamp switches it off in Filament too.
 */
export function lampPayload(lamps, max = 8) {
  return lamps.filter(l => l.visible !== false).slice(0, max).map(l => {
    const [dx, dy, dz] = forwardFromQuaternion(l.quaternion);
    const c = l.color >>> 0;
    return {
      id: String(l.id), type: l.type,
      x: round(l.position[0]), y: round(l.position[1]), z: round(l.position[2]),
      dx: round(dx), dy: round(dy), dz: round(dz),
      r: round(((c >> 16) & 255) / 255), g: round(((c >> 8) & 255) / 255), b: round((c & 255) / 255),
      intensity: round(l.intensity), distance: round(l.distance || 0), angle: round(l.angle || 35),
    };
  });
}

/** Sends the lamps to Filament only when something about them changed. Returns true when it sent. */
export function createLampSync(send) {
  let last = null;
  return {
    update(lamps) {
      const json = JSON.stringify(lampPayload(lamps));
      if (json === last) return false;
      last = json; send(json); return true;
    },
    /** Forget what was sent, e.g. after Filament restarts. */
    reset() { last = null; },
  };
}
