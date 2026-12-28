;(() => {
  const web = window.Capacitor?.Plugins?.SbiWeb;
  if (!web || window.top !== window) return;
  let failed = false;
  window.addEventListener('error', e => {
    if (e.target?.tagName === 'SCRIPT' || e.error instanceof SyntaxError) failed = true;
  }, true);
  window.addEventListener('load', () => {
    let attempts = 0;
    function confirmStartup() {
      if (failed) return;
      if (document.body?.childElementCount && typeof logout === 'function' &&
          getComputedStyle(document.documentElement).visibility !== 'hidden') {
        web.ready();
      } else if (++attempts < 30) setTimeout(confirmStartup, 1000);
    }
    setTimeout(confirmStartup, 3500);
  }, {once:true});
})();
