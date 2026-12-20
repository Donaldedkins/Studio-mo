// How many polygons an editable mesh may have before Anora refuses the operation instead of crashing the WebView.
// The old fixed cap was 20,000 faces. The cap now follows the device (memory tier), can be changed by the user, and is remembered.
// These tiers are conservative estimates: they have NOT been measured on a phone yet.

export const MIN_CAP = 5000;
export const MAX_CAP = 250000;
export const OLD_CAP = 20000;
const KEY = 'anora.polyCap';

/** Safe default for a device. deviceMemory is in GB and is capped at 8 by the browser. */
export function defaultCap(memoryGb) {
  if (!memoryGb) return 60000;
  if (memoryGb <= 2) return 30000;
  if (memoryGb <= 4) return 60000;
  if (memoryGb <= 6) return 100000;
  return 150000;
}

const clamp = n => Math.max(MIN_CAP, Math.min(MAX_CAP, Math.round(n)));
let override = null;
try { const saved = Number(globalThis.localStorage?.getItem(KEY)); if (saved > 0) override = clamp(saved); } catch { /* storage may be blocked */ }

export function maxFaces() {
  return override ?? defaultCap(globalThis.navigator?.deviceMemory);
}
export function setMaxFaces(n) {
  override = n == null ? null : clamp(n);
  try { if (override == null) globalThis.localStorage?.removeItem(KEY); else globalThis.localStorage?.setItem(KEY, String(override)); } catch { /* ignore */ }
  return maxFaces();
}

/** Status for the little health hint: fair (blue), good (green), critical (red), risky (orange). Matches the stats overlay words. */
export function polyStatus(faces, cap = maxFaces()) {
  const f = faces / cap;
  if (f > 1) return { name: 'critical', color: '#ff5d5d', text: 'Over the polygon limit' };
  if (f > 0.8) return { name: 'risky', color: '#ffb02e', text: 'Close to the limit' };
  if (f > 0.5) return { name: 'fair', color: '#4da3ff', text: 'Getting heavy' };
  return { name: 'good', color: '#4cd964', text: 'Comfortable' };
}

/** Message for a refused operation. */
export function overLimitMessage(faces, cap = maxFaces()) {
  return `Mesh would have ${faces.toLocaleString()} polygons, over the ${cap.toLocaleString()} limit. Raise Polygon limit in Edit mode, or reduce the mesh first.`;
}
