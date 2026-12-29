// Forms share a recovery journal, never a queue of business operations.
(() => {
  if (window.sbiDraftsLoaded) return;
  window.sbiDraftsLoaded = true;
  const offline = document.documentElement.hasAttribute('data-sbi-offline');
  const path = offline ? 'offline-fleet.html' : location.pathname.split('/').pop();
  if (!path || /^(index|licence|reinitialiser-mot-de-passe|partage-chariot|maintenance)\.html$/.test(path)) return;
  const params = new URLSearchParams(location.search);
  const scope = new URLSearchParams();
  for (const k of ['id','qr','chassis','showroom','type','mode','date','client_id','ref','document','fiche','model','stock','tab']) {
    if (!offline && params.has(k)) scope.set(k, params.get(k));
  }
  const page = path + (scope.toString() ? '?' + scope : '');
  const prefix = 'sbi:draft:v1:';
  const controls = 'input,textarea,select,[contenteditable="true"]';
  const sensitive = /password|passwd|mot.?de.?passe|secret|token|credential|one-time|otp|pinCode|cc-|cvc|cvv|api.?key|signatureData|private.?key/i;
  let mountedUser, db, owner, working, timer, busy=false, restoring=false, status, dialog;
  const memory = new Map();

  function user() {
    try {
      const key='sbi-supabase-auth';
      const tab=sessionStorage.getItem('sbi-auth-tab-only')==='1' && sessionStorage.getItem(key);
      const store=tab || localStorage.getItem('sbi-remember-login-v2')==='false' ? sessionStorage : localStorage;
      const auth=typeof sbiAuthStorage==='undefined'?store:sbiAuthStorage;
      const id=JSON.parse(auth.getItem(key)||'null')?.user?.id;
      if (!id || (typeof currentUser!=='undefined' && currentUser && currentUser.id!==id)) return;
      if (path==='offline-fleet.html' && (typeof valid!=='function'||!valid())) return;
      return id;
    } catch { return; }
  }

  function active(){
    const current=user();
    if(current && !mountedUser) mountedUser=current;
    const id=current===mountedUser ? current : undefined;
    if (id!==owner) {
      dialog?.remove(); status?.remove();
      status=dialog=working=null;
      memory.clear();
      owner=id;
    }
    return id;
  }

  function keyOf(el) {
    const destination=el.id==='destinationSearch';
    if (!el.matches(controls) || el.disabled || el.readOnly ||
        /^(file|hidden|password|submit|reset|button|image)$/i.test(el.type) ||
        el.dataset?.selectPlan!==undefined ||
        ['deliveryPlanDateFrom','deliveryPlanDateTo'].includes(el.id) ||
        el.closest('[data-no-draft],header,nav,[role=search],#licenseGate,.sbi-global-searchbar,.sbi-login,.sbi-draft-ui') ||
        el.form?.querySelector('input[type=password]')) return;
    const label = el.getAttribute('aria-label') || el.labels?.[0]?.textContent.trim() || el.placeholder || el.name || el.id;
    const attrs = Array.from(el.attributes).filter(a=>/^data-(field|row|index|id|key|qr|item|prefix|operator|sign|line|col|code|name|day|entry|part|check|option)/.test(a.name))
      .map(a=>[a.name,a.value]);
    const id = el.id || (attrs.length ? attrs : el.name || label);
    if (el.isContentEditable && el.querySelector('input,select,textarea,img,div,table')) return;
    if (!id || sensitive.test([el.id,el.name,el.autocomplete,label,el.placeholder,el.form?.id].join(' ')) ||
        (!destination && (el.type==='search'||/search|filter|filtre|recherche/i.test(el.id+' '+el.name)))) return;
    const container=el.closest('[data-qr],[data-row-id],dialog,tr[id],form');
    const group=[el.form?.id,container?.id,container?.dataset.qr,container?.dataset.rowId];
    const choice=/^(radio|checkbox)$/.test(el.type);
    return {key:JSON.stringify([group,el.type||el.tagName,id,choice?el.value:null]),label:String(label||JSON.stringify(id)).slice(0,120)};
  }
  function value(el) {
    if (el.isContentEditable) return el.innerText;
    if (el.multiple && el.tagName==='SELECT') return Array.from(el.selectedOptions,o=>o.value);
    return /^(checkbox|radio)$/.test(el.type) ? el.checked : el.value;
  }
  function snapshot(el) {
    const k=keyOf(el);
    if (k) return {...k,value:value(el)};
  }

  // Each tab/session has a separate ID. A late acknowledgement cannot mark a newer edit clean.
  function openDB() {
    if (!db) db=new Promise((resolve,reject)=>{
      const r=indexedDB.open('sbi-drafts-v1',1);
      r.onupgradeneeded=()=>r.result.createObjectStore('forms',{keyPath:'draft_id'}).createIndex('owner','user_id');
      r.onerror=r.onblocked=()=>reject(r.error);
      r.onsuccess=()=>{r.result.onversionchange=()=>{r.result.close();db=null};resolve(r.result)};
    }).catch(e=>{db=null;throw e});
    return db;
  }
  async function transact(mode,fn) {
    const database=await openDB();
    return new Promise((resolve,reject)=>{
      const tx=database.transaction('forms',mode);
      const request=fn(tx.objectStore('forms'));
      tx.oncomplete=()=>resolve(request.result);
      tx.onabort=()=>reject(tx.error);
    });
  }
  function put(row) {
    return transact('readwrite',store=>{
      const q=store.get(row.draft_id);
      q.onsuccess=()=>{
        const old=q.result;
        if (!old || old.revision<row.revision ||
            (old.revision===row.revision && !row.pending)) store.put(row);
      };
      return q;
    });
  }
  const journalKey=r=>prefix+r.user_id+':'+r.draft_id;
  function clearJournal(row) {
    try {
      const k=journalKey(row);
      if (JSON.parse(localStorage.getItem(k)||'null')?.revision===row.revision) localStorage.removeItem(k);
    } catch {}
  }
  function merge(map,row) {
    const old=map.get(row.draft_id);
    if (!old || old.revision<row.revision || (old.revision===row.revision && !row.pending)) map.set(row.draft_id,row);
  }
  async function local(uid) {
    const rows=new Map();
    try {
      for (const r of await transact('readonly',s=>s.index('owner').getAll(uid))) merge(rows,r);
    } catch {}
    try {
      for (const k of Object.keys(localStorage)) if(k.startsWith(prefix+uid+':')) {
        try {
          const r=JSON.parse(localStorage.getItem(k));
          if (r.user_id===uid && journalKey(r)===k) merge(rows,r);
        } catch {}
      }
    } catch {}
    for(const r of memory.values()) if(r.user_id===uid) merge(rows,r);
    return rows;
  }

  function draftId() {
    if (crypto.randomUUID) return crypto.randomUUID();
    const bytes=crypto.getRandomValues(new Uint8Array(16));
    bytes[6]=(bytes[6]&15)|64;
    bytes[8]=(bytes[8]&63)|128;
    return Array.from(bytes,(b,i)=>([4,6,8,10].includes(i)?'-':'')+b.toString(16).padStart(2,'0')).join('');
  }
  let scopeName='',submitted=null;
  function draftScope(el){
    return el.form?.id||el.closest?.('#sbiReadinessModal')?.id||path;
  }
  // A receipt is tied to the exact version submitted. No draft is deleted.
  window.sbiDraftBoundary=()=>{submitted=working=null};
  window.sbiDraftCheckpoint=name=>{
    const candidate=working||submitted;
    return candidate&&active()===candidate.user_id&&name===scopeName?candidate:null;
  };
  window.sbiDraftComplete=receipt=>{
    if(!receipt||active()!==receipt.user_id||receipt!==(working||submitted))return;
    const row={...receipt,archived_at:new Date().toISOString(),revision:receipt.revision+1,pending:true};
    memory.set(row.draft_id,row);
    try{localStorage.setItem(journalKey(row),JSON.stringify(row))}catch{}
    put(row).then(()=>clearJournal(row)).catch(()=>{});
    submitted=working=null;
    window.dispatchEvent?.(new CustomEvent('sbi-saved',{detail:scopeName}));
    if(navigator.onLine)sync();
  };
  function save(fields, fresh=false) {
    const uid=active();
    if (!uid || !fields.length) return;
    if (fresh || !working) working={user_id:uid,draft_id:draftId(),page,revision:0,fields:[]};
    const all=new Map(working.fields.map(f=>[f.key,f]));
    for(const f of fields) all.set(f.key,f);
    const row=working={...working,fields:[...all.values()],edited_at:new Date().toISOString(),revision:working.revision+1,pending:true};
    memory.set(row.draft_id,row);
    let journal=false;
    try {localStorage.setItem(journalKey(row),JSON.stringify(row));journal=true} catch {}
    put(row).then(()=>{
      clearJournal(row);
      if (working===row && memory.get(row.draft_id)===row) show('Brouillon local · en attente');
    }).catch(()=>{
      if (working===row) show(journal?'Brouillon local · en attente':'Stockage plein · ne quittez pas',!journal);
    });
    clearTimeout(timer);
    timer=setTimeout(sync,3500);
  }
  function capture(event) {
    if (restoring || !active()) return;
    const el=event.target;
    if (!el?.matches) return;
    const f=snapshot(el);
    if (!f) return;
    const next=draftScope(el);
    if(next!==scopeName)working=null;
    scopeName=next;submitted=null;
    let fields=[f];
    if (el.form?.id==='chariotForm') {
      fields=Array.from(el.form.querySelectorAll(controls),snapshot).filter(Boolean);
    } else if (el.type==='radio') {
      fields=Array.from(document.getElementsByName(el.name)).filter(x=>x.form===el.form && x.type==='radio').map(snapshot).filter(Boolean);
    }
    if (working && fields.every(x=>working.fields.some(y=>y.key===x.key && JSON.stringify(y.value)===JSON.stringify(x.value)))) return;
    save(fields);
  }

  async function client(uid) {
    if (!navigator.onLine || typeof supabaseClient==='undefined') return;
    const {data,error}=await supabaseClient.auth.getSession();
    if (!error && data.session?.user?.id===uid && active()===uid) return supabaseClient;
  }
  let retry=false;
  async function sync() {
    const uid=active();
    if (!uid) return;
    if(busy){retry=true;return}
    if (!status) show('Brouillons');
    busy=true;
    try {
      const rows=await local(uid);
      if (active()!==uid) return;
      const pending=[...rows.values()].filter(r=>r.pending);
      if (pending.length) show('Brouillons · en attente');
      else if ([...rows.values()].some(r=>r.page===page)) show('Brouillons');
      if(!pending.length){
        const count=[...rows.values()].filter(r=>!r.archived_at&&(path==='dashboard.html'||r.page===page)).length;
        show(count?'Brouillons · '+count+' sur cet appareil':'Brouillons');
        return;
      }
      const api=await client(uid);
      if(!api){show('Hors ligne · '+pending.length+' brouillon(s) en attente');return}
      for (const r of pending) {
        if (active()!==uid) return;
        const {pending:flag,...payload}=r;
        try {
          const {error}=await api.from('sbi_form_drafts').upsert(payload,{onConflict:'user_id,draft_id'});
          if (error) continue;
          const ack={...r,pending:false};
          await put(ack);
          clearJournal(r);
          if (memory.get(r.draft_id)?.revision===r.revision) memory.delete(r.draft_id);
        } catch { /* Leave unconfirmed revisions in the journal. */ }
      }
      const remaining=[...(await local(uid)).values()].filter(r=>r.pending).length;
      if (active()===uid) show(remaining?'Synchronisation à réessayer · '+remaining+' brouillon(s)':'Brouillons synchronisés');
    } catch {} finally {busy=false;if(retry){retry=false;setTimeout(sync,100)}}
  }

  function make(tag,text,parent) {
    const el=document.createElement(tag);
    el.textContent=text;
    if(tag==='button') el.type='button';
    parent.append(el);
    return el;
  }
  function show(message,warning=false) {
    if (!document.body || !owner) return;
    if(status?.classList.contains('warn') && message==='Brouillons · en attente') return;
    if(status && !status.isConnected) status=null;
    if (!status) {
      const host=document.querySelector('main') || document.body;
      status=make('button','',host);
      host.prepend(status);
      status.id='sbiDraftButton';
      status.className='sbi-draft-ui';
      status.onclick=()=>{sync();review()};
      status.title='Afficher les brouillons';
    }
    status.textContent=message;
    status.classList.toggle('warn',warning);
  }
  function targets() {
    const map=new Map();
    for(const el of document.querySelectorAll(controls)) {
      const f=keyOf(el);
      if(f) map.set(f.key,map.has(f.key)?null:el);
    }
    return map;
  }
  async function restore(row) {
    if(active()!==row.user_id || row.page!==page) return;
    const map=targets();
    const fields=row.fields.filter(f=>map.get(f.key));
    if (!fields.length) return alert('Ouvrez le formulaire correspondant puis réessayez.');
    if (!confirm('Restaurer '+fields.length+' champ(s) sur '+row.fields.length+' ? Vérifiez le dossier et les valeurs avant de valider. Les champs absents restent dans le brouillon.')) return;
    // Do not replace any edits until the prior values are recoverable.
    const before=fields.map(f=>snapshot(map.get(f.key)));
    const backup={user_id:row.user_id,page,draft_id:draftId(),revision:1,fields:before,
      edited_at:new Date().toISOString(),pending:true};
    try {await put(backup)}
    catch {
      try {localStorage.setItem(journalKey(backup),JSON.stringify(backup))}
      catch {return alert('Stockage insuffisant. Aucune saisie remplacée.')}
    }
    if(active()!==row.user_id || !dialog?.open || before.some(f=>JSON.stringify(f.value)!==JSON.stringify(value(map.get(f.key))))) return;
    setTimeout(sync,3500);
    restoring=true;
    let count=0;
    try {
      // Populate the equipment category before the dependent select lists.
      const priority=['equipment_type','capacity','engine','lifting_height','mast_type','stock','client','status_display'];
      const rank=f=>{const i=priority.indexOf(map.get(f.key).name);return i<0?100:i};
      for (const f of fields.sort((a,b)=>rank(a)-rank(b))) {
        const el=map.get(f.key);
        if (!el.isConnected || !keyOf(el)) continue;
        const v=f.value;
        if (el.tagName==='SELECT') {
          const wanted=Array.isArray(v)?v:[v];
          if (!wanted.every(x=>Array.from(el.options).some(o=>o.value===x))) continue;
          if (el.multiple) for(const opt of el.options) opt.selected=wanted.includes(opt.value);
          else el.value=v;
        } else if(el.isContentEditable) el.innerText=v;
        else if(typeof v==='boolean') el.checked=v;
        else el.value=v;
        if(el.form?.id==='chariotForm') {
          el.dispatchEvent(new Event('input',{bubbles:true}));
          el.dispatchEvent(new Event('change',{bubbles:true}));
        }
        if(JSON.stringify(value(el))===JSON.stringify(v)) count++;
      }
    } finally {restoring=false;working=null}
    dialog.close();
    alert(count+' champ(s) restauré(s) sur '+row.fields.length+'. Vérifiez puis enregistrez le formulaire. Le brouillon original est conservé.');
  }
  async function review() {
    const uid=active();
    if (!uid) return;
    dialog?.remove();
    const box=dialog=make('dialog','',document.body);
    box.className='sbi-draft-ui';
    make('button','Fermer',box).onclick=()=>box.close();
    make('h2','Mes brouillons',box);
    make('p','La synchronisation conserve les saisies sans valider les opérations. Les fichiers doivent être sélectionnés à nouveau.',box);
    const note=make('p','Lecture…',box);
    const archive=make('button','Afficher les archives',box);
    archive.style.float='none';
    let archived=false;
    archive.onclick=()=>{archived=!archived;archive.textContent=archived?'Voir les brouillons actifs':'Afficher les archives';paint()};
    const results=make('div','',box);
    box.showModal();
    const rows=await local(uid);
    function paint() {
      if(active()!==uid || box!==dialog || !box.open) return;
      results.replaceChildren();
      const list=[...rows.values()].filter(r=>(offline||r.page===page||path==='dashboard.html')&&!!r.archived_at===archived).sort((a,b)=>b.edited_at.localeCompare(a.edited_at));
      if(!list.length) make('p','Aucun brouillon pour cette page.',results);
      for (const r of list) {
        const entry=make('details','',results);
        make('summary',((offline||path==='dashboard.html')?r.page+' · ':'')+new Date(r.edited_at).toLocaleString('fr-FR')+(r.pending?' · En attente':' · Synchronisé'),entry);
        for(const f of r.fields) {
          const v=typeof f.value==='boolean'?(f.value?'Oui':'Non'):String(f.value);
          make('p',f.label+' — '+(v||'(vide)'),entry);
        }
        if(path==='dashboard.html'&&r.page!==page&&/^[a-z0-9-]+[.]html([?]|$)/.test(r.page)){
          make('button','Ouvrir la page',entry).onclick=()=>location.assign(r.page);
        }
        if (r.page===page) make('button','Restaurer ces champs',entry).onclick=()=>restore(r);
      }
    }
    paint();
    note.textContent='Copies locales · vérification du serveur…';
    try {
      const api=await client(uid);
      if (!api) throw Error();
      let query=api.from('sbi_form_drafts').select('*').eq('user_id',uid);
      if(path!=='dashboard.html')query=query.eq('page',page);
      const {data,error}=await query.order('edited_at',{ascending:false}).limit(50);
      if (error || active()!==uid) throw Error();
      for(const row of data) {
        if(!Array.isArray(row.fields)) continue;
        merge(rows,row);
        put({...row,pending:false}).catch(()=>{});
      }
      note.textContent='Copies locales et 50 dernières sessions synchronisées';
      if(!results.querySelector('details[open]')) paint();
    } catch {note.textContent='Serveur indisponible · copies locales uniquement'}
  }
  function start() {
    make('style',`
      #sbiDraftButton{display:block;grid-column:1/-1;justify-self:end;max-width:100%;width:auto;
        margin:4px 0 10px auto;background:#075e58;color:white;font:600 12px/1.3 Arial;
        border:1px solid #ffffff50;border-radius:18px;padding:8px 12px;cursor:pointer}
      #sbiDraftButton.warn{background:#a33016}
      dialog.sbi-draft-ui{width:min(92vw,510px);max-height:78vh;overflow:auto;border:1px solid var(--line,#ccd6df);
        background:var(--paper,#fff);color:var(--ink,#152938);border-radius:15px;padding:20px;overflow-wrap:anywhere}
      dialog.sbi-draft-ui::backdrop{background:#06182799}
      dialog.sbi-draft-ui>button{float:right}
      dialog.sbi-draft-ui button{background:#00756b;color:white;border:0;border-radius:8px;padding:10px}
      dialog.sbi-draft-ui p{white-space:pre-wrap;line-height:1.45;font-size:14px}
      dialog.sbi-draft-ui summary{cursor:pointer;padding:14px 0;font-weight:bold}
      dialog.sbi-draft-ui details{border-top:1px solid var(--line,#ccd6df)}
      @media print{.sbi-draft-ui{display:none!important}}`,document.head);
    if(active()) show('Brouillons');
    sync();
  }
  document.addEventListener('input',capture,true);
  document.addEventListener('change',capture,true);
  document.addEventListener('submit',e=>{if(scopeName===e.target.id){submitted=working;working=null}sync()},true);
  document.addEventListener('reset',()=>{working=null},true);
  window.addEventListener('beforeunload',e=>{
    if (status?.classList.contains('warn')) {e.preventDefault();e.returnValue=''}
  });
  window.addEventListener('online',sync);
  window.addEventListener('storage',()=>active());
  if(offline) setInterval(active,5000);
  window.addEventListener('pageshow',sync);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync()});
  setInterval(()=>{if(!document.hidden)sync()},45000);
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',start,{once:true});
  else start();
})();
