// Jumping along the keyframes of one timeline. Pure logic, covered by tests/keynav.test.mjs.

/** Sorted unique key times (seconds) of one owner; with no owner, of every owner. */
export function keyTimes(tracks, owner = null) {
  const sets = owner !== null && tracks[owner] ? [tracks[owner]] : owner !== null ? [] : Object.values(tracks);
  const times = [];
  for (const set of sets) for (const list of Object.values(set || {})) for (const k of list) times.push(k.t);
  times.sort((a, b) => a - b);
  return times.filter((t, i) => i === 0 || t - times[i - 1] > 1e-4);
}

/** Next key strictly after t (half a frame of slack so the key you are on is skipped), or null. */
export function nextKey(times, t, fps = 24) { const slack = 0.5 / fps; return times.find(k => k > t + slack) ?? null; }
/** Previous key strictly before t, or null. */
export function prevKey(times, t, fps = 24) { const slack = 0.5 / fps; for (let i = times.length - 1; i >= 0; i--) if (times[i] < t - slack) return times[i]; return null; }
export const firstKey = times => times.length ? times[0] : null;
