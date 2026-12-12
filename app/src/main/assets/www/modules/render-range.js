// Which timeline frames a render covers. Frame numbers are the ones the timeline shows. No DOM or three.js.

/** null means "follow the timeline": the whole animation, exactly as before ranges existed. */
export function resolveRange(range, timelineFrames) {
  const end = Math.max(0, Math.round(timelineFrames));
  const clamp = (v, fallback) => {
    const n = v === null || v === undefined || v === '' ? NaN : Math.round(Number(v));
    return Number.isFinite(n) ? Math.max(0, Math.min(end, n)) : fallback;
  };
  let from = clamp(range?.from, 0);
  let to = clamp(range?.to, Math.max(0, end - 1));
  if (to < from) [from, to] = [to, from];
  return { from, to, frames: to - from + 1 };
}

/** Time in seconds of output frame `index`. Never runs past the last timeline frame of the range. */
export function outputTime(range, index, timelineFps, outputFps) {
  return Math.min(range.to / timelineFps, range.from / timelineFps + index / outputFps);
}
