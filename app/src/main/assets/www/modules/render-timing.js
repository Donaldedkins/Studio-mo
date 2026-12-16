// Where a render spends its time. Stages are added up across the whole render and reported when it finishes,
// so slow parts can be found on the phone instead of guessed at.
export function createRenderTimer(now = () => performance.now()) {
  const totals = new Map(); let started = now(), frames = 0;
  return {
    reset() { totals.clear(); started = now(); frames = 0; },
    frame() { frames++; },
    /** Runs fn and charges its time to `stage`. Works with async functions too. */
    run(stage, fn) {
      const t0 = now(), done = () => totals.set(stage, (totals.get(stage) || 0) + now() - t0);
      let result; try { result = fn(); } catch (e) { done(); throw e; }
      if (result && typeof result.then === 'function') return result.finally(done);
      done(); return result;
    },
    add(stage, ms) { totals.set(stage, (totals.get(stage) || 0) + ms); },
    report() {
      const total = now() - started, stages = [...totals.entries()].sort((a, b) => b[1] - a[1]);
      return { total, frames, perFrame: frames ? total / frames : 0, stages: stages.map(([name, ms]) => ({ name, ms, percent: total ? Math.round(ms / total * 100) : 0 })) };
    },
    text() {
      const r = this.report(), secs = ms => ms >= 10000 ? Math.round(ms / 1000) + ' s' : (ms / 1000).toFixed(1) + ' s';
      return 'Took ' + secs(r.total) + (r.frames ? ' (' + secs(r.perFrame) + ' per frame)' : '') + ' · ' + r.stages.slice(0, 4).map(s => s.name + ' ' + s.percent + '%').join(' · ');
    },
  };
}
