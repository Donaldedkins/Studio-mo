import test from 'node:test';
import assert from 'node:assert/strict';
const { diagnose, overall, createAdvisor, steadyFps } = await import('../app/src/main/assets/www/modules/monitor.js');

const scene = { tris: 100, hidden: 0, cameras: 1, keys: 2, heaviest: { name: 'Cube 2', tris: 100 } };
const at = (seconds, extra = {}) => ({ at: seconds * 1000, fps: 58, battery: 80, charging: false, scene, tab: 'Solid', quality: 'balanced', ...extra });

test('a healthy phone and scene raise nothing', () => {
  const issues = diagnose([at(1), at(2), at(3)]);
  assert.deepEqual(issues, []);
  assert.equal(overall(issues), 'good');
});

test('one slow second is not an alarm, a sustained slowdown is', () => {
  assert.deepEqual(diagnose([at(1), at(2), at(3, { fps: 4 }), at(4)]), []);
  const slow = [1, 2, 3, 4].map(s => at(s, { fps: 15, shadows: true }));
  assert.equal(steadyFps(slow), 15);
  const [issue] = diagnose(slow);
  assert.equal(issue.id, 'fps');
  assert.equal(issue.level, 'risky');
  assert.match(issue.advice, /shadows/);
});

test('frame rate is ignored while rendering', () => {
  assert.deepEqual(diagnose([1, 2, 3, 4].map(s => at(s, { fps: NaN, busy: true }))), []);
});

test('severity follows heat, battery, storage and memory, worst first', () => {
  const issues = diagnose([at(1, { tempC: 43, battery: 5, freeMB: 500, appMB: 700, totalMB: 4096 })]);
  assert.deepEqual(issues.map(i => i.id), ['battery', 'heat', 'disk']);
  assert.equal(overall(issues), 'critical');
  assert.equal(diagnose([at(1, { appMB: 1600, totalMB: 4096 })])[0].level, 'critical');
  assert.deepEqual(diagnose([at(1, { battery: 5, charging: true })]), []);
});

test('the advisor speaks on escalation and otherwise stays quiet', () => {
  const advise = createAdvisor();
  const run = (seconds, temp) => { const s = at(seconds, { tempC: temp }); return advise(diagnose([s]), s); };
  assert.equal(run(1, 39.5).level, 'fair');
  assert.equal(run(2, 39.5), null);
  assert.equal(run(10, 43).level, 'risky');
  assert.equal(run(11, 43), null);
  assert.equal(run(12, 46).level, 'critical');
  assert.equal(run(30, 46), null);
  assert.equal(run(60, 46).level, 'critical');   // repeated while it stays critical
});

test('calm tips are occasional and match what the user is doing', () => {
  const advise = createAdvisor();
  const say = seconds => { const s = at(seconds, { tab: 'Render', unsavedMinutes: 12 }); return advise(diagnose([s]), s); };
  assert.equal(say(1), null);
  assert.equal(say(25).kind, 'tip');
  assert.equal(say(60), null);
  assert.equal(say(330).kind, 'tip');
});
