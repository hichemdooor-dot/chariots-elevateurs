// This replaces the web service worker updater only in the Capacitor bundle.
(() => {
  const cap = window.Capacitor;
  if (!cap?.isNativePlatform() || window.top !== window || window.SbiUpdates) return;
  const { App, SbiPush, SbiWeb } = cap.Plugins;
  const repo = 'hichemdooor-dot/chariots-elevateurs';
  const endpoint = 'https://api.github.com/repos/' + repo + '/releases?per_page=100';
  const cacheKey = 'sbi-preview-check-v1';
  // Stamped into the signed web bundle by CI, including for offline launches.
  const bundledVersion = '__SBI_WEB_VERSION__';
  const releaseNotes = /* SBI_NOTES */[];
  const webVersion = /^0[.]1[.][0-9]+$/.test(bundledVersion) ? bundledVersion : '';
  let info, busy = false, available, message = '', state = '';

  function newer(a, b) {
    const left = a.split('.').map(Number), right = b.split('.').map(Number);
    for (let i=0; i<3; i++) if (left[i] !== right[i]) return left[i] > right[i];
    return false;
  }

  // The legacy v4.3.1 tag actually carries Android 0.1.0. Ignore tag numbers.
  function changes(body) {
    const section = String(body || '').replace(/\r/g,'').split('## Nouveautés\n')[1] || '';
    return section.split('\n\n')[0].split('\n').filter(line=>line.startsWith('- '))
      .slice(0,5).map(line=>'• '+line.slice(2,142)).join('\n');
  }

  function latest(releases) {
    if (!Array.isArray(releases)) throw Error('Invalid response');
    let best;
    for (const release of releases) {
      if (release.draft || !/^[a-zA-Z0-9._-]+$/.test(release.tag_name)) continue;
      for (const asset of release.assets || []) {
        const match = /^SBI-Android-(\d{1,6}\.\d{1,6}\.\d{1,6})(?:-preview|-)?\.apk$/.exec(asset.name);
        if (!match || asset.state !== 'uploaded' || !(asset.size > 0)) continue;
        const url = 'https://github.com/'+repo+'/releases/download/'+release.tag_name+'/'+asset.name;
        if (url !== asset.browser_download_url) continue;
        if (!best || newer(match[1], best.version)) best = {version:match[1], url, notes:changes(release.body),
          runtime:release.assets.map(a=>a.state==='uploaded' && /^SBI-Web-([a-f0-9]{64})[.]bin$/.exec(a.name)?.[1]).find(Boolean)};
      }
    }
    if (!best) throw Error('No Android release');
    return best;
  }

  function render() {
    const label = available ? 'Voir la version '+available.version : 'Vérifier les mises à jour';
    const version = info ? 'Version '+info.version : 'Version Android';
    for (const button of document.querySelectorAll('.sm-update')) {
      button.disabled = busy;
      button.setAttribute('aria-busy',String(busy));
      button.setAttribute('aria-label',label);
      button.title = [label,version,message].filter(Boolean).join(' · ');
      button.querySelector('.sm-update-label').textContent = label;
      button.querySelector('small').textContent = version;
      button.nextElementSibling.textContent = message;
      button.nextElementSibling.dataset.state = state;
    }
  }

  async function notifyUpdate(release) {
    try {
      const result = await SbiPush?.notifyUpdate(release || {version:''});
      return result?.handled === true;
    } catch { return false; }
  }
  function download() {
    // Capacitor sends external HTTPS navigation to the system browser.
    if (available) {
      void notifyUpdate(null);
      location.assign(available.url);
    }
  }
  function showUpdate() {
    const notes = available.notes || 'Aucun détail fourni pour cette version.';
    if (confirm('SBI Android '+available.version+' est disponible.\n\nNouveautés\n'+notes+
        '\n\nTélécharger l’APK pour l’installer ?')) download();
  }
  function promptIfIdle() {
    if (!available || document.hidden || !['/','/index.html','/dashboard.html'].includes(location.pathname)
        || document.querySelector('.overlay.open,dialog[open],#activeInventory:not([hidden]),input:focus,textarea:focus')) return;
    const key = 'sbi-prompt-'+available.version;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key,'1');
    } catch { return; }
    showUpdate();
  }
  async function check(manual = false) {
    if (busy || document.hidden) return;
    if (manual && available && navigator.onLine) return showUpdate();
    busy = true;
    state = '';
    message = manual ? 'Vérification en cours…' : '';
    render();
    let prompt = false;
    try {
      info ||= await App.getInfo();
      if (info.id !== 'dz.benouatas.sbi.preview' || !/^\d+\.\d+\.\d+(?:-preview)?$/.test(info.version)) throw Error('Wrong channel');
      render();
      if (!navigator.onLine) throw Error('Offline');
      let candidate;
      if (!manual) {
        try {
          const cached = JSON.parse(localStorage.getItem(cacheKey));
          const age = Date.now()-cached.time;
          if (age >= 0 && age < 3600000 && cached.build === info.build) candidate = latest([cached.release]);
        } catch {}
      }
      if (!candidate) {
        const controller = new AbortController();
        const timer = setTimeout(()=>controller.abort(),12000);
        try {
          const response = await fetch(endpoint,{cache:'no-store',credentials:'omit',signal:controller.signal});
          if (!response.ok) throw Error('GitHub unavailable');
          const releases = await response.json();
          candidate = latest(releases);
          const release = releases.find(r=>r.assets?.some(a=>a.browser_download_url===candidate.url));
          try { localStorage.setItem(cacheKey, JSON.stringify({time:Date.now(),build:info.build,
            release:{body:release.body?.slice(0,1600),tag_name:release.tag_name,assets:release.assets.filter(a=>a.browser_download_url===candidate.url || a.name==='SBI-Web-'+candidate.runtime+'.bin')}})); } catch {}
        } finally { clearTimeout(timer); }
      }
      available = newer(candidate.version, info.version.split('-')[0]) ? candidate : null;
      if (available && candidate.runtime && SbiWeb) {
        available = null;
        const status = await SbiWeb.stage({version:candidate.version,runtime:candidate.runtime});
        if (status.state !== 'apk') {
          state = 'ok';
          message = status.state === 'pending' ? 'Mise à jour prête au prochain démarrage.' :
            manual ? (status.state === 'busy' ? 'Validation en cours…' : 'SBI est à jour.') : '';
          await notifyUpdate(null);
          return;
        }
        available = candidate;
      }
      state = 'ok';
      message = available ? 'Mise à jour Android disponible.' : manual ? 'SBI est à jour.' : '';
      // One automatic alert per release. Manual checks always show the release notes.
      if (!available) await notifyUpdate(null);
      else prompt = manual || !(await notifyUpdate(available));
    } catch {
      message = manual ? (navigator.onLine ? 'Vérification impossible. Réessayez.' : 'Hors ligne. Reconnectez-vous.') : '';
      state = manual ? 'error' : '';
    } finally { busy=false; render(); }
    if (prompt) manual ? showUpdate() : promptIfIdle();
  }

  window.SbiUpdates = {
    check:()=>check(true),
    versions:()=>({notes:releaseNotes.slice(),apk:info?.version,web:webVersion || info?.version.split('-')[0]})
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',()=>check(),{once:true});
  else check();
  window.addEventListener('online',()=>check());
  App.addListener('resume',()=>check());
  document.addEventListener('visibilitychange',()=>{if (!document.hidden) check();});
  setInterval(()=>check(),3600000);
})();
