// Keyframes: tracks[owner][channel] = [{t, v, mode, h:[x1,y1,x2,y2]}], sorted by time.
export const tracks = {};
export const EASE = [0.42, 0, 0.58, 1];

// Independent property keying sets; changing groups never clears other curves.
export const channelGroups = {
  object: { transform: ['px', 'py', 'pz'], rotation: ['rx', 'ry', 'rz'], scale: ['sx', 'sy', 'sz'] },
  camera: { transform: ['px', 'py', 'pz'], aim: ['tx', 'ty', 'tz'], lens: ['focal', 'focus'] },
  light: { lighting: ['az', 'el', 'power'] },
};
export function channelsForGroup(target, group) {
  return channelGroups[target]?.[group] || [];
}
export function groupForChannel(target, channel) {
  const groups = channelGroups[target] || {};
  return Object.keys(groups).find(group => groups[group].includes(channel)) || '';
}

export function setKey(owner, channel, t, v) {
  const list = ((tracks[owner] ||= {})[channel] ||= []);
  const old = list.find(k => Math.abs(k.t - t) < 1e-4);
  if (old) { old.v = v; old.selected = true; }
  else { list.push({ t, v, mode: 'bezier', h: EASE.slice(), id: `${owner}:${channel}:${t}` }); list.sort((a, b) => a.t - b.t); }
}

const bez = (a, b, s) => 3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3;

export function evaluate(list, t) {
  if (t <= list[0].t) return list[0].v;
  const last = list[list.length - 1];
  if (t >= last.t) return last.v;
  let i = 0;
  while (list[i + 1].t <= t) i++;
  const a = list[i], b = list[i + 1];
  let x = (t - a.t) / (b.t - a.t);
  if (a.mode === 'constant') return a.v;
  if (a.mode === 'bezier') {
    let lo = 0, hi = 1;
    for (let n = 0; n < 24; n++) {
      const mid = (lo + hi) / 2;
      if (bez(a.h[0], a.h[2], mid) < x) lo = mid; else hi = mid;
    }
    x = bez(a.h[1], a.h[3], lo);
  }
  return a.v + (b.v - a.v) * x;
}

// Video length follows the timeline's duration, whatever frame rate is chosen for output.
export function exportFrameCount(frames, timelineFps, outputFps, limit = 1800) {
  return Math.min(limit, Math.max(1, Math.round(frames / timelineFps * outputFps)));
}

// An XYZ Euler rotation has many equal forms. Pick the one nearest the previous key
// so interpolation does not flip or take the long way round.
export function closestEuler(previous, current) {
  const TAU = Math.PI * 2;
  const near = angles => angles.map((a, i) => a + TAU * Math.round((previous[i] - a) / TAU));
  const cost = angles => angles.reduce((sum, a, i) => sum + Math.abs(a - previous[i]), 0);
  const [x, y, z] = current;
  const first = near(current), second = near([x + Math.PI, Math.PI - y, z + Math.PI]);
  return cost(second) < cost(first) - 1e-9 ? second : first;
}

// Project files: keep only plain key data, and move object tracks to their new ids on load.
export function snapshotTracks() { return JSON.parse(JSON.stringify(tracks)); }
export function restoreTracks(saved, idMap = new Map()) {
  for (const owner of Object.keys(tracks)) delete tracks[owner];
  for (const [owner, set] of Object.entries(saved || {})) {
    const next = owner === 'camera' || owner === 'light' ? owner : idMap.get(owner);
    if (next !== undefined) tracks[next] = JSON.parse(JSON.stringify(set));
  }
}
