// Run before the body is parsed. Only read the active account's cached theme.
(() => {
  try {
    const storage = localStorage.getItem('sbi-remember-login-v2') === 'false'
      ? sessionStorage : localStorage;
    const id = JSON.parse(storage.getItem('sbi-supabase-auth') || 'null')?.user?.id;
    const key = 'sbi-industrial-theme';
    const cached = id && (localStorage.getItem(key + ':' + id + ':pending')
      || localStorage.getItem(key + ':' + id));
    if ((cached || localStorage.getItem(key)) === 'dark') {
      document.documentElement.classList.add('ip-dark');
    }
  } catch { /* Auth will retry when the page is ready. */ }
})();

// Load recovery on standalone pages too. Android already includes the local script.
if (document.currentScript?.src && !document.querySelector('script[data-sbi-drafts]')) {
  const recovery = document.createElement('script');
  recovery.src = new URL('drafts.js?v=1', document.currentScript.src).href;
  recovery.dataset.sbiDrafts = '1';
  document.head.appendChild(recovery);
}
