// Filament realism presets. Pure data and logic (no DOM, no Android), covered by tests/filament-look.test.mjs.
// Every value stays manually adjustable; a preset only fills them in.

export const LOOK_PRESETS = {
  fast:      { tone: 'aces', bloom: 0,    msaa: 0, fxaa: true,  aoQuality: 'low',    ao: false, soft: false, dynres: true  },
  balanced:  { tone: 'aces', bloom: 0,    msaa: 2, fxaa: false, aoQuality: 'medium', ao: true,  soft: false, dynres: true  },
  realistic: { tone: 'aces', bloom: 0.08, msaa: 4, fxaa: false, aoQuality: 'high',   ao: true,  soft: true,  dynres: true  },
  max:       { tone: 'aces', bloom: 0.12, msaa: 4, fxaa: false, aoQuality: 'ultra',  ao: true,  soft: true,  dynres: false },
};

export const LOOK_KEYS = ['tone', 'bloom', 'msaa', 'fxaa', 'aoQuality', 'ao', 'soft', 'dynres'];
export const TONE_CHOICES = [['aces', 'ACES (filmic)'], ['filmic', 'Filmic'], ['neutral', 'Neutral'], ['linear', 'Linear (no tone map)']];

/** Default HDRI/light mode state: HDRI lights the scene, with a small ambient fallback when it is off. */
export const LIGHT_DEFAULTS = { hdriLight: true, fallbackAmbient: 0.08 };

/** First-run default by device RAM (GB) and Android API-agnostic hints: old phones start light. */
export function presetForDevice(ramGb) {
  if (!ramGb || ramGb <= 4) return 'fast';
  if (ramGb <= 6) return 'balanced';
  return 'realistic';
}

/** Applies a preset to an options object in place. 'custom' leaves values alone. */
export function applyPreset(opts, name) {
  const preset = LOOK_PRESETS[name];
  opts.look = LOOK_PRESETS[name] ? name : 'custom';
  if (preset) Object.assign(opts, preset);
  return opts;
}

/** Marks the look as custom once a value no longer matches its preset. */
export function normalizeLook(opts) {
  const preset = LOOK_PRESETS[opts.look];
  if (preset && LOOK_KEYS.some(k => opts[k] !== preset[k])) opts.look = 'custom';
  return opts;
}

/** Arguments for AndroidFilament.setLook, clamped to values the native side accepts. */
export function lookArgs(opts) {
  const msaa = Number(opts.msaa);
  return [
    ['aces', 'filmic', 'neutral', 'linear'].includes(opts.tone) ? opts.tone : 'aces',
    Math.max(0, Math.min(1, Number(opts.bloom) || 0)),
    msaa >= 4 ? 4 : msaa >= 2 ? 2 : 0,
    !!opts.fxaa,
    ['low', 'medium', 'high', 'ultra'].includes(opts.aoQuality) ? opts.aoQuality : 'medium',
    !!opts.soft,
    !!opts.dynres,
  ];
}

/** Arguments for AndroidFilament.setHdriLighting. */
export const hdriArgs = opts => [opts.hdriLight !== false, Math.max(0, Math.min(1, Number(opts.fallbackAmbient ?? 0.08)))];

/**
 * Builds the look controls with the page's own widgets.
 * ui: { title, note, button, toggle, slider, choose } as used by the Render panel; choose() returns a node the
 * caller appends via append(). apply() re-sends everything to Filament and saves it.
 */
export function lookControls(ui, opts, apply, append, redraw = () => {}) {
  ui.title('Realism look');
  ui.note('Presets fill in every setting below; change any value afterwards and it becomes Custom. Fast suits older phones, Realistic and Max suit flagships (Max is slow, best for final renders).');
  const names = [['fast', 'Fast'], ['balanced', 'Balanced'], ['realistic', 'Realistic'], ['max', 'Max'], ['custom', 'Custom']];
  append(ui.choose(names, opts.look || 'balanced', v => { if (v !== 'custom') applyPreset(opts, v); else opts.look = 'custom'; apply(); redraw(); }));
  ui.note('Tone mapping');
  append(ui.choose(TONE_CHOICES, opts.tone, v => { opts.tone = v; normalizeLook(opts); apply(); redraw(); }));
  ui.note('Anti-aliasing');
  append(ui.choose([[0, 'Off'], [2, 'MSAA 2x'], [4, 'MSAA 4x']], opts.msaa, v => { opts.msaa = Number(v); normalizeLook(opts); apply(); redraw(); }));
  ui.toggle('Extra FXAA smoothing', opts, 'fxaa', () => { normalizeLook(opts); apply(); });
  ui.slider('Bloom', opts, 'bloom', 0, 0.4, 0.01, () => { normalizeLook(opts); apply(); });
  ui.note('Ambient occlusion quality');
  append(ui.choose([['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra']], opts.aoQuality, v => { opts.aoQuality = v; normalizeLook(opts); apply(); redraw(); }));
  ui.toggle('Soft shadows', opts, 'soft', () => { normalizeLook(opts); apply(); });
  ui.toggle('Dynamic resolution (sharpens when still)', opts, 'dynres', () => { normalizeLook(opts); apply(); });
  ui.title('Lighting');
  ui.toggle('HDRI lighting', opts, 'hdriLight', apply);
  ui.note(opts.hdriLight === false
    ? 'Only your light objects light the scene. Fallback ambient keeps it from going black.'
    : 'HDRI gives soft ambient light and reflections; sharp shadows still come from sun, spot and point lights.');
  if (opts.hdriLight === false) ui.slider('Fallback ambient', opts, 'fallbackAmbient', 0, 0.5, 0.01, apply);
}
