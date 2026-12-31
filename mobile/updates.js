// This replaces the web service worker updater only in the Capacitor bundle.
(() => {
  const cap = window.Capacitor;
  if (!cap?.isNativePlatform() || window.top !== window || window.SbiUpdates) return;
  const { App, SbiPush, SbiWeb, CapacitorHttp } = cap.Plugins;
  const repo = 'hichemdooor-dot/chariots-elevateurs';
  const releasePage = 'https://github.com/' + repo + '/releases';
  const endpoint = 'https://api.github.com/repos/' + repo + '/releases?per_page=10';
  // Public, credential-free copy of the latest verified Android release.
  const mirror = 'https://raw.githubusercontent.com/' + repo + '/android-update-feed/android.json';
  const refreshMs = 5 * 60 * 1000;
  const retryKey = 'sbi-update-retry-after';
  const cacheKey = 'sbi-preview-check-v2';
  // Stamped into the signed web bundle by CI, including for offline launches.
  const bundledVersion = '__SBI_WEB_VERSION__';
  const releaseNotes = /* SBI_NOTES */[];
  const webVersion = /^0[.]1[.][0-9]+$/.test(bundledVersion) ? bundledVersion : '';
  let pending = false;
  let info, busy = false, available, message = '', state = '';

  const apkVersion = () => info?.version.replace(/-preview$/, '');

  const activeVersion = () => webVersion || apkVersion();
  const currentMessage = () => 'SBI '+activeVersion()+' est à jour.';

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

  // Keep WebView network errors separate from invalid release data.
  function checkStatus(status) {
    if (status === 403 || status === 429) throw Error('limited');
    if (status !== 200) throw Error('unreachable');
  }
  async function request(url) {
    const controller = new AbortController();
    const timer = setTimeout(()=>controller.abort(),8000);
    try {
      const response = await fetch(url,{cache:'no-store',credentials:'omit',signal:controller.signal});
      if (!response.ok) checkStatus(response.status);
      return await response.json();
    } catch (error) {
      if (error.message === 'limited' || !navigator.onLine) throw error;
    } finally { clearTimeout(timer); }

    // Use the same public endpoint through Android when WebView cannot read it.
    if (!CapacitorHttp?.get) throw Error('unreachable');
    const result = await CapacitorHttp.get({url,connectTimeout:5000,readTimeout:8000,
      headers:{Accept:url === endpoint ? 'application/vnd.github+json' : '*/*'},responseType:'json'}).catch(()=>null);
    checkStatus(result?.status);
    return typeof result.data === 'string' ? JSON.parse(result.data) : result.data;
  }

  async function readReleases() {
    try {
      return await request(endpoint);
    } catch (error) {
      if (!navigator.onLine) throw error;
      // Never retry a rate-limited API through another transport.
      try { return await request(mirror); }
      catch { throw error; }
    }
  }

  function render() {
    const label = available ? 'Voir la version '+available.version : 'Vérifier les mises à jour';
    const version = info ? 'Version active '+activeVersion() : 'Version Android';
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
    // Manual checks must refresh even if an older APK was offered earlier.
    busy = true;
    state = '';
    message = manual ? 'Vérification en cours…' : '';
    render();
    let prompt = false, offerReleases = false;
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
          if (age >= 0 && age < refreshMs && cached.build === info.build) candidate = latest([cached.release]);
        } catch {}
      }
      if (!candidate) {
        // Every SBI page loads this updater. Avoid repeating a failed request on each navigation.
        if (!manual) {
          try {
            const wait = Number(localStorage.getItem(retryKey))-Date.now();
            if (wait > 0 && wait <= 300000) return;
          } catch {}
        }
        let releases;
        try { releases = await readReleases(); }
        catch (error) {
          offerReleases = manual && navigator.onLine;
          try { localStorage.setItem(retryKey,String(Date.now()+300000)); } catch {}
          throw error;
        }
        candidate = latest(releases);
        const release = releases.find(r=>r.assets?.some(a=>a.browser_download_url===candidate.url));
        try {
          localStorage.setItem(cacheKey, JSON.stringify({time:Date.now(),build:info.build,
            release:{body:release.body?.slice(0,1600),tag_name:release.tag_name,assets:release.assets.filter(a=>a.browser_download_url===candidate.url || a.name==='SBI-Web-'+candidate.runtime+'.bin')}}));
          localStorage.removeItem(retryKey);
        } catch {}
      }
      // A CDN edge can briefly serve an older mirror. Never offer a downgrade.
      const installed = activeVersion();
      if (available && newer(available.version,candidate.version)) candidate = available;
      available = newer(candidate.version,installed) ? candidate : null;
      if (available && candidate.runtime && SbiWeb) {
        available = null;
        let status;
        try {
          status = await SbiWeb.stage({version:candidate.version,runtime:candidate.runtime});
        } catch {
          // A verified release exists even when the signed bundle could not be prepared.
          // Leave the native validation intact. Only offer the checked APK, never an unverified bundle.
          if (!navigator.onLine) throw Error('Offline');
          status = {state:'apk'};
        }
        pending = status.state === 'pending';
        if (status.state !== 'apk') {
          state = 'ok';
          message = status.state === 'pending' ? 'Mise à jour prête. À propos de SBI → Relancer SBI.' :
            manual ? (status.state === 'busy' ? 'Validation en cours…' : currentMessage()) : '';
          await notifyUpdate(null);
          return;
        }
        available = candidate;
      }
      state = 'ok';
      message = available ? 'Mise à jour Android disponible.' : manual ? currentMessage() : '';
      // One automatic alert per release. Manual checks always show the release notes.
      if (!available) await notifyUpdate(null);
      else prompt = manual || !(await notifyUpdate(available));
    } catch (error) {
      if (manual) {
        state = 'error';
        message = !navigator.onLine ? 'Hors ligne. Reconnectez-vous.' :
          error.message === 'limited' ? 'Accès à GitHub limité. Réessayez plus tard.' :
          offerReleases ? 'Connexion à GitHub impossible.' :
          error.message === 'Wrong channel' ? 'Version Android non reconnue.' :
          'Vérification impossible. Aucun APK SBI valide.';
      }
    } finally { busy=false; render(); }
    if (offerReleases && !document.hidden && confirm(message+'\n\nOuvrir les versions officielles de SBI sur GitHub ?')) {
      location.assign(releasePage);
    }
    if (prompt) manual ? showUpdate() : promptIfIdle();
  }

  window.SbiUpdates = {
    check:()=>check(true),
    restart:async()=>{
      if (!pending || busy) throw Error('Mise à jour indisponible');
      await SbiWeb.restartForUpdate();
    },
    versions:()=>({pending,notes:releaseNotes.slice(),apk:apkVersion(),web:activeVersion()})
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',()=>check(),{once:true});
  else check();
  window.addEventListener('online',()=>check());
  App.addListener('resume',()=>check());
  document.addEventListener('visibilitychange',()=>{if (!document.hidden) check();});
  setInterval(()=>check(),refreshMs);
})();
