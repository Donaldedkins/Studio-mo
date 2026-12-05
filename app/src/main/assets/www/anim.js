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
