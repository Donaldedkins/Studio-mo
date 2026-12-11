// Anora look and feel: modern dark-glass themes, a light soft-shadow theme, and smooth motion.
// Purely visual. It never changes element ids, layout rules or behaviour, so every tool keeps working.
// Performance rule: no backdrop-filter and no animated layout, because the 3D view sits underneath.

export const THEMES = {
  'glass-violet': { label: 'Glass · Violet', mode: 'dark', accent: '#a78bfa', deep: '#6d28d9', soft: 'rgba(167,139,250,.16)', line: 'rgba(167,139,250,.5)', glow: 'rgba(139,92,246,.55)' },
  'glass-mint':   { label: 'Glass · Mint',   mode: 'dark', accent: '#3df5a6', deep: '#0f9d68', soft: 'rgba(61,245,166,.14)',  line: 'rgba(61,245,166,.45)',  glow: 'rgba(52,245,160,.45)' },
  'glass-rose':   { label: 'Glass · Rose',   mode: 'dark', accent: '#ff6ad5', deep: '#c026a0', soft: 'rgba(255,106,213,.15)', line: 'rgba(255,106,213,.5)',  glow: 'rgba(255,79,216,.5)' },
  'soft-light':   { label: 'Soft light',     mode: 'light', accent: '#15171c', deep: '#000000', soft: 'rgba(20,23,28,.07)',  line: 'rgba(20,23,28,.55)',    glow: 'rgba(20,23,28,.28)' },
  'classic':      { label: 'Classic (original)', mode: 'classic' },
};
export const DEFAULT_THEME = 'glass-violet';
export const themeNames = () => Object.keys(THEMES);
export const normalizeTheme = name => (name in THEMES ? name : DEFAULT_THEME);
export function nextTheme(name) {
  const list = themeNames();
  return list[(list.indexOf(normalizeTheme(name)) + 1) % list.length];
}

function variables(name) {
  const t = THEMES[name];
  if (t.mode === 'classic') return '';
  const dark = t.mode === 'dark';
  const base = dark
    ? '--bg:#0a0a0d;--surface:#16161b;--surface2:#202027;--line:rgba(255,255,255,.09);--muted:#8d8d9a;--ink:#f3f3f7;--panel:rgba(22,22,27,.94);--panel2:rgba(255,255,255,.045);--shadow:0 14px 40px rgba(0,0,0,.55);--on-accent:#ffffff;--field:#0d0d11;--hi:rgba(255,255,255,.07)'
    : '--bg:#e8eaef;--surface:#ffffff;--surface2:#f1f2f5;--line:rgba(20,23,28,.1);--muted:#6a7080;--ink:#14161a;--panel:rgba(255,255,255,.97);--panel2:rgba(20,23,28,.045);--shadow:0 14px 34px rgba(30,36,60,.16);--on-accent:#ffffff;--field:#f1f2f5;--hi:rgba(255,255,255,.9)';
  return `html[data-theme="${name}"]{${base};--accent:${t.accent};--accent2:${t.accent};--accent-deep:${t.deep};--accent-soft:${t.soft};--accent-line:${t.line};--glow:${t.glow};--r:16px;--r-sm:11px;--spring:cubic-bezier(.34,1.45,.5,1);--ease:cubic-bezier(.22,.8,.2,1)}`;
}

// Motion is shared by every non-classic theme.
const MOTION = `
@keyframes a-pop{from{opacity:0;transform:translateY(8px) scale(.94)}to{opacity:1;transform:none}}
@keyframes a-rise{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
@keyframes a-fade{from{opacity:0}to{opacity:1}}
@keyframes a-slide-l{from{opacity:0;transform:translateX(-14px)}to{opacity:1;transform:none}}
@keyframes a-slide-r{from{opacity:0;transform:translateX(14px)}to{opacity:1;transform:none}}
@keyframes a-menu{from{opacity:0;transform:scale(.9) translateY(-6px)}to{opacity:1;transform:none}}
html[data-theme]:not([data-theme="classic"]) button,
html[data-theme]:not([data-theme="classic"]) select{transition:background-color .2s var(--ease),border-color .2s var(--ease),box-shadow .25s var(--ease),color .2s var(--ease),transform .14s var(--ease)}
html[data-theme]:not([data-theme="classic"]) button:active{transform:scale(.94)!important}
html[data-theme]:not([data-theme="classic"]) #panel.enter>*{animation:a-rise .34s var(--ease) both}
html[data-theme]:not([data-theme="classic"]) #panel.enter>*:nth-child(2){animation-delay:.025s}
html[data-theme]:not([data-theme="classic"]) #panel.enter>*:nth-child(3){animation-delay:.05s}
html[data-theme]:not([data-theme="classic"]) #panel.enter>*:nth-child(4){animation-delay:.075s}
html[data-theme]:not([data-theme="classic"]) #panel.enter>*:nth-child(5){animation-delay:.1s}
html[data-theme]:not([data-theme="classic"]) #panel.enter>*:nth-child(6){animation-delay:.125s}
html[data-theme]:not([data-theme="classic"]) #panel.enter>*:nth-child(n+7){animation-delay:.15s}
html[data-theme]:not([data-theme="classic"]) #panel.reveal{animation:a-slide-r .32s var(--ease) both}
html[data-theme]:not([data-theme="classic"]) #scenePanel{animation:a-slide-l .4s var(--ease) both}
html[data-theme]:not([data-theme="classic"]) #dialog[style*="flex"]{animation:a-fade .2s ease both}
html[data-theme]:not([data-theme="classic"]) #dialog[style*="flex"]>div{animation:a-pop .3s var(--spring) both}
html[data-theme]:not([data-theme="classic"]) #msg[style*="block"]{animation:a-pop .26s var(--spring) both}
html[data-theme]:not([data-theme="classic"]) #numericPad.open{animation:a-pop .3s var(--spring) both}
html[data-theme]:not([data-theme="classic"]) #renderEnginePad:not([hidden]){animation:a-pop .3s var(--spring) both}
html[data-theme]:not([data-theme="classic"]) #keyActions:not([hidden]){animation:a-pop .24s var(--spring) both}
html[data-theme]:not([data-theme="classic"]) #homeScreen:not([hidden]) .homehero{animation:a-rise .5s var(--ease) both}
html[data-theme]:not([data-theme="classic"]) #homeScreen:not([hidden]) .homecard{animation:a-rise .55s var(--ease) both}
html[data-theme]:not([data-theme="classic"]) #homeScreen:not([hidden]) .homecard:nth-child(2){animation-delay:.06s}
html[data-theme]:not([data-theme="classic"]) #homeScreen:not([hidden]) .homecard:nth-child(3){animation-delay:.12s}
html[data-theme]:not([data-theme="classic"]) #homeScreen:not([hidden]) .projectrow{animation:a-rise .45s var(--ease) both}
html[data-theme]:not([data-theme="classic"]) #quickPill{transition:transform .42s var(--spring),width .42s var(--spring),opacity .2s ease}
#modeMenu{position:fixed;z-index:60;min-width:168px;padding:6px;border-radius:16px;transform-origin:top left;animation:a-menu .26s var(--spring) both}
#modeMenu[hidden]{display:none}
#modeMenu button{display:flex;align-items:center;gap:9px;width:100%;margin:2px 0;padding:10px 12px;text-align:left;border-radius:11px;font-size:13px}
@media (prefers-reduced-motion:reduce){*,*:before,*:after{animation-duration:.01ms!important;animation-delay:0s!important;transition-duration:.01ms!important}}
`;

// Component skin. Selectors carry the theme attribute so they beat the older !important rules in index.html.
const SKIN = `
html[data-theme]:not([data-theme="classic"]) body{background:var(--bg);color:var(--ink);font-family:Inter,"SF Pro Text",Roboto,Arial,sans-serif}
html[data-theme]:not([data-theme="classic"]) button,html[data-theme]:not([data-theme="classic"]) select{background:var(--panel2);color:var(--ink);border:1px solid var(--line);border-radius:var(--r-sm);box-shadow:inset 0 1px 0 var(--hi)}
html[data-theme]:not([data-theme="classic"]) button.on{background:linear-gradient(180deg,var(--accent-soft),transparent),var(--panel2)!important;color:var(--ink)!important;border-color:var(--accent-line)!important;box-shadow:0 0 18px -6px var(--glow),inset 0 1px 0 var(--hi)!important}
html[data-theme]:not([data-theme="classic"]) .primary{background:linear-gradient(180deg,var(--accent),var(--accent-deep))!important;color:var(--on-accent)!important;border-color:transparent!important;box-shadow:0 8px 22px -8px var(--glow),inset 0 1px 0 rgba(255,255,255,.25)!important}
html[data-theme]:not([data-theme="classic"]) #top{background:var(--panel)!important;border-bottom:1px solid var(--line)!important;box-shadow:0 8px 30px rgba(0,0,0,.18)}
html[data-theme]:not([data-theme="classic"]) .brandmark{background:linear-gradient(145deg,var(--accent),var(--accent-deep));color:var(--on-accent);border-radius:10px;box-shadow:0 6px 18px -6px var(--glow)}
html[data-theme]:not([data-theme="classic"]) #homebtn{background:var(--panel2);color:var(--ink)}
html[data-theme]:not([data-theme="classic"]) #quickModes{position:relative;flex:0 1 auto;margin:0 auto;padding:4px;border-radius:999px;background:var(--panel2);border:1px solid var(--line);box-shadow:inset 0 1px 0 var(--hi)}
html[data-theme]:not([data-theme="classic"]) #quickModes button{position:relative;z-index:1;border-radius:999px;background:transparent!important;border:0!important;box-shadow:none!important;color:var(--muted)}
html[data-theme]:not([data-theme="classic"]) #quickModes button.on{color:var(--ink)!important;background:transparent!important;box-shadow:none!important;text-shadow:0 0 12px var(--glow)}
html[data-theme="soft-light"] #quickModes button.on{color:#fff!important;text-shadow:none}
html[data-theme]:not([data-theme="classic"]) #quickPill{position:absolute;z-index:0;top:4px;bottom:4px;left:0;width:0;border-radius:999px;background:linear-gradient(180deg,var(--accent),var(--accent-deep));box-shadow:0 8px 22px -6px var(--glow),inset 0 1px 0 rgba(255,255,255,.28);opacity:0;pointer-events:none}
html[data-theme="soft-light"] #quickPill{background:linear-gradient(180deg,#2a2d35,#0b0c0f)}
html[data-theme]:not([data-theme="classic"]) #scenePanel,html[data-theme]:not([data-theme="classic"]) #panel{background:var(--panel)!important;border:1px solid var(--line)!important;border-radius:var(--r)!important;box-shadow:var(--shadow),inset 0 1px 0 var(--hi)!important}
html[data-theme]:not([data-theme="classic"]) #scenePanel h4,html[data-theme]:not([data-theme="classic"]) #panel h4{background:var(--panel2)!important;border:1px solid var(--line)!important;border-radius:var(--r-sm)!important;color:var(--muted)!important}
html[data-theme]:not([data-theme="classic"]) #panel h4:before{color:var(--accent)}
html[data-theme]:not([data-theme="classic"]) #scenePanel button.on{background:linear-gradient(90deg,var(--accent-soft),transparent)!important;border-color:var(--accent-line)!important;color:var(--ink)!important}
html[data-theme]:not([data-theme="classic"]) #panel label,html[data-theme]:not([data-theme="classic"]) .numeric-control{color:var(--ink)}
html[data-theme]:not([data-theme="classic"]) .numeric-step{background:var(--panel2)!important;border:1px solid var(--line)!important;color:var(--accent)!important;border-radius:10px!important}
html[data-theme]:not([data-theme="classic"]) .numeric-value,html[data-theme]:not([data-theme="classic"]) .range-value{background:var(--field)!important;border:1px solid var(--line)!important;color:var(--ink)!important;border-radius:10px!important}
html[data-theme]:not([data-theme="classic"]) input[type=range]{accent-color:var(--accent)}
html[data-theme]:not([data-theme="classic"]) #time{background:var(--panel)!important;border-top:1px solid var(--line)!important;border-radius:20px 20px 0 0;box-shadow:0 -10px 34px rgba(0,0,0,.25)}
html[data-theme]:not([data-theme="classic"]) #timeToggle{color:var(--accent)!important}
html[data-theme]:not([data-theme="classic"]) #time #keystrip{border:1px solid var(--line)!important;border-radius:10px!important;background:var(--panel2)!important}
html[data-theme]:not([data-theme="classic"]) #time #keystrip .keytick{background:var(--accent)!important;border:1px solid var(--accent-line)!important;box-shadow:0 0 10px -2px var(--glow)}
html[data-theme]:not([data-theme="classic"]) #time #keystrip .keytick.selected{background:#fff!important;border:2px solid var(--accent)!important}
html[data-theme]:not([data-theme="classic"]) #time #scrub::-webkit-slider-runnable-track{background:var(--line)}
html[data-theme]:not([data-theme="classic"]) #time #scrub::-webkit-slider-thumb{background:var(--accent);border:2px solid var(--surface);box-shadow:0 0 0 3px var(--accent-soft),0 4px 12px -2px var(--glow)}
html[data-theme]:not([data-theme="classic"]) #frame{color:var(--accent)!important}
html[data-theme]:not([data-theme="classic"]) #tsr,html[data-theme]:not([data-theme="classic"]) #opbar{background:var(--panel)!important;border:1px solid var(--line)!important;border-radius:16px!important;box-shadow:var(--shadow)!important}
html[data-theme]:not([data-theme="classic"]) #graph{background:var(--panel)!important;border-top:1px solid var(--line)!important}
html[data-theme]:not([data-theme="classic"]) #msg{background:var(--panel);border:1px solid var(--line);border-radius:14px;color:var(--ink);box-shadow:var(--shadow)}
html[data-theme]:not([data-theme="classic"]) #dialog{background:rgba(5,5,10,.55)}
html[data-theme]:not([data-theme="classic"]) #dialog>div,html[data-theme]:not([data-theme="classic"]) #numericPad,html[data-theme]:not([data-theme="classic"]) #renderEnginePad,html[data-theme]:not([data-theme="classic"]) #keyActions,html[data-theme]:not([data-theme="classic"]) #modeMenu{background:var(--panel)!important;border:1px solid var(--line)!important;border-radius:20px!important;color:var(--ink);box-shadow:var(--shadow),0 0 40px -18px var(--glow)!important}
html[data-theme]:not([data-theme="classic"]) #numericPad input,html[data-theme]:not([data-theme="classic"]) #numericPadValue{background:var(--field)!important;color:var(--ink)!important;border:1px solid var(--line)!important}
html[data-theme]:not([data-theme="classic"]) #renderEnginePad h3{color:var(--accent)}
html[data-theme]:not([data-theme="classic"]) #homeScreen{background:radial-gradient(120% 70% at 50% 0%,var(--accent-soft) 0,transparent 60%),var(--bg)!important}
html[data-theme]:not([data-theme="classic"]) .homehero h1{background:linear-gradient(120deg,var(--ink),var(--accent));-webkit-background-clip:text;background-clip:text;color:transparent}
html[data-theme]:not([data-theme="classic"]) .homehero h1 span{color:inherit!important;-webkit-text-fill-color:transparent}
html[data-theme]:not([data-theme="classic"]) .homecard,html[data-theme]:not([data-theme="classic"]) .projectrow{background:var(--panel)!important;border:1px solid var(--line)!important;border-radius:20px!important;box-shadow:var(--shadow),inset 0 1px 0 var(--hi)}
html[data-theme]:not([data-theme="classic"]) .homecard p,html[data-theme]:not([data-theme="classic"]) .homesub,html[data-theme]:not([data-theme="classic"]) .homesection,html[data-theme]:not([data-theme="classic"]) .projectrow small{color:var(--muted)!important}
html[data-theme]:not([data-theme="classic"]) .prefrow{border-bottom:1px solid var(--line)!important}
html[data-theme="soft-light"] body{background:linear-gradient(160deg,#f3f4f7,#dfe2e8)}
html[data-theme="soft-light"] button.on{background:linear-gradient(180deg,#2c2f37,#0c0d10)!important;color:#fff!important;border-color:transparent!important;box-shadow:0 8px 18px -6px rgba(10,12,16,.55),inset 0 1px 0 rgba(255,255,255,.18)!important}
html[data-theme="soft-light"] #scenePanel button.on{background:#14161a!important;color:#fff!important}
html[data-theme="soft-light"] .primary{background:linear-gradient(180deg,#2c2f37,#0c0d10)!important}
html[data-theme="soft-light"] #time #keystrip .keytick{background:#14161a!important}
html[data-theme="soft-light"] .brandmark{background:#14161a}
html[data-theme="soft-light"] .homehero h1{background:linear-gradient(120deg,#14161a,#5a6070);-webkit-background-clip:text;background-clip:text}
`;

export function themeCss() {
  return themeNames().map(variables).join('\n') + '\n' + MOTION + SKIN;
}

export function applyTheme(name, doc = globalThis.document) {
  const theme = normalizeTheme(name);
  if (!doc) return theme;
  doc.documentElement.setAttribute('data-theme', theme);
  try { globalThis.localStorage?.setItem('anora.theme', theme); } catch { /* storage can be unavailable */ }
  return theme;
}

function storedTheme() {
  try { return globalThis.localStorage?.getItem('anora.theme') || DEFAULT_THEME; } catch { return DEFAULT_THEME; }
}

// ---- behaviour that needs the page (skipped when imported by tests) ----
function install(doc) {
  const style = doc.createElement('style');
  style.id = 'anora-theme';
  style.textContent = themeCss();
  doc.head.append(style);
  applyTheme(storedTheme(), doc);
  const $ = id => doc.getElementById(id);

  // Header theme button.
  const themeBtn = doc.createElement('button');
  themeBtn.id = 'themebtn';
  themeBtn.title = 'Change theme';
  themeBtn.textContent = '◐';
  $('top').insertBefore(themeBtn, $('saveproject'));
  themeBtn.onclick = () => {
    const next = applyTheme(nextTheme(doc.documentElement.getAttribute('data-theme')), doc);
    const msg = $('msg');
    msg.textContent = 'Theme: ' + THEMES[next].label;
    msg.style.display = 'block';
    clearTimeout(themeBtn.timer);
    themeBtn.timer = setTimeout(() => { msg.style.display = 'none'; }, 1400);
    syncSettingsSelect();
    placePill();
  };

  // Theme picker in Settings.
  const card = doc.querySelector('#homeSettings .homecard');
  let picker = null;
  if (card) {
    const row = doc.createElement('div');
    row.className = 'prefrow';
    row.innerHTML = '<label for="themePref">Interface theme</label>';
    picker = doc.createElement('select');
    picker.id = 'themePref';
    for (const name of themeNames()) picker.add(new Option(THEMES[name].label, name));
    picker.onchange = () => { applyTheme(picker.value, doc); placePill(); };
    row.append(picker);
    card.insertBefore(row, card.children[1] || null);
  }
  function syncSettingsSelect() { if (picker) picker.value = doc.documentElement.getAttribute('data-theme'); }
  syncSettingsSelect();

  // Sliding pill behind the active quick mode.
  const modes = $('quickModes');
  const pill = doc.createElement('span');
  pill.id = 'quickPill';
  modes.prepend(pill);
  function placePill() {
    const active = modes.querySelector('button.on');
    if (!active || !modes.offsetWidth) { pill.style.opacity = '0'; return; }
    pill.style.opacity = '1';
    pill.style.width = active.offsetWidth + 'px';
    pill.style.transform = `translateX(${active.offsetLeft}px)`;
  }
  new MutationObserver(placePill).observe(modes, { subtree: true, attributes: true, attributeFilter: ['class'] });
  addEventListener('resize', placePill);
  requestAnimationFrame(placePill);
  setTimeout(placePill, 400);

  // Panels: cascade in when the mode changes, slide in when un-hidden.
  const panel = $('panel');
  const enter = () => { panel.classList.remove('enter'); void panel.offsetWidth; panel.classList.add('enter'); };
  modes.addEventListener('click', () => requestAnimationFrame(enter));
  $('modeSelect').addEventListener('change', () => requestAnimationFrame(enter));
  new MutationObserver(() => {
    if (!panel.hidden) { panel.classList.remove('reveal'); void panel.offsetWidth; panel.classList.add('reveal'); }
  }).observe(panel, { attributes: true, attributeFilter: ['hidden'] });

  // Styled mode menu in place of the native dropdown.
  const select = $('modeSelect');
  const menu = doc.createElement('div');
  menu.id = 'modeMenu';
  menu.hidden = true;
  doc.body.append(menu);
  const closeMenu = () => { menu.hidden = true; };
  select.addEventListener('mousedown', e => { if (doc.documentElement.dataset.theme !== 'classic') e.preventDefault(); });
  select.addEventListener('pointerdown', e => {
    if (doc.documentElement.dataset.theme === 'classic') return;
    e.preventDefault();
    if (!menu.hidden) return closeMenu();
    menu.replaceChildren();
    for (const option of select.options) {
      const b = doc.createElement('button');
      b.textContent = option.text;
      if (option.value === select.value) b.className = 'on';
      b.onclick = () => { select.value = option.value; select.dispatchEvent(new Event('change')); closeMenu(); };
      menu.append(b);
    }
    const r = select.getBoundingClientRect();
    menu.style.left = Math.max(8, Math.min(r.left, innerWidth - 190)) + 'px';
    menu.style.top = r.bottom + 6 + 'px';
    menu.style.maxHeight = innerHeight - r.bottom - 20 + 'px';
    menu.style.overflowY = 'auto';
    menu.hidden = false;
  });
  doc.addEventListener('pointerdown', e => { if (!menu.hidden && !e.target.closest('#modeMenu,#modeSelect')) closeMenu(); }, true);
}

if (typeof document !== 'undefined' && document.getElementById('top')) install(document);
