;(() => {
  const push = window.Capacitor?.Plugins?.SbiPush;
  const pref = 'sbi:push:user';
  let active, db, generation = 0;
  async function stop() {
    generation++;
    active = null;
    try {
      await push?.bind({uid:''});
      localStorage.removeItem(pref);
      const device = localStorage.getItem('sbi:push:device');
      if (device && db) await Promise.race([
        db.rpc('sbi_register_push',{device,registration:null}),
        new Promise(resolve => setTimeout(resolve,1500))
      ]);
    } catch { /* Local binding is cleared before network access. */ }
  }
  window.sbiPushStop = stop;
  window.sbiPushStart = async (uid,client) => {
    if (!uid || !push || active === uid) return;
    active = uid;
    db = client;
    const current = ++generation;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'mark-all-read';
    const label = () => button.textContent = localStorage.getItem(pref) === uid ?
      'Désactiver les alertes Android' : 'Activer les alertes Android';
    async function enable() {
      button.disabled = true;
      try {
        const {token} = await push.subscribe();
        if (current !== generation) return;
        const device = localStorage.getItem('sbi:push:device') || crypto.randomUUID();
        localStorage.setItem('sbi:push:device',device);
        const {error} = await client.rpc('sbi_register_push',{device,registration:token});
        if (error) throw error;
        if (current !== generation) return;
        await push.bind({uid});
        localStorage.setItem(pref,uid);
        label();
      } catch (e) {
        button.textContent = e.message === 'permission' ? 'Autoriser dans les paramètres Android' :
          e.message === 'configuration' ? 'Alertes Android non configurées' : 'Réessayer les alertes Android';
      } finally { button.disabled = false; }
    }
    button.onclick = async () => {
      if (localStorage.getItem(pref) === uid) {
        await stop();
        window.sbiPushStart(uid,client);
        button.remove();
      } else await enable();
    };
    label();
    document.querySelector('.notifications-head-actions')?.prepend(button);
    if (localStorage.getItem(pref) === uid) await enable();
    else await push.bind({uid:''}).catch(()=>{});
  };
})();
