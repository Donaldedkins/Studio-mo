// Keeps floating controls from covering each other. Temporary things (tool OK/Cancel bar, sheets, popups) take
// priority: whatever would sit on top of them is put away while they are open and comes back when they close.

/** Which temporary surfaces are open -> body classes. Pure, so it can be tested without a browser. */
export function layoutClasses(s) {
  return {
    'ui-op': !!s.opbar,
    'ui-sheet': !!s.sheet,
    'ui-popup': !!s.popup,
    'ui-weights': !!s.weights,
  };
}

// The OK / Cancel buttons of the tool bar always come first, on their own header line.
export const CSS = `
:root{--graph-height:max(90px,min(clamp(140px,40vh,300px),calc(100vh - var(--timeline-height,44px) - 200px)))!important;--graph-space:0px;--bottom-row:52px}
body.graph-open{--graph-space:var(--graph-height)}
#scenePanel,#panel,body.graph-open #scenePanel,body.graph-open #panel{bottom:auto!important;min-height:0!important;max-height:max(72px,calc(100vh - 72px - var(--timeline-height,44px) - var(--graph-space) - var(--bottom-row)))!important}
body.graph-open #tsr{left:10px!important;transform:none!important}
body.graph-open :is(#tsr,#gizmoBar){bottom:calc(var(--timeline-height,44px) + var(--graph-space) + 8px)!important}
body.graph-open.timeline-expanded :is(#panel,#scenePanel){display:none!important}
#multiExit{top:auto!important;right:auto!important;left:50%!important;transform:translateX(-50%)!important;bottom:calc(var(--timeline-height,44px) + var(--graph-space) + 8px)!important;height:36px}
#dofUpdate{right:10px!important;bottom:calc(var(--timeline-height,44px) + var(--graph-space) + 52px)!important}

#opbar{left:auto!important;right:8px!important;width:min(232px,42vw);flex-wrap:wrap;align-content:flex-start;gap:6px 8px!important;z-index:20!important;max-height:calc(100vh - 66px - var(--timeline-height,44px) - var(--graph-space));overflow-y:auto;overscroll-behavior:contain}
#opbar>b{order:-3;flex:1;min-width:0;font-size:12px}
#opbar>button{order:-2;min-width:76px;height:36px;font-weight:700}
#opbar>button.op-ok{background:var(--accent)!important;color:#141a12!important;border-color:var(--accent)!important}
#opbar:after{content:"";order:-1;flex-basis:100%;height:0}
#opbar>label{flex:1 1 100%!important;min-width:0;margin:0}
#opbar input[type=range]{height:26px;margin:0}

body.ui-op :is(#tsr,#gizmoBar,#gizmoCard,#dofUpdate,#multiExit,#panel,#scenePanel,#graphEditor,#rigWeights,#stats),
body.ui-sheet :is(#tsr,#gizmoBar,#gizmoCard,#dofUpdate,#multiExit,#panel,#scenePanel,#graphEditor,#rigWeights){display:none!important}
body.ui-popup #panel{visibility:hidden}
body.ui-weights :is(#panel,#scenePanel){max-height:max(72px,calc(66vh - 72px - var(--timeline-height,44px) - var(--graph-space) - var(--bottom-row)))!important}
body.ui-weights #multiExit{display:none!important}
body.ui-weights.timeline-expanded :is(#panel,#scenePanel){display:none!important}
body.atHome :is(#tsr,#gizmoBar,#gizmoCard,#dofUpdate,#multiExit,#graphEditor,#rigWeights,#timelinesSheet),
body.clean :is(#gizmoBar,#gizmoCard,#graphEditor){display:none!important}

#graphClose{display:none;position:fixed;right:8px;z-index:17;bottom:calc(var(--timeline-height,44px) + var(--graph-space) - 34px);height:30px;padding:4px 10px;font-size:11px}
body.graph-open:not(.atHome):not(.clean):not(.ui-sheet) #graphClose{display:block}
#timelinesSheet{max-height:calc(100vh - 66px - var(--timeline-height,44px))!important;z-index:19!important}
#gizmoCard,#graphEditor{max-height:calc(100vh - 66px - var(--timeline-height,44px) - var(--bottom-row));overflow-y:auto}
@media(max-width:700px){#top{gap:5px!important;padding:0 6px!important}.brand{font-size:0!important}#homebtn{font-size:14px!important;white-space:nowrap}#quickModes{min-width:0}#quickModes button{min-width:0!important;padding:6px 8px!important}#saveproject{flex:none;min-width:52px!important}}
`;

const shown = el => !!el && !el.hidden && el.style.display !== 'none';

export function initLayout(doc = document, { closeGraph } = {}) {
  const style = doc.createElement('style');
  style.id = 'uiLayoutCss';
  style.textContent = CSS;
  doc.head.append(style);
  const $ = id => doc.getElementById(id);
  if (closeGraph) doc.body.append(Object.assign(doc.createElement('button'), { id: 'graphClose', textContent: '✕ Close graph', onclick: closeGraph }));
  let queued = false;
  function sync() {
    queued = false;
    const want = layoutClasses({
      opbar: shown($('opbar')) && $('opbar').childElementCount > 0,
      sheet: shown($('timelinesSheet')),
      popup: shown($('gizmoCard')) || shown($('graphEditor')),
      weights: shown($('rigWeights')),
    });
    for (const [name, on] of Object.entries(want)) if (doc.body.classList.contains(name) !== on) doc.body.classList.toggle(name, on);
    for (const b of $('opbar')?.querySelectorAll(':scope > button') || []) if (b.textContent === 'OK') b.classList.add('op-ok');
  }
  new doc.defaultView.MutationObserver(() => {
    if (queued) return;
    queued = true;
    doc.defaultView.requestAnimationFrame(sync);
  }).observe(doc.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['style', 'hidden', 'class'] });
  sync();
  return { sync };
}
