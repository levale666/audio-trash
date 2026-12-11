(() => {
  'use strict';
  const button = document.getElementById('fullscreen');
  const root = document.documentElement;
  const current = () => document.fullscreenElement || document.webkitFullscreenElement;
  const supported = Boolean(root.requestFullscreen && document.fullscreenEnabled !== false
    || root.webkitRequestFullscreen && document.webkitFullscreenEnabled !== false);
  let switching = false;

  function sync() {
    const active = Boolean(current());
    const label = OrbitI18n.t(active ? 'exitFullscreen' : 'fullscreen');
    button.hidden = !supported;
    button.title = label;
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-pressed', String(active));
  }

  button.addEventListener('click', async () => {
    if (switching) return;
    switching = true;
    button.disabled = true;
    let failed = false;
    try {
      if (current()) await (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      else await (root.requestFullscreen || root.webkitRequestFullscreen).call(root);
    } catch (error) { failed = true; console.warn('Full screen request failed:', error); }
    finally {
      switching = false;
      button.disabled = false;
      sync();
      if (failed) button.title = OrbitI18n.t('fullscreenError');
    }
  });
  button.addEventListener('keydown', event => {
    // Keep keyboard activation of this button separate from the ride's Space jump.
    if (event.code === 'Space' || event.code === 'Enter') event.stopPropagation();
  });
  for (const event of ['fullscreenchange', 'webkitfullscreenchange', 'languagechange']) {
    document.addEventListener(event, sync);
  }
  sync();
})();
