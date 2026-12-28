(() => {
  const field = document.getElementById('password');
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'apk-eye';
  toggle.setAttribute('aria-label', 'Afficher le mot de passe');
  toggle.setAttribute('aria-pressed', 'false');
  toggle.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12Q12 -3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/><path class="slash" d="M3 3L21 21"/></svg>';
  toggle.onclick = () => {
    const show = field.type === 'password';
    field.type = show ? 'text' : 'password';
    toggle.setAttribute('aria-pressed', String(show));
  };
  field.after(toggle);
  window.Capacitor?.Plugins?.App?.getInfo()
    .then(({version}) => { document.getElementById('apkVersion').textContent = 'SBI · v' + version; })
    .catch(() => {});
})();
