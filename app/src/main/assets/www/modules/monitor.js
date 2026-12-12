// Turns device and scene readings into a health level and advice. No DOM or three.js, so it can be tested.

export const LEVELS = ['good', 'fair', 'risky', 'critical'];
const rank = level => LEVELS.indexOf(level);
const worst = (a, b) => rank(a) >= rank(b) ? a : b;

export const short = n => n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(n >= 1e4 ? 0 : 1) + 'k' : String(Math.round(n));
const gb = mb => mb >= 1024 ? (mb / 1024).toFixed(1) + ' GB' : Math.round(mb) + ' MB';
export { gb };

// The app is comfortable up to roughly this much on the baseline phone (Galaxy S8+, ~1.8 GB ceiling).
const budgetFor = totalMB => totalMB ? Math.min(3000, Math.max(900, totalMB * 0.4)) : 1600;

const rising = (history, key, seconds) => {
  const points = history.filter(s => Number.isFinite(s[key]));
  if (points.length < 2) return 0;
  const last = points[points.length - 1];
  const first = points.find(s => last.at - s.at <= seconds * 1000);
  const span = (last.at - first.at) / 1000;
  return span >= seconds * 0.6 ? (last[key] - first[key]) / span * 60 : 0;   // change per minute
};

/** Median of the last few frame rates, so one hitch (opening a dialog, loading a file) is not an alarm. */
export function steadyFps(history, count = 4) {
  const values = history.slice(-count).map(s => s.fps).filter(Number.isFinite).sort((a, b) => a - b);
  return values.length >= Math.min(3, count) ? values[Math.floor((values.length - 1) / 2)] : null;
}

/**
 * Every current problem, worst first. `history` is oldest to newest; the last entry is now.
 * Each issue: { id, level, short, advice }.
 */
export function diagnose(history) {
  const s = history[history.length - 1];
  if (!s) return [];
  const out = [];
  const add = (id, level, shortText, advice) => out.push({ id, level, short: shortText, advice });
  const scene = s.scene || {};
  const heavy = scene.heaviest && scene.heaviest.tris > 20000 ? `${scene.heaviest.name} (${short(scene.heaviest.tris)} triangles)` : '';

  if (s.glLost) add('gl', 'critical', 'Graphics context lost', 'Save the project now, then close and reopen Anora.');

  const fps = s.busy ? null : steadyFps(history);
  if (fps !== null && fps < 24) {
    const level = fps < 12 ? 'critical' : fps < 20 ? 'risky' : 'fair';
    const fixes = [];
    if (heavy) fixes.push(`hide or simplify ${heavy}`);
    if (s.dof) fixes.push('turn depth of field off while editing');
    if (s.shadows) fixes.push('turn realtime shadows off (Settings)');
    if (s.quality !== 'low') fixes.push('set viewport quality to Battery saver');
    add('fps', level, `Slow viewport · ${fps} fps`, fixes.length ? 'Try: ' + fixes.slice(0, 2).join(', or ') + '.' : 'Close other apps and give the phone a minute to cool.');
  }

  const app = s.appMB, budget = budgetFor(s.totalMB);
  if (s.lowMemory) add('ram', 'critical', 'Phone is out of memory', 'Android may close Anora. Save now, then close other apps.');
  else if (Number.isFinite(app) && app > budget * 0.95) add('ram', 'critical', `Anora is using ${gb(app)}`, `Save now. ${heavy ? 'Delete or simplify ' + heavy : 'Delete unused objects and large textures'} before adding more.`);
  else if (Number.isFinite(app) && app > budget * 0.8) add('ram', 'risky', `Memory high · ${gb(app)}`, 'Save before importing anything large. Restarting the app frees undo history.');
  else if (Number.isFinite(s.availMB) && s.availMB < 350) add('ram', 'risky', `Only ${gb(s.availMB)} RAM free`, 'Close background apps before rendering.');
  const growth = rising(history, 'appMB', 60);
  if (growth > 60 && app > budget * 0.5) add('leak', 'fair', `Memory climbing ${Math.round(growth)} MB/min`, 'If you are not importing anything, save and restart Anora soon.');

  const t = s.tempC, status = s.thermal ?? 0;
  if (t >= 45 || status >= 4) add('heat', 'critical', `Phone very hot${t ? ' · ' + t.toFixed(1) + '°C' : ''}`, 'Stop rendering, save, unplug and let it cool. Remove the case.');
  else if (t >= 42 || status >= 3) add('heat', 'risky', `Phone hot · ${t ? t.toFixed(1) + '°C' : 'throttling'}`, 'It will slow down. Render in shorter frame ranges and pause between them.');
  else if (t >= 39 || status === 2) add('heat', 'fair', `Phone warming · ${t ? t.toFixed(1) + '°C' : 'throttling'}`, 'Avoid charging while rendering.');
  else if (t >= 36 && rising(history, 'tempC', 90) >= 0.8) add('heat', 'fair', 'Temperature rising quickly', 'For long renders, split them into frame ranges.');

  if (Number.isFinite(s.battery) && !s.charging) {
    if (s.battery <= 7) add('battery', 'critical', `Battery ${s.battery}%`, 'Save now and plug in.');
    else if (s.battery <= 15) add('battery', 'risky', `Battery ${s.battery}%`, 'Plug in before rendering: an MP4 is lost if the phone dies.');
    else if (s.battery <= 25) add('battery', 'fair', `Battery ${s.battery}%`, 'Enough to edit; plug in for long renders.');
  }
  if (s.powerSave) add('saver', 'fair', 'Battery saver is on', 'Android limits speed. Turn it off for smoother editing and faster renders.');

  if (Number.isFinite(s.freeMB)) {
    if (s.freeMB < 200) add('disk', 'critical', `Storage nearly full · ${gb(s.freeMB)}`, 'Saving and MP4 export can fail. Free some space first.');
    else if (s.freeMB < 800) add('disk', 'risky', `Storage low · ${gb(s.freeMB)}`, 'Free space before a long render.');
  }

  const tris = scene.tris || 0;
  if (tris > 1e6) add('tris', 'critical', `${short(tris)} triangles`, `Too heavy for this class of phone. ${heavy ? 'Simplify or delete ' + heavy + '.' : 'Delete or simplify models.'}`);
  else if (tris > 400000) add('tris', 'risky', `Heavy scene · ${short(tris)} triangles`, heavy ? `Most of it is ${heavy}. Hide it while animating.` : 'Hide what you are not working on.');
  else if (tris > 150000) add('tris', 'fair', `${short(tris)} triangles`, heavy ? `${heavy} is the heaviest object.` : 'Watch the frame rate as you add more.');

  return out.sort((a, b) => rank(b.level) - rank(a.level));
}

/** Calm, useful remarks for when nothing is wrong. */
export function tips(sample) {
  const out = [], scene = sample.scene || {};
  if (sample.unsavedMinutes >= 8) out.push({ id: 'save', text: `Unsaved changes for ${Math.round(sample.unsavedMinutes)} min. A quick Save protects them.` });
  if (sample.tab === 'Render' && !scene.cameras) out.push({ id: 'camera', text: 'Add a camera before rendering.' });
  if (sample.tab === 'Render' && !scene.keys) out.push({ id: 'keys', text: 'No keyframes yet: every frame of a render would look the same.' });
  if (scene.shadowsOff) out.push({ id: 'shadows', text: 'Realtime shadows are off. Turn them on in Settings before judging lighting.' });
  if (scene.hidden >= 3) out.push({ id: 'hidden', text: `${scene.hidden} objects are hidden and will not render.` });
  if (sample.tab === 'Render') out.push({ id: 'range', text: 'Test a short frame range first, then render the rest.' });
  return out;
}

/**
 * Decides when to speak. A problem is announced when it first appears or gets worse; the same one is
 * repeated only after a long quiet (sooner when critical). Tips are occasional and never interrupt a problem.
 */
export function createAdvisor({ repeatMs = 180000, criticalRepeatMs = 45000, tipMs = 300000, clearMs = 20000, gapMs = 6000 } = {}) {
  const seen = new Map();   // id -> { level, saidAt, lastActive }
  const told = new Map();   // tip id -> time
  let lastTip = -Infinity, started = null, lastSaid = { at: -Infinity, level: 'good' };
  return function advise(issues, sample) {
    const now = sample.at;
    started ??= now;
    for (const [id, entry] of seen) if (now - entry.lastActive > clearMs) seen.delete(id);
    let say = null;
    for (const issue of issues) {
      const old = seen.get(issue.id);
      const escalated = !old || rank(issue.level) > rank(old.level);
      const due = old && now - old.saidAt >= (issue.level === 'critical' ? criticalRepeatMs : repeatMs);
      // Give the previous message time to be read unless this one is more serious.
      const free = now - lastSaid.at >= gapMs || rank(issue.level) > rank(lastSaid.level);
      if (!say && free && (escalated || (due && rank(issue.level) >= rank('risky')))) {
        say = { ...issue, kind: 'issue' };
        seen.set(issue.id, { level: issue.level, saidAt: now, lastActive: now });
      } else if (old) {
        old.lastActive = now;
        old.level = rank(issue.level) < rank(old.level) ? issue.level : old.level;
      }
    }
    if (!say && !issues.some(i => rank(i.level) >= rank('risky')) && now - started >= 20000 && now - lastTip >= tipMs) {
      const tip = tips(sample).find(t => now - (told.get(t.id) ?? -Infinity) >= tipMs * 3);
      if (tip) { lastTip = now; told.set(tip.id, now); say = { id: tip.id, level: 'good', short: 'Tip', advice: tip.text, kind: 'tip' }; }
    }
    if (say) lastSaid = { at: now, level: say.level };
    return say;
  };
}

export const overall = issues => issues.reduce((level, i) => worst(level, i.level), 'good');
