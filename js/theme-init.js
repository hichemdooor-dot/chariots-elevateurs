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
