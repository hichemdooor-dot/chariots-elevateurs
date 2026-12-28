;(() => {
  const web = window.Capacitor?.Plugins?.SbiWeb;
  if (!web || window.top !== window) return;
  let failed = false;
  window.addEventListener('error', e => {
    if (e.target?.tagName === 'SCRIPT' || e.error instanceof SyntaxError) failed = true;
  }, true);
  window.addEventListener('load', () => setTimeout(() => {
    if (!failed && document.body?.childElementCount && typeof logout === 'function' &&
        getComputedStyle(document.documentElement).visibility !== 'hidden') web.ready();
  }, 3500), {once:true});
})();
