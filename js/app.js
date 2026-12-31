const SUPABASE_URL="https://hkakedonludcqjgjzkei.supabase.co";
const SUPABASE_PUBLISHABLE_KEY="sb_publishable_AQWeYHI3Xli_1iBKVr9EPg_8L8PR-Hc";
const SBI_AUTH_STORAGE_KEY='sbi-supabase-auth';
const SBI_REMEMBER_KEY='sbi-remember-login-v2';
// Only server fleet snapshots belong here. Offline edits and drafts keep their original keys.
let fleetDb, fleetMemory=new Map();
function fleetStore(key,value){
  if(!fleetDb)fleetDb=new Promise((resolve,reject)=>{
    const open=indexedDB.open('sbi-fleet-cache',1);
    open.onupgradeneeded=()=>open.result.createObjectStore('snapshots');
    open.onerror=()=>reject(open.error);open.onblocked=()=>reject(new Error('Cache indisponible'));
    open.onsuccess=()=>{const db=open.result;db.onversionchange=()=>{db.close();fleetDb=null};resolve(db)};
  });
  return fleetDb.then(db=>new Promise((resolve,reject)=>{
    const tx=db.transaction('snapshots',value===undefined?'readonly':'readwrite');
    const store=tx.objectStore('snapshots');
    const req=value===undefined?store.get(key):store.put(value,key);
    tx.oncomplete=()=>resolve(req.result);
    tx.onabort=()=>reject(tx.error);
  }));
}
async function migrateFleet(){
  for(const key of Object.keys(localStorage)){
    if(!/^sbi:fleet:[0-9a-f-]{36}$/i.test(key))continue;
    try{
      const raw=localStorage.getItem(key),snapshot=JSON.parse(raw);
      if(!Array.isArray(snapshot?.rows)||!Number.isFinite(snapshot.savedAt))continue;
      await fleetStore(key,raw);
      if(localStorage.getItem(key)===raw)localStorage.removeItem(key);
    }catch(_){} // A failed transaction must leave the source intact.
  }
}
const fleetMigration=migrateFleet().catch(()=>{});
function cacheFleet(){
  if(!currentUser?.id)return;
  const key='sbi:fleet:'+currentUser.id;
  const raw=JSON.stringify({savedAt:Date.now(),rows:CHARIOTS});
  fleetMemory.set(key,raw);
  fleetMigration.then(()=>fleetStore(key,raw)).catch(()=>{});
}
async function preloadFleet(id){
  const key='sbi:fleet:'+id;
  try{
    await fleetMigration;
    const raw=localStorage.getItem(key)||await fleetStore(key);
    if(raw&&!fleetMemory.has(key))fleetMemory.set(key,raw);
  }catch(_){}
}
function storageWait(job){
  return Promise.race([job,new Promise(resolve=>setTimeout(resolve,1200))]);
}
// A small preference marker selects the fallback only while localStorage is full.
// Never look up an old IndexedDB session after logout or a change of login mode.
function sbiUsesAuthDb(){
  try{return localStorage.getItem(SBI_REMEMBER_KEY)==='idb'}catch(_){return false}
}
function sbiInitialRememberPreference(){
  try{if(sessionStorage.getItem('sbi-auth-tab-only')==='1'&&sessionStorage.getItem(SBI_AUTH_STORAGE_KEY))return false}catch(_){}
  try{
    const saved=localStorage.getItem(SBI_REMEMBER_KEY);
    if(saved!==null)return saved==='true'||saved==='idb';
    localStorage.setItem(SBI_REMEMBER_KEY,'true');
  }catch(_){}
  return true;
}
let SBI_REMEMBER_LOGIN=sbiInitialRememberPreference();
let sbiAuthDbValue=null;
function sbiAuthDb(value){
  return new Promise((resolve,reject)=>{
    const open=indexedDB.open('sbi-auth',1);
    open.onupgradeneeded=()=>open.result.createObjectStore('session');
    open.onerror=()=>reject(open.error);
    open.onsuccess=()=>{
      const db=open.result;
      const tx=db.transaction('session',value===undefined?'readonly':'readwrite');
      const store=tx.objectStore('session');
      const request=value===undefined?store.get('active'):value===null?store.delete('active'):store.put(value,'active');
      tx.oncomplete=()=>resolve(request.result);
      tx.onabort=()=>reject(tx.error);
      db.close();
    };
  });
}
async function sbiForgetAuthDb(){
  sbiAuthDbValue=null;
  if(!sbiUsesAuthDb())return;
  localStorage.removeItem(SBI_REMEMBER_KEY);
  await sbiAuthDb(null).catch(()=>{});
}
// Drafts need synchronous access to the current owner. Supabase reads the
// committed record on each lookup, including after another tab rotates it.
const sbiAuthStorage={
  getItem(key){
    if(key===SBI_AUTH_STORAGE_KEY&&SBI_REMEMBER_LOGIN&&sbiUsesAuthDb())return sbiAuthDbValue;
    try{return (SBI_REMEMBER_LOGIN?localStorage:sessionStorage).getItem(key)}catch(_){return null}
  },
  async setItem(key,value){
    const preferred=SBI_REMEMBER_LOGIN?localStorage:sessionStorage;
    const alternate=SBI_REMEMBER_LOGIN?sessionStorage:localStorage;
    if(key===SBI_AUTH_STORAGE_KEY&&SBI_REMEMBER_LOGIN&&sbiUsesAuthDb()){
      await sbiAuthDb(value);
      sbiAuthDbValue=value;
      return;
    }
    try{preferred.setItem(key,value)}
    catch(error){
      if(!SBI_REMEMBER_LOGIN||key!==SBI_AUTH_STORAGE_KEY||error.name!=='QuotaExceededError')throw error;
      await storageWait(fleetMigration);
      try{preferred.setItem(key,value)}
      catch(retry){
        if(retry.name!=='QuotaExceededError')throw retry;
        try{
          await sbiAuthDb(value);
          localStorage.removeItem(key);
          localStorage.setItem(SBI_REMEMBER_KEY,'idb');
          sbiAuthDbValue=value;
        }catch(_){
          await sbiAuthDb(null).catch(()=>{});
          sessionStorage.setItem('sbi-auth-tab-only','1');
          sessionStorage.setItem(key,value);
          SBI_REMEMBER_LOGIN=false;
          localStorage.removeItem(key);
          alert('Stockage indisponible. Votre session prendra fin à la fermeture de SBI.');
          return;
        }
      }
    }
    try{alternate.removeItem(key)}catch(_){}
  },
  async removeItem(key){
    try{localStorage.removeItem(key)}catch(_){}
    try{sessionStorage.removeItem(key)}catch(_){}
    if(key===SBI_AUTH_STORAGE_KEY)await sbiForgetAuthDb();
  }
};
async function sbiReadAuthItem(key){
  if(key===SBI_AUTH_STORAGE_KEY&&SBI_REMEMBER_LOGIN&&sbiUsesAuthDb()){
    sbiAuthDbValue=await sbiAuthDb()||null;
  }
  return sbiAuthStorage.getItem(key);
}
if(!window.supabase?.createClient){
  const loginMessage=document.getElementById('msg');
  if(loginMessage)loginMessage.textContent='Le service de connexion ne s’est pas chargé. Actualisez la page. Si le problème persiste, vérifiez le réseau ou le bloqueur de scripts.';
  throw new Error('SBI startup: Supabase JavaScript library unavailable');
}
// Recover a server-rejected JWT once, including when the device clock is behind.
let sbiRenewal=null;
async function sbiSessionFetch(input,init){
  const url=new URL(input.url||input,location.href);
  if(url.origin!==new URL(SUPABASE_URL).origin||!url.pathname.startsWith('/rest/v1/'))return fetch(input,init);
  const request=new Request(input,init);
  const auth=request.headers.get('authorization');
  if(!auth||auth==='Bearer '+SUPABASE_PUBLISHABLE_KEY)return fetch(request);
  let owner;
  try{
    const saved=JSON.parse(sbiAuthStorage.getItem(SBI_AUTH_STORAGE_KEY));
    if('Bearer '+saved?.access_token===auth)owner=saved.user?.id;
  }catch(_){}
  const response=await fetch(request.clone());
  if(response.status!==401)return response;
  const expired=async res=>res.status===401&&/JWT expired|token has expired/i.test(await res.clone().text());
  if(!await expired(response))return response;
  try{
    if(!sbiRenewal){
      sbiRenewal=(async()=>{
        const existing=(await supabaseClient.auth.getSession()).data?.session;
        if(!existing)return null;
        if('Bearer '+existing.access_token!==auth)return owner&&existing.user?.id===owner?existing:null;
        const {data,error}=await supabaseClient.auth.refreshSession();
        if(error)throw error;
        return data.session;
      })().finally(()=>{sbiRenewal=null});
    }
    const renewed=await sbiRenewal;
    if(renewed&&owner&&renewed.user?.id===owner&&'Bearer '+renewed.access_token!==auth){
      request.headers.set('authorization','Bearer '+renewed.access_token);
      const result=await fetch(request);
      if(!await expired(result))return result;
    }
  }catch(error){
    if(!error?.status||error.status>=500||error.status===429)return response;
  }
  if(!location.pathname.endsWith('/index.html')&&!location.pathname.endsWith('/'))location.replace('index.html?expired=1');
  return response;
}
const supabaseClient=window.supabase.createClient(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY,{
  global:{fetch:sbiSessionFetch},
  auth:{
    persistSession:true,
    autoRefreshToken:true,
    detectSessionInUrl:true,
    storageKey:SBI_AUTH_STORAGE_KEY,
    storage:{...sbiAuthStorage,getItem:sbiReadAuthItem}
  }
});
const ADMIN_EMAIL="HICHEMDOOOR@GMAIL.COM",LICENSE_COMPANY="SBI";
// MAINTENANCE_FRESH_CHECK_V8
let maintenanceConfigSynced=false;
async function syncMaintenanceConfig(){
  if(maintenanceConfigSynced)return;
  maintenanceConfigSynced=true;
  try{
    const u=new URL('maintenance-config.js',location.href);
    u.searchParams.set('cb',String(Date.now()));
    const r=await fetch(u.toString(),{cache:'no-store',credentials:'same-origin'});
    if(!r.ok)throw new Error('HTTP '+r.status);
    const text=await r.text();
    const enabledMatch=text.match(/\benabled\s*:\s*(true|false)\b/);
    const titleMatch=text.match(/\btitle\s*:\s*([\"'])(.*?)\1/);
    const messageMatch=text.match(/\bmessage\s*:\s*([\"'])(.*?)\1/);
    const returnMatch=text.match(/\bexpectedReturn\s*:\s*([\"'])(.*?)\1/);
    if(!window.SBI_MAINTENANCE)window.SBI_MAINTENANCE={};
    if(enabledMatch)window.SBI_MAINTENANCE.enabled=enabledMatch[1]==='true';
    if(titleMatch)window.SBI_MAINTENANCE.title=titleMatch[2];
    if(messageMatch)window.SBI_MAINTENANCE.message=messageMatch[2];
    if(returnMatch)window.SBI_MAINTENANCE.expectedReturn=returnMatch[2];
  }catch(e){
    console.warn('Lecture fraiche du mode maintenance impossible, utilisation de la configuration deja chargee.',e);
  }
}
function maintenanceEnabled(){
  return !!(window.SBI_MAINTENANCE&&window.SBI_MAINTENANCE.enabled);
}
function isMaintenancePage(){
  const p=location.pathname.split('/').pop()||'index.html';
  return p==='maintenance.html';
}
async function enforceMaintenance(){
  await syncMaintenanceConfig();
  if(!maintenanceEnabled()||isMaintenancePage())return true;
  try{
    const sessionPromise=supabaseClient.auth.getSession();
    const timeout=new Promise((_,reject)=>setTimeout(()=>reject(new Error('TIMEOUT')),3500));
    const {data}=await Promise.race([sessionPromise,timeout]);
    const u=data?.session?.user||null;
    if(u){
      const email=String(u.email||'').toLowerCase();
      let role=String(u.user_metadata?.sbi_role||u.app_metadata?.sbi_role||'').toLowerCase();
      try{
        const r=await supabaseClient.rpc('get_my_sbi_status');
        if(!r.error&&r.data)role=String(r.data.role||role||'').toLowerCase();
      }catch(_){}
      if(email===ADMIN_EMAIL.toLowerCase()||role==='admin')return true;
    }
  }catch(_){}
  location.replace('maintenance.html');
  return false;
}

let CHARIOTS=[],currentUser=null,current=null,editingQrId=null,licenseValid=false,DELIVERY_PLANS=[];
const DELIVERY_PLAN_KEY='sbi_delivery_plans_v1',DELIVERY_PLAN_TYPES=['Planification livraison','Annulation planification livraison'];

// Shared live synchronization. Realtime handles immediate changes; a small
// snapshot poll is the fallback when the Supabase publication is not configured.
let SBI_REALTIME_CHANNELS=[];
let SBI_GLOBAL_REALTIME_STARTED=false;
let SBI_GLOBAL_POLL_TIMER=null;
let SBI_GLOBAL_POLL_BUSY=false;
let SBI_GLOBAL_FINGERPRINT=null;
let SBI_GLOBAL_RELOAD_TIMER=null;
let SBI_GLOBAL_REALTIME_CHECK_TIMER=null;
let SBI_GLOBAL_REALTIME_EVENT_AT=0;
let SBI_GLOBAL_FINGERPRINT_SYNC_TIMER=null;
let SBI_GLOBAL_FINGERPRINT_SYNC_BUSY=false;
let SBI_GLOBAL_RELOAD_PENDING=false;
let SBI_GLOBAL_FORM_SUBMIT_UNTIL=0;
let SBI_GLOBAL_LAST_REFRESH_REQUEST=0;
let SBI_GLOBAL_POLL_WARNING_SHOWN=false;

function sbiHasActiveInventory(){const panel=document.getElementById('activeInventory');return !!panel&&!panel.hidden}
let SBI_ACTIVE_INVENTORY_NOTICE_SHOWN=false;
function sbiHasFocusedEditor(){
  const active=document.activeElement;
  if(active&&(['INPUT','TEXTAREA','SELECT'].includes(active.tagName)||active.isContentEditable))return true;
  return !!document.querySelector('form:focus-within input,form:focus-within textarea,form:focus-within select,form:focus-within [contenteditable="true"]');
}
function sbiRealtimeNotice(message){
  let box=document.getElementById('sbiRealtimeToast');
  if(!box){box=document.createElement('div');box.id='sbiRealtimeToast';box.className='card-action-toast';box.setAttribute('role','status');document.body.appendChild(box)}
  box.textContent=message;box.classList.add('show');
  clearTimeout(window.__sbiRealtimeToastTimer);
  window.__sbiRealtimeToastTimer=setTimeout(()=>box.classList.remove('show'),6000);
}
let SBI_DEFERRED_REALTIME_EVENTS=[];
function sbiRunPendingRefresh(){
  if(!SBI_GLOBAL_RELOAD_PENDING||document.visibilityState==='hidden'||sbiHasFocusedEditor()||sbiHasActiveInventory())return;
  SBI_GLOBAL_RELOAD_PENDING=false;
  const pending=SBI_DEFERRED_REALTIME_EVENTS.splice(0);
  pending.forEach(({callback,event})=>{try{Promise.resolve(callback(event)).catch(e=>console.warn('SBI actualisation différée',e))}catch(e){console.warn('SBI actualisation différée',e)}});
}
function sbiRequestAutoRefresh(source='realtime',detail={}){
  if(document.visibilityState==='hidden'){SBI_GLOBAL_RELOAD_PENDING=true;return;}
  if(sbiHasFocusedEditor()||sbiHasActiveInventory()){
    SBI_GLOBAL_RELOAD_PENDING=true;
    sbiRealtimeNotice('Des données SBI ont changé. Votre saisie est protégée ; synchronisation après votre modification.');
    return;
  }
  window.dispatchEvent(new CustomEvent('sbi:database-change',{detail:{source,...detail}}));
  sbiRealtimeNotice('Synchronisation SBI effectuée.');
}
document.addEventListener('focusout',()=>setTimeout(sbiRunPendingRefresh,350),true);
document.addEventListener('submit',()=>{SBI_GLOBAL_FORM_SUBMIT_UNTIL=Date.now()+6000},true);
document.addEventListener('visibilitychange',()=>{
  if(document.visibilityState==='visible'){
    sbiRunPendingRefresh();
    // The full-table fingerprint is only needed when Realtime fallback polling is active.
    if(SBI_GLOBAL_POLL_TIMER)pollSbiGlobalSnapshot();
  }
});

function startSbiRealtime(onChange, tables=['chariots','maintenance']){
  if(!supabaseClient?.channel||typeof onChange!=='function')return null;
  const channelName='sbi-live-'+Date.now()+'-'+Math.random().toString(36).slice(2,7);
  let channel=supabaseClient.channel(channelName);
  tables.forEach(table=>{
    channel=channel.on('postgres_changes',{event:'*',schema:'public',table},payload=>{
      const event={table,event:payload?.eventType||'*',payload};
      if(sbiHasFocusedEditor()||sbiHasActiveInventory()){
        SBI_DEFERRED_REALTIME_EVENTS.push({callback:onChange,event});
        if(SBI_DEFERRED_REALTIME_EVENTS.length>100)SBI_DEFERRED_REALTIME_EVENTS.shift();
        SBI_GLOBAL_RELOAD_PENDING=true;
        sbiRealtimeNotice('Modification en cours : synchronisation mise en attente pour protéger votre saisie.');
        return;
      }
      try{
        const result=onChange(event);
        Promise.resolve(result).then(()=>{
          window.__SBI_LAST_REALTIME_HANDLED_AT=Date.now();
          window.__SBI_LAST_REALTIME_EVENT={table,event:event.event};
          // Keep the polling fallback baseline aligned after a page-specific
          // refresh, so it does not cause a second, unnecessary page reload.
          if(SBI_GLOBAL_POLL_TIMER)scheduleSbiGlobalFingerprintSync();
        }).catch(e=>console.warn('SBI realtime callback',e));
      }catch(e){console.warn('SBI realtime callback',e)}
    });
  });
  channel.subscribe(status=>{
    if(status==='SUBSCRIBED')console.info('SBI Realtime connecté');
    if(status==='CHANNEL_ERROR'||status==='TIMED_OUT')console.warn('SBI Realtime indisponible; actualisation périodique de secours active. Vérifiez la publication supabase_realtime et les droits SELECT/RLS.');
  });
  SBI_REALTIME_CHANNELS.push(channel);
  return channel;
}

async function readSbiGlobalFingerprint(){
  const [fleetResult,historyResult]=await Promise.all([
    supabaseClient.from('chariots').select('*').order('id',{ascending:false}),
    supabaseClient.from('maintenance').select('id,qr_id,date,technicien,type,travaux,created_at,created_by').order('created_at',{ascending:false}).limit(1000)
  ]);
  if(fleetResult?.error)throw fleetResult.error;
  if(historyResult?.error)throw historyResult.error;
  const stableRows=rows=>(Array.isArray(rows)?rows:[]).map(row=>JSON.stringify(row)).sort();
  return JSON.stringify({chariots:stableRows(fleetResult?.data),maintenance:stableRows(historyResult?.data)});
}
function scheduleSbiGlobalFingerprintSync(){
  if(!SBI_GLOBAL_POLL_TIMER)return;
  clearTimeout(SBI_GLOBAL_FINGERPRINT_SYNC_TIMER);
  SBI_GLOBAL_FINGERPRINT_SYNC_TIMER=setTimeout(async()=>{
    SBI_GLOBAL_FINGERPRINT_SYNC_TIMER=null;
    if(!SBI_GLOBAL_POLL_TIMER)return;
    if(SBI_GLOBAL_POLL_BUSY||SBI_GLOBAL_FINGERPRINT_SYNC_BUSY){
      SBI_GLOBAL_FINGERPRINT_SYNC_TIMER=setTimeout(scheduleSbiGlobalFingerprintSync,500);
      return;
    }
    SBI_GLOBAL_FINGERPRINT_SYNC_BUSY=true;
    try{SBI_GLOBAL_FINGERPRINT=await readSbiGlobalFingerprint()}catch(_){}
    finally{SBI_GLOBAL_FINGERPRINT_SYNC_BUSY=false;}
  },500);
}
async function pollSbiGlobalSnapshot(){
  if(SBI_GLOBAL_POLL_BUSY||SBI_GLOBAL_FINGERPRINT_SYNC_BUSY||SBI_GLOBAL_FINGERPRINT_SYNC_TIMER||document.visibilityState==='hidden'||!currentUser)return;
  SBI_GLOBAL_POLL_BUSY=true;
  try{
    const fingerprint=await readSbiGlobalFingerprint();
    if(SBI_GLOBAL_FINGERPRINT===null){SBI_GLOBAL_FINGERPRINT=fingerprint;}
    else if(fingerprint!==SBI_GLOBAL_FINGERPRINT){
      SBI_GLOBAL_FINGERPRINT=fingerprint;
      sbiRequestAutoRefresh('poll',{table:'snapshot'});
    }
    SBI_GLOBAL_POLL_WARNING_SHOWN=false;
  }catch(e){
    if(!SBI_GLOBAL_POLL_WARNING_SHOWN){console.warn('SBI actualisation de secours indisponible. Vérifiez les droits de lecture Supabase.',e);SBI_GLOBAL_POLL_WARNING_SHOWN=true;}
  }finally{SBI_GLOBAL_POLL_BUSY=false;}
}
function startSbiGlobalRealtime(){
  if(SBI_GLOBAL_REALTIME_STARTED||!supabaseClient?.channel)return;
  SBI_GLOBAL_REALTIME_STARTED=true;
  let channel=supabaseClient.channel('sbi-global-live-'+Math.random().toString(36).slice(2,10));
  ['chariots','maintenance'].forEach(table=>{
    channel=channel.on('postgres_changes',{event:'*',schema:'public',table},payload=>{
      if(document.visibilityState==='hidden'){SBI_GLOBAL_RELOAD_PENDING=true;return;}
      SBI_GLOBAL_REALTIME_EVENT_AT=Date.now();
      clearTimeout(SBI_GLOBAL_REALTIME_CHECK_TIMER);
      SBI_GLOBAL_REALTIME_CHECK_TIMER=setTimeout(()=>{
        SBI_GLOBAL_REALTIME_CHECK_TIMER=null;
        if(document.visibilityState==='hidden'){SBI_GLOBAL_RELOAD_PENDING=true;return;}
        // Give asynchronous page-local listeners time to finish before deciding a reload is needed.
        if(Number(window.__SBI_LAST_REALTIME_HANDLED_AT||0)>=SBI_GLOBAL_REALTIME_EVENT_AT-100)return;
        sbiRequestAutoRefresh('realtime',{table:payload?.table||'',event:payload?.eventType||'*'});
      },2600);
    });
  });
  channel.subscribe(status=>{
    if(status==='SUBSCRIBED'){
      console.info('SBI Realtime global connecté');
      // Realtime already delivers changes, so avoid duplicate full-table reads.
      if(SBI_GLOBAL_POLL_TIMER){clearInterval(SBI_GLOBAL_POLL_TIMER);SBI_GLOBAL_POLL_TIMER=null;}
      clearTimeout(SBI_GLOBAL_FINGERPRINT_SYNC_TIMER);SBI_GLOBAL_FINGERPRINT_SYNC_TIMER=null;
      SBI_GLOBAL_FINGERPRINT_SYNC_BUSY=false;
      SBI_GLOBAL_POLL_BUSY=false;
      SBI_GLOBAL_FINGERPRINT=null;
    }
    if(status==='CHANNEL_ERROR'||status==='TIMED_OUT'){
      console.warn('SBI Realtime global indisponible; contrôle périodique de secours actif.');
      // Use the expensive fingerprint query only when the live channel is unavailable.
      if(!SBI_GLOBAL_POLL_TIMER){
        SBI_GLOBAL_FINGERPRINT=null;
        pollSbiGlobalSnapshot();
        SBI_GLOBAL_POLL_TIMER=setInterval(pollSbiGlobalSnapshot,20000);
      }
    }
  });
  window.__SBI_GLOBAL_REALTIME_CHANNEL=channel;
}
function startSbiGlobalSync(){startSbiGlobalRealtime();}

function stopSbiRealtime(channel){
  if(!channel||!supabaseClient?.removeChannel)return;
  try{supabaseClient.removeChannel(channel)}catch(e){}
  SBI_REALTIME_CHANNELS=SBI_REALTIME_CHANNELS.filter(c=>c!==channel);
}
window.addEventListener('beforeunload',()=>{
  SBI_REALTIME_CHANNELS.forEach(channel=>{try{supabaseClient.removeChannel(channel)}catch(e){}});
  SBI_REALTIME_CHANNELS=[];
});
const $=s=>document.querySelector(s); const esc=s=>String(s??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const withTimeout=(promise,ms)=>Promise.race([promise,new Promise((_,reject)=>setTimeout(()=>reject(new Error('TIMEOUT')),ms))]);
const norm=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toUpperCase().replace(/\s+/g,' ');
function fmtCapacity(v){let x=String(v??'').trim();if(!x)return'—';x=x.replace(/\s*T\s*T?\s*$/i,'').trim();return x+' T'}
function normalizeStatus(v){return String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase()}
function isAdmin(){return !!currentUser&&(String(currentUser.email||'').toLowerCase()===ADMIN_EMAIL.toLowerCase()||String(currentUser.user_metadata?.sbi_role||currentUser.app_metadata?.sbi_role||'').toLowerCase()==='admin')}
function requireAdmin(){if(!currentUser){alert('Connexion administrateur requise.');return false}if(!isAdmin()){alert('Accès administrateur requis.');return false}return true}
function requireAdminForDelivery(){if(!currentUser){alert('Connexion requise pour gérer les chariots.');return false}if(!isAdmin()){alert('Seul un Admin peut mettre un chariot en statut « Livré ».');return false}return true}
function requireValidLicense(){if(licenseValid)return true;alert('Licence SBI invalide ou expirée.');return false}
function friendlySupabaseError(e){const m=String(e?.message||e||'');if(/failed to fetch|networkerror|load failed|network request failed/i.test(m))return'Impossible de joindre Supabase. Vérifiez la connexion Internet.';if(/invalid login credentials/i.test(m))return'Email ou mot de passe incorrect.';return m||'Erreur inconnue.'}
function getCachedLicense(){
  const cacheKey='sbi-license-check-v1';
  try{
    const c=JSON.parse(localStorage.getItem(cacheKey)||'null');
    if(!c?.checkedAt||!c?.license)return null;
    const age=Date.now()-Number(c.checkedAt);
    if(age<0 || age>60*60*1000)return null;
    return c.license;
  }catch(_){return null}
}
function cacheLicense(l){try{localStorage.setItem('sbi-license-check-v1',JSON.stringify({checkedAt:Date.now(),license:l}))}catch(_){} }
function validateLicenseData(l){
  if(!l)throw new Error('Licence introuvable.');
  const now=new Date();
  const start=l.start_date?new Date(l.start_date+'T00:00:00'):null;
  const end=l.expiration_date?new Date(l.expiration_date+'T23:59:59'):null;
  if(String(l.status||'').toLowerCase()!=='active')throw new Error('La licence est désactivée.');
  if(start&&now<start)throw new Error("La licence n'est pas encore active.");
  if(end&&now>end)throw new Error('La licence a expiré le '+l.expiration_date+'.');
  return l;
}
function applyLicenseCache(){
  const cached=getCachedLicense();
  if(!cached)return false;
  try{
    validateLicenseData(cached);
    licenseValid=true;
    return true;
  }catch(_){return false}
}
// Mounted only after the shared session and licence checks.
function syncChariotShortcut(){
  if(document.readyState==='loading'){
    document.addEventListener('DOMContentLoaded',syncChariotShortcut,{once:true});
    return;
  }
  const page=location.pathname.split('/').pop();
  const existing=document.getElementById('sbiQuickAdd');
  if(!page || /^(index|login|maintenance|nouveau-chariot|print|impression)(\.html|$)/i.test(page) ||
     window.top!==window || maintenanceEnabled() || !licenseValid || !isAdmin()){
    existing?.remove();
    return;
  }
  if(existing)return;
  const link=document.createElement('a');
  link.id='sbiQuickAdd';
  link.href='nouveau-chariot.html';
  link.setAttribute('aria-label','Ajouter un nouveau chariot');
  link.innerHTML='<svg width="23" height="23" aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M5 12h14M12 5v14"/></svg><span class="quick-add-short">Ajouter</span><span class="quick-add-full">Nouveau chariot</span>';
  const style=document.createElement('style');
  style.textContent=`
    #sbiQuickAdd{
      position:fixed;z-index:950;right:calc(22px + env(safe-area-inset-right));
      bottom:calc(20px + env(safe-area-inset-bottom) + var(--lift,0px));
      display:inline-flex;align-items:center;justify-content:center;gap:8px;
      height:50px;padding:0 18px;box-sizing:border-box;border-radius:26px;
      color:white!important;background:#006d63!important;border:1px solid #ffffff50;
      font:700 15px/1 Inter,Arial,sans-serif;text-decoration:none;box-shadow:0 5px 18px #001c3240;
    }
    #sbiQuickAdd .quick-add-short{display:none}
    #sbiQuickAdd:hover{background:#00554e!important}
    #sbiQuickAdd:focus-visible{outline:3px solid #ed862f;outline-offset:3px}
    .ip-dark #sbiQuickAdd{color:#042824!important;background:#60e1ce!important}
    body:has(#sbiQuickAdd)::after{content:"";display:block;height:76px}
    body.menu-open #sbiQuickAdd,
    body:has(dialog[open],.overlay.open,.card-action-toast.show,.sbi-popup-open,[aria-modal=true]:not([hidden],.hidden,[aria-hidden=true],[hidden] *,.hidden *,[aria-hidden=true] *),
      .sbi-chariot-edit-frame,.modal.show,.modal.open) #sbiQuickAdd{display:none!important}
    @media(max-width:1000px){
      #sbiQuickAdd{height:50px;padding:0 15px 0 12px;gap:5px;right:calc(14px + env(safe-area-inset-right));
        bottom:calc(12px + max(env(safe-area-inset-bottom),var(--nav,0px)) + var(--lift,0px))}
      #sbiQuickAdd .quick-add-short{display:inline}
      #sbiQuickAdd .quick-add-full,body:has(input:focus,textarea:focus,[contenteditable=true]:focus) #sbiQuickAdd{display:none!important}
    }
    @media print{#sbiQuickAdd,body:has(#sbiQuickAdd)::after{display:none!important}}
  `;
  document.head.append(style);
  document.body.append(link);
  let pending=false, lift=0;
  function place(){
    pending=false;
    if(!link.isConnected)return;
    const rect=link.getBoundingClientRect();
    if(!rect.width)return;
    const base=rect.bottom+lift;
    let bottom=base;
    // Test the original footprint, including controls under the floating link.
    for(let pass=0;pass<3;pass++){
      let next=bottom;
      for(let x=rect.right-12;x>rect.left;x-=30){
        for(const y of [bottom-10,bottom-rect.height+10]){
          for(const el of document.elementsFromPoint(x,y)){
            if(link.contains(el)||!el.matches('button,a,input,textarea,select,[role=button],.form-actions'))continue;
            const box=el.getBoundingClientRect();
            if(box.height<150)next=Math.min(next,box.top-10);
          }
        }
      }
      if(next===bottom||next<100)break;
      bottom=next;
    }
    if(lift!==base-bottom){
      lift=base-bottom;
      link.style.setProperty('--lift',lift+'px');
    }
  }
  function queue(){
    if(!pending){pending=true;requestAnimationFrame(place)}
  }
  const nav=document.querySelector('.ip-mobile');
  const resize=new ResizeObserver(()=>{
    link.style.setProperty('--nav',(nav?.offsetHeight||0)+'px');
    queue();
  });
  if(nav)resize.observe(nav);
  resize.observe(document.body);
  resize.observe(link);
  document.addEventListener('scroll',queue,{passive:true,capture:true});
  window.addEventListener('resize',queue);
  link.addEventListener('click',event=>{
    if(!isAdmin()||!licenseValid||maintenanceEnabled()){event.preventDefault();link.remove()}
  });
}

async function verifyLicense(options={}){
  const gate=$('#licenseGate');
  if(!gate){
    licenseValid=licenseValid||applyLicenseCache();
  }
  const info=$('#licenseInfo');
  const showGate=options.showGate===true;
  const hideGate=()=>{if(gate){gate.classList.remove('loading-visible');gate.classList.add('hidden')}};
  const showFailure=options.showFailure===true;
  hideGate();

  // Never block the application on the licence check. A previously verified
  // licence is accepted immediately while Supabase is checked in background.
  const cachedOk=applyLicenseCache();
  syncChariotShortcut();
  if(cachedOk && !showFailure){
    licenseValid=true;
    if(info)info.innerHTML='<div>Licence SBI valide. Vérification en arrière-plan...</div>';
  }

  const withTimeout=(promise,ms)=>Promise.race([promise,new Promise((_,reject)=>setTimeout(()=>reject(new Error('TIMEOUT')),ms))]);
  const runCheck=async()=>{
    try{
      let l=null;
      try{
        const result=await withTimeout(supabaseClient.rpc('check_sbi_license'),8000);
        const {data,error}=result||{};
        if(error)throw error;
        l=Array.isArray(data)?data[0]:data;
      }catch(rpcErr){
        const result=await withTimeout(supabaseClient.from('licenses').select('company_name,status,start_date,expiration_date').eq('company_name',LICENSE_COMPANY).maybeSingle(),5000);
        if(result?.error)throw result.error;
        l=result?.data||null;
      }
      l=validateLicenseData(l);
      licenseValid=true;
      cacheLicense(l);sbiSnapshot();
      syncChariotShortcut();
      if(info)info.innerHTML=`<div><b>Entreprise :</b> ${esc(l.company_name||'—')}</div><div><b>Statut :</b> <span style="color:#16803e;font-weight:800">Active</span></div><div><b>Expiration :</b> ${esc(l.expiration_date||'Sans expiration')}</div>`;
      hideGate();
      return true;
    }catch(e){
      // If we already have a valid cached licence, keep the site usable when
      // Supabase is temporarily unreachable. Otherwise keep the gate hidden so
      // a network problem cannot freeze the whole website at startup.
      if(licenseValid) return true;
      licenseValid=false;
      if(info)info.innerHTML=`<div style="color:#9a6700"><b>Vérification différée :</b> ${esc(friendlySupabaseError(e))}</div>`;
      if(showGate&&showFailure){
        gate?.classList.remove('hidden');
        gate?.classList.add('loading-visible');
      }else{
        hideGate();
      }
      return false;
    }
  };

  // Background verification: callers can await it explicitly, but normal page
  // initialization does not need to wait.
  if(options.wait===true)return await runCheck();
  runCheck();
  return licenseValid;
}

async function getSession(){
  try{
    // On cold starts the SDK may still be renewing the access token.
    // Let it finish instead of treating a slow refresh as a signed-out user.
    const request=supabaseClient.auth.getSession();
    const {data,error}=await ($('#loginPanel')?request:withTimeout(request,20000));
    if(error)throw error;
    currentUser=data.session?.user||null;
    if(!currentUser)return false;
    await storageWait(preloadFleet(currentUser.id));
    currentUser.user_metadata=currentUser.user_metadata||{};
    try{
      const rolePromise=supabaseClient.rpc('get_my_sbi_status');
      const roleTimeout=new Promise((_,reject)=>setTimeout(()=>reject(new Error('ROLE_TIMEOUT')),3500));
      const {data:s,error:roleError}=await Promise.race([rolePromise,roleTimeout]);
      if(!roleError&&s){
        if(s.disabled){currentUser=null;await sbiEndSession();return false}
        currentUser.user_metadata.sbi_role=s.role||currentUser.user_metadata.sbi_role||'user';
      }
    }catch(roleErr){
      console.warn('Lecture du rôle utilisateur impossible, session conservée.',roleErr);
    }
    // Keep the shared navigation in sync even when a page-specific initializer
    // exits early or encounters an unrelated rendering error.
    try{
      document.querySelectorAll('.admin-only-nav').forEach(el=>el.classList.toggle('hidden',!isAdmin()));
    }catch(_){ }
    return !!currentUser;
  }catch(e){
    console.warn('Restauration de session impossible.',e);
    currentUser=null;
    return false;
  }
}
async function session(){if(!(await enforceMaintenance()))return false;if(!(await getSession())){location.href='index.html';return false}verifyLicense();startSbiGlobalSync();return true}
document.addEventListener('keydown',e=>{if(e.key==='Enter'&&$('#email')&&$('#password')&&document.activeElement!==document.body){e.preventDefault();login()}});
async function logUserConnection(action){
  try{
    if(!currentUser)return;
    const normalizedAction=action==='Déconnexion'?'Déconnexion':'Connexion';
    const payload={
      user_id:currentUser.id,
      user_email:currentUser.email||getUserDisplayName(),
      action:normalizedAction,
      user_agent:navigator.userAgent,
      created_at:new Date().toISOString()
    };
    const {error}=await supabaseClient.from('sbi_user_connection_logs').insert(payload);
    if(error)console.warn('Journal connexion non enregistré',error);
  }catch(e){console.warn('Journal connexion non enregistré',e)}
}

async function setSbiRememberMode(remember){
  if(!remember)await sbiForgetAuthDb();
  try{
    if(remember)sessionStorage.removeItem('sbi-auth-tab-only');
    else sessionStorage.setItem('sbi-auth-tab-only','1');
  }catch(_){}
  SBI_REMEMBER_LOGIN=!!remember;
  if(!SBI_REMEMBER_LOGIN||!sbiUsesAuthDb()){
    try{localStorage.setItem(SBI_REMEMBER_KEY,SBI_REMEMBER_LOGIN?'true':'false')}catch(_){}
  }
  // Avoid silently reusing a token from the other storage mode.
  try{(SBI_REMEMBER_LOGIN?sessionStorage:localStorage).removeItem(SBI_AUTH_STORAGE_KEY)}catch(_){ }
}



function initLoginControls(){const remember=$('#rememberMe');if(remember)remember.checked=SBI_REMEMBER_LOGIN;}
let sbiLoginAttempt=0;
async function login(){
  const email=$('#email')?.value.trim(),password=$('#password')?.value,msg=$('#msg');
  const btn=document.querySelector('#loginPanel .login-submit-modern');
  if(!email||!password){if(msg)msg.textContent='Email et mot de passe requis.';return}
  if(!window.supabase?.createClient||!supabaseClient?.auth){
    if(msg)msg.textContent='Le service de connexion ne s’est pas chargé. Actualisez la page.';
    return;
  }
  if(btn?.disabled||$('#loginPanel')?.hasAttribute('aria-busy'))return;
  sbiLoginAttempt++;
  const remember=!!$('#rememberMe')?.checked;
  if(msg){msg.className='error';msg.textContent='Connexion à Supabase...'}
  if(btn){btn.disabled=true;btn.setAttribute('aria-busy','true')}
  let stage='auth';
  try{
    await setSbiRememberMode(remember);
    const authResult=await withTimeout(
      supabaseClient.auth.signInWithPassword({email,password}),12000
    );
    const {data,error}=authResult||{};
    if(error)throw error;
    if(!data?.user)throw new Error('Authentification réussie mais aucun compte utilisateur n’a été retourné.');
    stage='account-status';
    if(msg)msg.textContent='Identifiants acceptés. Vérification des autorisations...';
    const statusResult=await withTimeout(supabaseClient.rpc('get_my_sbi_status'),8000);
    const {data:s,error:se}=statusResult||{};
    if(se)throw new Error('Connexion établie, mais vérification du statut du compte impossible : '+(se.message||'erreur Supabase'));
    if(!s)throw new Error('Connexion établie, mais le statut du compte est absent. Contactez l’administrateur.');
    if(s.disabled){
      currentUser=null;
      await sbiEndSession();
      throw new Error('Accès bloqué : votre compte est désactivé.');
    }
    currentUser=data.user;
    currentUser.user_metadata=currentUser.user_metadata||{};
    currentUser.user_metadata.sbi_role=s.role||'user';
    stage='connection-log';
    if(msg)msg.textContent='Connexion validée. Ouverture du tableau de bord...';
    try{
      await withTimeout(logUserConnection('Connexion'),5000);
    }catch(logError){
      console.warn('SBI: journalisation de connexion indisponible; accès autorisé.',logError);
    }
    location.href='dashboard.html';
  }catch(e){
    console.error('SBI login failure at stage: '+stage,e);
    if(msg){
      msg.className='error';
      const raw=String(e?.message||e||'');
      if(/TIMEOUT/i.test(raw)){
        msg.textContent=stage==='auth'
          ? 'La connexion prend trop de temps. Vérifiez Internet puis réessayez.'
          : 'La vérification du compte prend trop de temps. Votre session peut être ouverte ; actualisez la page ou contactez l’administrateur.';
      }else if(stage==='account-status'&&!/Accès bloqué/.test(raw)){
        msg.textContent=raw;
      }else{
        msg.textContent=friendlySupabaseError(e);
      }
    }
  }finally{
    if(btn){btn.disabled=false;btn.removeAttribute('aria-busy')}
  }
}
async function forgotPassword(){
  const email=$('#email')?.value.trim(),msg=$('#msg'),btn=$('#forgotPasswordBtn');
  if(!email){if(msg)msg.textContent='Saisissez votre adresse email pour envoyer une demande à l’administrateur.';$('#email')?.focus();return}
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){if(msg)msg.textContent='Veuillez saisir une adresse email valide.';$('#email')?.focus();return}
  if(btn)btn.disabled=true;
  if(msg){msg.className='error';msg.textContent='Envoi de la demande à l’administrateur...'}
  try{
    // Password changes are handled by the administrator. Use a dedicated
    // SECURITY DEFINER RPC so the public login page never needs direct
    // anonymous INSERT permission on the maintenance table.
    const {error}=await supabaseClient.rpc('submit_password_change_request',{p_email:email});
    if(error)throw error;
    if(msg){msg.className='notice';msg.textContent='Votre demande a été envoyée à l’administrateur. Elle apparaîtra dans « Demandes de changement de mot de passe ». '}
  }catch(e){
    if(msg){
      msg.className='notice red';
      const raw=String(e?.message||e||'');
      msg.textContent=/submit_password_change_request|function.*does not exist/i.test(raw)
        ? 'La demande n’est pas encore activée côté Supabase. Exécutez le fichier SUPABASE_PASSWORD_CHANGE_REQUEST_RPC.sql une seule fois dans Supabase → SQL Editor.'
        : 'Envoi impossible : '+friendlySupabaseError(e);
    }
  }finally{if(btn)btn.disabled=false}
}

async function sbiEndSession(){
  try{await supabaseClient.auth.signOut()}
  catch(e){console.warn('Déconnexion distante indisponible.',e)}
  finally{await sbiAuthStorage.removeItem(SBI_AUTH_STORAGE_KEY)}
}
async function logout(){
  try{localStorage.removeItem('sbi:offline:'+currentUser?.id)}catch{}
  try{if(currentUser)await logUserConnection('Déconnexion')}catch{}
  await sbiEndSession();
  location.replace('index.html');
}
async function restoreLoginSession(){
  const path=location.pathname;
  if(path.split('/').pop()!=='index.html' && !path.endsWith('/') && path!=='')return;
  const panel=$('#loginPanel'),msg=$('#msg');
  const saved=()=>sbiAuthStorage.getItem(SBI_AUTH_STORAGE_KEY)||(SBI_REMEMBER_LOGIN&&sbiUsesAuthDb());
  const attempt=sbiLoginAttempt;
  const showForm=()=>{
    panel?.removeAttribute('aria-busy');
    if(msg?.dataset.restoring){msg.textContent='';delete msg.dataset.restoring}
  };
  document.getElementById('licenseGate')?.classList.remove('loading-visible');
  if(saved()){
    panel?.setAttribute('aria-busy','true');
    if(msg){msg.dataset.restoring='1';msg.textContent='Restauration de votre session…'}
  }
  // Keep manual sign-in reachable if the network stalls, without cancelling
  // the refresh. Never redirect over a new sign-in attempt.
  const timer=setTimeout(showForm,12000);
  try{
    await syncMaintenanceConfig();
    if(maintenanceEnabled()){location.replace('maintenance.html');return}
    applyLicenseCache();
    if(new URLSearchParams(location.search).get('expired')==='1'){
      history.replaceState(null,'',location.pathname);
      alert('Session expirée. Veuillez vous reconnecter.');
      showForm();
      verifyLicense();
      return;
    }
    if(attempt!==sbiLoginAttempt)return;
    const restored=await getSession();
    if(attempt!==sbiLoginAttempt)return;
    if(restored){location.replace('dashboard.html');return}
    showForm();
    if(saved()){
      if(msg)msg.textContent='Connexion interrompue. Actualisez la page pour reprendre votre session.';
      window.addEventListener('online',()=>{if(attempt===sbiLoginAttempt&&!$('#email')?.value&&!$('#password')?.value)location.reload()},{once:true});
    }
    verifyLicense();
  }catch(e){
    showForm();
    console.warn('Restauration automatique de la connexion impossible.',e);
    verifyLicense();
  }finally{clearTimeout(timer)}
}

const SBI_EXTRA_OPTIONS_DEFAULT=['Écartement des fourches','Pare-brise','Laser','Double roue','Cabine','Cabine AC'];
const SBI_EXTRA_OPTIONS_STORAGE_KEY='sbi-extra-options-v1';
function readSbiExtraOptionNames(){
  try{
    const saved=JSON.parse(localStorage.getItem(SBI_EXTRA_OPTIONS_STORAGE_KEY)||'null');
    if(Array.isArray(saved)){
      const clean=[...new Set(saved.map(v=>String(v||'').trim()).filter(v=>v&&v.length<=80))];
      if(clean.length)return clean;
    }
  }catch(_){}
  return [...SBI_EXTRA_OPTIONS_DEFAULT];
}
let SBI_EXTRA_OPTIONS_LABELS=readSbiExtraOptionNames();
let SBI_EXTRA_OPTION_NAMES=[...SBI_EXTRA_OPTIONS_LABELS];
let SBI_EXTRA_OPTIONS_BY_QR={};
async function loadSbiExtraOptions(){
  SBI_EXTRA_OPTIONS_BY_QR={};
  try{
    const {data,error}=await supabaseClient.from('maintenance').select('qr_id,travaux,created_at').eq('type','Options supplémentaires').order('created_at',{ascending:false}).limit(5000);
    if(error)throw error;
    (data||[]).forEach(row=>{
      const qr=String(row.qr_id||'').trim();
      if(!qr||SBI_EXTRA_OPTIONS_BY_QR[qr])return;
      try{const payload=JSON.parse(row.travaux||'{}');const options=Array.isArray(payload.options)?payload.options.map(option=>String(option||'').trim()).filter(Boolean):[];if(options.length)SBI_EXTRA_OPTIONS_BY_QR[qr]=options;}catch(_){}
    });
  }catch(error){console.warn('Lecture des options supplémentaires pour les listes impossible',error)}
  return SBI_EXTRA_OPTIONS_BY_QR;
}
function getSbiExtraOptions(qr){return SBI_EXTRA_OPTIONS_BY_QR[String(qr||'')]||[]}
function renderSbiExtraOptionsCell(qr){
  const options=getSbiExtraOptions(qr);
  if(!options.length)return '<td data-fleet-column="options"><span class="sbi-option-none">—</span></td>';
  return '<td data-fleet-column="options"><div class="sbi-option-chips">'+options.map(option=>'<span class="sbi-option-chip">'+esc(option)+'</span>').join('')+'</div></td>';
}
function addSbiExtraOptionsFilter(containerSelector,selectId){
  const container=document.querySelector(containerSelector);
  if(!container||document.getElementById(selectId))return;
  const select=document.createElement('select');select.id=selectId;select.setAttribute('aria-label','Filtrer par option supplémentaire');
  select.innerHTML='<option value="">Options : Toutes</option>'+SBI_EXTRA_OPTIONS_LABELS.map(option=>'<option value="'+esc(option)+'">'+esc(option)+'</option>').join('');
  container.appendChild(select);
}
function ensureSbiExtraOptionsStyles(){
  if(document.getElementById('sbi-extra-options-table-styles'))return;
  const style=document.createElement('style');style.id='sbi-extra-options-table-styles';
  style.textContent='.sbi-option-chips{display:flex;flex-wrap:wrap;gap:4px;min-width:120px;max-width:240px}.sbi-option-chip{display:inline-flex;align-items:center;padding:3px 7px;border-radius:6px;background:#eaf3ff;color:#15518a;border:1px solid #cfe2f8;font-size:11px;font-weight:700;line-height:1.25;white-space:normal}.sbi-option-none{color:#9aa8b7}@media(max-width:800px){.sbi-option-chips{min-width:145px}}';
  document.head.appendChild(style);
}

const CHARIOT_SELECT_FIELDS='*';
function hydrateCachedChariots(){
  try{
    const cached=JSON.parse(fleetMemory.get('sbi:fleet:'+currentUser?.id)||localStorage.getItem('sbi:fleet:'+currentUser?.id)||'null');
    if(!Array.isArray(cached?.rows))return false;
    CHARIOTS=cached.rows;
    return true;
  }catch(_){return false}
}
async function loadChariots(){
  // Keep the original Supabase query as the primary path because this is the
  // schema/query that the working version of the application used.
  try{
    const result=await withTimeout(
      supabaseClient.from('chariots').select('*').order('id',{ascending:false}),
      10000
    );
    const {data,error}=result||{};
    if(error)throw error;
    sbiSnapshot.live=Date.now();CHARIOTS=Array.isArray(data)?data:[];
    // Newest first. Prefer the same ordering semantics as the original app,
    // while still using timestamps when present.
    CHARIOTS.sort((a,b)=>{
      const da=new Date(a.updated_at||a.created_at||0).getTime();
      const db=new Date(b.created_at||b.updated_at||0).getTime();
      if(Number.isFinite(da)&&Number.isFinite(db)&&db!==da)return db-da;
      return Number(b.id||0)-Number(a.id||0);
    });
    try{cacheFleet()}catch(_){ }
    return CHARIOTS;
  }catch(primaryError){
    // Only use a fallback when the original query actually fails.
    try{
      const result=await withTimeout(supabaseClient.from('chariots').select('*'),10000);
      const {data,error}=result||{};
      if(error)throw error;
      sbiSnapshot.live=Date.now();CHARIOTS=Array.isArray(data)?data:[];
      CHARIOTS.sort((a,b)=>{
        const da=new Date(a.updated_at||a.created_at||0).getTime();
        const db=new Date(b.created_at||b.updated_at||0).getTime();
        if(Number.isFinite(da)&&Number.isFinite(db)&&db!==da)return db-da;
        return Number(b.id||0)-Number(a.id||0);
      });
      try{cacheFleet()}catch(_){ }
      return CHARIOTS;
    }catch(fallbackError){
      // Do not silently convert a connection/permission error into a fake 0.
      try{
        const cached=JSON.parse(fleetMemory.get('sbi:fleet:'+currentUser?.id)||localStorage.getItem('sbi:fleet:'+currentUser?.id)||'null');
        if(Array.isArray(cached?.rows)&&cached.rows.length){sbiSnapshot.live=0;CHARIOTS=cached.rows;return CHARIOTS}
      }catch(_){ }
      throw fallbackError||primaryError;
    }
  }
}



// SBI V67.63 — reliable global Excel/PDF exports.
// These functions are intentionally kept global because several pages call them
// directly from inline onclick handlers (dashboard, chariots, export).
function exportSafeText(value){
  if(value===null||value===undefined)return '';
  if(typeof value==='object'){
    try{return JSON.stringify(value)}catch(_){return String(value)}
  }
  return String(value);
}
function exportMachineRows(){
  const rows=Array.isArray(CHARIOTS)?CHARIOTS:[];
  return rows.map((c,i)=>({
    'QR ID':exportSafeText(c.qr_id),
    'N° châssis':exportSafeText(c.chassis),
    'N° de série':exportSafeText(c.serial_number),
    'Couleur':exportSafeText(c.color),
    'Moteur':exportSafeText(c.engine),
    'N° moteur':exportSafeText(c.engine_number),
    'Capacité':exportSafeText(c.capacity),
    'Hauteur de levage':exportSafeText(c.lifting_height),
    'Type de mât':exportSafeText(c.mast_type),
    'Dimension de fourche':exportSafeText(c.fork_dimension),
    'Statut':exportSafeText(c.status),
    'Stock':exportSafeText(c.stock),
    'Client':exportSafeText(c.client),
    'Date de livraison':exportSafeText(c.delivery_date),
    'Observations':exportSafeText(c.observations),
    'Créé le':exportSafeText(c.created_at),
    'Modifié le':exportSafeText(c.updated_at)
  }));
}
function exportDownloadBlob(blob,filename){
  try{
    const url=URL.createObjectURL(blob),a=document.createElement('a');
    a.href=url;a.download=filename;a.style.display='none';
    document.body.appendChild(a);a.click();setTimeout(()=>{a.remove();URL.revokeObjectURL(url)},1000);
  }catch(e){console.error('Téléchargement export impossible',e);alert('Le téléchargement du fichier a échoué.');}
}
function exportCsvFallback(rows){
  const headers=Object.keys(rows[0]||{'N° châssis':''});
  const esc=v=>'"'+exportSafeText(v).replace(/"/g,'""')+'"';
  const csv='\uFEFF'+headers.map(esc).join(';')+'\\r\\n'+rows.map(r=>headers.map(h=>esc(r[h])).join(';')).join('\\r\\n');
  exportDownloadBlob(new Blob([csv],{type:'text/csv;charset=utf-8'}),'SBI_chariots.csv');
}
async function ensureChariotsForExport(){
  if(Array.isArray(CHARIOTS)&&CHARIOTS.length)return CHARIOTS;
  try{return await loadChariots()}catch(e){
    console.error('Chargement des chariots pour export impossible',e);
    throw new Error('Les données des chariots ne sont pas disponibles.');
  }
}
function exportExcelHtmlFallback(rows){
  const headers=Object.keys(rows[0]||{});
  const esc=v=>exportSafeText(v)
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;');
  const stamp=new Date().toISOString().slice(0,10);
  const html='<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta http-equiv="Content-Type" content="application/vnd.ms-excel; charset=utf-8"><title>SBI — Export Excel</title><style>body{font-family:Arial,sans-serif;font-size:10pt}table{border-collapse:collapse;width:100%}th,td{border:1px solid #999;padding:5px;vertical-align:top}th{background:#dbe8f7;font-weight:700}h1{font-size:16pt;margin:0 0 6px}p{color:#666;margin:0 0 10px}</style></head><body><h1>SBI — Liste des chariots élévateurs</h1><p>Exporté le '+esc(new Date().toLocaleString('fr-FR'))+' · '+rows.length+' chariot(s)</p><table><thead><tr>'+headers.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+headers.map(h=>'<td>'+esc(r[h])+'</td>').join('')+'</tr>').join('')+'</tbody></table></body></html>';
  exportDownloadBlob(new Blob([html],{type:'application/vnd.ms-excel;charset=utf-8'}),'SBI_chariots_'+stamp+'.xls');
}
async function exportChariotsExcel(){
  try{
    await ensureChariotsForExport();
    const rows=exportMachineRows();
    if(!rows.length){alert('Aucun chariot à exporter.');return}
    // Use a native Excel-compatible .xls export as the primary path.
    // This does not depend on any CDN library and works reliably on GitHub Pages.
    exportExcelHtmlFallback(rows);
  }catch(e){
    console.error('Export Excel',e);
    try{
      const rows=exportMachineRows();
      if(rows.length)exportExcelHtmlFallback(rows);
      else alert('Aucun chariot à exporter.');
    }catch(_){
      alert(e?.message||'Impossible d’exporter les chariots en Excel.');
    }
  }
}
async function exportChariotsPDF(){
  try{
    const machines=await ensureChariotsForExport();
    const rows=exportMachineRows();
    if(!rows.length){alert('Aucun chariot à exporter.');return}
    const PDF=window.jspdf?.jsPDF;
    if(PDF){
      const doc=new PDF({orientation:'landscape',unit:'mm',format:'a4'});
      const title='SBI — Liste des chariots élévateurs';
      const date=new Date().toLocaleString('fr-FR');
      doc.setFontSize(16);doc.text(title,14,14);
      doc.setFontSize(8);doc.text('Exporté le '+date+' · '+machines.length+' chariot(s)',14,20);
      const headers=Object.keys(rows[0]);
      const body=rows.map(r=>headers.map(h=>exportSafeText(r[h])));
      if(typeof doc.autoTable==='function'){
        doc.autoTable({
          head:[headers],body,startY:24,theme:'grid',
          styles:{fontSize:6,cellPadding:1.4,overflow:'linebreak',valign:'middle'},
          headStyles:{fontSize:6,fontStyle:'bold'},
          margin:{left:8,right:8,top:24,bottom:10},
          tableWidth:'auto'
        });
      }else{
        // jsPDF loaded but the AutoTable plug-in was blocked.
        let y=28;doc.setFontSize(7);const pageW=277;
        headers.forEach((h,i)=>doc.text(h,8+(pageW/headers.length)*i,y,{maxWidth:pageW/headers.length-2}));
        y+=5;
        body.forEach(row=>{
          if(y>190){doc.addPage();y=12}
          row.forEach((v,i)=>doc.text(v,8+(pageW/headers.length)*i,y,{maxWidth:pageW/headers.length-2}));y+=4;
        });
      }
      doc.save('SBI_chariots_'+new Date().toISOString().slice(0,10)+'.pdf');
      return;
    }
    // Last-resort native browser print fallback when PDF libraries are unavailable.
    const headers=Object.keys(rows[0]);
    const escHtml=v=>exportSafeText(v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    const w=window.open('','_blank','noopener,noreferrer,width=1200,height=800');
    if(!w)throw new Error('La fenêtre d’impression a été bloquée par le navigateur.');
    w.document.write('<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>SBI Export PDF</title><style>@page{size:A4 landscape;margin:10mm}body{font-family:Arial,sans-serif;font-size:9px}h1{font-size:18px;margin:0 0 4px}p{color:#666;margin:0 0 10px}table{width:100%;border-collapse:collapse}th,td{border:1px solid #999;padding:3px;vertical-align:top}th{background:#eee}</style></head><body><h1>SBI — Liste des chariots élévateurs</h1><p>'+escHtml(new Date().toLocaleString('fr-FR'))+' · '+machines.length+' chariot(s)</p><table><thead><tr>'+headers.map(h=>'<th>'+escHtml(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+headers.map(h=>'<td>'+escHtml(r[h])+'</td>').join('')+'</tr>').join('')+'</tbody></table><script>window.onload=()=>setTimeout(()=>window.print(),250);</script></body></html>');
    w.document.close();
  }catch(e){
    console.error('Export PDF',e);
    alert(e?.message||'Impossible d’exporter les chariots en PDF.');
  }
}

function getUserDisplayName(){return currentUser?.user_metadata?.full_name||currentUser?.user_metadata?.name||currentUser?.email?.split('@')[0]||'Utilisateur'}
const SBI_COMMERCIAL_NAMES=['IDRIS','MOHAMED','DJOUDI'];
function getSbiCommercialName(name=getUserDisplayName()){
  const normalized=String(name||'').trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]/g,'');
  return SBI_COMMERCIAL_NAMES.find(item=>item===normalized)||'';
}
async function getChariotCommercial(qrId){
  const {data,error}=await supabaseClient.from('maintenance').select('id,date,technicien,type,travaux,created_at,created_by').eq('qr_id',qrId).eq('type','Commercial responsable').order('created_at',{ascending:false}).limit(1);
  if(error)throw error;
  const row=data?.[0];if(!row)return {name:'',row:null};
  try{return {name:String(JSON.parse(row.travaux||'{}').commercial||''),row}}catch(_){return {name:'',row}}
}
async function saveChariotCommercial(qrId,commercial,reason='Affectation automatique'){
  const name=String(commercial||'').trim().replace(/\s+/g,' ').toUpperCase();
  if(!qrId||!name)return false;
  const {error}=await supabaseClient.from('maintenance').insert({qr_id:qrId,date:new Date().toISOString().slice(0,10),technicien:getUserDisplayName(),type:'Commercial responsable',travaux:JSON.stringify({commercial:name,reason}),created_by:currentUser?.id||null});
  if(error){console.warn('Commercial responsable non enregistré',error);return false}
  return true;
}

function sbiAskClientWithSuggestions(currentValue=''){
  return new Promise(resolve=>{
    document.getElementById('sbiClientSuggestOverlay')?.remove();
    const overlay=document.createElement('div');
    overlay.id='sbiClientSuggestOverlay';
    overlay.innerHTML=`
      <style>
        #sbiClientSuggestOverlay{position:fixed;inset:0;z-index:10080;display:flex;align-items:center;justify-content:center;padding:18px;background:rgba(15,23,42,.58)}
        #sbiClientSuggestOverlay .scs-card{width:min(100%,440px);max-height:min(82vh,620px);overflow:visible;background:var(--card-bg,#fff);color:var(--text,#172033);border-radius:20px;box-shadow:0 22px 65px rgba(0,0,0,.28);padding:22px}
        #sbiClientSuggestOverlay .scs-title{font-size:19px;font-weight:800;margin:0 0 7px}
        #sbiClientSuggestOverlay .scs-hint{font-size:13px;color:var(--muted,#64748b);margin:0 0 14px}
        #sbiClientSuggestOverlay .scs-input{box-sizing:border-box;width:100%;min-height:48px;padding:12px 14px;border:1px solid #cbd5e1;border-radius:11px;background:var(--input-bg,#fff);color:inherit;font:inherit;font-size:16px;text-transform:uppercase;outline:none}
        #sbiClientSuggestOverlay .scs-input:focus{border-color:#2585c7;box-shadow:0 0 0 3px rgba(37,133,199,.14)}
        #sbiClientSuggestOverlay .scs-results{margin-top:8px;max-height:220px;overflow:auto;border:1px solid #dbe3eb;border-radius:11px;background:var(--card-bg,#fff)}
        #sbiClientSuggestOverlay .scs-results[hidden]{display:none}
        #sbiClientSuggestOverlay .scs-option{display:block;width:100%;padding:12px 13px;text-align:left;border:0;border-bottom:1px solid #edf1f5;background:transparent;color:inherit;font:inherit;cursor:pointer}
        #sbiClientSuggestOverlay .scs-option:last-child{border-bottom:0}
        #sbiClientSuggestOverlay .scs-option:active,#sbiClientSuggestOverlay .scs-option:focus{background:rgba(37,133,199,.10);outline:0}
        #sbiClientSuggestOverlay .scs-option small{display:block;margin-top:3px;color:var(--muted,#64748b);font-size:12px}
        #sbiClientSuggestOverlay .scs-empty{padding:12px;color:var(--muted,#64748b);font-size:13px}
        #sbiClientSuggestOverlay .scs-actions{display:flex;justify-content:flex-end;gap:10px;margin-top:18px}
        #sbiClientSuggestOverlay .scs-actions button{min-width:92px;padding:11px 15px;border:0;border-radius:10px;font:inherit;font-weight:700;cursor:pointer}
        #sbiClientSuggestOverlay .scs-cancel{background:#eef2f6;color:#334155}
        #sbiClientSuggestOverlay .scs-ok{background:#0875bd;color:#fff}
      </style>
      <section class="scs-card" role="dialog" aria-modal="true" aria-labelledby="scsTitle">
        <h2 class="scs-title" id="scsTitle">Nom du client</h2>
        <p class="scs-hint">Commencez à saisir pour afficher les clients existants, ou saisissez un nouveau nom.</p>
        <input class="scs-input" id="scsInput" type="text" maxlength="180" autocomplete="off" autocapitalize="characters" placeholder="Nom du client">
        <div class="scs-results" id="scsResults" role="listbox" aria-label="Clients existants" hidden></div>
        <div class="scs-actions"><button type="button" class="scs-cancel" id="scsCancel">Annuler</button><button type="button" class="scs-ok" id="scsOk">OK</button></div>
      </section>`;
    document.body.appendChild(overlay);
    const input=overlay.querySelector('#scsInput'),results=overlay.querySelector('#scsResults');
    input.value=String(currentValue||'');
  const normalize=value=>String(value||'').toLowerCase().trim();
    const escape=value=>String(value||'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
    const finish=value=>{overlay.remove();resolve(value)};
    const render=()=>{
      const q=normalize(input.value);
      if(!q){results.hidden=true;results.innerHTML='';return}
      const unique=new Map();
      (Array.isArray(CHARIOTS)?CHARIOTS:[]).forEach(ch=>{
        const name=String(ch?.client||'').trim(),key=normalize(name);
        if(key&&key.includes(q)&&!unique.has(key))unique.set(key,name);
      });
      const matches=[...unique.values()].sort((a,b)=>{
        const aa=normalize(a),bb=normalize(b);
        return Number(!aa.startsWith(q))-Number(!bb.startsWith(q))||aa.localeCompare(bb,'fr');
      }).slice(0,8);
      results.innerHTML=matches.length?matches.map(name=>'<button type="button" class="scs-option" role="option" data-client="'+escape(name)+'"><strong>'+escape(name)+'</strong><small>Client existant</small></button>').join(''):'<div class="scs-empty">Aucun client correspondant. Vous pouvez saisir un nouveau nom.</div>';
      results.hidden=false;
    };
    input.addEventListener('input',render);
    results.addEventListener('click',event=>{
      const option=event.target.closest('[data-client]');
      if(!option)return;
      input.value=option.dataset.client||'';
      results.hidden=true;
      input.focus();
    });
    overlay.querySelector('#scsCancel').addEventListener('click',()=>finish(null));
    overlay.querySelector('#scsOk').addEventListener('click',()=>finish(input.value.trim()));
    input.addEventListener('keydown',event=>{
      if(event.key==='Enter'){event.preventDefault();finish(input.value.trim())}
      if(event.key==='Escape'){event.preventDefault();finish(null)}
    });
    overlay.addEventListener('click',event=>{if(event.target===overlay)finish(null)});
    input.focus();
    if(input.value.trim())render();
  });
}

async function assignClientToChariot(qrId,options={}){
  if(!requireValidLicense()||!currentUser)return;
  const commercial=getSbiCommercialName();
  if(!commercial&&!isAdmin()){alert('Cette action est réservée aux commerciaux IDRIS, MOHAMED et DJOUDI.');return}
  const c=CHARIOTS.find(x=>String(x.qr_id)===String(qrId));
  if(!c){alert('Chariot introuvable.');return}
  if(isDelivered(c)){alert('Un chariot déjà livré ne peut pas être affecté à un nouveau client depuis cette action.');return}
  const clientResult=await sbiAskClientWithSuggestions(c.client||'');
  if(clientResult===null)return;
  const client=String(clientResult).trim().toUpperCase();
  if(!confirm('Affecter le chariot '+chariotReference(c)+' au client '+client+' ?'))return;
  const special=isSbiHandlingEquipment(c.engine);
  const payload={client,status:special?'Prêt à livrer':'Réservé',...(special?{stock:'STOCK1'}:{}),updated_at:new Date().toISOString()};
  const {error}=await supabaseClient.from('chariots').update(payload).eq('qr_id',qrId);
  if(error){alert('Affectation impossible : '+friendlySupabaseError(error));return}
  Object.assign(c,payload);
  const assignedCommercial=commercial||(await getChariotCommercial(qrId).catch(()=>({name:''}))).name;
  if(assignedCommercial){
    const saved=await saveChariotCommercial(qrId,assignedCommercial,'Client affecté : '+client);
    if(!saved)alert('Le client a été affecté, mais le commercial n’a pas pu être enregistré dans l’historique.');
  }
  try{await supabaseClient.from('maintenance').insert({qr_id:qrId,date:new Date().toISOString().slice(0,10),technicien:getUserDisplayName(),type:'Affectation client',travaux:'Client : '+client+' • Commercial : '+(assignedCommercial||'Non renseigné'),created_by:currentUser.id})}catch(e){console.warn('Historique affectation client non enregistré',e)}
  if(options.refreshDetail!==false)await detailPage();
}
async function editChariotCommercial(qrId){
  if(!requireAdmin())return;
  const choices=['IDRIS','MOHAMED','DJOUDI','Aucun'];
  const currentCommercial=await getChariotCommercial(qrId).catch(()=>({name:''}));
  document.getElementById('commercialPickerOverlay')?.remove();
  const overlay=document.createElement('div');
  overlay.id='commercialPickerOverlay';
  overlay.innerHTML=`
    <style>
      #commercialPickerOverlay{position:fixed;inset:0;z-index:10050;display:flex;align-items:center;justify-content:center;padding:18px;background:rgba(15,23,42,.58);backdrop-filter:blur(5px)}
      #commercialPickerOverlay .cp-card{width:min(100%,420px);background:var(--card-bg,#fff);color:var(--text,#172033);border:1px solid rgba(148,163,184,.28);border-radius:22px;box-shadow:0 24px 70px rgba(0,0,0,.25);overflow:hidden;font-family:inherit}
      #commercialPickerOverlay .cp-head{padding:22px 22px 16px;background:linear-gradient(135deg,#102a43,#1d4f73);color:#fff}
      #commercialPickerOverlay .cp-mark{display:inline-flex;width:42px;height:42px;align-items:center;justify-content:center;border-radius:13px;background:rgba(255,255,255,.15);font-size:21px;margin-bottom:12px}
      #commercialPickerOverlay .cp-title{margin:0;font-size:20px;font-weight:750;letter-spacing:-.3px}
      #commercialPickerOverlay .cp-sub{margin:7px 0 0;font-size:13px;line-height:1.5;color:rgba(255,255,255,.78)}
      #commercialPickerOverlay .cp-body{padding:22px}
      #commercialPickerOverlay .cp-label{display:block;margin-bottom:9px;font-size:13px;font-weight:700}
      #commercialPickerOverlay .cp-select{width:100%;min-height:50px;padding:0 14px;border:1px solid #cbd5e1;border-radius:12px;background:var(--input-bg,#fff);color:inherit;font:inherit;font-size:15px;outline:none}
      #commercialPickerOverlay .cp-select:focus{border-color:#2875a8;box-shadow:0 0 0 3px rgba(40,117,168,.15)}
      #commercialPickerOverlay .cp-hint{margin:10px 0 0;font-size:12px;color:var(--muted,#64748b);line-height:1.5}
      #commercialPickerOverlay .cp-actions{display:flex;gap:10px;justify-content:flex-end;margin-top:22px}
      #commercialPickerOverlay .cp-btn{border:0;border-radius:11px;padding:12px 16px;font:inherit;font-size:14px;font-weight:700;cursor:pointer}
      #commercialPickerOverlay .cp-cancel{background:#eef2f7;color:#334155}
      #commercialPickerOverlay .cp-save{background:#176b9a;color:#fff;box-shadow:0 5px 14px rgba(23,107,154,.2)}
      #commercialPickerOverlay .cp-save:disabled{opacity:.65;cursor:wait}
      @media(max-width:420px){#commercialPickerOverlay .cp-card{border-radius:18px}#commercialPickerOverlay .cp-body{padding:18px}#commercialPickerOverlay .cp-actions{flex-direction:column-reverse}#commercialPickerOverlay .cp-btn{width:100%}}
    </style>
    <section class="cp-card" role="dialog" aria-modal="true" aria-labelledby="cpTitle">
      <header class="cp-head"><div class="cp-mark" aria-hidden="true">♙</div><h2 class="cp-title" id="cpTitle">Commercial responsable</h2><p class="cp-sub">Choisissez le commercial associé à la vente de ce chariot.</p></header>
      <div class="cp-body">
        <label class="cp-label" for="cpCommercialSelect">Nom du commercial</label>
        <select class="cp-select" id="cpCommercialSelect">
          <option value="IDRIS">IDRIS</option><option value="MOHAMED">MOHAMED</option><option value="DJOUDI">DJOUDI</option><option value="__manual__">Saisie manuelle…</option><option value="Aucun">Aucun commercial</option>
        </select>
        <div id="cpManualWrap" hidden style="margin-top:12px"><label class="cp-label" for="cpCommercialManual">Nom du commercial</label><input class="cp-select" id="cpCommercialManual" type="text" maxlength="80" autocomplete="off" placeholder="Saisir le nom du commercial"></div>
        <p class="cp-hint">Cette modification sera enregistrée dans l’historique du chariot.</p>
        <div class="cp-actions"><button type="button" class="cp-btn cp-cancel" id="cpCancel">Annuler</button><button type="button" class="cp-btn cp-save" id="cpSave">Enregistrer</button></div>
      </div>
    </section>`;
  document.body.appendChild(overlay);
  const select=overlay.querySelector('#cpCommercialSelect');
  const manualWrap=overlay.querySelector('#cpManualWrap');
  const manualInput=overlay.querySelector('#cpCommercialManual');
  const existingName=String(currentCommercial.name||'').trim();
  select.value=choices.includes(existingName)?existingName:(existingName?'__manual__':'Aucun');
  if(existingName&&!choices.includes(existingName))manualInput.value=existingName;
  const syncManual=()=>{manualWrap.hidden=select.value!=='__manual__';if(select.value==='__manual__')manualInput.focus()};
  select.addEventListener('change',syncManual);syncManual();
  const close=()=>overlay.remove();
  overlay.querySelector('#cpCancel').onclick=close;
  overlay.addEventListener('click',event=>{if(event.target===overlay)close()});
  const onKey=event=>{if(event.key==='Escape'){close();document.removeEventListener('keydown',onKey)}};
  document.addEventListener('keydown',onKey);
  overlay.querySelector('#cpSave').onclick=async()=>{
    const saveButton=overlay.querySelector('#cpSave');
    const selected=select.value==='__manual__'?String(manualInput.value||'').trim().replace(/\\s+/g,' ').toUpperCase():select.value;
    if(select.value==='__manual__'&&!selected){alert('Saisissez le nom du commercial.');manualInput.focus();return}
    saveButton.disabled=true;saveButton.textContent='Enregistrement…';
    if(selected==='Aucun'){
      const {error}=await supabaseClient.from('maintenance').insert({qr_id:qrId,date:new Date().toISOString().slice(0,10),technicien:getUserDisplayName(),type:'Commercial responsable',travaux:JSON.stringify({commercial:'',reason:'Correction administrateur'}),created_by:currentUser?.id||null});
      if(error){alert('Erreur : '+friendlySupabaseError(error));saveButton.disabled=false;saveButton.textContent='Enregistrer';return}
    }else if(!await saveChariotCommercial(qrId,selected,'Correction administrateur')){
      alert('Impossible d’enregistrer le commercial.');saveButton.disabled=false;saveButton.textContent='Enregistrer';return;
    }
    document.removeEventListener('keydown',onKey);
    close();
    await detailPage();
  };
  select.focus();
}
function getUserRoleLabel(){return isAdmin()?'Administrateur':'Utilisateur'}
function renderConnectedUser(){
  const name=getUserDisplayName(),role=getUserRoleLabel(),admin=isAdmin();
  if($('#welcomeUser'))$('#welcomeUser').textContent=name;
  if($('#userTopName'))$('#userTopName').textContent=name;
  if($('#userTopRole'))$('#userTopRole').textContent=role;
  if($('#userTopAvatar'))$('#userTopAvatar').textContent=String(name).trim().charAt(0).toUpperCase()||'U';
  document.querySelectorAll('.admin-only-nav,.admin-only-presence,.admin-only-action').forEach(el=>el.classList.toggle('hidden',!admin));
  document.querySelectorAll('#userMenuAdmin').forEach(el=>el.classList.toggle('hidden',!admin));
  document.querySelectorAll('[data-nav-group=administration]').forEach(g=>g.hidden=!admin);
  document.querySelectorAll('[data-nav-group="administration"]').forEach(group=>{
    group.querySelectorAll('a[href="profile.html"]').forEach(el=>el.classList.remove('hidden'));
    group.querySelectorAll('a[href="gestion.html"],a[href="licence.html"]').forEach(el=>el.classList.toggle('hidden',!admin));
  });
}
function toggleUserMenu(){const m=$('#userMenu');if(m)m.classList.toggle('hidden')}
document.addEventListener('click',e=>{const w=document.querySelector('.user-menu-wrap');if(w&&!w.contains(e.target))$('#userMenu')?.classList.add('hidden')});
async function profilePage(){if(!await session())return;renderConnectedUser();if($('#profileName'))$('#profileName').textContent=getUserDisplayName();if($('#profileDisplayName'))$('#profileDisplayName').value=currentUser?.user_metadata?.full_name||currentUser?.user_metadata?.name||'';if($('#profileEmail'))$('#profileEmail').textContent=currentUser?.email||'—';if($('#profileRole'))$('#profileRole').textContent=getUserRoleLabel();}
async function saveOwnDisplayName(){
  if(!currentUser){if($('#displayNameMsg'))$('#displayNameMsg').textContent='Connexion requise.';return}
  const input=$('#profileDisplayName'),msg=$('#displayNameMsg'),btn=$('#saveDisplayNameBtn');
  const displayName=String(input?.value||'').trim();
  if(!displayName||displayName.length>80){if(msg){msg.className='notice red';msg.textContent='Saisissez un nom entre 1 et 80 caractères.'}return}
  if(btn)btn.disabled=true;
  if(msg){msg.className='sub';msg.textContent='Enregistrement...'}
  try{
    const {data,error}=await supabaseClient.auth.updateUser({data:{full_name:displayName}});
    if(error)throw error;
    if(data?.user)currentUser=data.user;
    renderConnectedUser();
    if($('#profileName'))$('#profileName').textContent=getUserDisplayName();
    if($('#profileAvatar'))$('#profileAvatar').textContent=String(getUserDisplayName()).trim().charAt(0).toUpperCase()||'U';
    if($('#profileAvatarLarge'))$('#profileAvatarLarge').textContent=String(getUserDisplayName()).trim().charAt(0).toUpperCase()||'U';
    if(input)input.value=getUserDisplayName();
    if(msg){msg.className='notice';msg.textContent='Nom affiché enregistré.'}
  }catch(e){
    if(msg){msg.className='notice red';msg.textContent='Enregistrement impossible : '+friendlySupabaseError(e)}
  }finally{if(btn)btn.disabled=false}
}
async function sendPasswordChangeRequest(){
  if(!currentUser){alert('Connexion requise.');return}
  const reason=$('#passwordRequestReason')?.value.trim()||'';
  if(reason.length<3){alert('Veuillez indiquer la raison de la demande.');return}
  const btn=$('#passwordRequestBtn');if(btn)btn.disabled=true;
  try{
    const name=getUserDisplayName();
    const email=String(currentUser.email||'');
    const requestQrId=String(currentUser.id||'');
    const requestText=[
      'Demande de changement de mot de passe',
      'Utilisateur : '+name,
      'Email : '+email,
      'Motif :',
      reason
    ].join('\n');
    const {error}=await supabaseClient.from('maintenance').insert({
      qr_id:requestQrId,
      date:new Date().toISOString().slice(0,10),
      technicien:name,
      type:'Demande changement mot de passe',
      travaux:requestText,
      created_by:currentUser.id
    });
    if(error)throw error;
    $('#passwordRequestReason').value='';
    $('#passwordRequestMsg').textContent='Votre demande a été envoyée. Elle est maintenant visible dans Gestion utilisateurs pour les administrateurs.';
    $('#passwordRequestMsg').className='notice';
  }catch(e){
    if($('#passwordRequestMsg')){$('#passwordRequestMsg').textContent='Erreur : '+friendlySupabaseError(e);$('#passwordRequestMsg').className='notice red';}
  }finally{if(btn)btn.disabled=false}
}
function closeSbiPasswordResetModal(){
  const overlay=document.getElementById('sbiPasswordResetOverlay');
  if(overlay)overlay.remove();
  document.removeEventListener('keydown',sbiPasswordResetEscape);
}
function sbiPasswordResetEscape(event){
  if(event.key==='Escape')closeSbiPasswordResetModal();
}
function openSbiPasswordResetModal(email,recoveryUrl){
  closeSbiPasswordResetModal();
  const overlay=document.createElement('div');
  overlay.id='sbiPasswordResetOverlay';
  overlay.className='sbi-password-reset-overlay';
  overlay.innerHTML=
    '<section class="sbi-password-reset-dialog" role="dialog" aria-modal="true" aria-labelledby="sbiPasswordResetTitle">'+
      '<header class="sbi-password-reset-head"><span class="sbi-password-reset-icon" aria-hidden="true">✓</span>'+
        '<div class="sbi-password-reset-heading"><h2 id="sbiPasswordResetTitle">Lien de réinitialisation généré</h2><p>Pour <strong>'+esc(email)+'</strong></p></div>'+
        '<button class="sbi-password-reset-x" type="button" data-reset-close aria-label="Fermer">×</button></header>'+
      '<div class="sbi-password-reset-body"><p>Copiez ce lien sécurisé et transmettez-le à l’utilisateur par votre canal habituel. Aucun email automatique n’est envoyé.</p>'+
        '<label class="sbi-password-reset-label" for="sbiPasswordResetLink">Lien de récupération</label>'+
        '<textarea id="sbiPasswordResetLink" class="sbi-password-reset-link" readonly rows="4" spellcheck="false"></textarea>'+
        '<div class="sbi-password-reset-notice"><span aria-hidden="true">ⓘ</span><span>Traitez ce lien comme un secret : la personne qui le détient peut réinitialiser le mot de passe de ce compte.</span></div>'+
        '<div id="sbiPasswordResetCopyStatus" class="sbi-password-reset-copy-status" role="status" aria-live="polite"></div></div>'+
      '<footer class="sbi-password-reset-foot"><button class="btn light" type="button" data-reset-close>Fermer</button>'+
        '<button class="btn" type="button" data-reset-copy>▣ Copier le lien</button></footer>'+
    '</section>';
  document.body.appendChild(overlay);
  const input=overlay.querySelector('#sbiPasswordResetLink');
  input.value=recoveryUrl;
  overlay.querySelectorAll('[data-reset-close]').forEach(button=>button.addEventListener('click',closeSbiPasswordResetModal));
  overlay.addEventListener('click',event=>{if(event.target===overlay)closeSbiPasswordResetModal()});
  document.addEventListener('keydown',sbiPasswordResetEscape);
  overlay.querySelector('[data-reset-copy]').addEventListener('click',async event=>{
    const button=event.currentTarget;
    const status=overlay.querySelector('#sbiPasswordResetCopyStatus');
    try{
      if(navigator.clipboard&&navigator.clipboard.writeText){
        await navigator.clipboard.writeText(input.value);
      }else{
        input.focus();input.select();
        if(!document.execCommand('copy'))throw new Error('Copie automatique indisponible');
      }
      button.textContent='✓ Lien copié';
      status.textContent='Lien copié. Transmettez-le uniquement au titulaire du compte.';
      status.classList.remove('error');
    }catch(error){
      input.focus();input.select();
      status.textContent='La copie automatique a échoué. Le lien est sélectionné : copiez-le manuellement.';
      status.classList.add('error');
    }
  });
  input.focus();
}
function sbiPasswordResetStatus(button,message,isError=false){
  const item=button?.closest('.password-request-item');
  const status=item?.querySelector('[data-reset-status]');
  if(status){status.textContent=message;status.classList.toggle('error',!!isError)}
}
async function generateSbiPasswordResetLink(button){
  if(!requireAdmin()||!button)return;
  const requestId=String(button.dataset.requestId||'').trim();
  const email=String(button.dataset.email||'').trim().toLowerCase();
  if(!requestId||!email){
    sbiPasswordResetStatus(button,'Adresse email ou demande introuvable.',true);
    return;
  }
  if(!confirm('Générer un lien de réinitialisation pour '+email+' ? Aucun email ne sera envoyé automatiquement.')){
    return;
  }
  const originalText=button.textContent;
  button.disabled=true;
  button.textContent='Génération…';
  sbiPasswordResetStatus(button,'Vérification de la demande…');
  try{
    // Refresh the admin session before calling the protected Edge Function.
    // Explicitly pass the current access token so an old cached bearer token
    // cannot cause a misleading "Session invalide" response.
    let sessionResult=await supabaseClient.auth.refreshSession();
    let session=sessionResult.data?.session;
    if(sessionResult.error||!session?.access_token){
      const current=await supabaseClient.auth.getSession();
      session=current.data?.session;
    }
    if(!session?.access_token){
      throw new Error('Session administrateur expirée. Déconnectez-vous puis reconnectez-vous.');
    }
    let result=await supabaseClient.functions.invoke('admin-generate-password-reset',{
      body:{requestId,email},
      headers:{Authorization:'Bearer '+session.access_token}
    });
    if(result.error){
      let message=friendlySupabaseError(result.error);
      let status=0;
      try{
        const response=result.error.context;
        status=Number(response?.status||0);
        if(response&&typeof response.clone==='function'){
          const payload=await response.clone().json();
          if(payload?.error)message=String(payload.error);
        }
      }catch(_){}
      // One controlled retry if the Edge Function rejected the previous token.
      if(status===401||/session invalide|session administrateur manquante/i.test(message)){
        const refreshed=await supabaseClient.auth.refreshSession();
        const freshSession=refreshed.data?.session;
        if(!refreshed.error&&freshSession?.access_token){
          result=await supabaseClient.functions.invoke('admin-generate-password-reset',{
            body:{requestId,email},
            headers:{Authorization:'Bearer '+freshSession.access_token}
          });
          if(!result.error)message='';
          else{
            message=friendlySupabaseError(result.error);
            try{
              const response=result.error.context;
              if(response&&typeof response.clone==='function'){
                const payload=await response.clone().json();
                if(payload?.error)message=String(payload.error);
              }
            }catch(_){}
          }
        }else{
          throw new Error('Votre session administrateur a expiré. Déconnectez-vous puis reconnectez-vous.');
        }
      }
      if(result.error)throw new Error(message);
    }
    if(result.data?.error)throw new Error(String(result.data.error));
    const recoveryUrl=String(result.data?.recoveryUrl||'');
    if(!recoveryUrl)throw new Error('Supabase n’a pas retourné de lien de récupération.');
    sbiPasswordResetStatus(button,'Lien généré : copiez-le dans la fenêtre, puis transmettez-le manuellement.');
    openSbiPasswordResetModal(email,recoveryUrl);
  }catch(error){
    const message=String(error?.message||friendlySupabaseError(error)||'Erreur inconnue.');
    sbiPasswordResetStatus(button,'Erreur : '+message,true);
    console.error('Génération du lien de réinitialisation impossible',message);
  }finally{
    button.disabled=false;
    button.textContent=originalText;
  }
}

async function loadPasswordRequests(){
  if(!requireAdmin())return;
  const box=$('#passwordRequests');
  if(!box)return;
  try{
    const {data,error}=await supabaseClient.from('maintenance').select('id,date,technicien,type,travaux,created_at,created_by,qr_id').eq('type','Demande changement mot de passe').order('created_at',{ascending:false}).limit(50);
    if(error)throw error;
    const rows=data||[];
    box.innerHTML=rows.length?rows.map(x=>{
      const lines=String(x.travaux||'').split(/\n/);
      const emailLine=lines.find(v=>/^Email\s*:/i.test(v));
      const reasonIndex=lines.findIndex(v=>/^Motif\s*:/i.test(v));
      const reason=reasonIndex>=0?lines.slice(reasonIndex+1).join(' ').trim():String(x.travaux||'');
      const email=emailLine?emailLine.replace(/^Email\s*:/i,'').trim():'';
      const when=x.created_at?new Date(x.created_at).toLocaleString('fr-FR'):(x.date||'');
      return `<div class="item password-request-item" style="cursor:default"><div class="item-main"><div class="item-title">${esc(x.technicien||'Utilisateur')}</div><div class="meta"><strong>Email :</strong> ${esc(email||'—')}<br><strong>Date :</strong> ${esc(when)}<br><strong>Motif :</strong> ${esc(reason||'—')}</div></div><div class="user-actions password-request-actions"><span class="badge orange">À traiter</span><button class="btn light" type="button" data-request-id="${esc(x.id)}" data-email="${esc(email)}" onclick="generateSbiPasswordResetLink(this)" ${email?'':'disabled title="Adresse email introuvable dans la demande"'}>↻ Réinitialiser le mot de passe</button><button class="btn light" type="button" onclick="resolvePasswordRequest('${esc(x.id)}')">Marquer traité</button><span class="sbi-reset-inline-status" data-reset-status role="status" aria-live="polite"></span></div></div>`;
    }).join(''):'<div class="empty">Aucune demande de changement de mot de passe.</div>';
  }catch(e){box.innerHTML=`<div class="notice red">Erreur : ${esc(friendlySupabaseError(e))}</div>`}
}
async function resolvePasswordRequest(id){
  if(!requireAdmin())return;
  if(!id)return;
  if(!confirm('Marquer cette demande comme traitée et la retirer de la liste ?'))return;
  const {error}=await supabaseClient.from('maintenance').delete().eq('id',id).eq('type','Demande changement mot de passe');
  if(error){alert('Erreur : '+friendlySupabaseError(error));return}
  await loadPasswordRequests();
}


function statusClass(v){const s=normalizeStatus(v);return s==='en stock'?'status-stock':s==='livre'?'status-delivered':s.includes('reserve')?'status-reserved':s.includes('modification production')?'status-modification':s.includes('preparation')?'status-preparation':s.includes('pret a livrer')?'status-ready':s.includes('bloque')||s.includes('non conforme')?'status-blocked':s.includes('fabrication')?'status-fabrication':''}
function isDelivered(c){return normalizeStatus(c?.status)==='livre'}
const AUTO_WORKFLOW_FORWARD={
  'en fabrication':'En stock',
  'en stock':'Réservé',
  'reserve':'Modification production',
  'modification production':'Préparation livraison',
  'preparation livraison':'Prêt à livrer',
  'pret a livrer':'Livré'
};
function statusFromStock(stock,client=''){if(String(client||'').trim())return 'Réservé';return normalizeStatus(stock)==='fabrication'?'En fabrication':(String(stock||'').trim()?'En stock':'En fabrication');}
function deliveryDateAfterStatusEdit(old,nextStatus,requestedDate){
  // When an already-delivered forklift returns to an earlier workflow stage,
  // clear its effective delivery date instead of retaining a stale delivery.
  if(old&&normalizeStatus(old.status)==='livre'&&normalizeStatus(nextStatus)!=='livre')return null;
  return String(requestedDate||'').trim()||String(old?.delivery_date||'').trim()||null;
}
function automaticStatusForChariot(old,p){
  if(!old)return statusFromStock(p.stock,p.client);
  const oldStatus=normalizeStatus(old.status),stock=normalizeStatus(p.stock),client=String(p.client||'').trim();
  if(['preparation livraison','pret a livrer','livre','bloque / non conforme'].includes(oldStatus))return old.status;
  if(oldStatus==='reserve'&&!client&&!getDeliveryPlan(old.qr_id))return stock==='fabrication'?'En fabrication':(p.stock?'En stock':old.status);
  if(oldStatus==='en stock'&&client)return 'Réservé';
  if(oldStatus==='en fabrication'&&stock!=='fabrication'&&p.stock)return 'En stock';
  if(oldStatus==='en fabrication'&&client)return 'Réservé';
  return old.status||statusFromStock(p.stock,p.client);
}
async function transitionChariotStatus(qrId,nextStatus,reason='',options={}){
  if(!requireValidLicense())return false;
  if(!currentUser){alert('Connexion requise.');return false}
  const c=CHARIOTS.find(x=>String(x.qr_id)===String(qrId));
  if(!c){alert('Chariot introuvable.');return false}
  const from=normalizeStatus(c.status),to=normalizeStatus(nextStatus);
  if(from===to)return true;
  // Delivery takes precedence: special equipment is forced to STOCK1 / Prêt à livrer only before delivery.
  if(isSbiHandlingEquipment(c.engine)&&to!=='livre'){
    const fixedPayload={stock:'STOCK1',status:'Prêt à livrer',updated_at:new Date().toISOString()};
    const {error}=await supabaseClient.from('chariots').update(fixedPayload).eq('qr_id',qrId);
    if(error){alert('Erreur : '+friendlySupabaseError(error));return false;}
    Object.assign(c,fixedPayload);
    alert('Les GERBEURS et TRANSPALETTES restent toujours en STOCK1 avec le statut « Prêt à livrer ».');
    return false;
  }
  if(to==='livre'||to==='pret a livrer')return false; // Handled by sbiCommitSteps.

  const blockedRecovery=from==='bloque / non conforme'&&isAdmin()&&['en stock','reserve'].includes(to);
  if(!isAdmin()&&['reserve','preparation livraison','pret a livrer'].includes(to)){alert('Cette action est réservée à l’administrateur.');return false}
  if(!(from==='reserve'&&to==='preparation livraison')&&AUTO_WORKFLOW_FORWARD[from]!==nextStatus&&!(isAdmin()&&to==='bloque / non conforme')&&!blockedRecovery){alert(`Transition non autorisée : ${c.status||'—'} → ${nextStatus}.`);return false}
  if(from==='bloque / non conforme'&&!blockedRecovery){alert('Un chariot bloqué doit être réintégré au stock par un administrateur.');return false}
  const now=new Date(),updatedAt=now.toISOString(),payload={status:nextStatus,updated_at:updatedAt};
  // Workflow: dès qu'un chariot atteint Préparation livraison ou Prêt à livrer,
  // son emplacement de stock devient automatiquement STOCK1.
  if(to==='en fabrication'||to==='modification production')payload.stock='FABRICATION';
  else if(to==='en stock'&&(from==='en fabrication'||(from==='bloque / non conforme'&&normalizeStatus(c.stock)==='fabrication')))payload.stock='STOCK1';
  else if(to==='preparation livraison'||to==='pret a livrer')payload.stock='STOCK1';
  if(from==='livre'&&to!=='livre')payload.delivery_date=null;
  // Keep the modification timestamp consistent for every workflow transition.
  payload.updated_at=now.toISOString();
  let change=supabaseClient.from('chariots').update(payload).eq('qr_id',qrId).eq('status',c.status);
  if(c.updated_at)change=change.eq('updated_at',c.updated_at);
  const {error,data}=await change.select('id').maybeSingle();
  if(error||!data){alert(error?friendlySupabaseError(error):'Fiche modifiée. Actualisez la page.');return false}
  try{
    const log=await supabaseClient.from('maintenance').insert({qr_id:qrId,date:localISODateGlobal(now),technicien:getUserDisplayName(),type:'Statut',travaux:(reason?reason+' · ':'')+c.status+' → '+nextStatus,created_by:currentUser.id});
    if(log.error)throw log.error;
  }catch(e){alert('Statut enregistré. Historique complémentaire indisponible.')}
  Object.assign(c,payload);
  if(['reserve','livre'].includes(to)&&String(c.client||'').trim()){
    const commercial=getSbiCommercialName();
    if(commercial){
      try{const existing=await getChariotCommercial(qrId);if(!existing.row)await saveChariotCommercial(qrId,commercial,'Attribution automatique lors du passage au statut '+nextStatus)}catch(e){console.warn('Attribution commerciale automatique impossible',e)}
    }
  }
  return true;
}

function isSbiHandlingEquipment(value){return ['GERBEUR ÉLECTRIQUE','GERBEUR MAIN CENTRE','TRANSPALETTE'].includes(String(value||'').trim().toLocaleUpperCase('fr'));}
const SBI_STANDARD_ENGINE_CAPACITY_CHOICES=Object.freeze({'3T':['ISUZU','XINCHAI','GPL'],'3.8T':['MITSUBISHI','XINCHAI','ÉLECTRIQUE'],'5T':['MITSUBISHI'],'3.5T (TT)':['YANMAR'],'7T':['ISUZU']});
function normalizeSbiChassis(value){const chassis=String(value||'').trim().toLocaleUpperCase('fr');if(!chassis||chassis==='G')return '';return chassis.startsWith('G')?chassis:'G'+chassis;}
function sbiCapacityKey(value){
  const raw=norm(value).replace(/\s+/g,'').replace(',','.');
  const m=raw.match(/^(\d+(?:\.\d+)?)(T|KG)?$/);
  return m ? String(Number(m[1])*(m[2]==='KG'?1:1000))+'KG' : raw;
}
function sbiMachineKey(c){
  const engine=norm(c?.engine);
  if(isSbiHandlingEquipment(c?.engine)){
    const serial=norm(c.serial_number);
    return serial ? JSON.stringify(['serial',serial]) : '';
  }
  const chassis=norm(normalizeSbiChassis(c?.chassis));
  return chassis && engine ? JSON.stringify(['forklift',chassis,engine,sbiCapacityKey(c.capacity)]) : '';
}
function findSbiDuplicate(candidate,original,inventory=CHARIOTS){
  const key=sbiMachineKey(candidate);
  // Existing historical collisions must not block unrelated edits.
  if(!key || (original && key===sbiMachineKey(original)))return null;
  const serialOnly=isSbiHandlingEquipment(candidate.engine);
  return inventory.find(c=>(!original || String(c.qr_id)!==String(original.qr_id)) &&
    (serialOnly ? norm(c.serial_number)===norm(candidate.serial_number) : sbiMachineKey(c)===key));
}
function sbiFormMatch(candidate,original,inventory=CHARIOTS){
  const first=findSbiDuplicate(candidate,original,inventory);
  const key=sbiMachineKey(candidate);
  if(!key || isSbiHandlingEquipment(candidate.engine) || (original && key===sbiMachineKey(original)))return {duplicate:first};
  // Ajout direct allows the engine to be omitted. Only consider an unambiguous chassis.
  const chassis=norm(normalizeSbiChassis(candidate.chassis));
  const capacity=sbiCapacityKey(candidate.capacity);
  const rows=inventory.filter(c=>(!original || String(c.qr_id)!==String(original.qr_id)) &&
    norm(normalizeSbiChassis(c.chassis))===chassis && (!capacity || !sbiCapacityKey(c.capacity) || sbiCapacityKey(c.capacity)===capacity));
  const incomplete=original && norm(original.client) && rows.find(c=>!norm(c.engine) && normalizeStatus(c.stock)==='preparation sortie');
  if(incomplete && rows.length>1)return {duplicate:first||incomplete};
  const matches=incomplete?[incomplete]:rows.filter(c=>norm(c.engine)===norm(candidate.engine));
  if(!matches.length)return {};
  const blocked=matches.find(c=>!isStock(c) || normalizeStatus(c.stock)==='fabrication' || c.assigned_from);
  if(blocked || matches.length!==1)return {duplicate:blocked||first};
  return {available:matches[0]};
}
// Recheck identities on save. Never fall back to cached data for this check.
async function readSbiMachineIdentities(){
  return readSbiPages((first)=>supabaseClient.from('chariots')
    .select('qr_id,chassis,engine,capacity,serial_number,status,stock,client,assigned_from',first?{count:'exact'}:{})
    .order('qr_id',{ascending:true}));
}
function chariotReference(c){return isSbiHandlingEquipment(c?.engine)?(String(c?.serial_number||'').trim()||String(c?.qr_id||'—')):(String(c?.chassis||'').trim()||String(c?.qr_id||'—'))}
function setupEquipmentTypeFields(){
  const form=document.getElementById('chariotForm');if(!form)return;
  const model=form.querySelector('[name="engine"]'),equipmentType=form.querySelector('[name="equipment_type"]'),capacity=form.querySelector('[name="capacity"]'),height=form.querySelector('[name="lifting_height"]'),color=form.querySelector('[name="color"]'),chassis=form.querySelector('[name="chassis"]');
  const modelLabel=model?.closest('.field')?.querySelector('label');
  const wrappers={chassis:document.getElementById('chassisFieldWrap'),serialNumber:document.getElementById('serialNumberFieldWrap'),color:document.getElementById('colorFieldWrap'),engineNumber:document.getElementById('engineNumberFieldWrap'),fork:document.getElementById('forkFieldWrap'),mast:document.getElementById('mastFieldWrap'),tire:document.getElementById('tireFieldWrap'),height:document.getElementById('heightFieldWrap')};
  if(!model||!capacity||!height)return;
  if(chassis&&!chassis.dataset.g6PrefixReady){chassis.dataset.g6PrefixReady='1';const applyPrefix=()=>{const next=normalizeSbiChassis(chassis.value);if(chassis.value!==next)chassis.value=next;updateSaveButtonState()};chassis.addEventListener('blur',applyPrefix);chassis.addEventListener('change',applyPrefix);}
  const standardThermalEngines=['ISUZU','MITSUBISHI','XINCHAI','YANMAR','CUMMINS','GPL'],standardElectricEngines=['ÉLECTRIQUE','GERBEUR ÉLECTRIQUE','GERBEUR MAIN CENTRE','TRANSPALETTE'];
  const setModelOptions=(current,capacityValue=capacity.value)=>{const constrained=SBI_STANDARD_ENGINE_CAPACITY_CHOICES[String(capacityValue||'').trim()],thermal=constrained?constrained.filter(v=>standardThermalEngines.includes(v)):standardThermalEngines,electric=constrained?constrained.filter(v=>standardElectricEngines.includes(v)):standardElectricEngines,wanted=String(current||model.value||''),selected=thermal.includes(wanted)||electric.includes(wanted)?wanted:'';model.innerHTML='<option value="">Choisir...</option>'+(thermal.length?'<optgroup label="Thermique">'+thermal.map(v=>'<option value="'+v+'">'+v+'</option>').join('')+'</optgroup>':'')+(electric.length?'<optgroup label="Électrique">'+electric.map(v=>'<option value="'+v+'">'+v+'</option>').join('')+'</optgroup>':'');model.value=selected;};
  const standardCapacity=['1.8T','2.5T','3T','3.8T','4T','3.5T (TT)','5T','7T','10T','12T'],standardHeights=['3M','4M','4.3M','4.5M','6M','18M'];
  const setOptions=(el,values,current)=>{const wanted=String(current||el.value||''),selected=values.includes(wanted)?wanted:'';el.innerHTML='<option value="">Choisir...</option>'+values.map(v=>'<option value="'+v+'">'+v+'</option>').join('');el.value=selected;};
  const syncCategoryFromModel=()=>{
    const type=String(model.value||'').trim().toLocaleUpperCase('fr');
    if(type==='TRANSPALETTE')equipmentType.value='TRANSPALETTE';
    else if(type==='GERBEUR ÉLECTRIQUE'||type==='GERBEUR MAIN CENTRE')equipmentType.value='GERBEUR';
  };
  const update=()=>{
    const type=String(model.value||'').trim().toLocaleUpperCase('fr'),category=String(equipmentType?.value||'').trim().toLocaleUpperCase('fr'),telehandler=category==='CHARIOT TÉLESCOPIQUE',special=isSbiHandlingEquipment(type),trans=type==='TRANSPALETTE',mainCentre=type==='GERBEUR MAIN CENTRE';
    if(modelLabel)modelLabel.textContent=special?'Modèle':'Type moteur';
    Object.values(wrappers).forEach(el=>{if(el)el.style.display=special?'none':''});
    // Le numéro de série reste visible pour les gerbeurs et transpalettes.
    if(special&&wrappers.serialNumber)wrappers.serialNumber.style.display='';
    if(telehandler){model.innerHTML='<option value="CUMMINS">CUMMINS</option>';model.value='CUMMINS';setOptions(capacity,['4T'],'4T');setOptions(height,['18M'],'18M');if(color)setOptions(color,['Rouge'],'Rouge');}
    else if(!special){setOptions(capacity,standardCapacity,capacity.value);setModelOptions(model.value,capacity.value);setOptions(height,standardHeights,height.value);if(color)setOptions(color,['Jaune','Orange','Rouge','Vert','Gris'],color.value);}
    else{
      if(wrappers.engineNumber)wrappers.engineNumber.style.display='none';if(wrappers.fork)wrappers.fork.style.display='none';if(wrappers.mast)wrappers.mast.style.display='none';if(wrappers.tire)wrappers.tire.style.display='none';
      if(wrappers.height)wrappers.height.style.display=trans?'none':'';
      if(trans){height.value='';setOptions(capacity,['1.5T','2T'],capacity.value);}
      else if(mainCentre){setOptions(capacity,['1.5T'],'1.5T');setOptions(height,['3.5M'],'3.5M');capacity.value='1.5T';height.value='3.5M';}
      else{setOptions(capacity,['1.5T','2T'],capacity.value);const allowed=capacity.value==='2T'?['3.5M','4M']:capacity.value==='1.5T'?['3M','3.5M']:['3M','3.5M','4M'];setOptions(height,allowed,height.value);}
      ['chassis','color','engine_number','fork_dimension','mast_type','tire_type'].forEach(k=>{const el=form.querySelector('[name="'+k+'"]');if(el)el.value='';});
    }
    updateSaveButtonState();
  };
  model.addEventListener('change',()=>{syncCategoryFromModel();update();});
  equipmentType?.addEventListener('change',()=>{
    const category=String(equipmentType.value||'').trim().toLocaleUpperCase('fr');
    if(category==='GERBEUR'&&!['GERBEUR ÉLECTRIQUE','GERBEUR MAIN CENTRE'].includes(String(model.value||'').trim().toLocaleUpperCase('fr')))model.value='GERBEUR ÉLECTRIQUE';
    else if(category==='TRANSPALETTE')model.value='TRANSPALETTE';
    else if(category!=='GERBEUR'&&isSbiHandlingEquipment(model.value))model.value='';
    model.dispatchEvent(new Event('change',{bubbles:true}));
  });
  capacity.addEventListener('change',update);syncCategoryFromModel();update();
}

function setupAutomaticHeightMastField(){
  const heightEl=document.querySelector('[name="lifting_height"]');
  const mastEl=document.querySelector('[name="mast_type"]');
  const modelEl=document.querySelector('[name="engine"]');
  if(!heightEl||!mastEl||heightEl.dataset.mastRuleReady==='1')return;
  heightEl.dataset.mastRuleReady='1';
  const applySuggestion=()=>{
    if(isSbiHandlingEquipment(modelEl?.value)){mastEl.value='';delete mastEl.dataset.autoMast;updateSaveButtonState();return;}
    const h=normalizeHeightValue(heightEl.value);
    const suggested=(h==='3m'||h==='4m')?'DUPLEX':(['4.3m','4.5m','6m'].includes(h)?'TRIPLEX':'');
    // The rule provides a default suggestion, but the admin/user may override it manually.
    // Only replace the value automatically when it is empty or was previously auto-filled.
    if(suggested && (!String(mastEl.value||'').trim() || mastEl.dataset.autoMast==='1')){
      mastEl.value=suggested;
      mastEl.dataset.autoMast='1';
    }else if(!h && (!String(mastEl.value||'').trim() || mastEl.dataset.autoMast==='1')){
      mastEl.value='';
      delete mastEl.dataset.autoMast;
    }
    mastEl.disabled=false;
    mastEl.title=suggested
      ? `Suggestion automatique : ${suggested}. Vous pouvez modifier le type de mât.`
      : 'Vous pouvez choisir ou modifier le type de mât.';
  };
  const markManualAndKeep=()=>{
    delete mastEl.dataset.autoMast;
    mastEl.title='Type de mât modifié manuellement.';
    updateSaveButtonState();
  };
  const normalizeHeight=()=>{
    const v=String(heightEl.value||'').trim().toUpperCase();
    if(['3M','4M','4.3M','4.5M','6M'].includes(v))heightEl.value=v;
    applySuggestion();
    updateSaveButtonState();
  };
  heightEl.addEventListener('change',normalizeHeight);
  mastEl.addEventListener('change',markManualAndKeep);
  modelEl?.addEventListener('change',applySuggestion);
  applySuggestion();
}
function normalizeHeightValue(v){
  return String(v||'').trim().toLowerCase().replace(/\s+/g,'');
}
function setupAutomaticStatusField(old,showroomCreate=false){
  const display=document.getElementById('statusDisplay'),hidden=document.getElementById('statusAuto');if(!display||!hidden)return;
  const stockEl=document.querySelector('[name="stock"]'),clientEl=document.querySelector('[name="client"]');
  const syncNewStatus=()=>{if(old)return;const special=isSbiHandlingEquipment(document.querySelector('[name="engine"]')?.value);if(special){if(stockEl)stockEl.value='STOCK1';display.value='Prêt à livrer';hidden.value='Prêt à livrer';return;}const client=String(clientEl?.value||'').trim();const value=showroomCreate?'En stock':client?'Réservé':statusFromStock(stockEl?.value||'','');display.value=value;hidden.value=value;};
  const stock=stockEl?.value||'',client=clientEl?.value||'',specialNew=!old&&isSbiHandlingEquipment(document.querySelector('[name="engine"]')?.value),value=String(old?.status||(specialNew?'Prêt à livrer':showroomCreate?'En stock':statusFromStock(stock,client)));
  if(specialNew&&stockEl)stockEl.value='STOCK1';
  display.value=value;hidden.value=value;
  const syncStockForStatus=()=>{const st=normalizeStatus(display.value);if(st==='en fabrication'||st==='modification production'){if(stockEl)stockEl.value='FABRICATION';stockEl.dataset.forcedByStatus='1';}else if(st==='preparation livraison'||st==='pret a livrer'){if(stockEl)stockEl.value='STOCK1';stockEl.dataset.forcedByStatus='1';}else if(stockEl?.dataset.forcedByStatus==='1'){delete stockEl.dataset.forcedByStatus;}};
  syncStockForStatus();
  if(!isAdmin()){display.disabled=true;display.title='Statut géré automatiquement par le workflow.';}
  else{display.disabled=false;display.title=showroomCreate?'Chariot créé pour un showroom : statut initial En stock.':'Le nom du client impose « Réservé » pour un nouveau chariot.';display.addEventListener('change',()=>{if(!old&&String(clientEl?.value||'').trim()&&!showroomCreate){display.value='Réservé';hidden.value='Réservé';return;}hidden.value=display.value;syncStockForStatus();});}
  clientEl?.addEventListener('input',()=>{if(!old){syncNewStatus();if(showroomCreate&&!isSbiHandlingEquipment(document.querySelector('[name="engine"]')?.value)){display.value='En stock';hidden.value='En stock';}syncStockForStatus();}});
  document.querySelector('[name="engine"]')?.addEventListener('change',()=>{if(!old){syncNewStatus();syncStockForStatus();}});
  stockEl?.addEventListener('change',()=>{if(!old){syncNewStatus();syncStockForStatus();}const st=normalizeStatus(display.value);if(st==='en fabrication'||st==='modification production')stockEl.value='FABRICATION';else if(st==='preparation livraison'||st==='pret a livrer')stockEl.value='STOCK1';});
}
function renderWorkflowAction(c,planned){
  const b=document.getElementById('workflowAction');if(!b)return;
  b.style.display='none';b.onclick=null;b.textContent='';b.className='btn';
  if(!isAdmin())return;
  const st=normalizeStatus(c.status),id=String(c.qr_id||'');
  if(st==='livre'){b.textContent='Consulter le dossier';b.style.display='inline-flex';b.onclick=()=>document.querySelector('.fv-tabs button:nth-child(3)')?.click()||document.querySelector('#sxMachine')?.scrollIntoView()}
  else if(st==='en fabrication'){b.textContent='Terminer la production';b.style.display='inline-flex';b.title='Confirmer le passage en stock 1.';b.onclick=async()=>{b.disabled=true;try{const ok=await performWorkflowAction(id,'stock');if(ok)location.reload()}finally{b.disabled=false}}}
  else if(st==='en stock'){b.textContent=String(c.client||'').trim()?'Réserver':'Affecter un client';b.style.display='inline-flex';b.title='Le statut devient automatiquement « Réservé » lorsqu’un client est renseigné.';b.onclick=()=>location.href='nouveau-chariot.html?id='+encodeURIComponent(id)}
  else if(st==='reserve'){b.textContent='Préparer la livraison';b.style.display='inline-flex';b.title='Préparer sans modification de production.';b.onclick=async()=>{if(await performWorkflowAction(id,'prepare'))location.reload()};
    const other=document.createElement('button');other.type='button';other.className='btn light';other.textContent='Modifier en production';other.onclick=()=>startModificationFromDetail(id);b.after(other)}
  else if(st==='modification production'){b.textContent='Modification terminée';b.style.display='inline-flex';b.className='btn save-ready workflow-preparation-action';b.title='Transférer le chariot vers Préparation livraison.';b.onclick=()=>finishModificationFromDetail(id)}
  else if(st==='preparation livraison'){b.textContent='Vérifier et marquer prêt';b.style.display='inline-flex';b.title='Marquer la préparation comme terminée.';b.onclick=()=>markReadyToDeliver(id)}
  else if(st==='pret a livrer'&&isAdmin()){b.textContent='Livrer';b.style.display='inline-flex';b.title='Réservé à l’administrateur.';b.onclick=async()=>{try{const ok=await performWorkflowAction(id,'deliver');if(ok&&!window.sbiPrintRedirect)location.reload()}catch(error){console.error('Livraison impossible',error);alert('Livraison impossible : '+friendlySupabaseError(error))}}}
  else if(st==='bloque / non conforme'){b.textContent='Réintégrer au stock';b.style.display='inline-flex';b.title='Réservé à l’administrateur, après vérification de l’état physique.';b.onclick=async()=>{const ok=await performWorkflowAction(id,'recover-blocked');if(ok)location.reload()}}
}
async function startModificationFromDetail(qrId){if(!requireAdmin())return;const ok=await performWorkflowAction(qrId,'start-modification');if(ok)location.reload();}
async function finishModificationFromDetail(qrId){if(!requireAdmin())return;const ok=await performWorkflowAction(qrId,'finish-modification');if(ok)location.reload();}
async function workflowPrepareFromDetail(qrId){return finishModificationFromDetail(qrId)}
async function markReadyToDeliver(qrId){
  if(await performWorkflowAction(qrId,'ready'))location.reload();
}
function getDeliveryPlan(qrId){return DELIVERY_PLANS.find(p=>String(p.qr)===String(qrId))||null}
function readCachedDeliveryPlans(){try{const raw=localStorage.getItem(DELIVERY_PLAN_KEY+currentUser?.id);const plans=raw?JSON.parse(raw):[];return Array.isArray(plans)?plans:[]}catch(e){return []}}
function cacheDeliveryPlans(plans){try{localStorage.setItem(DELIVERY_PLAN_KEY+currentUser?.id,JSON.stringify(plans||[]))}catch(e){}}
function parseDeliveryEvent(row){
  try{
    const payload=JSON.parse(String(row?.travaux||'{}'));
    if(!payload||!payload.qr)return null;
    return {eventId:row.id,actualDate:payload.actualDate,actualTime:payload.actualTime,plannedTime:payload.plannedTime,groupId:payload.groupId,source:payload.source,agendaId:payload.agendaId,id:String(payload.id||row.id),qr:String(payload.qr),date:String(payload.date||row.date||''),time:String(payload.time||''),driver:String(payload.driver||''),destination:String(payload.destination||''),note:String(payload.note||''),created_at:row.created_at||'',created_by:row.created_by||null};
  }catch(e){
    return null;
  }
}
// Read a stable, chronological event stream, even when the API caps each page.
async function readSbiScheduleEvents(types){
  return readSbiPages(first=>supabaseClient.from('maintenance')
    .select('id,qr_id,date,technicien,type,travaux,created_at,created_by',first?{count:'exact'}:{})
    .in('type',types).order('created_at',{ascending:true}).order('id',{ascending:true}));
}
async function readSbiPages(makeQuery){
  const rows=[];
  const size=1000;
  let total;
  do{
    const start=rows.length;
    const query=makeQuery(start===0).range(start,start+size-1);
    const {data,error,count}=await withTimeout(query,10000);
    if(error)throw error;
    if(start===0)total=count;
    if(!data?.length){
      if(start<total)throw new Error('Lecture incomplète. Réessayez.');
      break;
    }
    rows.push(...data);
  }while(total==null || rows.length<total);
  return rows;
}
async function loadDeliveryPlans(){
  // Browser cache is only a fallback for reads. Never replay it into the shared journal.
  const data=await readSbiScheduleEvents(DELIVERY_PLAN_TYPES);
  const map=new Map();
  for(const row of data||[]){
    const payload=parseDeliveryEvent(row);
    if(!payload)continue;
    if(String(row.type)==='Annulation planification livraison'){
      map.delete(payload.id);
    }else{
      map.set(payload.id,payload);
    }
  }
  DELIVERY_PLANS=[...map.values()].filter(p=>p.date&&p.qr);
  cacheDeliveryPlans(DELIVERY_PLANS);

  return DELIVERY_PLANS;
}
function formatPlannedDate(iso){if(!iso)return '—';try{return parseLocalDate(iso).toLocaleDateString('fr-FR',{day:'2-digit',month:'2-digit',year:'numeric'})}catch(e){return iso}}
function parseLocalDate(iso){const [y,m,d]=String(iso).split('-').map(Number);return new Date(y||2000,(m||1)-1,d||1)}
function localISODateGlobal(d=new Date()){const y=d.getFullYear(),m=String(d.getMonth()+1).padStart(2,'0'),day=String(d.getDate()).padStart(2,'0');return `${y}-${m}-${day}`}
function isStock(c){const location=normalizeStatus(c.stock);return normalizeStatus(c.status)==='en stock'&&location!=='showroom'&&location!=='transfert showroom'&&!location.startsWith('stock showroom')&&!String(c.client||'').trim()}
function compactWorkflowHtml(c){
  const st=normalizeStatus(c?.status);
  const order={'en stock':0,'reserve':1,'modification production':2,'preparation livraison':3,'pret a livrer':4,'livre':5};
  const current=order[st]??-1;
  const steps=['En stock','Réservé','Modification','Préparation','Prêt à livrer','Livré'];
  return `<div class="mobile-chariot-workflow" aria-label="Workflow ${esc(c?.status||'—')}">${steps.map((short,i)=>{
    const state=i<current?'complete':i===current?'current':'pending';
    return `<div class="mobile-workflow-step ${state}"><span class="mobile-workflow-dot">${state==='complete'?'✓':i+1}</span><span>${esc(short)}</span></div>`;
  }).join('')}</div>`;
}

// Render row-action menus in the document body so table overflow cannot clip them.
function closeSbiRowMenu(menu){
  if(!menu)return;
  menu.__sbiRowObserver?.disconnect();
  menu.__sbiRowObserver=null;
  menu.open=false;
  const panel=menu.__sbiPortaledPanel||menu.querySelector(':scope > .sbi-row-menu-panel');
  if(menu.__sbiPanelOrigin&&panel&&panel.parentNode===document.body){
    const origin=menu.__sbiPanelOrigin;
    if(origin.parent)origin.parent.insertBefore(panel,origin.next&&origin.next.parentNode===origin.parent?origin.next:null);
  }
  if(panel)panel.style.cssText='';
  menu.__sbiPortaledPanel=null;
  menu.__sbiPanelOrigin=null;
}
if(!window.__SBI_ROW_MENU_PORTAL_BOUND){
  window.__SBI_ROW_MENU_PORTAL_BOUND=true;
  function positionSbiRowMenu(menu){
    const panel=menu && menu.__sbiPortaledPanel;
    const summary=menu && menu.querySelector(':scope > summary');
    if(!panel||!summary)return;
    const anchor=summary.getBoundingClientRect();
    const margin=12,gap=6;
    const maxHeight=Math.max(120,window.innerHeight-margin*2);
    panel.style.position='fixed';
    panel.style.zIndex='2147483000';
    panel.style.maxHeight=maxHeight+'px';
    panel.style.overflowY='auto';
    panel.style.overflowX='hidden';
    panel.style.boxSizing='border-box';
    panel.style.width='max-content';
    panel.style.minWidth=Math.min(240,window.innerWidth-margin*2)+'px';
    panel.style.maxWidth=(window.innerWidth-margin*2)+'px';
    panel.style.right='auto';
    panel.style.bottom='auto';
    const panelHeight=panel.offsetHeight;
    const spaceBelow=window.innerHeight-anchor.bottom-margin;
    const spaceAbove=anchor.top-margin;
    let top;
    if(spaceBelow>=panelHeight+gap||spaceBelow>=spaceAbove){
      top=Math.min(anchor.bottom+gap,window.innerHeight-margin-panelHeight);
    }else{
      top=Math.max(margin,anchor.top-gap-panelHeight);
    }
    const width=Math.min(Math.max(panel.offsetWidth,210),window.innerWidth-margin*2);
    let left=anchor.right-width;
    left=Math.max(margin,Math.min(left,window.innerWidth-margin-width));
    panel.style.top=top+'px';
    panel.style.left=left+'px';
    panel.style.right='auto';
  }
  document.addEventListener('toggle',event=>{
    const menu=event.target;
    if(!menu.matches?.('details.sbi-row-menu'))return;
    const panel=menu.__sbiPortaledPanel||menu.querySelector(':scope > .sbi-row-menu-panel');
    if(!panel)return;
    if(menu.open){
      // Only one row-action popup should be visible at a time.
      document.querySelectorAll('details.sbi-row-menu[open]').forEach(other=>{
        if(other!==menu)closeSbiRowMenu(other);
      });
      if(!menu.__sbiPanelOrigin){
        menu.__sbiPanelOrigin={parent:panel.parentNode,next:panel.nextSibling};
      }
      menu.__sbiPortaledPanel=panel;
      if(panel.parentNode!==document.body)document.body.appendChild(panel);
      // A fleet refresh can replace the row while its panel is still in body.
      if(!menu.__sbiRowObserver){
        menu.__sbiRowObserver=new MutationObserver(()=>{
          if(!menu.isConnected)closeSbiRowMenu(menu);
        });
        menu.__sbiRowObserver.observe(document.body,{childList:true,subtree:true});
      }
      requestAnimationFrame(()=>positionSbiRowMenu(menu));
    }else{
      closeSbiRowMenu(menu);
    }
  },true);
  window.addEventListener('resize',()=>{
    document.querySelectorAll('details.sbi-row-menu[open]').forEach(positionSbiRowMenu);
  },{passive:true});
  window.addEventListener('scroll',event=>{
    document.querySelectorAll('details.sbi-row-menu[open]').forEach(menu=>{
      if(menu.__sbiPortaledPanel&&!menu.__sbiPortaledPanel.contains(event.target))closeSbiRowMenu(menu);
    });
  },true);
}

// Close row-action menus on outside pointer interaction or Escape.
// The menu panel is portaled to <body>, so check both its <details> and panel.
if(!window.__SBI_ROW_MENU_OUTSIDE_CLICK_BOUND){
  window.__SBI_ROW_MENU_OUTSIDE_CLICK_BOUND=true;
  const closeSbiRowMenus=()=>{
    document.querySelectorAll('details.sbi-row-menu[open]').forEach(closeSbiRowMenu);
  };
  const closeIfOutside=event=>{
    document.querySelectorAll('details.sbi-row-menu[open]').forEach(menu=>{
      const panel=menu.__sbiPortaledPanel||menu.querySelector(':scope > .sbi-row-menu-panel');
      if(!menu.contains(event.target)&&!(panel&&panel.contains(event.target)))closeSbiRowMenu(menu);
    });
  };
  document.addEventListener('pointerdown',closeIfOutside,true);
  document.addEventListener('click',closeIfOutside,true);
  document.addEventListener('click',event=>{
    if(event.target.closest?.('.sbi-row-menu-panel > :is(a,button:not(:disabled))'))closeSbiRowMenus();
  },true);
  document.addEventListener('keydown',event=>{
    if(event.key!=='Escape'&&event.key!=='Tab')return;
    const menu=document.querySelector('details.sbi-row-menu[open]');
    if(!menu)return;
    const summary=menu.querySelector('summary');
    const panel=menu.__sbiPortaledPanel;
    if(event.key==='Escape'){
      closeSbiRowMenu(menu);
      summary.focus({preventScroll:true});
    }else if(panel){
      // The panel lives at the end of body, outside the row's normal tab order.
      const items=panel.querySelectorAll('a,button:enabled');
      if(event.target===summary&&!event.shiftKey){
        event.preventDefault();items[0]?.focus();
      }else if(event.target===summary||(event.target===items[0]&&event.shiftKey)||
               (event.target===items[items.length-1]&&!event.shiftKey)){
        if(event.target===items[0]&&event.shiftKey)event.preventDefault();
        closeSbiRowMenu(menu);
        summary.focus({preventScroll:true});
      }
    }
  },true);
}

function ensureSbiFleetTableActionStyles(){
  document.getElementById('sbi-fleet-table-action-styles-v2')?.remove();
  document.getElementById('sbi-fleet-table-action-styles-v3')?.remove();
  const style=document.createElement('style');
  style.id='sbi-fleet-table-action-styles-v3';
  style.textContent=`
    .sbi-fleet-secondary-search{display:block!important;width:100%!important;max-width:none!important;min-width:0!important;height:44px!important;box-sizing:border-box!important;padding:0 14px 0 42px!important;border:1px solid #dce3e9!important;border-radius:10px!important;background:#fff!important;color:#334155!important;font:400 14px Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif!important}
    .sbi-fleet-summary #stockCount,.sbi-fleet-summary #deliveredCount{margin:0!important;font-size:13px!important;font-weight:700!important;color:#455564!important}
    .sbi-fleet-directory-card .sbi-filter-content{padding:14px 16px!important}

    /* Mobile table columns must scroll, never squeeze into overlapping text. */
    .chariot-table-wrap.sbi-fleet-table-wrap{display:block!important;width:100%!important;max-width:100%!important;min-width:0!important;overflow-x:auto!important;overflow-y:hidden!important;-webkit-overflow-scrolling:touch!important;overscroll-behavior-x:contain!important;touch-action:pan-x pan-y!important}
    .chariot-data-table.sbi-fleet-table{display:table!important;width:max-content!important;min-width:100%!important;max-width:none!important;table-layout:auto!important;border-collapse:separate!important;border-spacing:0!important}
    .chariot-data-table.sbi-fleet-table th,.chariot-data-table.sbi-fleet-table td{box-sizing:border-box!important;display:table-cell!important;overflow:hidden!important;text-overflow:ellipsis!important;vertical-align:middle!important;white-space:nowrap!important}
    .chariot-data-table.sbi-fleet-table th[data-fleet-column="reference"],.chariot-data-table.sbi-fleet-table td[data-fleet-column="reference"]{width:155px!important;min-width:155px!important}.chariot-data-table.sbi-fleet-table th[data-fleet-column="reference"],.chariot-data-table.sbi-fleet-table td[data-fleet-column="reference"]{width:118px!important;min-width:118px!important;max-width:118px!important}
    .chariot-data-table.sbi-fleet-table th[data-fleet-column="qr"],.chariot-data-table.sbi-fleet-table td[data-fleet-column="qr"]{width:105px!important;min-width:105px!important}
    .chariot-data-table.sbi-fleet-table th[data-fleet-column="serial"],.chariot-data-table.sbi-fleet-table td[data-fleet-column="serial"]{width:105px!important;min-width:105px!important}
    .chariot-data-table.sbi-fleet-table th[data-fleet-column="engine_number"],.chariot-data-table.sbi-fleet-table td[data-fleet-column="engine_number"]{width:130px!important;min-width:130px!important}
    .chariot-data-table.sbi-fleet-table th[data-fleet-column="engine"],.chariot-data-table.sbi-fleet-table td[data-fleet-column="engine"]{width:110px!important;min-width:110px!important}
    .chariot-data-table.sbi-fleet-table th[data-fleet-column="client"],.chariot-data-table.sbi-fleet-table td[data-fleet-column="client"]{width:205px!important;min-width:205px!important}
    .chariot-data-table.sbi-fleet-table th[data-fleet-column="capacity"],.chariot-data-table.sbi-fleet-table td[data-fleet-column="capacity"]{width:100px!important;min-width:100px!important}
    .chariot-data-table.sbi-fleet-table th[data-fleet-column="height"],.chariot-data-table.sbi-fleet-table td[data-fleet-column="height"]{width:100px!important;min-width:100px!important}
    .chariot-data-table.sbi-fleet-table th[data-fleet-column="mast"],.chariot-data-table.sbi-fleet-table td[data-fleet-column="mast"]{width:105px!important;min-width:105px!important}
    .chariot-data-table.sbi-fleet-table th[data-fleet-column="fork"],.chariot-data-table.sbi-fleet-table td[data-fleet-column="fork"]{width:105px!important;min-width:105px!important}
    .chariot-data-table.sbi-fleet-table th[data-fleet-column="tire"],.chariot-data-table.sbi-fleet-table td[data-fleet-column="tire"]{width:115px!important;min-width:115px!important}
    .chariot-data-table.sbi-fleet-table th[data-fleet-column="color"],.chariot-data-table.sbi-fleet-table td[data-fleet-column="color"]{width:125px!important;min-width:125px!important}
    .chariot-data-table.sbi-fleet-table th[data-fleet-column="stock"],.chariot-data-table.sbi-fleet-table td[data-fleet-column="stock"]{width:105px!important;min-width:105px!important}
    .chariot-data-table.sbi-fleet-table th[data-fleet-column="status"],.chariot-data-table.sbi-fleet-table td[data-fleet-column="status"]{width:140px!important;min-width:140px!important}
    .chariot-data-table.sbi-fleet-table th[data-fleet-column="actions"],.chariot-data-table.sbi-fleet-table td[data-fleet-column="actions"]{width:205px!important;min-width:205px!important;max-width:205px!important;overflow:visible!important;white-space:nowrap!important}
    .chariot-data-table.sbi-fleet-table th:first-child,.chariot-data-table.sbi-fleet-table td:first-child{position:sticky!important;left:0!important;z-index:3!important;background:#fff!important;box-shadow:2px 0 5px rgba(24,55,84,.07)!important}
    .chariot-data-table.sbi-fleet-table thead th:first-child{z-index:5!important;background:#eaf2fc!important}
    .chariot-data-table.sbi-fleet-table tbody tr:nth-child(even) td:first-child{background:#f8fbff!important}
    .chariot-data-table.sbi-fleet-table tbody td:not(.chariot-table-actions-cell){white-space:nowrap!important}
    .chariot-data-table.sbi-fleet-table .chariot-table-chassis a{white-space:nowrap!important}
    @media(max-width:800px){
      .chariot-data-table.sbi-fleet-table th[data-fleet-column="reference"],.chariot-data-table.sbi-fleet-table td[data-fleet-column="reference"]{width:112px!important;min-width:112px!important;max-width:112px!important}
      .chariot-table-wrap.sbi-fleet-table-wrap{margin-left:0!important;margin-right:0!important;width:100%!important;max-width:100%!important}
      .chariot-data-table.sbi-fleet-table{width:max-content!important;min-width:100%!important;max-width:none!important;table-layout:auto!important;font-size:12px!important}
      .chariot-data-table.sbi-fleet-table thead th{padding:12px 10px!important;font-size:11px!important;white-space:nowrap!important}
      .chariot-data-table.sbi-fleet-table tbody td{padding:0 10px!important;font-size:12px!important}
      .chariot-data-table.sbi-fleet-table .chariot-table-chassis a{font-size:13px!important}
      .chariot-data-table.sbi-fleet-table .chariot-table-actions-cell{width:205px!important;min-width:205px!important;max-width:205px!important;padding:0 8px!important}
    }

    /* Reliable mobile horizontal scrolling: keep the scroll container as the gesture target. */
    .sbi-fleet-directory-card,.sbi-fleet-directory-card .card-body{min-width:0!important;max-width:100%!important}
    .sbi-fleet-directory-card .chariot-table-wrap.sbi-fleet-table-wrap{
      position:relative!important;display:block!important;box-sizing:border-box!important;
      width:100%!important;max-width:100%!important;min-width:0!important;
      overflow-x:scroll!important;overflow-y:hidden!important;
      -webkit-overflow-scrolling:touch!important;overscroll-behavior-x:contain!important;
      touch-action:pan-x!important;scrollbar-width:thin!important;
      scrollbar-color:#8aa9c8 #eaf1f8!important;
      padding-bottom:8px!important;isolation:isolate!important
    }
    .sbi-fleet-directory-card .chariot-table-wrap.sbi-fleet-table-wrap::-webkit-scrollbar{height:9px!important}
    .sbi-fleet-directory-card .chariot-table-wrap.sbi-fleet-table-wrap::-webkit-scrollbar-track{background:#eaf1f8!important;border-radius:8px!important}
    .sbi-fleet-directory-card .chariot-table-wrap.sbi-fleet-table-wrap::-webkit-scrollbar-thumb{background:#8aa9c8!important;border-radius:8px!important}
    .sbi-fleet-directory-card .chariot-data-table.sbi-fleet-table{
      display:table!important;width:max-content!important;min-width:1120px!important;
      max-width:none!important;table-layout:auto!important;margin:0!important
    }
    .sbi-fleet-directory-card .chariot-data-table.sbi-fleet-table th,
    .sbi-fleet-directory-card .chariot-data-table.sbi-fleet-table td{touch-action:pan-x pan-y!important}
    @media(max-width:800px){
      .sbi-fleet-directory-card .chariot-table-wrap.sbi-fleet-table-wrap{width:calc(100% + 0px)!important;overflow-x:scroll!important}
      .sbi-fleet-directory-card .chariot-data-table.sbi-fleet-table{width:max-content!important;min-width:1120px!important}
    }

    /* Mobile: constrain the actual scroll viewport; keep table wider than it. */
    .sbi-fleet-directory-card{width:100%!important;max-width:100%!important;min-width:0!important;overflow:hidden!important}
    .sbi-fleet-directory-card #stockList,.sbi-fleet-directory-card #deliveredList{display:block!important;width:100%!important;max-width:100%!important;min-width:0!important;overflow:visible!important}
    .sbi-fleet-directory-card .chariot-table-wrap.sbi-fleet-table-wrap{
      display:block!important;position:relative!important;box-sizing:border-box!important;
      width:100%!important;max-width:100%!important;min-width:0!important;
      overflow-x:auto!important;overflow-y:hidden!important;
      -webkit-overflow-scrolling:touch!important;overscroll-behavior-x:contain!important;
      touch-action:pan-x pan-y!important;scrollbar-width:thin!important;
      scrollbar-color:#7899ba #e8f0f8!important;
      border:1px solid #d8e5f3!important;border-radius:10px!important;
      padding-bottom:5px!important;margin:0!important;
    }
    .sbi-fleet-directory-card .chariot-data-table.sbi-fleet-table{
      display:table!important;width:max-content!important;min-width:1120px!important;
      max-width:none!important;table-layout:auto!important;margin:0!important;
    }
    @media(max-width:800px){
      .sbi-fleet-directory-card .chariot-table-wrap.sbi-fleet-table-wrap{overflow-x:auto!important;touch-action:pan-x pan-y!important}
      .sbi-fleet-directory-card .chariot-data-table.sbi-fleet-table{width:max-content!important;min-width:1120px!important}
    }

    /* Final mobile override: show every field and provide a true horizontal viewport. */
    @media(max-width:800px){
      .sbi-fleet-directory-card{display:block!important;width:100%!important;max-width:100%!important;min-width:0!important;overflow:hidden!important}
      .sbi-fleet-directory-card .card-body,
      .sbi-fleet-directory-card #stockList,
      .sbi-fleet-directory-card #deliveredList{display:block!important;width:100%!important;max-width:100%!important;min-width:0!important;overflow:visible!important}
      .sbi-fleet-directory-card .chariot-table-wrap.sbi-fleet-table-wrap{
        display:block!important;position:relative!important;box-sizing:border-box!important;
        width:100%!important;max-width:100%!important;min-width:0!important;
        overflow-x:scroll!important;overflow-y:hidden!important;
        -webkit-overflow-scrolling:touch!important;overscroll-behavior-x:contain!important;
        touch-action:pan-x pan-y!important;isolation:isolate!important;
      }
      .sbi-fleet-directory-card .chariot-data-table.sbi-fleet-table{
        display:table!important;width:max-content!important;min-width:1400px!important;
        max-width:none!important;table-layout:auto!important;
      }
      .sbi-fleet-directory-card .chariot-data-table.sbi-fleet-table th,
      .sbi-fleet-directory-card .chariot-data-table.sbi-fleet-table td{white-space:nowrap!important}
      .sbi-fleet-directory-card .chariot-data-table.sbi-fleet-table th[data-fleet-column="actions"],
      .sbi-fleet-directory-card .chariot-data-table.sbi-fleet-table td[data-fleet-column="actions"]{
        position:static!important;right:auto!important;left:auto!important;z-index:auto!important;
      }
    }
    /* Do not override the scrollable, intrinsic-width table rules above. */
    .chariot-data-table.sbi-fleet-table .sbi-fleet-row-actions{display:inline-flex!important;align-items:center!important;justify-content:flex-start!important;gap:7px!important;flex-wrap:nowrap!important;white-space:nowrap!important}
    .chariot-data-table.sbi-fleet-table .sbi-fleet-row-actions>a.sbi-fleet-row-button,
    .chariot-data-table.sbi-fleet-table .sbi-fleet-row-actions>button.sbi-fleet-row-button{
      appearance:none!important;-webkit-appearance:none!important;box-sizing:border-box!important;
      display:inline-flex!important;align-items:center!important;justify-content:center!important;gap:7px!important;
      width:auto!important;min-width:0!important;height:38px!important;min-height:38px!important;
      margin:0!important;padding:0 11px!important;border:1px solid #d5e0eb!important;border-radius:9px!important;
      background:#fff!important;color:#29445f!important;font:600 13px/1.2 Inter,Arial,sans-serif!important;
      text-decoration:none!important;text-transform:none!important;letter-spacing:0!important;
      white-space:nowrap!important;box-shadow:0 1px 2px rgba(20,45,70,.06)!important;cursor:pointer!important;
    }
    .chariot-data-table.sbi-fleet-table .sbi-fleet-row-actions>a.sbi-fleet-row-button:hover,
    .chariot-data-table.sbi-fleet-table .sbi-fleet-row-actions>button.sbi-fleet-row-button:hover{
      background:#f1f7ff!important;border-color:#9dbfe5!important;color:#145fae!important;
    }
    .chariot-data-table.sbi-fleet-table .sbi-fleet-row-actions .sbi-fleet-edit{background:#f8fbff!important;border-color:#cbdced!important}
    .chariot-data-table.sbi-fleet-table .sbi-fleet-row-actions .sbi-button-icon{display:block!important;width:16px!important;height:16px!important;min-width:16px!important;max-width:16px!important;flex:0 0 16px!important;margin:0!important;vertical-align:middle!important}
    .chariot-data-table.sbi-fleet-table .sbi-row-menu{display:inline-flex!important;position:relative!important;align-items:center!important;flex:0 0 auto!important}
    .chariot-data-table.sbi-fleet-table .sbi-row-menu>summary{
      appearance:none!important;-webkit-appearance:none!important;box-sizing:border-box!important;
      display:grid!important;place-items:center!important;width:38px!important;height:38px!important;
      min-width:38px!important;min-height:38px!important;margin:0!important;padding:0!important;
      border:1px solid #d5e0eb!important;border-radius:9px!important;background:#fff!important;
      color:#29445f!important;font-size:0!important;line-height:1!important;letter-spacing:0!important;cursor:pointer!important;
      box-shadow:0 1px 2px rgba(20,45,70,.06)!important;
    }
    .chariot-data-table.sbi-fleet-table .sbi-row-menu>summary .sbi-button-icon{display:block!important;width:17px!important;height:17px!important;margin:0!important}
    .chariot-data-table.sbi-fleet-table .sbi-row-menu>summary:hover,
    .chariot-data-table.sbi-fleet-table .sbi-row-menu[open]>summary{background:#edf5ff!important;border-color:#9dbfe5!important;color:#145fae!important}
    /* The open menu moves to body. Style links and buttons as one list. */
    .sbi-row-menu-panel{
      z-index:2147483000!important;min-width:min(258px,calc(100vw - 24px))!important;
      background:var(--paper,#fff);border:1px solid var(--line,#dae2eb);
      padding:6px!important;border-radius:12px!important;box-shadow:0 10px 28px #102a4326!important;
      overscroll-behavior:contain;
    }
    .sbi-row-menu-panel>:is(a,button){
      appearance:none;box-sizing:border-box;display:flex!important;align-items:center!important;
      justify-content:flex-start!important;gap:11px!important;text-align:left!important;
      width:100%;min-height:42px!important;padding:9px 12px!important;margin:0!important;
      border:0!important;border-radius:7px!important;box-shadow:none!important;
      background:transparent!important;color:#263f55!important;cursor:pointer;
      font:600 13px/1.35 Inter,Arial,sans-serif!important;text-decoration:none!important;
      white-space:normal!important;overflow-wrap:anywhere;
    }
    .sbi-row-menu-panel>:is(a,button):not(:disabled):is(:hover,:focus-visible){
      background:#edf5ff!important;color:#124d86!important;
    }
    .sbi-row-menu-panel>:is(a,button):focus-visible{outline:2px solid #4996ee!important;outline-offset:-2px}
    .sbi-row-menu-panel>:is(a,button)>.sbi-button-icon{
      width:17px!important;height:17px!important;flex:0 0 17px!important;margin:0!important;
      color:inherit!important;stroke:currentColor;pointer-events:none;
    }
    .sbi-row-menu-panel>a.plan-delivery-action{color:#075dc2!important}
    .sbi-row-menu-panel>button:disabled{cursor:default;color:#586b80!important;opacity:1!important;background:transparent!important;border:0!important}
    .sbi-row-menu-panel>button.sbi-row-menu-delete{
      margin-top:4px!important;border-top:1px solid var(--line,#dfe6ef)!important;
      border-radius:0 0 7px 7px!important;color:#b42318!important;
    }
    .sbi-row-menu-panel>button.sbi-row-menu-delete:is(:hover,:focus-visible){
      color:#a61b14!important;background:#fff1ef!important;
    }
    @layer industrial {
      .ip-dark body.industrial .sbi-row-menu-panel>:is(a,button):not(:hover,:focus-visible){
        background:transparent!important;
      }
      .ip-dark body.industrial .sbi-row-menu-panel>a.plan-delivery-action{color:#93caff!important}
      .ip-dark body.industrial .sbi-row-menu-panel>button:disabled{color:#a8bbcb!important}
    }
    .ip-dark .sbi-row-menu-panel>button.sbi-row-menu-delete{color:#ffaaa2!important}
    .ip-dark .sbi-row-menu-panel>button.sbi-row-menu-delete:is(:hover,:focus-visible){background:#552c34!important}
    @media(max-width:800px),(pointer:coarse){
      .sbi-row-menu-panel>:is(a,button){min-height:46px!important;font-size:14px!important}
    }
    @media(max-width:760px){
      .chariot-data-table.sbi-fleet-table .chariot-table-actions-cell{width:190px!important;min-width:190px!important;padding:9px 8px!important}
      .chariot-data-table.sbi-fleet-table .sbi-fleet-row-actions{gap:6px!important}
      .chariot-data-table.sbi-fleet-table .sbi-fleet-row-actions>a.sbi-fleet-row-button,
      .chariot-data-table.sbi-fleet-table .sbi-fleet-row-actions>button.sbi-fleet-row-button{height:40px!important;min-height:40px!important;padding:0 10px!important;font-size:13px!important}
      .chariot-data-table.sbi-fleet-table .sbi-row-menu>summary{width:40px!important;height:40px!important;min-width:40px!important;min-height:40px!important}
    }`;
  document.head.appendChild(style);
}

function enableSbiFleetTableTouchScroll(root){
  if(!root)return;
  root.querySelectorAll('.chariot-table-wrap.sbi-fleet-table-wrap').forEach(wrap=>{
    if(wrap.dataset.sbiTouchScroll==='1')return;
    wrap.dataset.sbiTouchScroll='1';
    wrap.setAttribute('tabindex','0');
    wrap.setAttribute('role','region');
    wrap.setAttribute('aria-label','Tableau défilant horizontalement');
    let startX=0,startY=0,startLeft=0,axis=null;
    wrap.addEventListener('touchstart',event=>{
      if(event.touches.length!==1)return;
      startX=event.touches[0].clientX;startY=event.touches[0].clientY;
      startLeft=wrap.scrollLeft;axis=null;
    },{passive:true});
    wrap.addEventListener('touchmove',event=>{
      if(event.touches.length!==1)return;
      const dx=event.touches[0].clientX-startX,dy=event.touches[0].clientY-startY;
      if(axis===null&&Math.max(Math.abs(dx),Math.abs(dy))>7)axis=Math.abs(dx)>Math.abs(dy)*1.15?'x':'y';
      if(axis==='x'){
        if(event.cancelable)event.preventDefault();
        wrap.scrollLeft=startLeft-dx;
      }
    },{passive:false});
    let mouseDown=false,mouseX=0,mouseLeft=0;
    wrap.addEventListener('mousedown',event=>{
      if(event.button!==0||event.target.closest('button,a,input,select,summary'))return;
      mouseDown=true;mouseX=event.clientX;mouseLeft=wrap.scrollLeft;
    });
    window.addEventListener('mouseup',()=>{mouseDown=false});
    wrap.addEventListener('mousemove',event=>{
      if(!mouseDown)return;
      wrap.scrollLeft=mouseLeft-(event.clientX-mouseX);
    });
    wrap.addEventListener('mouseleave',()=>{mouseDown=false});
  });
}
function renderChariotTable(rows,from='',padTo=0){
  ensureSbiFleetTableActionStyles();
  ensureSbiExtraOptionsStyles();
  const value=v=>{const text=String(v??'').trim();return esc(text||'—')};
  const colorHex=v=>{
    const raw=String(v||'').trim(),key=norm(raw).toLowerCase();
    if(/^#[0-9a-f]{3}(?:[0-9a-f]{3})?(?:[0-9a-f]{2})?$/i.test(raw))return raw;
    const palette={'vert':'#16a34a','green':'#16a34a','vert fonce':'#15803d','dark green':'#15803d','rouge':'#dc2626','red':'#dc2626','bleu':'#2563eb','blue':'#2563eb','jaune':'#eab308','yellow':'#eab308','orange':'#f97316','noir':'#111827','black':'#111827','blanc':'#f8fafc','white':'#f8fafc','gris':'#94a3b8','gray':'#94a3b8','grey':'#94a3b8','argent':'#cbd5e1','silver':'#cbd5e1','beige':'#d6c3a1','marron':'#92400e','brown':'#92400e'};
    return palette[key]||'#94a3b8';
  };
  const rowActions=c=>{
    const id=String(c.qr_id||''),st=normalizeStatus(c.status),delivered=isDelivered(c),planned=!!getDeliveryPlan(id);
    const href='chariot.html?id='+encodeURIComponent(id)+(from?'&from='+encodeURIComponent(from):'');
    let action='',plan='';
    if(isAdmin()){
      if(st==='reserve')action='<button type="button" data-card-action="start-modification" data-qr="'+esc(id)+'">Envoyer en modification</button>';
      else if(st==='modification production')action='<button type="button" data-card-action="finish-modification" data-qr="'+esc(id)+'">Terminer la modification</button>';
      else if(st==='preparation livraison')action='<button type="button" data-card-action="ready" data-qr="'+esc(id)+'">Marquer prêt à livrer</button>';
      else if(st==='pret a livrer'&&!delivered)action='<button type="button" data-card-action="deliver" data-qr="'+esc(id)+'">Livrer le chariot</button>';
      if(!delivered){
        if(planned)plan='<button class="planned-delivery-action" type="button" disabled aria-label="'+esc(id)+' a déjà une livraison planifiée"><svg class="sbi-button-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/></svg> Livraison planifiée</button>';
        else plan='<a class="plan-delivery-action" href="chariots-prevus-livraison.html?qr='+encodeURIComponent(id)+'"><svg class="sbi-button-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7h11v11H3zM14 11h4l3 3v4h-7z"/><circle cx="7.5" cy="19" r="1.5"/><circle cx="18" cy="19" r="1.5"/></svg> Préparer la livraison</a>';
      }
    }
    const menu='<details class="sbi-row-menu"><summary aria-label="Autres actions pour '+esc(id)+'" title="Autres actions"><svg class="sbi-button-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg></summary><div class="sbi-row-menu-panel">'+
      '<a href="fiche-livraison.html?qr='+encodeURIComponent(id)+'" class="sbi-print-fiche-popup-link"><svg class="sbi-button-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 8V3h10v5M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2"/><path d="M7 14h10v7H7z"/></svg> Imprimer la fiche</a>'+
      (isAdmin()?'<a href="nouveau-chariot.html?id='+encodeURIComponent(id)+'"> <svg class="sbi-button-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3h7v7M21 3 11 13"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg> Modifier en pleine page</a>':'')+
      (isAdmin()&&!delivered?'<button type="button" class="sbi-row-menu-client" data-card-action="assign-client" data-qr="'+esc(id)+'"><svg class="sbi-button-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="3"/><path d="M5 21a7 7 0 0 1 14 0"/></svg> Affecter à un client</button>':'')+
      plan+action+
      (isAdmin()?'<button type="button" class="sbi-row-menu-delete" data-card-action="delete" data-qr="'+esc(id)+'" aria-label="Supprimer le chariot '+esc(id)+'"><svg class="sbi-button-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="m19 6-1 14H6L5 6"/><path d="M10 11v5M14 11v5"/></svg> Supprimer le chariot</button>':'')+
      '</div></details>';
    return '<div class="sbi-fleet-row-actions"><a class="sbi-fleet-row-button sbi-fleet-view mobile-fiche-popup-link" data-popup-qr="'+esc(id)+'" href="'+href+'"><svg class="sbi-button-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z"/><circle cx="12" cy="12" r="2.5"/></svg> Voir</a>'+(isAdmin()?'<button type="button" class="sbi-fleet-row-button sbi-fleet-edit" data-card-action="edit-popup" data-qr="'+esc(id)+'"><svg class="sbi-button-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 16.5-.8 4.3 4.3-.8L20 7.5 16.5 4 4 16.5z"/><path d="m14.8 5.7 3.5 3.5"/></svg> Modifier</button>':'')+menu+'</div>';
  };
  const headers=[
    ['reference','Châssis'],['qr','QR ID'],['serial','N° de série'],['engine_number','N° moteur'],['engine','Moteur'],['client','Client'],['capacity','Capacité'],['height','Hauteur'],['mast','Mât'],['fork','Fourches'],['tire','Pneus'],['color','Couleur'],['options','Options'],['stock','Stock'],['status','Statut'],['actions','Actions']
  ];
  const rowsHtml=rows.map(c=>{
    const id=String(c.qr_id||''),href='chariot.html?id='+encodeURIComponent(id)+(from?'&from='+encodeURIComponent(from):'');
    const color=String(c.color||'').trim(),status=String(c.status||c.stock||'—');
    const cells=[
      '<td data-fleet-column="reference" class="chariot-table-chassis"><a class="mobile-fiche-popup-link" data-popup-qr="'+esc(id)+'" href="'+href+'" aria-label="Ouvrir la fiche du chariot '+esc(chariotReference(c))+'">'+value(chariotReference(c))+'</a></td>',
      '<td data-fleet-column="qr">'+value(c.qr_id)+'</td>',
      '<td data-fleet-column="serial">'+value(isSbiHandlingEquipment(c.engine)?'':c.serial_number)+'</td>',
      '<td data-fleet-column="engine_number">'+value(c.engine_number)+'</td>',
      '<td data-fleet-column="engine"><span class="sbi-fleet-engine">'+value(c.engine)+'</span></td>',
      '<td data-fleet-column="client">'+value(displayChariotClient(c))+'</td>',
      '<td data-fleet-column="capacity"><strong>'+value(fmtCapacity(c.capacity))+'</strong></td>',
      '<td data-fleet-column="height">'+value(c.lifting_height)+'</td>',
      '<td data-fleet-column="mast">'+value(String(c.mast_type||'').toUpperCase())+'</td>',
      '<td data-fleet-column="fork">'+value(c.fork_dimension)+'</td>',
      '<td data-fleet-column="tire">'+value(c.tire_type)+'</td>',
      '<td data-fleet-column="color" class="chariot-table-color-cell"><span class="chariot-color-dot" style="display:inline-block;flex:0 0 10px;width:10px;height:10px;min-width:10px;min-height:10px;border-radius:50%;box-sizing:border-box;border:1px solid rgba(15,35,55,.22);background-color:'+colorHex(color)+'" title="Couleur : '+esc(color||'non renseignée')+'" aria-label="Couleur : '+esc(color||'non renseignée')+'"></span> '+value(color)+'</td>',
      renderSbiExtraOptionsCell(id),
      '<td data-fleet-column="stock">'+value(stockLabel(c.stock))+'</td>',
      '<td data-fleet-column="status"><span class="badge '+statusClass(c.status)+' chariot-table-status">'+esc(status)+'</span></td>',
      '<td data-fleet-column="actions" class="chariot-table-actions-cell">'+rowActions(c)+'</td>'
    ];
    return '<tr data-card-id="'+esc(id)+'">'+cells.join('')+'</tr>';
  }).join('');
  const fillerCount=Math.max(0,(Number(padTo)||0)-rows.length);
  const fillerHtml=Array.from({length:fillerCount},()=>'<tr class="chariot-table-empty-row" aria-hidden="true">'+headers.map(([key])=>'<td data-fleet-column="'+key+'">&nbsp;</td>').join('')+'</tr>').join('');
  return '<div class="chariot-table-wrap sbi-fleet-table-wrap" role="region" aria-label="Liste des chariots" tabindex="0"><table class="chariot-data-table sbi-fleet-table"><thead><tr>'+headers.map(([key,label])=>'<th data-fleet-column="'+key+'">'+label+'</th>').join('')+'</tr></thead><tbody>'+rowsHtml+fillerHtml+'</tbody></table></div>';
}

function card(c,from=''){
  const id=String(c.qr_id||'');
  const delivered=isDelivered(c);
  const canDeliver=isAdmin()&&!delivered;
  const href='chariot.html?id='+encodeURIComponent(id)+(from?'&from='+encodeURIComponent(from):'');
  const st=normalizeStatus(c.status);
  const planned=!!getDeliveryPlan(id);
  let action='',planAction='',planActionMobile='';
  if(isAdmin()){
    if(st==='en stock') action=`<button class="btn light card-action" type="button" data-card-action="assign" data-qr="${esc(id)}">Affecter client</button>`;
    else if(st==='reserve') action=`<button class="btn light card-action" type="button" data-card-action="start-modification" data-qr="${esc(id)}">Envoyer en modification</button>`;
    else if(st==='modification production') action=`<button class="btn light card-action" type="button" data-card-action="finish-modification" data-qr="${esc(id)}">Modification terminée</button>`;
    else if(st==='preparation livraison') action=`<button class="btn light card-action" type="button" data-card-action="ready" data-qr="${esc(id)}">Prêt à livrer</button>`;
    else if(st==='pret a livrer' && canDeliver) action=`<button class="btn delivered-action card-action" type="button" data-card-action="deliver" data-qr="${esc(id)}">Livrer</button>`;
    if(!delivered){
      if(planned){
        planAction=`<button class="btn light card-action planned-delivery-action" type="button" disabled aria-label="${esc(id)} a déjà une livraison planifiée">✓ Livraison planifiée</button>`;
        planActionMobile=`<button class="btn light card-action planned-delivery-action" type="button" disabled aria-label="${esc(id)} a déjà une livraison planifiée">✓ Planifiée</button>`;
      }else{
        planAction=`<button class="btn card-action plan-delivery-action" type="button" data-card-action="plan" data-qr="${esc(id)}">▦ Planifier la livraison</button>`;
        planActionMobile=`<button class="btn card-action plan-delivery-action" type="button" data-card-action="plan" data-qr="${esc(id)}">▦ Planifier</button>`;
      }
    }
  }
  const mobileActions=action||planActionMobile?`${action}${planActionMobile}`:'<span class="mobile-chariot-no-action">Aucune action</span>';
  return `<div class="item interactive-card chariot-list-card" data-card-id="${esc(id)}"><a class="item-open-link" href="${href}" aria-label="Ouvrir le chariot ${esc(id)}"></a><div class="item-main"><div class="item-title chariot-list-id">${esc(chariotReference(c))}</div><div class="mobile-chariot-tech"><span><small>${isSbiHandlingEquipment(c.engine)?'Référence':'Châssis'}</small><strong>${esc(chariotReference(c))}</strong></span><span><small>Moteur</small><strong>${esc(c.engine||'—')}</strong></span><span><small>Capacité</small><strong>${esc(fmtCapacity(c.capacity)||'—')}</strong></span><span><small>Couleur</small><strong>${esc(c.color||'—')}</strong></span></div><div class="meta chariot-desktop-meta">${esc(chariotReference(c))} • ${esc(c.engine||'—')} • ${esc(fmtCapacity(c.capacity))} • Couleur : ${esc(c.color||'—')}</div>${c.client?`<div class="client-line"><strong>Client :</strong> ${esc(c.client)}</div>`:''}<div class="mobile-chariot-client">${c.client?`<span><small>Client</small><strong>${esc(c.client)}</strong></span>`:'<span><small>Client</small><strong>—</strong></span>'}</div><div class="recent-time">${c.updated_at?'Mis à jour : '+new Date(c.updated_at).toLocaleString('fr-FR'):''}</div></div><span class="badge ${statusClass(c.status)} chariot-status-badge">${esc(c.status||c.stock||'—')}</span><div class="desktop-card-action"><a class="btn light card-action sbi-print-fiche-popup-link" href="fiche-livraison.html?qr=${encodeURIComponent(id)}">▣ Imprimer fiche</a>${action}${planAction}</div><div class="mobile-chariot-workflow-wrap">${compactWorkflowHtml(c)}</div><div class="mobile-chariot-buttons"><a class="btn light mobile-fiche-popup-link" data-popup-qr="${esc(id)}" href="${href}">Voir la fiche</a><a class="btn light sbi-print-fiche-popup-link" href="fiche-livraison.html?qr=${encodeURIComponent(id)}">▣ Imprimer fiche</a>${mobileActions}</div></div>`;
}
async function deleteChariotFromList(id){
  if(!requireValidLicense()||!requireAdmin())return false;
  const c=CHARIOTS.find(x=>String(x.qr_id)===String(id));
  if(!c){alert('Chariot introuvable. Actualisez la liste puis réessayez.');return false}
  const identity=chariotReference(c);
  const details=[c.engine?'Moteur : '+c.engine:'',c.client?'Client : '+c.client:''].filter(Boolean).join(' • ');
  const message='Confirmer la suppression définitive de ce chariot ?\\n\\nRéférence : '+identity+'\\nQR ID : '+id+(details?'\\n'+details:'')+'\\n\\nCette action est irréversible.';
  if(!confirm(message))return false;
  try{
    const {error:logError}=await supabaseClient.from('maintenance').insert({qr_id:id,date:new Date().toISOString().slice(0,10),technicien:getUserDisplayName(),type:'Suppression chariot',travaux:'Chariot supprimé • Référence : '+chariotReference(c)+' • Moteur : '+(c.engine||'—')+' • Client : '+(c.client||'—'),created_by:currentUser?.id||null});
    if(logError)console.warn('Historique suppression non enregistré',logError);
  }catch(error){console.warn('Historique suppression non enregistré',error)}
  const {data:deletedRows,error}=await supabaseClient.from('chariots').delete().eq('qr_id',id).select('qr_id');
  if(error){alert('Le chariot n’a pas été supprimé : '+friendlySupabaseError(error));return false}
  if(!Array.isArray(deletedRows)||!deletedRows.some(row=>String(row.qr_id)===String(id))){
    alert('Aucun chariot n’a été supprimé. Vérifiez vos droits administrateur ou actualisez la liste.');
    return false;
  }
  // The database confirmed deletion. A view error must never invite a second delete.
  CHARIOTS=CHARIOTS.filter(row=>String(row.qr_id)!==String(id));
  try{cacheFleet()}catch(_){}
  try{
    document.querySelectorAll('details.sbi-row-menu[open]').forEach(closeSbiRowMenu);
    toastCardUpdate(identity+' · '+id,'supprimé');
    if(typeof window.__SBI_CHARIOT_LIST_REFRESH==='function')await window.__SBI_CHARIOT_LIST_REFRESH();
    else location.reload();
  }catch(error){
    console.warn('Actualisation après suppression',error);
    alert('Chariot '+id+' supprimé. Actualisez la page pour mettre à jour la liste.');
  }
  return true;
}
function openChariotEditPopup(qrId){
  if(!requireValidLicense()||!requireAdmin())return;
  const id=String(qrId||'').trim();
  const machine=CHARIOTS.find(c=>String(c.qr_id)===id);
  if(!machine){alert('Chariot introuvable. Actualisez la liste puis réessayez.');return}
  // The row menu is portaled to <body> with a very high z-index; close it before showing the editor.
  document.querySelectorAll('details.sbi-row-menu[open]').forEach(closeSbiRowMenu);
  document.getElementById('sbiChariotEditPopup')?.remove();
  const overlay=document.createElement('div');
  overlay.id='sbiChariotEditPopup';overlay.className='sbi-chariot-edit-backdrop';
  overlay.innerHTML='<section class="sbi-chariot-edit-dialog" role="dialog" aria-modal="true" aria-labelledby="sbiChariotEditTitle">'+
    '<header class="sbi-chariot-edit-head"><div><h2 id="sbiChariotEditTitle">Modifier le chariot</h2><p>'+esc(chariotReference(machine))+' · QR : '+esc(id)+'</p></div><button type="button" class="sbi-chariot-edit-close" aria-label="Fermer">×</button></header>'+
    '<iframe class="sbi-chariot-edit-frame" title="Modifier la fiche du chariot" src="nouveau-chariot.html?id='+encodeURIComponent(id)+'&amp;popup=1"></iframe></section>';
  if(!document.getElementById('sbi-chariot-edit-popup-styles')){
    const style=document.createElement('style');style.id='sbi-chariot-edit-popup-styles';
    style.textContent='.sbi-chariot-edit-backdrop{position:fixed;inset:0;z-index:2147483100;display:flex;align-items:center;justify-content:center;padding:18px;background:rgba(11,27,43,.62);backdrop-filter:blur(5px);overscroll-behavior:contain;touch-action:pan-y}\n'+
    '.sbi-chariot-edit-dialog{display:flex;flex-direction:column;width:min(1120px,97vw);height:min(930px,94vh);overflow:hidden;background:#f4f8fc;border:1px solid #d5e0ea;border-radius:18px;box-shadow:0 28px 90px rgba(0,0,0,.3)}\n'+
    '.sbi-chariot-edit-head{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:14px 20px;background:linear-gradient(120deg,#0e4477,#167cc2);color:#fff;flex:0 0 auto}\n'+
    '.sbi-chariot-edit-head h2{margin:0;font-size:18px;font-weight:850}.sbi-chariot-edit-head p{margin:4px 0 0;font-size:12px;color:rgba(255,255,255,.82)}\n'+
    '.sbi-chariot-edit-close{width:38px;height:38px;border:0;border-radius:10px;background:rgba(255,255,255,.14);color:#fff;font-size:28px;line-height:1;cursor:pointer}\n'+
    '.sbi-chariot-edit-frame{display:block;flex:1 1 auto;width:100%;min-height:0;border:0;background:#f4f8fc}\n'+
    '@media(max-width:640px){.sbi-chariot-edit-backdrop{padding:0}.sbi-chariot-edit-dialog{width:100vw;height:100dvh;max-height:100dvh;border-radius:0;border:0}.sbi-chariot-edit-head{padding:12px 14px}.sbi-chariot-edit-head h2{font-size:16px}}';
    document.head.appendChild(style);
  }
  // Freeze the page underneath the modal. The iframe remains independently scrollable.
  const pageScrollY=window.scrollY||window.pageYOffset||0;
  const originalBodyStyle=document.body.getAttribute('style');
  const originalHtmlStyle=document.documentElement.getAttribute('style');
  const scrollbarGap=Math.max(0,window.innerWidth-document.documentElement.clientWidth);
  document.documentElement.style.overflow='hidden';
  document.documentElement.style.overscrollBehavior='none';
  document.body.style.position='fixed';
  document.body.style.top=(-pageScrollY)+'px';
  document.body.style.left='0';
  document.body.style.right='0';
  document.body.style.width='100%';
  document.body.style.boxSizing='border-box';
  document.body.style.overflow='hidden';
  document.body.style.overscrollBehavior='none';
  if(scrollbarGap)document.body.style.paddingRight=scrollbarGap+'px';
  document.body.appendChild(overlay);
  const frame=overlay.querySelector('iframe');let closed=false;
  const restorePageScroll=()=>{
    if(originalHtmlStyle===null)document.documentElement.removeAttribute('style');
    else document.documentElement.setAttribute('style',originalHtmlStyle);
    if(originalBodyStyle===null)document.body.removeAttribute('style');
    else document.body.setAttribute('style',originalBodyStyle);
    window.scrollTo(0,pageScrollY);
  };
  const close=()=>{
    if(closed)return;
    closed=true;
    window.removeEventListener('message',onMessage);
    overlay.remove();
    restorePageScroll();
  };
  const onMessage=async event=>{
    if(event.origin!==location.origin||event.source!==frame.contentWindow)return;
    if(event.data?.type==='sbi-chariot-editor-cancelled'){close();return}
    if(event.data?.type==='sbi-chariot-editor-saved'){
      close();
      try{if(typeof window.__SBI_CHARIOT_LIST_REFRESH==='function')await window.__SBI_CHARIOT_LIST_REFRESH();else location.reload()}
      catch(error){console.warn('Actualisation de la liste après modification',error);location.reload()}
    }
  };
  window.addEventListener('message',onMessage);
  overlay.querySelector('.sbi-chariot-edit-close').addEventListener('click',close);
  overlay.addEventListener('click',event=>{if(event.target===overlay)close()});
}
function initInteractiveCards(){
  if(window.__sbiInteractiveCardsBound)return;
  window.__sbiInteractiveCardsBound=true;
  document.addEventListener('click',async e=>{
    const btn=e.target.closest?.('[data-card-action]');
    if(!btn)return;
    e.preventDefault();e.stopPropagation();
    if(btn.dataset.busy==='1')return;
    const id=btn.dataset.qr,action=btn.dataset.cardAction;
    const c=CHARIOTS.find(x=>String(x.qr_id)===String(id));
    if(action==='delete'){
      if(!id){alert('QR ID introuvable. Actualisez la liste puis réessayez.');return}
      btn.disabled=true;btn.setAttribute('aria-busy','true');
      const oldLabel=btn.innerHTML;
      btn.innerHTML='<span>Suppression…</span>';
      try{await deleteChariotFromList(id)}
      catch(error){console.error('Suppression du chariot',error);alert('La suppression a échoué : '+friendlySupabaseError(error))}
      finally{if(btn.isConnected){btn.disabled=false;btn.removeAttribute('aria-busy');btn.innerHTML=oldLabel}}
      return
    }
    if(action==='edit-popup'){openChariotEditPopup(id);return}
    if(!c)return;
    if(!isAdmin()&&['assign','plan','prepare','ready','start-modification','finish-modification'].includes(action)){requireAdmin();return}
    if(action==='assign-client'){btn.disabled=true;btn.dataset.busy='1';try{await assignClientToChariot(id,{refreshDetail:false});if(location.pathname.split('/').pop()==='chariots.html')await chariotsPage()}catch(error){console.error('Affectation client depuis la liste',error);alert('Impossible d’affecter le client : '+friendlySupabaseError(error))}finally{if(btn.isConnected){btn.disabled=false;btn.dataset.busy='0'}}return}
    if(action==='assign'){location.href='nouveau-chariot.html?id='+encodeURIComponent(id);return}
    if(action==='plan'){location.href='planning-livraisons.html?qr='+encodeURIComponent(id);return}
    const next=action==='start-modification'?'Modification production':action==='finish-modification'?'Préparation livraison':action==='prepare'?'Préparation livraison':action==='ready'?'Prêt à livrer':action==='deliver'?'Livré':'';
    if(!next)return;
    btn.dataset.busy='1';btn.disabled=true;const original=btn.textContent;btn.textContent='...';
    try{
      const ok=await performWorkflowAction(id,action);
      if(ok&&!window.sbiPrintRedirect){
        toastCardUpdate(id,next);
        const page=location.pathname.split('/').pop();
        if(page==='chariots.html') await window.__SBI_CHARIOT_LIST_REFRESH?.();
        else if(page==='stock.html') await stockPage();
        else if(page==='livres.html') await deliveredPage();
      }
    }catch(err){console.error('Action chariot',err);alert('Erreur : '+friendlySupabaseError(err));}
    finally{btn.dataset.busy='0';btn.disabled=false;btn.textContent=original;}
  },true);
}
function toastCardUpdate(id,status){
  let box=document.getElementById('cardActionToast');
  if(!box){box=document.createElement('div');box.id='cardActionToast';box.className='card-action-toast';document.body.appendChild(box)}
  box.textContent=`${id} — ${status}`;box.classList.add('show');clearTimeout(window.__cardToastTimer);window.__cardToastTimer=setTimeout(()=>box.classList.remove('show'),2200);
}
initInteractiveCards();
function dashboardChassisCreateActionHTML(value){
  const raw=String(value||'').trim().toUpperCase();
  if(!/^(?:G)?[0-9][A-Z0-9-]{2,}$/.test(raw) || !isAdmin())return '';
  const chassis=normalizeSbiChassis(raw);
  const exists=CHARIOTS.some(c=>normalizeSbiChassis(c.chassis)===chassis);
  const note=exists
    ? 'Ce numéro existe déjà. Le contrôle châssis + moteur reste appliqué.'
    : 'Numéro non trouvé : il sera prérempli dans le formulaire.';
  return '<a class="dashboard-search-create" href="nouveau-chariot.html?chassis='+encodeURIComponent(chassis)+'"><span class="dashboard-search-create-plus" aria-hidden="true">＋</span><span class="dashboard-search-create-copy"><strong>Créer un chariot avec ce numéro</strong><small>'+esc(note)+'</small></span><span class="dashboard-search-create-arrow" aria-hidden="true">→</span></a>';
}
function initDashboardGlobalSearch(inputOverride){
  const input=inputOverride||document.getElementById('dashboardSearch')||document.getElementById('siteGlobalSearchInput');
  if(!input||input.dataset.searchReady==='1')return;
  let box=document.getElementById('dashboardSearchResults');
  if(!box){
    box=document.createElement('div');
    box.id='siteGlobalSearchResults';
    box.className='dashboard-search-results';
    box.setAttribute('role','listbox');
    box.setAttribute('aria-label','Résultats de recherche');
    box.setAttribute('aria-hidden','true');
    const wrapper=input.closest('.sbi-global-search-wrap,.dashboard-search-shell')||input.parentElement;
    if(wrapper)wrapper.appendChild(box);else document.body.appendChild(box);
  }
  if(!box)return;
  input.dataset.searchReady='1';
  // Keep the dropdown outside transformed/header containers so fixed positioning
  // stays relative to the phone viewport on every screen size.
  if(box.parentElement!==document.body)document.body.appendChild(box);
  let activeIndex=-1,openVersion=0,loadingSearchData=null;
  const removeOldSearchResults=()=>{
    // Remove legacy dropdowns that were rendered by the previous page-specific search.
    document.querySelectorAll(
      '.sbi-chassis-create-panel, .sbi-typeahead-panel, #dashboardSearchResults, .global-search-results, .site-global-search-results, .search-results-dropdown, .dashboard-search-results:not(#siteGlobalSearchResults), [id*="SearchResults"]:not(#siteGlobalSearchResults)'
    ).forEach(old=>{
      if(old===box)return;
      old.innerHTML='';
      old.classList.remove('open','show','active');
      old.setAttribute('aria-hidden','true');
      old.style.setProperty('display','none','important');
    });
  };
  removeOldSearchResults();
  const close=()=>{openVersion++;box.classList.remove('open');input.setAttribute('aria-expanded','false');box.setAttribute('aria-hidden','true');activeIndex=-1};
  const fields=(c)=>[c?.qr_id,c?.chassis,c?.engine,c?.engine_number,c?.client,c?.capacity,c?.color,c?.status,c?.serial_number].map(v=>String(v||'').trim()).filter(Boolean);
  const searchColor=(value)=>{
    const raw=String(value||'').trim();
    if(!raw)return '#9ca3af';
    if(/^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(raw))return raw;
    const key=raw.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[-_]+/g,' ').replace(/\s+/g,' ').trim();
    const colors={
      'orange':'#f58220','orange clair':'#ffad60','orange fonce':'#d95d00',
      'rouge':'#e53935','rouge clair':'#ff6b6b','rouge fonce':'#a61b1b','red':'#e53935','dark red':'#a61b1b',
      'jaune':'#facc15','yellow':'#facc15','jaune clair':'#fde68a',
      'vert':'#22a447','verte':'#22a447','green':'#22a447','vert clair':'#86c96b','vert fonce':'#176b36','vert pomme':'#8bc34a',
      'bleu':'#2878d0','blue':'#2878d0','bleu clair':'#7ec8e3','bleu fonce':'#174a8b','bleu marine':'#142e52',
      'noir':'#171717','black':'#171717','blanc':'#ffffff','white':'#ffffff','blanc casse':'#f5f0e6',
      'gris':'#858b93','gray':'#858b93','grey':'#858b93','gris clair':'#d1d5db','gris fonce':'#4b5563','anthracite':'#383d42',
      'marron':'#855b3a','brown':'#855b3a','beige':'#d9c5a0','creme':'#f3e8d0','ivoire':'#fffff0',
      'rose':'#ec80a8','pink':'#ec80a8','violet':'#8055a5','purple':'#8055a5','bordeaux':'#722f37',
      'argente':'#b7bec7','argent':'#b7bec7','silver':'#b7bec7','dore':'#c8a23a','or':'#c8a23a','gold':'#c8a23a'
    };
    if(colors[key])return colors[key];
    const namedMatch=Object.keys(colors).sort((a,b)=>b.length-a.length).find(name=>key.includes(name));
    if(namedMatch)return colors[namedMatch];
    if(!/[;"'{}<>]/.test(raw)&&window.CSS?.supports?.('color',raw))return raw;
    return '#9ca3af';
  };
  const ensureSearchData=async()=>{
    if(Array.isArray(CHARIOTS)&&CHARIOTS.length)return;
    try{if(typeof hydrateCachedChariots==='function')hydrateCachedChariots()}catch(_){}
    if(Array.isArray(CHARIOTS)&&CHARIOTS.length)return;
    if(typeof loadChariots!=='function')return;
    if(!loadingSearchData){
      loadingSearchData=Promise.resolve().then(()=>loadChariots())
        .catch(e=>{console.warn('Chargement des chariots pour la recherche globale impossible',e);return[]})
        .finally(()=>{loadingSearchData=null});
    }
    await loadingSearchData;
  };
  const matches=(q)=>{
    const n=norm(q);
    if(!n)return[];
    return [...CHARIOTS].map((c,idx)=>({c,idx,score:(()=>{
      const vals=fields(c).map(norm), chassis=norm(c?.chassis||''), qr=norm(c?.qr_id||''), client=norm(c?.client||'');
      if(qr===n||chassis===n)return 0;
      if(qr.startsWith(n)||chassis.startsWith(n))return 1;
      if(client.startsWith(n))return 2;
      if(vals.some(v=>v.startsWith(n)))return 3;
      if(vals.some(v=>v.includes(n)))return 4;
      return 99;
    })()})).filter(x=>x.score<99).sort((a,b)=>a.score-b.score||a.idx-b.idx).slice(0,8);
  };
  const positionResults=()=>{
    if(!box.classList.contains('open'))return;
    const shell=input.closest('.dashboard-search-shell,.sbi-global-search-wrap')||input;
    const rect=shell.getBoundingClientRect();
    const viewport=window.visualViewport;
    const viewportTop=viewport?viewport.offsetTop:0;
    const viewportHeight=viewport?viewport.height:window.innerHeight;
    const viewportWidth=viewport?viewport.width:window.innerWidth;
    const margin=10,gap=7,viewportLeft=viewport?.offsetLeft||0;
    const width=Math.min(rect.width,Math.max(0,viewportWidth-2*margin));
    const left=Math.max(viewportLeft+margin,Math.min(rect.left,viewportLeft+viewportWidth-width-margin));
    // Measure at the final width so wrapped client names and status badges count.
    box.style.width=width+'px';
    box.style.left=left+'px';
    const below=Math.max(0,viewportTop+viewportHeight-margin-rect.bottom-gap);
    const above=Math.max(0,rect.top-viewportTop-margin-gap);
    const desired=Math.min(440,box.scrollHeight+2);
    const openAbove=below<Math.min(desired,150)&&above>below;
    const height=Math.min(desired,openAbove?above:below);
    box.style.maxHeight=height+'px';
    box.style.top=(openAbove?rect.top-height-gap:rect.bottom+gap)+'px';
    box.style.zIndex='1201';
  };
  window.addEventListener('resize',positionResults);
  // Keep the results visible while the page scrolls, repositioning them under the search field.
  window.visualViewport?.addEventListener('resize',positionResults);
  window.addEventListener('scroll',positionResults,{passive:true,capture:true});
  window.visualViewport?.addEventListener('scroll',positionResults,{passive:true});
  const open=async()=>{
    removeOldSearchResults();
    let q=input.value.trim();
    if(!q){close();return}
    const version=++openVersion;
    if(!Array.isArray(CHARIOTS)||!CHARIOTS.length){
      box.innerHTML='<div class="dashboard-search-empty">Chargement des chariots…</div>';
      box.classList.add('open');input.setAttribute('aria-expanded','true');box.setAttribute('aria-hidden','false');positionResults();
      await ensureSearchData();
      if(version!==openVersion)return;
      q=input.value.trim();
      if(!q){close();return}
    }
    const rows=matches(q);
    box.scrollTop=0;
    activeIndex=rows.length?0:-1;
    const createAction=dashboardChassisCreateActionHTML(q);
    if(!rows.length){
      box.innerHTML='<div class="dashboard-search-empty">Aucun chariot correspondant.</div>'+createAction;
      box.classList.add('open');input.setAttribute('aria-expanded','true');box.setAttribute('aria-hidden','false');positionResults();return
    }
    box.innerHTML=rows.map((x,i)=>{
      const c=x.c,title=chariotReference(c),status=String(c.status||'').trim();
      const engineCapacity=[c.engine?String(c.engine).trim():'',c.capacity?fmtCapacity(c.capacity):''].filter(Boolean).join(' · ');
      const color=String(c.color||'').trim(),swatch=searchColor(color);
      return `<button type="button" class="dashboard-search-result ${i===activeIndex?'is-active':''}" role="option" aria-selected="${i===activeIndex?'true':'false'}" data-qr="${esc(c.qr_id||'')}">
        <span class="dashboard-search-result-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
            <path d="M2 17v-6h5V5h5l3 8v4m-9 0h4m-3-6h7M17 3v16h5"/><circle cx="4" cy="18" r="2"/><circle cx="12.5" cy="18" r="2.5"/>
          </svg>
        </span>
        <span class="dashboard-search-result-main">
          <span class="dashboard-search-result-title">${esc(title)}</span>
          ${engineCapacity||color?`<span class="dashboard-search-result-meta">
            ${engineCapacity?'<span>'+esc(engineCapacity)+'</span>':''}
            ${color?`<span class="dashboard-search-color-line"><span class="dashboard-search-color-dot" aria-hidden="true" style="background:${esc(swatch)}"></span><span>Couleur : ${esc(color)}</span></span>`:''}
          </span>`:''}
        </span>
        ${c.client?'<span class="dashboard-search-client">Client : '+esc(c.client)+'</span>':''}
        ${status?`<span class="dashboard-search-result-status ${statusClass(status)}">${esc(status)}</span>`:''}
        <span class="dashboard-search-result-arrow" aria-hidden="true">›</span>
      </button>`;
    }).join('')+`<div class="dashboard-search-footer"><span>${rows.length} résultat${rows.length>1?'s':''} affiché${rows.length>1?'s':''}</span><button type="button" id="dashboardSearchAll">Voir tous les résultats →</button></div>`+createAction;
    box.classList.add('open');input.setAttribute('aria-expanded','true');box.setAttribute('aria-hidden','false');positionResults();
    box.querySelectorAll('.dashboard-search-result').forEach((btn)=>btn.addEventListener('click',()=>{const qr=btn.dataset.qr;if(qr)location.href='chariot.html?id='+encodeURIComponent(qr)}));
    box.querySelector('#dashboardSearchAll')?.addEventListener('click',()=>{
      if(input.id==='dashboardSearch'&&typeof dashboardGlobalSearch==='function')dashboardGlobalSearch();
      else if(typeof goToGlobalSearch==='function')goToGlobalSearch(input.value||'');
      else location.href='recherche.html?q='+encodeURIComponent(input.value||'');
    });
  };
  const highlight=()=>{box.querySelectorAll('.dashboard-search-result').forEach((el,i)=>{const on=i===activeIndex;el.classList.toggle('is-active',on);el.setAttribute('aria-selected',on?'true':'false');if(on)el.scrollIntoView({block:'nearest'})})};
  input.addEventListener('input',open);
  input.addEventListener('keydown',(e)=>{if(e.key==='ArrowDown'){e.preventDefault();if(!box.classList.contains('open'))open();const n=box.querySelectorAll('.dashboard-search-result').length;if(n){activeIndex=(activeIndex+1)%n;highlight()}}else if(e.key==='ArrowUp'){e.preventDefault();const n=box.querySelectorAll('.dashboard-search-result').length;if(n){activeIndex=(activeIndex-1+n)%n;highlight()}}else if(e.key==='Enter'){if(input.id!=='dashboardSearch'){e.preventDefault();if(typeof goToGlobalSearch==='function')goToGlobalSearch(input.value||'');return}const btn=box.querySelectorAll('.dashboard-search-result')[activeIndex];if(btn){e.preventDefault();btn.click()}}else if(e.key==='Escape'){e.preventDefault();close()}});
  document.addEventListener('click',(e)=>{if(!e.target.closest('.dashboard-search-shell,.sbi-global-search-wrap')&&!box.contains(e.target))close()});
  window.__openDashboardSearch=open;
  // Close legacy suggestion panels so mobile shows exactly one result dropdown.
  document.querySelectorAll('.sbi-chassis-create-panel').forEach(panel=>{
    panel.innerHTML='';
    panel.classList.remove('open');
    panel.setAttribute('aria-hidden','true');
  });
}

async function dashboardPage(){
  if(!await session())return;
  // Initialize dashboard search before any data-loading path can return early.
  initDashboardGlobalSearch();
  renderConnectedUser();await sbiStartSync();
  if($('#dashDate'))$('#dashDate').textContent=new Date().toLocaleString('fr-FR',{weekday:'long',day:'2-digit',month:'long',year:'numeric',hour:'2-digit',minute:'2-digit'});

  // Render the last locally cached fleet snapshot immediately while Supabase refreshes it.
  // The cache is only a fast first paint; the live query below remains authoritative.
  const hadCachedFleet=hydrateCachedChariots();
  if(hadCachedFleet){
    if($('#stock'))$('#stock').textContent=CHARIOTS.filter(isStock).length;
    if($('#delivered'))$('#delivered').textContent=CHARIOTS.filter(isDelivered).length;
    renderDashboardLatest();
  }

  let dataLoadError=null;
  try{
    await loadChariots();
  }catch(e){
    dataLoadError=e;
    console.error('Chargement des chariots du dashboard impossible',e);
  }

  // Refresh KPIs and rows with current server data after the initial cached render.
  if($('#stock'))$('#stock').textContent=dataLoadError?'—':CHARIOTS.filter(isStock).length;
  if($('#delivered'))$('#delivered').textContent=dataLoadError?'—':CHARIOTS.filter(isDelivered).length;
  if($('#plannedKpi'))$('#plannedKpi').textContent=0;
  renderDashboardLatest();

  if(!dataLoadError){sbiShortcuts();sbiOverview();sbiLoadAgenda()}
  if(dataLoadError){
    for(const id of ['sxMetrics','sxTasks','sxMonths','fvHero','fvToday'])if(document.getElementById(id))document.getElementById(id).textContent='Données indisponibles';
    const msg='Erreur de chargement des chariots : '+friendlySupabaseError(dataLoadError);
    if($('#latestRows'))$('#latestRows').innerHTML=`<tr><td colspan="5" class="dash-empty">${esc(msg)}</td></tr>`;
    if($('#activityList'))$('#activityList').innerHTML='<div class="dash-empty">Données indisponibles.</div>';
    if($('#dashboardUpcomingTimeline'))$('#dashboardUpcomingTimeline').innerHTML='<div class="dash-empty">Données indisponibles.</div>';
    return;
  }

  const activity=loadDashboardNotifications().catch(()=>{if($('#activityList'))$('#activityList').textContent='Activité indisponible'});
  // Load the dashboard delivery preview directly from the shared Planning
  // source; do not wait for the full planning-page loader or local migration.
  try{
    // Dashboard deliveries are loaded independently from the shared planning.
    // This avoids leaving the section stuck on "Chargement..." when another
    // dashboard query is slow or fails.
    await renderUpcomingDeliveriesFromPlanning();
  }catch(e){
    console.warn('Prochaines livraisons dashboard',e);
    if($('#plannedKpi'))$('#plannedKpi').textContent='—';
    if($('#dashboardUpcomingTimeline'))$('#dashboardUpcomingTimeline').innerHTML='<div class="dash-empty">Impossible de charger les livraisons prévues.</div>';
  }

  try{await activity}catch(e){
    console.warn('Activité dashboard',e);
    if($('#activityList'))$('#activityList').innerHTML='<div class="dash-empty">Aucune activité récente.</div>';
  }
  // Live dashboard synchronization: refresh counters/activity/notifications
  // when another connected user changes the fleet or planning.
  const dashboardRealtime=startSbiRealtime(async ({table,event,payload})=>{
    if(document.visibilityState==='hidden')return;
    const remoteUserId=String(payload?.new?.created_by||payload?.old?.created_by||'');
    const isRemote=!currentUser?.id||!remoteUserId||remoteUserId!==String(currentUser.id);
    if(table==='maintenance'){
      if([payload?.new?.type,payload?.old?.type].includes('Agenda opérationnelle')||event==='DELETE')sbiLoadAgenda();
      try{await loadDashboardNotifications();}
      catch(e){console.warn('Actualisation notifications dashboard',e)}
      try{await renderUpcomingDeliveriesFromPlanning();renderDashboardWatch()}
      catch(e){console.warn('Actualisation planning dashboard',e)}
      if(isRemote&&event==='INSERT'&&window.__SBI_DASHBOARD_NOTIFICATION_ALL?.some(x=>String(x.id)===String(payload?.new?.id))){
        const item=payload?.new;
        if(item?.qr_id){
          const c=CHARIOTS.find(v=>String(v.qr_id)===String(item.qr_id));
          const ev=notificationPagePresentation(item,c);
          const actor=notificationActorName(item);
          let box=document.getElementById('dashboardLiveToast');
          if(!box){box=document.createElement('div');box.id='dashboardLiveToast';box.className='card-action-toast';document.body.appendChild(box)}
          box.textContent=`${ev.title} · ${actor}`;box.classList.add('show');
          clearTimeout(window.__dashboardLiveToastTimer);window.__dashboardLiveToastTimer=setTimeout(()=>box.classList.remove('show'),4000);
        }
      }
    }
    if(table==='chariots'){
      try{await loadChariots();
        if($('#stock'))$('#stock').textContent=CHARIOTS.filter(isStock).length;
        if($('#delivered'))$('#delivered').textContent=CHARIOTS.filter(isDelivered).length;
        renderDashboardLatest();
        sbiOverview();
      }catch(e){console.warn('Actualisation chariots dashboard',e)}
    }
  },['maintenance','chariots']);
  window.__SBI_DASHBOARD_REALTIME=dashboardRealtime;
  window.clearInterval(window.__SBI_DASHBOARD_NOTIF_TIMER);
  window.__SBI_DASHBOARD_NOTIF_TIMER=setInterval(async()=>{
    if(document.visibilityState==='hidden')return;
    try{await loadDashboardNotifications();}catch(_){}
  },30000);
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')loadDashboardNotifications().catch(()=>{})});
  initDashboardInteractivity();
}
function renderDashboardWatch(){
  const set=(id,value)=>{const el=$('#'+id);if(el)el.textContent=String(value)};
  const today=localISODateGlobal(new Date());
  const planned=[...DELIVERY_PLANS].filter(p=>p&&p.date&&p.qr);
  const plannedQrs=new Set(planned.map(p=>String(p.qr)));
  const getMachine=(qr)=>CHARIOTS.find(c=>String(c.qr_id)===String(qr));
  const deliveriesToday=planned.filter(p=>p.date===today).length;
  const toPrepare=planned.filter(p=>!isDelivered(getMachine(p.qr))).length;
  const reservedUnplanned=CHARIOTS.filter(c=>normalizeStatus(c.status)==='reserve'&&!isDelivered(c)&&!plannedQrs.has(String(c.qr_id))).length;
  const lateDeliveries=planned.filter(p=>p.date<today&&!isDelivered(getMachine(p.qr))).length;
  const deliveredToday=CHARIOTS.filter(c=>isDelivered(c)&&String(c.delivery_date||'')===today).length;
  set('watchToday',deliveriesToday);
  set('watchPrepare',toPrepare);
  set('watchUnplanned',reservedUnplanned);
  set('watchLate',lateDeliveries);
  set('watchDeliveredToday',deliveredToday);
}
function renderDashboardLatest(){
  const rows=[...CHARIOTS].sort((a,b)=>new Date(b.created_at||b.updated_at||0)-new Date(a.created_at||a.updated_at||0)).slice(0,5);
  $('#latestRows').innerHTML=rows.map(c=>{const href='chariot.html?id='+encodeURIComponent(c.qr_id||'');return `<tr onclick="location.href='${href}'" style="cursor:pointer"><td><a class="dash-chariot-link" href="${href}"><b>${esc(chariotReference(c))}</b><div class="dash-client"><strong>Couleur :</strong> ${esc(c.color||'—')}</div>${c.client?`<div class="dash-client"><strong>Client :</strong> ${esc(c.client)}</div>`:''}</a></td><td>${esc(c.engine||'—')}</td><td>${esc(fmtCapacity(c.capacity))}</td><td><span class="dash-status ${isDelivered(c)?'delivered':''}">${esc(c.status||'—')}</span></td><td>${c.created_at?new Date(c.created_at).toLocaleDateString('fr-FR'):c.updated_at?new Date(c.updated_at).toLocaleDateString('fr-FR'):'—'}</td></tr>`}).join('')||'<tr><td colspan="5" class="dash-empty">Aucun chariot.</td></tr>';
}
function parseEventPayload(value){
  if(value&&typeof value==='object')return value;
  if(typeof value!=='string')return null;
  const raw=value.trim();
  if(!raw||(!raw.startsWith('{')&&!raw.startsWith('[')))return null;
  try{const p=JSON.parse(raw);return p&&typeof p==='object'?p:null}catch(_){return null}
}
function eventDetails(x,payload){
  const parts=[];
  if(payload){
    if(payload.date)parts.push('Date : '+payload.date);
    if(payload.time)parts.push('Heure : '+payload.time);
    if(payload.driver)parts.push('Chauffeur : '+payload.driver);
    if(payload.destination)parts.push('Destination : '+payload.destination);
    if(payload.note)parts.push('Note : '+payload.note);
  }
  return parts;
}
function normalizeNotificationType(value){
  return String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ').trim();
}
function isTechnicalNoiseNotification(x){
  const payload=parseEventPayload(x?.travaux);
  if(!payload||Array.isArray(payload)||typeof payload!=='object')return false;
  const keys=Object.keys(payload).map(normalizeNotificationType);
  if(!keys.length)return true;
  const internalKeys=['options','updated_at','created_at','modified_at','last_modified','planned_delivery_date'];
  if(!keys.every(key=>internalKeys.includes(key)))return false;
  return keys.every(key=>{
    const value=payload[key]??payload[Object.keys(payload).find(k=>normalizeNotificationType(k)===key)];
    if(key==='options')return Array.isArray(value)&&value.length===0;
    if(key==='planned_delivery_date')return value===''||value==null;
    return value===''||value==null||Array.isArray(value)&&value.length===0;
  });
}
function isSbiNotificationEvent(x){
  const type=normalizeNotificationType(x?.type);
  const qr=normalizeNotificationType(x?.qr_id);
  if(!x?.qr_id||qr==='password-reset-request')return false;
  if(type.includes('connexion utilisateur')||type.includes('deconnexion utilisateur'))return false;
  if(type.includes('demande changement mot de passe')||type.includes('password'))return false;
  if(type.includes('configuration chauffeurs'))return false;
  if(isTechnicalNoiseNotification(x))return false;
  if(qr==='system')return type==='agenda operationnelle';
  return Boolean(type);
}
// The maintenance journal stays complete. Only the inbox uses this projection.
function workflowNotifications(data,now=Date.now()){
 const norm=normalizeNotificationType;
 const me=String(currentUser?.id||'');
 if(!me)return [];
 const admin=isAdmin();
 const names=new Set([getUserDisplayName(),currentUser.email?.split('@')[0]].map(person).filter(n=>n&&n!=='utilisateur'));
 function person(v){return norm(v).replace(/\bbillal\b/g,'bilal')}
 function mine(v){
  const n=person(v);
  return !!n&&[...names].some(name=>name===n||(!n.includes(' ')&&name.split(' ').includes(n)));
 }
 const fleet=new Map(CHARIOTS.map(c=>[String(c.qr_id),c]));
 const events=(data||[]).filter(isSbiNotificationEvent).sort((a,b)=>String(b.created_at||'').localeCompare(String(a.created_at||''))||Number(b.id)-Number(a.id));
 const reps=new Map(),drivers=new Map(),linked=new Set(),seen=new Set(),out=[];
 for(const x of events){
  const t=norm(x.type),p=parseEventPayload(x.travaux)||{};
  if(t==='commercial responsable'&&!reps.has(x.qr_id))reps.set(x.qr_id,p.commercial);
  if(t==='affectation client'&&!reps.has(x.qr_id))reps.set(x.qr_id,String(x.travaux).split('Commercial : ')[1]);
  if(['planification livraison','annulation planification livraison'].includes(t)){
   if(!drivers.has(x.qr_id))drivers.set(x.qr_id,p.driver);
   if(p.agendaId)linked.add(p.agendaId);
  }
 }
 for(const x of events){
  const t=norm(x.type),p=parseEventPayload(x.travaux)||{},qr=x.qr_id,c=fleet.get(qr);
  const status=norm(c?.status),blocked=/bloque|non conforme/.test(status);
  const own=String(x.created_by||'')===me||(!x.created_by&&names.has(person(x.technicien)));
  const related=mine(reps.get(qr))||mine(drivers.get(qr));
  let key='',priority=1,show=false;
  if(t==='agenda operationnelle'){
   if(!p.id||linked.has(p.id)&&p.kind==='livraison')continue;
   key='agenda:'+p.id;
   show=admin||mine(p.owner)||mine(p.driver)||String(p.createdBy||'')===me||(!p.owner&&!p.driver);
   if(p.deleted||['Annulée','Reportée'].includes(p.status))priority=0;
   if(p.status==='Prêt / Terminé'&&!admin&&!mine(p.owner))show=false;
  }else if(['planification livraison','annulation planification livraison','livraison effectuee'].includes(t)){
   key='delivery:'+qr;
   show=t==='livraison effectuee'?admin||related:status!=='livre'&&(admin||related||!p.driver||t==='annulation planification livraison');
   if(t==='annulation planification livraison')priority=0;
  }else if(['statut','modification production','preparation livraison','pret a livrer'].includes(t)){
   key='status:'+qr;
   show=blocked||(/^(modification production|preparation livraison|pret a livrer)$/.test(status)&&(admin||related||!reps.get(qr)));
   if(blocked||status==='pret a livrer')priority=0;
  }else if(['affectation client','affectation depuis le stock','fiche commerciale / affectation','commercial responsable'].includes(t)){
   key='assignment:'+qr;
   show=!!c&&status!=='livre'&&(admin||mine(reps.get(qr)));
  }else if(['retour client','mise a jour retour client'].includes(t)){
   key='return:'+qr;show=admin||related||mine(p.technician);priority=0;
  }else if(t==='suppression chariot'){
   key='delete:'+qr;show=admin;
  }else if(t==='transfert entre parcs'){
   key='transfer:'+qr;show=admin||related;
  }else continue;
  // Suppress earlier versions even when the latest change was made by this user.
  if(seen.has(key))continue;
  seen.add(key);
  if(!show||own||['delete','transfer','assignment'].includes(key.split(':')[0]))continue;
  if(t==='livraison effectuee'||(key.startsWith('agenda:')&&p.status==='Prêt / Terminé'&&p.kind!=='modification'))continue;
  if(!(blocked&&key.startsWith('status:'))&&Date.parse(x.created_at||x.date)<now-7*86400000)continue;
  out.push({...x,inboxPriority:priority});
 }
 return out.sort((a,b)=>Number(isNotificationRead(a.id))-Number(isNotificationRead(b.id))||a.inboxPriority-b.inboxPriority);
}
function formatMaintenanceEvent(x,c){
  const type=String(x?.type||'').trim();
  const normalized=normalizeNotificationType(type);
  const payload=parseEventPayload(x?.travaux);
  const chassis=String(c?chariotReference(c):x?.qr_id||'—');
  const clean=String(x?.travaux||'').trim();
  const readableDetails=payload?(eventDetails(x,payload).join(' • ')||'Modification enregistrée'):clean;
  if(normalized==='planification livraison'){
    const parts=eventDetails(x,payload);
    return {title:'Livraison planifiée — '+chassis,details:parts.join(' • ')||'Planification enregistrée',icon:'▣',kind:'delivery'};
  }
  if(normalized==='annulation planification livraison'){
    const parts=eventDetails(x,payload);
    return {title:'Livraison annulée — '+chassis,details:parts.slice(0,4).join(' • ')||'Planification annulée',icon:'×',kind:'cancel'};
  }
  if(normalized==='modification planification livraison'){
    return {title:'Livraison reprogrammée — '+chassis,details:clean||'Planning de livraison modifié',icon:'↻',kind:'delivery'};
  }
  if(normalized==='livraison effectuee'||(normalized==='statut'&&/→ livre$|passage a livre$/.test(normalizeNotificationType(clean)))){
    return {title:'Livraison effectuée — '+chassis,details:clean||'Livraison confirmée',icon:'▰',kind:'delivered'};
  }
  if(normalized==='statut'||normalized==='modification production'||normalized==='preparation livraison'||normalized==='pret a livrer'){
    return {title:'Changement de statut — '+chassis,details:clean||type,icon:'↔',kind:'status'};
  }
  if(normalized==='creation chariot'){
    return {title:'Nouveau chariot ajouté — '+chassis,details:clean||'Chariot créé',icon:'+',kind:'create'};
  }
  if(normalized==='suppression chariot'){
    return {title:'Chariot supprimé — '+chassis,details:clean||'Chariot supprimé du parc',icon:'×',kind:'delete'};
  }
  if(normalized==='fiche commerciale / affectation'){
    return {title:'Affectation commerciale — '+chassis,details:clean||'Fiche commerciale enregistrée',icon:'◎',kind:'status'};
  }
  return {title:'Modification du chariot — '+chassis,details:readableDetails||'Modification enregistrée',icon:'✎',kind:'edit'};
}
function setDashboardNotificationBellState(unread,rows){
 const bell=$('#dashboardNotificationBell'),badge=$('#notificationCount');
 if(!bell)return;
 const count=Math.max(0,Number(unread)||0);
 bell.classList.toggle('has-unread',count>0);
 bell.setAttribute('aria-label',count?('Notifications — '+count+' non lue(s)'):'Notifications — aucune notification non lue');
 if(badge){badge.textContent=count>99?'99+':String(count);badge.hidden=count===0}
 const previous=window.__SBI_PREVIOUS_UNREAD_IDS;
 const current=(rows||[]).filter(x=>!isNotificationRead(x.id)).map(x=>String(x.id));
 if(Array.isArray(previous)&&current.some(id=>!previous.includes(id))){
  bell.classList.remove('has-new-notification');
  void bell.offsetWidth;
  bell.classList.add('has-new-notification');
  window.setTimeout(()=>bell.classList.remove('has-new-notification'),1100);
 }
 window.__SBI_PREVIOUS_UNREAD_IDS=current;
}
async function loadDashboardNotifications(){
  const inbox=connectInbox();
  let data=[];
  try{
    const r=await withTimeout(supabaseClient.from('maintenance').select('id,qr_id,date,technicien,type,travaux,created_at,created_by').order('created_at',{ascending:false}).limit(500),10000);
    if(!r.error){
      data=r.data||[];
      if(!data.length){
        try{
          const restRows=await restGetTableRows('maintenance','select=id,qr_id,date,technicien,type,travaux,created_at,created_by&order=created_at.desc&limit=500',500);
          if(restRows.length)data=restRows;
        }catch(_){}
      }
      try{localStorage.setItem('sbi_activity_cache_v1',JSON.stringify({savedAt:Date.now(),rows:data}))}catch(_){}
    }
  }catch(e){
    try{const c=JSON.parse(localStorage.getItem('sbi_activity_cache_v1')||'null');if(Array.isArray(c?.rows))data=c.rows}catch(_){}
    if(!data.length){try{data=await restGetTableRows('maintenance','select=id,qr_id,date,technicien,type,travaux,created_at,created_by&order=created_at.desc&limit=500',500)}catch(_) {}}
  }
  await inbox?.ready;
  if(!inbox||!sameInbox(inbox))return;
  const allRows=workflowNotifications(data);
  const rows=allRows.slice(0,6);
  window.__SBI_DASHBOARD_NOTIFICATION_ALL=allRows;
  window.__SBI_DASHBOARD_NOTIFICATIONS=rows;
  const unread=allRows.filter(x=>!isNotificationRead(x.id)).length;
  setDashboardNotificationBellState(unread,allRows);
  const bell=$('#notificationCount'); if(bell) bell.textContent=unread>99?'99+':String(unread);
  const titleCount=$('#notificationCountTitle'); if(titleCount) titleCount.textContent=String(unread);
  const notificationsList=$('#notificationsList');
  if(notificationsList) notificationsList.innerHTML=rows.length?`<div class="alerts-table-wrap"><table class="alerts-table"><thead><tr><th>Chariot</th><th>Type</th><th>Statut</th><th>Date</th></tr></thead><tbody>${rows.slice(0,5).map((x)=>{
    const c=CHARIOTS.find(v=>String(v.qr_id)===String(x.qr_id));
    const ev=notificationPagePresentation(x,c);
    const type=String(x.type||ev.title||'Intervention').replace(/Planification livraison/i,'Livraison').replace(/Modification chariot/i,'Modification');
    const status=ev.kind==='delivered'?'Livré':ev.kind==='cancel'?'Annulée':ev.kind==='delivery'?'Planifiée':'À faire';
    const statusClass=status==='Livré'?'delivered':status==='Planifiée'?'planned':status==='Annulée'?'cancelled':'todo';
    const href=ev.href; return `<tr onclick="location.href='${href}'" style="cursor:pointer"><td><a class="dash-chariot-link" href="${href}"><b>${esc(c?.chassis||x.qr_id||'—')}</b></a></td><td>${esc(type)}</td><td><span class="alert-status ${statusClass}">${esc(status)}</span></td><td>${esc(formatPlannedDate(x.date)||'—')}</td></tr>`;
  }).join('')}</tbody></table></div>`:'<div class="dash-empty">Aucune alerte récente.</div>';
  const acts=rows.slice(0,5);
  const activityList=$('#activityList');
  if(!activityList)return;
  activityList.innerHTML=acts.length?acts.map((x,i)=>{
    const c=CHARIOTS.find(v=>String(v.qr_id)===String(x.qr_id));
    const ev=notificationPagePresentation(x,c);
    const line=ev.kind==='delivered'?'green':ev.kind==='delivery'?'blue':ev.kind==='cancel'?'orange':i%3===1?'orange':'';
    const href=ev.href; return `<div class="activity-item"><span class="activity-line ${line}"></span><span class="activity-icon">${ev.icon||'•'}</span><div class="activity-main"><a class="dash-chariot-link" href="${href}"><b>${esc(ev.title)}</b></a><div>${esc(ev.details)}</div></div><span class="activity-time">${x.created_at?relativeTime(x.created_at):''}</span></div>`;
  }).join(''):'<div class="dash-empty">Aucune activité.</div>';
}
function relativeTime(iso){const ms=Date.now()-new Date(iso).getTime(),m=Math.max(0,Math.floor(ms/60000));if(m<1)return'À l’instant';if(m<60)return`Il y a ${m} min`;const h=Math.floor(m/60);if(h<24)return`Il y a ${h} h`;const d=Math.floor(h/24);return`Il y a ${d} j`}
function initDashboardInteractivity(){
  document.querySelectorAll('.dashboard-kpi-link[data-dashboard-target]').forEach(card=>{
    if(card.dataset.bound==='1')return;
    card.dataset.bound='1';
    const go=()=>{const target=card.dataset.dashboardTarget;if(target)location.href=target};
    card.addEventListener('click',go);
    card.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();go()}});
  });
  const bell=document.getElementById('dashboardNotificationBell');
  const panel=document.getElementById('dashboardNotificationPanel');
  const list=document.getElementById('dashboardNotificationList');
  if(!bell||!panel||!list||bell.dataset.bound==='1')return;
  bell.dataset.bound='1';
  const render=()=>{
    const rows=Array.isArray(window.__SBI_DASHBOARD_NOTIFICATIONS)?window.__SBI_DASHBOARD_NOTIFICATIONS:[];
    if(!rows.length){list.innerHTML='<div class="dash-empty">Aucune notification récente.</div>';return}
    list.innerHTML=rows.slice(0,5).map(x=>{
      const c=CHARIOTS.find(v=>String(v.qr_id)===String(x.qr_id));
      const ev=notificationPagePresentation(x,c);
      const read=isNotificationRead(x.id);
      const href=ev.href;
      const actor=String(x.technicien||x.created_by||'Utilisateur').trim()||'Utilisateur';
      return `<a class="dashboard-notification-item ${read?'read':''}" href="${href}" data-notification-id="${esc(x.id)}"><span class="dashboard-notification-dot"></span><span><div class="dashboard-notification-title">${esc(ev.title)}</div><div class="dashboard-notification-meta">${esc(actor)} · ${esc(x.created_at?relativeTime(x.created_at):'Récemment')}</div></span></a>`;
    }).join('')+'<button class="dashboard-notification-close" type="button">Fermer</button>';
    list.querySelectorAll('.dashboard-notification-item').forEach(a=>a.addEventListener('click',event=>openReadNotification(event,a)));
    list.querySelector('.dashboard-notification-close')?.addEventListener('click',close);
  };
  window.sbiRefreshOpenBell=()=>{if(!panel.classList.contains('hidden'))render()};
  const close=()=>{panel.classList.add('hidden');bell.setAttribute('aria-expanded','false')};
  bell.addEventListener('click',e=>{e.stopPropagation();if(panel.classList.contains('hidden')){render();panel.classList.remove('hidden');bell.setAttribute('aria-expanded','true')}else close()});
  document.addEventListener('click',e=>{if(!panel.contains(e.target)&&e.target!==bell&&!bell.contains(e.target))close()});
}
function markDashboardNotificationsRead(){
 return markNotificationsRead([...(window.__SBI_DASHBOARD_NOTIFICATIONS||[]),...NOTIFICATIONS_PAGE_ROWS].map(x=>x.id));
}
let NOTIFICATIONS_PAGE_ROWS=[];
// Read marks are monotonic. Merge the account's browser marks with Supabase.
let inboxState=null;
function isNotificationRead(id){
 const uid=currentUser?.id;
 if(!uid)return false;
 if(inboxState?.uid===uid&&inboxState.read.has(String(id)))return true;
 try{return localStorage.getItem('sbi_notif_read_user_'+uid+'_'+id)==='1'}catch{return false}
}
function sameInbox(s){return inboxState===s&&currentUser?.id===s.uid}
function cacheRead(s,id){
 const key=String(id);
 if(!sameInbox(s)||!/^\d+$/.test(key))return;
 s.read.add(key);
 try{localStorage.setItem(s.prefix+key,'1')}catch{}
}
function redrawInbox(s){
 if(!sameInbox(s))return;
 clearTimeout(s.paint);
 s.paint=setTimeout(()=>{
  if(!sameInbox(s))return;
  const all=window.__SBI_DASHBOARD_NOTIFICATION_ALL;
  if(all){
   all.sort((a,b)=>Number(isNotificationRead(a.id))-Number(isNotificationRead(b.id))||a.inboxPriority-b.inboxPriority);
   window.__SBI_DASHBOARD_NOTIFICATIONS=all.slice(0,6);
  }
  updateNotificationUnreadCounters();
  if(document.getElementById('notificationsCard'))renderNotificationsPage();
  window.sbiRefreshOpenBell?.();
 },50);
}
function flushReads(s){
 if(!sameInbox(s))return Promise.resolve();
 if(s.writing)return s.writing;
 if(!s.pending.size)return Promise.resolve();
 s.writing=(async()=>{
  while(sameInbox(s)&&s.pending.size){
   const batch=Array.from(s.pending).slice(0,200);
   const {error}=await supabaseClient.rpc('sbi_mark_notifications_read',{event_ids:batch,expected_user:s.uid});
   if(error)throw error;
   for(const id of batch)s.pending.delete(id);
  }
 })().catch(e=>console.warn('Lecture enregistrée localement, synchronisation en attente.',e)).finally(()=>{s.writing=null});
 return s.writing;
}
async function pullReads(s){
 if(!sameInbox(s)||s.loading)return s.loading;
 s.loading=(async()=>{
  let cursor='0',changed=false;
  while(sameInbox(s)){
   const {data,error}=await supabaseClient.from('notification_reads').select('notification_id')
    .eq('user_id',s.uid).gt('notification_id',cursor).order('notification_id').limit(500);
   if(error)throw error;
   if(!sameInbox(s)||!data?.length)break;
   for(const row of data){
    const id=String(row.notification_id);
    if(!s.read.has(id)){cacheRead(s,id);changed=true}
    s.pending.delete(id);
   }
   cursor=String(data[data.length-1].notification_id);
   if(data.length<500)break;
  }
  if(changed)redrawInbox(s);
  await flushReads(s);
 })().catch(e=>console.warn('Lecture des notifications hors ligne.',e)).finally(()=>{s.loading=null});
 return s.loading;
}
function connectInbox(){
 const uid=currentUser?.id;
 if(!uid)return;
 if(inboxState?.uid===uid)return inboxState;
 inboxState?.stop();
 const s=inboxState={uid,prefix:'sbi_notif_read_user_'+uid+'_',read:new Set(),pending:new Set()};
 // Never upload anonymous or other accounts' browser flags.
 try{
  for(let n=0;n<localStorage.length;n++){
   const key=localStorage.key(n);
   if(!key?.startsWith(s.prefix)||localStorage.getItem(key)!=='1')continue;
   const id=key.slice(s.prefix.length);
   if(/^\d+$/.test(id)){s.read.add(id);s.pending.add(id)}
  }
 }catch{}
 const refresh=()=>{if(sameInbox(s)&&!document.hidden)pullReads(s)};
 const timer=setInterval(refresh,60000);
 document.addEventListener('visibilitychange',refresh);
 window.addEventListener('online',refresh);
 window.addEventListener('pageshow',refresh);
 s.stop=()=>{
  clearInterval(timer);clearTimeout(s.paint);
  document.removeEventListener('visibilitychange',refresh);
  window.removeEventListener('online',refresh);
  window.removeEventListener('pageshow',refresh);
  if(s.channel)supabaseClient.removeChannel(s.channel);
 };
 try{
  s.channel=supabaseClient.channel('notification-reads-'+uid).on('postgres_changes',
   {event:'INSERT',schema:'public',table:'notification_reads',filter:'user_id=eq.'+uid},
   ({new:row})=>{
    if(!sameInbox(s)||row?.user_id!==uid)return;
    cacheRead(s,row.notification_id);s.pending.delete(String(row.notification_id));redrawInbox(s);
   }).subscribe(status=>{if(status==='SUBSCRIBED')refresh()});
 }catch(e){console.warn('Lecture synchronisée par actualisation périodique.',e)}
 s.ready=pullReads(s);
 return s;
}
function markNotificationsRead(ids){
 const s=connectInbox();
 if(!s)return Promise.resolve();
 for(const value of ids){
  const id=String(value);
  if(!/^\d+$/.test(id)||s.read.has(id))continue;
  cacheRead(s,id);s.pending.add(id);
 }
 redrawInbox(s);
 return flushReads(s);
}
function openReadNotification(event,link){
 const id=link.dataset.notificationId;
 if(!id)return;
 const follow=!event.defaultPrevented&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey&&!event.altKey&&event.button===0&&(!link.target||link.target==='_self');
 if(follow)event.preventDefault();
 const saved=markNotificationsRead([id]);
 if(follow)Promise.race([saved,new Promise(resolve=>setTimeout(resolve,1200))]).then(()=>location.assign(link.href));
}
function updateNotificationUnreadCounters(){
  const all=new Map();
  [...(window.__SBI_DASHBOARD_NOTIFICATION_ALL||window.__SBI_DASHBOARD_NOTIFICATIONS||[]),...(NOTIFICATIONS_PAGE_ROWS||[])].forEach(x=>{if(x?.id!=null)all.set(String(x.id),x)});
  const unread=[...all.values()].filter(x=>!isNotificationRead(x.id)).length;
  const value=unread>99?'99+':String(unread);
  setDashboardNotificationBellState(unread,[...(window.__SBI_DASHBOARD_NOTIFICATION_ALL||[]),...(NOTIFICATIONS_PAGE_ROWS||[])]);
  const bell=$('#notificationCount');if(bell)bell.textContent=value;
  const title=$('#notificationCountTitle');if(title)title.textContent=String(unread);
}
function markNotificationRead(id){return markNotificationsRead([id])}
function notificationActorName(x){
  const raw=String(x?.technicien||'').trim();
  if(raw) return raw;
  return 'Utilisateur';
}
function notificationIconSvg(kind){
  const common='viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
  if(kind==='delivery') return `<svg ${common}><path d="M3 6h11v10H3z"/><path d="M14 10h4l3 3v3h-7z"/><circle cx="7" cy="18" r="2"/><circle cx="18" cy="18" r="2"/></svg>`;
  if(kind==='edit') return `<svg ${common}><path d="M14 5l5 5"/><path d="M4 20l1.2-4.8L15.8 4.6a2 2 0 0 1 2.8 2.8L8 18.8 4 20z"/></svg>`;
  if(kind==='delivered') return `<svg ${common}><path d="M20 6L9 17l-5-5"/><circle cx="12" cy="12" r="9"/></svg>`;
  if(kind==='cancel') return `<svg ${common}><circle cx="12" cy="12" r="9"/><path d="M8 8l8 8M16 8l-8 8"/></svg>`;
  if(kind==='status') return `<svg ${common}><path d="M5 12h14"/><path d="M8 8l-3 4 3 4"/><path d="M16 8l3 4-3 4"/></svg>`;
  if(kind==='create') return `<svg ${common}><circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/></svg>`;
  if(kind==='delete') return `<svg ${common}><circle cx="12" cy="12" r="9"/><path d="M8 12h8"/></svg>`;
  return `<svg ${common}><circle cx="12" cy="12" r="9"/><path d="M12 8v4l3 2"/></svg>`;
}
function notificationPageCategory(x){
 const type=normalizeNotificationType(x?.type);
 if(type==='agenda operationnelle')return 'agenda';
 if(type.includes('retour client'))return 'maintenance';
 if(type==='preparation livraison')return 'preparation';
 if(type.includes('livraison')||type.includes('delivery'))return 'delivery';
 if(type.includes('preparation')||type.includes('pret a livrer'))return 'preparation';
 if(type.includes('maintenance')||type.includes('sav')||type.includes('depannage')||type.includes('reparation'))return 'maintenance';
 if(type.includes('utilisateur')||type.includes('user')||type.includes('compte'))return 'users';
 if(type.includes('creation chariot')||type.includes('modification chariot')||type.includes('suppression chariot')||type==='statut'||type.includes('production')||type.includes('affectation'))return 'stock';
 return 'other';
}
function notificationPagePresentation(x,c){
 if(normalizeNotificationType(x?.type)==='agenda operationnelle'){
  let p={};try{p=JSON.parse(String(x?.travaux||'{}'))||{}}catch(_){}
  const kind=String(p.kind||'agenda').toLowerCase();
  const labels={preparation:'Préparation',modification:'Modification',livraison:'Livraison',depannage:'Dépannage',pret:'Prêt à livrer'};
  const chassis=String(p.chassis||'').trim();
  return {title:(labels[kind]||'Agenda')+(chassis?' — '+chassis:'')+' · '+(p.deleted?'Annulée':p.status||'À planifier'),details:[p.client,p.date,p.time,p.driver,p.owner].filter(Boolean).join(' · ')||'Activité Agenda & Planning',kind:kind==='livraison'?'delivery':kind==='depannage'?'status':'edit',category:'agenda',href:'agenda-planning.html',action:'Voir l’agenda'};
 }
 const ev=formatMaintenanceEvent(x,c);
 const t=normalizeNotificationType(x.type);
 const ref=c?chariotReference(c):x.qr_id;
 if(['statut','modification production','preparation livraison','pret a livrer'].includes(t)){
  ev.title=(/Modification production → Préparation/.test(x.travaux)?'Modification terminée':c?.status||x.type)+' — '+ref;ev.details=c?.client||'';ev.kind='status';
 }else if(['affectation client','affectation depuis le stock','commercial responsable','fiche commerciale / affectation','transfert entre parcs','retour client','mise a jour retour client'].includes(t)){
  ev.title=x.type+' — '+ref;ev.details=[c?.client,c?.status].filter(Boolean).join(' · ');
 }
 if(t.includes('retour client'))return {...ev,category:'maintenance',href:'retours-clients.html',action:'Voir le SAV'};
 return {...ev,category:notificationPageCategory(x),href:x.qr_id&&ev.kind!=='delete'?'chariot.html?id='+encodeURIComponent(x.qr_id):'historique.html',action:ev.kind==='delete'?'Voir l’historique':'Voir le chariot'};
}
function notificationPageMatches(x){
 const search=String($('#notificationSearch')?.value||'').trim().toLocaleLowerCase('fr');
 const category=String($('#notificationCategory')?.value||'all');
 const status=String($('#notificationReadFilter')?.value||'all');
 const period=String($('#notificationDateFilter')?.value||'all');
 const c=CHARIOTS.find(v=>String(v.qr_id)===String(x.qr_id));
 const ev=notificationPagePresentation(x,c);
 if(category!=='all'&&ev.category!==category)return false;
 const read=isNotificationRead(x.id);
 if(status==='unread'&&read||status==='read'&&!read)return false;
 if(period!=='all'){
  const stamp=new Date(x.created_at||x.date||0);
  if(Number.isNaN(stamp.getTime()))return false;
  const now=new Date();
  if(period==='today'&&stamp.toDateString()!==now.toDateString())return false;
  if(period==='week'){const start=new Date(now);start.setHours(0,0,0,0);start.setDate(start.getDate()-((start.getDay()+6)%7));if(stamp<start)return false;}
  if(period==='month'&&(stamp.getMonth()!==now.getMonth()||stamp.getFullYear()!==now.getFullYear()))return false;
 }
 if(search){
  const haystack=[ev.title,ev.details,x.type,x.qr_id,x.technicien,x.date,x.travaux,c?.chassis,c?.client,c?.engine,c?.capacity].join(' ').toLocaleLowerCase('fr');
  if(!haystack.includes(search))return false;
 }
 return true;
}
function renderNotificationGroup(listEl,rows,isNew){
 const box=$(listEl);if(!box)return;
 if(!rows.length){box.innerHTML='<div class="notification-group-empty">'+(isNew?'Aucune nouvelle notification pour ces filtres.':'Aucune ancienne notification pour ces filtres.')+'</div>';return;}
 box.innerHTML=rows.map(x=>{
  const c=CHARIOTS.find(v=>String(v.qr_id)===String(x.qr_id));
  const ev=notificationPagePresentation(x,c),time=x.created_at?relativeTime(x.created_at):'',actor=notificationActorName(x);
  const categoryLabels={stock:'Stock',delivery:'Livraisons',preparation:'Préparation',maintenance:'Maintenance / SAV',agenda:'Agenda & Planning',users:'Utilisateurs',other:'Autres'};
  return '<article class="notification-page-row '+(isNew?'is-new':'is-old')+'"><div class="notification-page-icon" data-kind="'+esc(ev.kind)+'">'+notificationIconSvg(ev.kind)+'</div><div class="notification-page-body"><div class="notification-page-title">'+esc(ev.title)+' '+(isNew?'<span class="new-badge">Nouveau</span>':'')+'</div><div class="notification-page-meta">'+esc(ev.details||'')+(time?' · '+esc(time):'')+'</div><div class="notification-page-actor"><span>Catégorie :</span> '+esc(categoryLabels[ev.category]||'Autres')+' · <span>Utilisateur :</span> '+esc(actor)+'</div></div><a class="view-chariot" href="'+esc(ev.href)+'" data-notification-id="'+esc(x.id)+'"><span>'+esc(ev.action)+'</span><span class="notification-arrow" aria-hidden="true">›</span></a></article>';
 }).join('');
}
function renderNotificationsPage(){
 const all=NOTIFICATIONS_PAGE_ROWS||[];
 const filtered=all.filter(notificationPageMatches);
 const unread=filtered.filter(x=>!isNotificationRead(x.id)),old=filtered.filter(x=>isNotificationRead(x.id));
 const pageCount=$('#notificationsPageCount'),newCount=$('#newNotificationsCount'),oldCount=$('#oldNotificationsCount'),markBtn=$('#markAllReadBtn');
 if(pageCount)pageCount.textContent=unread.length>99?'99+':String(unread.length);
 if(newCount)newCount.textContent=String(unread.length);
 if(oldCount)oldCount.textContent=String(old.length);
 if(markBtn){markBtn.disabled=unread.length===0;markBtn.classList.toggle('disabled',unread.length===0)}
 const total=$('#notificationFilterSummary');if(total)total.textContent=filtered.length+' résultat(s) · '+all.length+' notification(s) au total';
 renderNotificationGroup('#newNotificationsList',unread,true);
 renderNotificationGroup('#oldNotificationsList',old,false);
 const bell=$('#notificationCount');if(bell)bell.textContent=all.filter(x=>!isNotificationRead(x.id)).length>99?'99+':String(all.filter(x=>!isNotificationRead(x.id)).length);
}
function markAllNotificationsRead(){
 const visible=(NOTIFICATIONS_PAGE_ROWS||[]).filter(notificationPageMatches);
 markNotificationsRead(visible.map(x=>x.id));
 renderNotificationsPage();
}
async function notificationsPage(){
  if(!await session())return;
  const inbox=connectInbox();
  renderConnectedUser();
  const card=$('#notificationsCard');
  const priorities=document.createElement('nav');
  priorities.className='sbi-focus';priorities.setAttribute('aria-label','À traiter');
  card?.before(priorities);
  if(card&&!card.dataset.readBound){card.dataset.readBound='1';card.addEventListener('click',event=>{const link=event.target.closest('[data-notification-id]');if(link)openReadNotification(event,link)})}
  const newBox=$('#newNotificationsList'),oldBox=$('#oldNotificationsList');
  if(newBox)newBox.innerHTML='<div class="dash-empty">Chargement...</div>';
  if(oldBox)oldBox.innerHTML='<div class="dash-empty">Chargement...</div>';
  let notificationBusy=false;
  let refreshQueued=false;
  let knownIds=new Set();
  async function refreshNotifications({remoteEvent=false,payload=null}={}){
    if(document.visibilityState==='hidden')return;
    if(notificationBusy){refreshQueued=true;return}
    notificationBusy=true;
    try{
      if(!CHARIOTS.length)await loadChariots();
      let data=[];
      try{
        const r=await withTimeout(supabaseClient.from('maintenance').select('id,qr_id,date,technicien,type,travaux,created_at,created_by').order('created_at',{ascending:false}).limit(500),10000);
        if(!r.error)data=r.data||[];
        if(r.error)throw r.error;
      }catch(e){
        try{data=await restGetTableRows('maintenance','select=id,qr_id,date,technicien,type,travaux,created_at,created_by&order=created_at.desc&limit=500',500)}catch(_){data=[]}
      }
      await inbox?.ready;
      if(!inbox||!sameInbox(inbox))return;
      const issues=CHARIOTS.filter(c=>sbiOpenIssues(c).length).length;
      const readyCount=CHARIOTS.filter(sbiReady).length;
      priorities.innerHTML=(issues?'<a href="chariots.html?vue=issues">'+issues+' fiche(s) avec anomalie</a>':'')+
        '<a href="planning-livraisons.html?vue=late">Livraisons en retard</a>'+
        (readyCount?'<a href="chariots.html?vue=ready">'+readyCount+' prêts à livrer</a>':'');
      const rows=workflowNotifications(data);
      const prior=knownIds;
      const fresh=rows.filter(x=>x?.id!=null&&!prior.has(String(x.id)));
      knownIds=new Set(rows.map(x=>String(x.id)));
      NOTIFICATIONS_PAGE_ROWS=rows;
      renderNotificationsPage();
      if(remoteEvent&&fresh.length){
        const item=fresh.find(x=>String(x.id)===String(payload?.new?.id));
        if(!item)return;
        const remoteUserId=String(payload?.new?.created_by||item?.created_by||'');
        const isRemote=!currentUser?.id||!remoteUserId||remoteUserId!==String(currentUser.id);
        if(isRemote){
          const c=CHARIOTS.find(v=>String(v.qr_id)===String(item?.qr_id));
          const ev=notificationPagePresentation(item,c);
          let box=document.getElementById('notificationsLiveToast');
          if(!box){box=document.createElement('div');box.id='notificationsLiveToast';box.className='card-action-toast';document.body.appendChild(box)}
          box.textContent=`${ev.title} · ${notificationActorName(item)}`;box.classList.add('show');
          clearTimeout(window.__notificationsLiveToastTimer);window.__notificationsLiveToastTimer=setTimeout(()=>box.classList.remove('show'),4000);
        }
      }
    }catch(e){console.warn('Actualisation notifications',e)}
    finally{
      notificationBusy=false;
      if(refreshQueued&&document.visibilityState==='visible'){refreshQueued=false;Promise.resolve().then(()=>refreshNotifications())}
    }
  }
  ['notificationSearch','notificationCategory','notificationReadFilter','notificationDateFilter'].forEach(id=>{const el=$(id);if(el)el.addEventListener(id==='notificationSearch'?'input':'change',renderNotificationsPage)});
  await refreshNotifications();
  const realtimeChannel=startSbiRealtime(({table,payload})=>{
    if(document.visibilityState==='hidden')return;
    if(table==='chariots'){loadChariots().then(()=>refreshNotifications()).catch(console.warn);return}
    refreshNotifications({remoteEvent:true,payload});
  },['maintenance','chariots']);
  window.__SBI_NOTIFICATIONS_REALTIME=realtimeChannel;
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')refreshNotifications()});
  window.clearInterval(window.__SBI_NOTIFICATIONS_TIMER);
  window.__SBI_NOTIFICATIONS_TIMER=setInterval(()=>refreshNotifications(),30000);
}
(function ensureLiveHighlightStyle(){
  if(document.getElementById('sbiLiveHighlightStyle'))return;
  const st=document.createElement('style');st.id='sbiLiveHighlightStyle';st.textContent='.sbi-live-highlight{outline:3px solid rgba(25,118,210,.28);outline-offset:2px;transition:outline-color .2s ease,box-shadow .2s ease;box-shadow:0 0 0 4px rgba(25,118,210,.08)}';document.head.appendChild(st);
})();
function highlightLiveListItem(listId,qr,message=''){
  const box=document.getElementById(listId);
  if(!box||!qr)return;
  const el=box.querySelector(`[data-card-id=\"${CSS.escape(String(qr))}\"]`);
  if(!el)return;
  el.classList.add('sbi-live-highlight');
  setTimeout(()=>el.classList.remove('sbi-live-highlight'),3000);
  if(message)toastCardUpdate(qr,message);
}

const SBI_FLEET_COLUMNS=[
  {key:'reference',label:'Châssis',fixed:true},
  {key:'qr',label:'QR ID'},
  {key:'serial',label:'N° de série'},
  {key:'engine_number',label:'N° moteur'},
  {key:'engine',label:'Moteur'},
  {key:'client',label:'Client'},
  {key:'capacity',label:'Capacité'},
  {key:'height',label:'Hauteur de levage'},
  {key:'mast',label:'Type de mât'},
  {key:'fork',label:'Fourches'},
  {key:'tire',label:'Type de pneu'},
  {key:'color',label:'Couleur'},
  {key:'options',label:'Options supplémentaires'},
  {key:'stock',label:'Stock'},
  {key:'status',label:'Statut'},
  {key:'actions',label:'Actions',fixed:true}
];
const SBI_FLEET_COLUMNS_KEY='sbi:fleet:visible-columns:v1';
function getSbiFleetVisibleColumns(){
  const defaults=SBI_FLEET_COLUMNS.map(col=>col.key);
  try{const saved=JSON.parse(localStorage.getItem(SBI_FLEET_COLUMNS_KEY)||'null');if(Array.isArray(saved)){const valid=saved.filter(key=>SBI_FLEET_COLUMNS.some(col=>col.key===key));return new Set([...valid,'reference','actions'])}}catch(_){}
  return new Set(defaults);
}
function applySbiFleetColumnVisibility(root=document){
  const visible=getSbiFleetVisibleColumns();
  root.querySelectorAll('[data-fleet-column]').forEach(cell=>{
    cell.style.setProperty('display',visible.has(cell.dataset.fleetColumn)?'table-cell':'none','important');
  });
}
function ensureSbiFleetColumnAndActionFixes(){
  ['sbi-fleet-column-action-fixes','sbi-fleet-column-action-fixes-v2','sbi-fleet-column-action-fixes-v3'].forEach(id=>document.getElementById(id)?.remove());
  const style=document.createElement('style');
  style.id='sbi-fleet-column-action-fixes-v3';
  style.textContent='.chariot-table-wrap.sbi-fleet-table-wrap{display:block!important;width:100%!important;max-width:100%!important;min-width:0!important;overflow-x:auto!important;overflow-y:hidden!important;-webkit-overflow-scrolling:touch!important;overscroll-behavior-x:contain!important;touch-action:pan-x pan-y!important;scrollbar-width:thin!important;} .chariot-data-table.sbi-fleet-table th[data-fleet-column="actions"],.chariot-data-table.sbi-fleet-table td[data-fleet-column="actions"]{position:static!important;right:auto!important;z-index:auto!important;box-shadow:none!important;} .chariot-data-table.sbi-fleet-table th[data-fleet-column="actions"]{background:#f1f5f9!important;} .chariot-data-table.sbi-fleet-table td[data-fleet-column="actions"]{background:#fff!important;}';
  document.head.appendChild(style);
}
function ensureSbiFleetDirectoryStyles(){
  /* Always replace stale injected FleetPro CSS with the current stylesheet. */
  document.getElementById('sbi-fleet-directory-styles')?.remove();
  document.getElementById('sbi-fleet-directory-styles-v3')?.remove();
  const style=document.createElement('style');style.id='sbi-fleet-directory-styles-v3';
  style.textContent=`
    body.sbi-fleet-modern-font,body.sbi-fleet-modern-font button,body.sbi-fleet-modern-font input,body.sbi-fleet-modern-font select,body.sbi-fleet-modern-font textarea{font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif!important}\n    body.sbi-fleet-modern-font{background:#f8fafc;color:#344150}\n    .content.sbi-fleet-page{max-width:1400px!important}\n    .sbi-fleet-page>.page-head,.sbi-fleet-page .sbi-page-back{display:none!important}\n    .sbi-fleet-toolbar-top-label{display:grid;gap:3px;min-width:180px}\n    .sbi-fleet-toolbar-top-label strong{font-size:18px;color:#123554;font-weight:800;letter-spacing:-.02em}\n    .sbi-fleet-toolbar-top-label span{font-size:12px;color:#7b8794}\n    .sbi-fleet-toolbar{display:grid;gap:14px;margin:4px 0 16px;padding:18px 20px 16px;border:1px solid #d8e4f0;border-radius:14px;background:linear-gradient(135deg,#ffffff 0%,#f5f9ff 100%);box-shadow:0 5px 18px rgba(17,55,88,.06)}
    .sbi-fleet-toolbar-top,.sbi-fleet-toolbar-bottom{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap}\n    .sbi-fleet-toolbar-top{min-height:52px}\n
    .sbi-fleet-toolbar{display:block!important;padding:18px 20px!important}
    .sbi-fleet-toolbar-bottom{display:grid!important;grid-template-columns:minmax(0,1fr) auto!important;align-items:center!important;gap:16px!important}
    .sbi-fleet-toolbar-tools{display:flex!important;align-items:center!important;justify-content:flex-end!important;gap:9px!important;flex-wrap:nowrap!important}
    .sbi-fleet-secondary-filter-panel{margin-top:14px;padding:16px;border:1px solid #dce7f3;border-radius:11px;background:#fff}
    .sbi-fleet-secondary-filter-panel[hidden]{display:none!important}
    .sbi-fleet-secondary-filter-grid{display:grid!important;grid-template-columns:repeat(4,minmax(130px,1fr))!important;gap:10px!important;margin:0!important}
    .sbi-fleet-secondary-filter-grid select{width:100%!important;min-width:0!important;box-sizing:border-box!important}
    .sbi-fleet-no-filters{font-size:13px;color:#718096}
    @media(max-width:700px){.sbi-fleet-toolbar-bottom{grid-template-columns:minmax(0,1fr)!important}.sbi-fleet-toolbar-tools{justify-content:flex-end!important}.sbi-fleet-secondary-filter-grid{grid-template-columns:repeat(2,minmax(0,1fr))!important}}
    .sbi-fleet-toolbar-bottom{display:grid;grid-template-columns:minmax(300px,1fr) auto;align-items:center;gap:16px}
    .sbi-fleet-toolbar-right,.sbi-fleet-toolbar-tools{display:flex;align-items:center;gap:9px;flex-wrap:wrap}\n    .sbi-fleet-toolbar-tools{justify-content:flex-end;flex:0 0 auto}
    /* Match the dashboard's native global search on all fleet directory pages. */
    #sbiFleetToolbar .dashboard-search-shell,#sbiFleetSecondaryToolbar .dashboard-search-shell{position:relative!important;z-index:1200!important;display:flex!important;align-items:stretch!important;flex:1 1 300px!important;width:100%!important;min-width:0!important;max-width:560px!important;height:39px!important;margin:0!important;padding:0!important;border:1px solid rgba(255,255,255,.26)!important;border-radius:10px!important;background:rgba(22,57,88,.94)!important;overflow:visible!important;box-sizing:border-box!important}
    #sbiFleetToolbar .dashboard-search-shell #search,#sbiFleetSecondaryToolbar .dashboard-search-shell input{order:1;display:block!important;flex:1 1 auto!important;min-width:0!important;width:100%!important;max-width:none!important;height:100%!important;margin:0!important;padding:0 12px!important;border:0!important;outline:0!important;border-radius:0!important;background:transparent!important;color:#fff!important;font:inherit!important;font-size:12px!important;box-shadow:none!important}
    #sbiFleetToolbar .dashboard-search-shell input::placeholder,#sbiFleetSecondaryToolbar .dashboard-search-shell input::placeholder{color:rgba(255,255,255,.75)!important;opacity:1!important}
    #sbiFleetToolbar .dashboard-search-shell .search-action,#sbiFleetSecondaryToolbar .dashboard-search-shell .search-action{order:2;display:grid!important;place-items:center!important;flex:0 0 36px!important;width:36px!important;height:100%!important;margin:0!important;padding:0!important;border:0!important;border-left:1px solid rgba(255,255,255,.14)!important;border-radius:0!important;background:transparent!important;color:#fff!important;cursor:pointer!important}
    #sbiFleetToolbar .dashboard-search-shell .search-action:hover,#sbiFleetSecondaryToolbar .dashboard-search-shell .search-action:hover{background:rgba(255,255,255,.12)!important}
    #sbiFleetToolbar .dashboard-search-shell .search-action svg,#sbiFleetSecondaryToolbar .dashboard-search-shell .search-action svg{width:18px!important;height:18px!important;fill:none!important;stroke:currentColor!important;stroke-width:1.8!important;stroke-linecap:round!important;stroke-linejoin:round!important}
    #sbiFleetToolbar .dashboard-search-shell #sbiFleetSearchSlot,#sbiFleetSecondaryToolbar .dashboard-search-shell #sbiFleetSearchSlot{order:1;display:flex!important;flex:1 1 auto!important;width:100%!important;min-width:0!important;height:100%!important}
    #sbiFleetToolbar .dashboard-search-shell:focus-within,#sbiFleetSecondaryToolbar .dashboard-search-shell:focus-within{border-color:#8ecaff!important;box-shadow:0 0 0 2px rgba(130,199,255,.2)!important}
    @media(max-width:800px){#sbiFleetToolbar .dashboard-search-shell,#sbiFleetSecondaryToolbar .dashboard-search-shell{flex:1 1 120px!important;max-width:none!important;height:36px!important;margin:0!important}#sbiFleetToolbar .dashboard-search-shell input,#sbiFleetSecondaryToolbar .dashboard-search-shell input{font-size:11px!important;padding:0 8px!important}#sbiFleetToolbar .dashboard-search-shell input::placeholder,#sbiFleetSecondaryToolbar .dashboard-search-shell input::placeholder{color:rgba(255,255,255,.8)!important}#sbiFleetToolbar .dashboard-search-shell .search-action,#sbiFleetSecondaryToolbar .dashboard-search-shell .search-action{width:32px!important;flex-basis:32px!important}#sbiFleetToolbar .dashboard-search-shell .search-action svg,#sbiFleetSecondaryToolbar .dashboard-search-shell .search-action svg{width:16px!important;height:16px!important}}
    @media(max-width:380px){#sbiFleetToolbar .dashboard-search-shell input::placeholder,#sbiFleetSecondaryToolbar .dashboard-search-shell input::placeholder{font-size:0!important;color:transparent!important}}
    .sbi-fleet-search{position:relative;display:flex;align-items:center;width:100%;min-width:0;max-width:none;flex:1 1 auto}\n    .sbi-fleet-search #sbiFleetSearchSlot{display:flex;flex:1 1 auto;width:100%;min-width:0}\n    .sbi-fleet-search #search{display:block;width:100%!important;min-width:0;max-width:none;height:44px;box-sizing:border-box;padding-left:42px!important}
    .sbi-fleet-search-icon{position:absolute;left:14px;top:50%;transform:translateY(-50%);width:18px;height:18px;color:#7b8794;pointer-events:none;z-index:1}
    .sbi-fleet-search .search{width:100%!important;height:44px;padding:0 14px;border:1px solid #dce3e9;border-radius:10px;background:#fff;color:#334155;font-size:14px;font-weight:400;box-shadow:0 1px 2px rgba(15,23,42,.03)}\n    .sbi-fleet-search .search::placeholder{color:#929eaa;opacity:1}
    .sbi-fleet-search .search:focus{border-color:#9aaec0;box-shadow:0 0 0 3px rgba(35,83,119,.08)}
    #sbiFleetToolbar .sbi-fleet-add,#sbiFleetToolbar a.sbi-fleet-add{display:inline-flex!important;align-items:center;justify-content:center;gap:9px;min-height:46px;padding:0 20px!important;border:1px solid #ed6900!important;border-radius:10px!important;background:#f36d08!important;color:#fff!important;font-size:14px!important;font-weight:650!important;box-shadow:0 2px 5px rgba(243,109,8,.14);text-decoration:none!important;white-space:nowrap}
    #sbiFleetToolbar .sbi-fleet-add:hover{background:#df5f00!important;border-color:#df5f00!important}
    .sbi-fleet-tool-wrap{position:relative}
    .sbi-fleet-tool-button{display:inline-flex;align-items:center;justify-content:center;gap:9px;min-height:44px;padding:0 16px;border:1px solid #cbdced;border-radius:10px;background:#fff;color:#123b60;font-size:14px;font-weight:650;cursor:pointer;box-shadow:0 2px 5px rgba(15,53,84,.06)}\n    .sbi-fleet-tool-button .sbi-button-icon{width:17px;height:17px;flex:0 0 17px;display:block}
    .sbi-fleet-tool-button:hover,.sbi-fleet-tool-button[aria-expanded=true]{background:#f8fafc;border-color:#bfcbd6}
    .sbi-fleet-tool-icon{font-size:17px;line-height:1;color:#475569}
    .sbi-fleet-count-pill{display:inline-flex;align-items:center;justify-content:center;min-width:18px;height:18px;padding:0 5px;border-radius:99px;background:#eef2f6;color:#516171;font-size:11px}
    .sbi-fleet-menu{position:absolute;top:calc(100% + 7px);right:0;z-index:1200;min-width:190px;padding:6px;border:1px solid #e0e5ea;border-radius:11px;background:#fff;box-shadow:0 12px 32px rgba(15,35,55,.16)}
    .sbi-fleet-menu[hidden]{display:none!important}
    .sbi-fleet-menu button{display:flex;width:100%;align-items:center;gap:10px;padding:10px 11px;border:0;border-radius:7px;background:#fff;color:#263444;text-align:left;font:inherit;font-size:13px;font-weight:600;cursor:pointer}
    .sbi-fleet-menu button:hover{background:#f4f7fa}
    .sbi-fleet-menu button .sbi-button-icon{width:18px;height:18px;flex:0 0 18px;color:#64748b}
    .sbi-fleet-secondary-filter-panel{position:relative;z-index:1100;max-height:min(65vh,520px);overflow:auto;-webkit-overflow-scrolling:touch}
    @media(max-width:800px){
      #sbiFleetSecondaryToolbar{position:relative;z-index:20;overflow:visible!important}
      #sbiFleetSecondaryToolbar .sbi-fleet-tool-wrap{position:static!important}
      #sbiFleetSecondaryToolbar .sbi-fleet-column-menu{position:fixed!important;left:12px!important;right:12px!important;bottom:12px!important;top:auto!important;width:auto!important;max-height:min(70dvh,560px)!important;overflow-y:auto!important;z-index:3000!important;padding:10px!important}
      #sbiFleetSecondaryToolbar .sbi-fleet-column-menu label{min-height:42px;padding:10px 12px!important}
      #sbiFleetSecondaryToolbar .sbi-fleet-column-menu input{width:20px!important;height:20px!important;flex:0 0 20px}
      #sbiFleetSecondaryToolbar .sbi-fleet-secondary-filter-panel{max-height:60dvh;overflow-y:auto!important;overscroll-behavior:contain}
      #sbiFleetSecondaryToolbar .sbi-fleet-secondary-filter-grid{grid-template-columns:minmax(0,1fr)!important}
      #sbiFleetSecondaryToolbar .sbi-fleet-secondary-filter-grid select{min-height:44px!important;font-size:14px!important}
    }
    .sbi-fleet-column-menu{width:min(290px,calc(100vw - 28px));max-height:min(65vh,460px);overflow:auto}
    .sbi-fleet-column-menu .sbi-fleet-column-title{padding:8px 10px 10px;color:#64748b;font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.05em}
    .sbi-fleet-column-menu label{display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:7px;color:#2c3b49;font-size:13px;cursor:pointer}
    .sbi-fleet-column-menu label:hover{background:#f5f7f9}
    .sbi-fleet-column-menu input{accent-color:#176da5;width:15px;height:15px}
    .sbi-fleet-directory-card{padding:0!important;overflow:hidden;border:1px solid #d7e3ef!important;border-radius:14px!important;background:#fff!important;box-shadow:0 8px 24px rgba(15,45,75,.07)!important}
    .sbi-fleet-directory-card .sbi-filter-collapse{margin:0;padding:0;border:0;border-radius:0}
    .sbi-fleet-directory-card .sbi-filter-collapse>summary{display:none!important}
    .sbi-fleet-directory-card .sbi-filter-content{padding:12px 16px 14px;border-bottom:1px solid #edf0f3;background:#fbfcfd}
    .sbi-fleet-directory-card .sbi-filter-content .search{display:none!important}
    .sbi-fleet-directory-card .filter-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:9px!important;margin:0!important}
    .sbi-fleet-directory-card .filter-grid select{min-height:40px;border:1px solid #dfe5eb;border-radius:8px;background:#fff;color:#334155;padding:0 10px;font-size:12px}
    .sbi-fleet-directory-card .filter-grid #clearFilters{min-height:40px;border-radius:8px}
    .sbi-fleet-summary{display:flex!important;align-items:center;justify-content:space-between;gap:12px;padding:13px 16px 10px!important;margin:0!important;flex-wrap:wrap}
    .sbi-fleet-summary #count{margin:0;font-size:13px;font-weight:700;color:#455564}
    .sbi-fleet-summary label{font-size:12px!important;color:#64748b}
    .sbi-fleet-summary select{min-height:36px;border:1px solid #dfe5eb;border-radius:8px;padding:6px 10px!important;background:#fff;font-size:12px!important}
    .sbi-fleet-table-wrap{display:block!important;width:100%!important;max-width:100%!important;min-width:0!important;border:0!important;border-radius:0!important;overflow-x:hidden!important;overflow-y:visible!important;background:#fff}
    .sbi-fleet-table{display:table!important;width:100%!important;min-width:0!important;max-width:100%!important;table-layout:fixed!important;border-collapse:separate!important;border-spacing:0!important;font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif!important;font-size:13px!important;color:#344150}
    .sbi-fleet-table thead th{position:sticky;top:0;z-index:2;padding:13px 12px!important;border-top:1px solid #edf0f3!important;border-bottom:1px solid #e6eaee!important;border-left:0!important;border-right:0!important;background:#eaf2fb!important;color:#123b60!important;font-size:12px!important;font-weight:750!important;letter-spacing:.01em;white-space:nowrap;text-align:left;text-transform:none;overflow:hidden;text-overflow:ellipsis}
    .sbi-fleet-table tbody td{height:62px;padding:10px 12px!important;border-bottom:1px solid #e3ebf3!important;border-left:0!important;border-right:0!important;background:#fff!important;color:#465363!important;font-size:13px!important;font-weight:400!important;vertical-align:middle!important;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .sbi-fleet-table tbody tr:nth-child(even) td,.sbi-fleet-table tbody tr:nth-child(even) td:first-child{background:#fff!important}\n    .sbi-fleet-table tbody tr:hover td,.sbi-fleet-table tbody tr:hover td:first-child{background:#f8fafc!important}
    .sbi-fleet-table tbody tr:last-child td{border-bottom:0!important}
    .sbi-fleet-table .chariot-table-chassis a{color:#273747!important;font-weight:700;text-decoration:none}
    .sbi-fleet-table .chariot-table-chassis a:hover{color:#176fa8!important;text-decoration:underline}
    .sbi-fleet-row-actions{display:inline-flex!important;align-items:center!important;justify-content:flex-start!important;gap:6px!important;max-width:100%!important;white-space:nowrap!important;overflow:visible!important}
    .sbi-fleet-row-button{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:36px;padding:0 9px;border:1px solid #cbdced;border-radius:8px;background:#fff;color:#123b60;font-size:12px;font-weight:700;text-decoration:none;cursor:pointer}
    .sbi-fleet-row-button:hover{background:#f7f9fb;border-color:#c7d1da}
    .sbi-fleet-row-button .sbi-button-icon{width:16px;height:16px;flex:0 0 16px;display:block}
    .sbi-fleet-edit{color:#33485c}
    .sbi-fleet-table .sbi-row-menu>summary{width:34px;height:34px;border:1px solid #e0e5e9;border-radius:7px;background:#fff;color:#3f4d5c;font-size:16px;letter-spacing:1px}
    .sbi-fleet-table .badge{display:inline-flex;align-items:center;min-height:24px;padding:2px 10px;border-radius:999px;font-size:11px;font-weight:700;white-space:nowrap}
    .sbi-fleet-directory-card .chariot-pagination{padding:12px 16px;margin:0;border-top:1px solid #edf0f3}
    .sbi-fleet-table th:first-child,.sbi-fleet-table td:first-child{position:static!important;left:auto!important}\n    .sbi-fleet-table [data-fleet-column="reference"]{width:15%}\n    .sbi-fleet-table [data-fleet-column="engine"]{width:10%}\n    .sbi-fleet-table [data-fleet-column="client"]{width:20%}\n    .sbi-fleet-table [data-fleet-column="capacity"]{width:9%}\n    .sbi-fleet-table [data-fleet-column="height"]{width:9%}\n    .sbi-fleet-table [data-fleet-column="stock"]{width:9%}\n    .sbi-fleet-table [data-fleet-column="status"]{width:12%}\n    .sbi-fleet-table [data-fleet-column="actions"]{width:16%}\n    .sbi-fleet-table .chariot-table-actions-cell{padding:8px 8px!important;overflow:visible!important}\n    .sbi-fleet-table .sbi-fleet-row-actions .sbi-fleet-row-button{min-height:36px!important;height:36px!important;padding:0 9px!important;border:1px solid #d8e0e7!important;border-radius:8px!important;background:#fff!important;color:#34495b!important;font-size:12px!important;font-weight:600!important;line-height:1.2!important}\n    .sbi-fleet-table .sbi-fleet-row-actions .sbi-row-menu>summary{width:34px!important;height:36px!important;min-height:36px!important;min-width:34px!important;padding:0!important;border-radius:8px!important}\n    .sbi-fleet-table .sbi-fleet-row-actions .sbi-fleet-row-button .sbi-button-icon{width:15px!important;height:15px!important;min-width:15px!important;flex:0 0 15px!important}\n    @media(max-width:760px){.sbi-fleet-table thead th,.sbi-fleet-table tbody td{padding-left:7px!important;padding-right:7px!important;font-size:11px!important}.sbi-fleet-table .chariot-table-actions-cell{width:148px!important}.sbi-fleet-table .sbi-fleet-row-actions{gap:4px!important}.sbi-fleet-table .sbi-fleet-row-actions .sbi-fleet-row-button{height:34px!important;min-height:34px!important;padding:0 6px!important;font-size:10px!important}.sbi-fleet-table .sbi-row-menu>summary{width:30px!important;min-width:30px!important;height:34px!important;min-height:34px!important}}\n    @media(max-width:560px){.sbi-fleet-table [data-fleet-column="engine"],.sbi-fleet-table [data-fleet-column="stock"]{display:none!important}.sbi-fleet-table [data-fleet-column="reference"]{width:19%}.sbi-fleet-table [data-fleet-column="client"]{width:23%}.sbi-fleet-table [data-fleet-column="capacity"]{width:12%}.sbi-fleet-table [data-fleet-column="height"]{width:10%}.sbi-fleet-table [data-fleet-column="status"]{width:15%}.sbi-fleet-table [data-fleet-column="actions"]{width:21%}}\n    /* FleetPro full-width filter and readable action column */
    .sbi-fleet-directory-card .sbi-filter-collapse,
    .sbi-fleet-directory-card .sbi-filter-content{width:100%!important;max-width:none!important;box-sizing:border-box!important}
    .sbi-fleet-directory-card .sbi-filter-content{display:grid!important;grid-template-columns:minmax(0,1fr) auto!important;align-items:center!important;gap:14px!important;padding:18px 20px!important;background:#fff!important;border-bottom:1px solid #e6edf5!important}
    .sbi-fleet-directory-card .sbi-filter-content .filter-grid{display:grid!important;grid-template-columns:repeat(4,minmax(150px,1fr))!important;gap:10px!important;width:100%!important;min-width:0!important}
    .sbi-fleet-directory-card .sbi-filter-content .filter-grid select,
    .sbi-fleet-directory-card .sbi-filter-content .filter-grid #clearFilters{width:100%!important;min-width:0!important;box-sizing:border-box!important}
    .sbi-fleet-directory-card .sbi-filter-content .filter-grid #clearFilters{grid-column:auto!important}
    .sbi-fleet-directory-card .sbi-filter-content:has(.filter-grid) .sbi-filter-hint{grid-column:1/-1}
    .sbi-fleet-directory-card .sbi-fleet-summary{margin-left:auto!important}
    .sbi-fleet-directory-card .sbi-fleet-table-wrap{width:100%!important;max-width:100%!important;overflow-x:auto!important;overflow-y:visible!important}
    .sbi-fleet-directory-card .sbi-fleet-table{width:100%!important;min-width:1120px!important;max-width:none!important;table-layout:auto!important}
    .sbi-fleet-directory-card .sbi-fleet-table th[data-fleet-column="actions"],
    .sbi-fleet-directory-card .sbi-fleet-table td[data-fleet-column="actions"]{width:245px!important;min-width:245px!important;white-space:nowrap!important}
    .sbi-fleet-directory-card .sbi-fleet-table td[data-fleet-column="actions"]{overflow:visible!important}
    .sbi-fleet-directory-card .sbi-fleet-row-actions{gap:7px!important;max-width:none!important}
    @media(max-width:900px){
      .sbi-fleet-directory-card .sbi-filter-content{grid-template-columns:minmax(0,1fr)!important}
      .sbi-fleet-directory-card .sbi-filter-content .filter-grid{grid-template-columns:repeat(2,minmax(0,1fr))!important}
      .sbi-fleet-directory-card .sbi-fleet-table{min-width:1120px!important}
    }
    @media(max-width:480px){
      .sbi-fleet-directory-card .sbi-filter-content .filter-grid{grid-template-columns:minmax(0,1fr)!important}
    }
    @media(max-width:760px){
      .sbi-fleet-toolbar{gap:10px}
      .sbi-fleet-toolbar-top{align-items:stretch}
      .sbi-fleet-toolbar-right{width:100%;display:grid;grid-template-columns:1fr 1fr}
      .sbi-fleet-add{grid-column:1/-1;width:100%;box-sizing:border-box}
      .sbi-fleet-toolbar-bottom{display:grid;grid-template-columns:minmax(0,1fr);align-items:stretch}
      .sbi-fleet-search{width:100%;min-width:0}
      .sbi-fleet-search #sbiFleetSearchSlot,.sbi-fleet-search #search{width:100%!important;min-width:0}
      .sbi-fleet-toolbar-tools{display:grid;grid-template-columns:1fr 1fr;width:100%}
      .sbi-fleet-tool-button{width:100%;box-sizing:border-box}
      .sbi-fleet-summary{align-items:flex-start!important}
    }
    /* Unified control system: consistent sizing, typography, radius and spacing */
    #sbiFleetToolbar .sbi-fleet-add,
    #sbiFleetToolbar .sbi-fleet-tool-button,
    .sbi-fleet-row-actions .sbi-fleet-row-button,
    .sbi-fleet-row-actions .sbi-row-menu>summary{
      box-sizing:border-box!important;
      min-height:44px!important;
      border-radius:10px!important;
      font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif!important;
      font-size:14px!important;
      font-weight:600!important;
      line-height:1.25!important;
      letter-spacing:0!important;
    }
    #sbiFleetToolbar .sbi-fleet-add,
    #sbiFleetToolbar .sbi-fleet-tool-button{
      min-height:46px!important;
      padding:0 16px!important;
    }
    .sbi-fleet-row-actions{display:flex;align-items:center;gap:8px;flex-wrap:nowrap}
    .sbi-fleet-toolbar .sbi-button-icon,.sbi-fleet-menu .sbi-button-icon,.sbi-row-menu-panel .sbi-button-icon,.sbi-fleet-row-actions .sbi-button-icon{display:inline-block;width:17px;height:17px;min-width:17px;flex:0 0 17px;vertical-align:middle;stroke:currentColor}
    .sbi-fleet-menu button .sbi-button-icon{width:17px;height:17px;flex:0 0 17px}
    .sbi-fleet-row-actions .sbi-fleet-row-button{
      display:inline-flex!important;align-items:center!important;justify-content:center!important;
      gap:8px!important;padding:0 12px!important;white-space:nowrap;
      border:1px solid #d8e0e7!important;background:#fff!important;color:#34495b!important;
      box-shadow:0 1px 2px rgba(15,35,55,.04)!important;text-decoration:none!important;
      cursor:pointer!important;
    }
    .sbi-fleet-row-actions .sbi-fleet-row-button:hover,
    .sbi-fleet-row-actions .sbi-row-menu>summary:hover{background:#f6f8fa!important;border-color:#bdc9d4!important}
    .sbi-fleet-row-actions .sbi-row-menu>summary{
      display:inline-flex!important;align-items:center!important;justify-content:center!important;
      width:44px!important;height:44px!important;padding:0!important;
      border:1px solid #d8e0e7!important;background:#fff!important;color:#34495b!important;
      box-shadow:0 1px 2px rgba(15,35,55,.04)!important;cursor:pointer!important;
    }
    #sbiFleetToolbar button:focus-visible,
    .sbi-fleet-row-actions button:focus-visible{outline:2px solid #93bdf5!important;outline-offset:2px}
    /* Fleet search layout fix: keep the input inside its dark search shell. */
    #sbiFleetToolbar .dashboard-search-shell,
    #sbiFleetSecondaryToolbar .dashboard-search-shell{
      display:flex!important;align-items:stretch!important;gap:0!important;
      width:100%!important;max-width:560px!important;min-width:0!important;
      height:42px!important;min-height:42px!important;box-sizing:border-box!important;
      overflow:hidden!important;
    }
    #sbiFleetToolbar .dashboard-search-shell #sbiFleetSearchSlot,
    #sbiFleetSecondaryToolbar .dashboard-search-shell #sbiFleetSearchSlot{
      display:flex!important;flex:1 1 0!important;width:0!important;min-width:0!important;
      height:100%!important;overflow:hidden!important;
    }
    #sbiFleetToolbar .dashboard-search-shell #sbiFleetSearchSlot input,
    #sbiFleetSecondaryToolbar .dashboard-search-shell #sbiFleetSearchSlot input,
    #sbiFleetToolbar .dashboard-search-shell input#search,
    #sbiFleetSecondaryToolbar .dashboard-search-shell input#search{
      display:block!important;position:static!important;float:none!important;
      flex:1 1 0!important;width:100%!important;min-width:0!important;max-width:100%!important;
      height:100%!important;min-height:0!important;box-sizing:border-box!important;
      margin:0!important;padding:0 12px!important;border:0!important;border-radius:0!important;
      background:transparent!important;color:#fff!important;-webkit-text-fill-color:#fff!important;
      font-family:inherit!important;font-size:14px!important;line-height:normal!important;
      box-shadow:none!important;transform:none!important;
    }
    #sbiFleetToolbar .dashboard-search-shell input::placeholder,
    #sbiFleetSecondaryToolbar .dashboard-search-shell input::placeholder{
      color:rgba(255,255,255,.78)!important;-webkit-text-fill-color:rgba(255,255,255,.78)!important;
      opacity:1!important;font-size:13px!important;
    }
    #sbiFleetToolbar .dashboard-search-shell .search-action,
    #sbiFleetSecondaryToolbar .dashboard-search-shell .search-action{
      position:static!important;flex:0 0 42px!important;width:42px!important;min-width:42px!important;
      height:100%!important;min-height:0!important;align-self:stretch!important;
    }
    @media(max-width:800px){
      #sbiFleetToolbar .sbi-fleet-toolbar-bottom,
      #sbiFleetSecondaryToolbar .sbi-fleet-toolbar-bottom{
        display:grid!important;grid-template-columns:minmax(0,1fr)!important;
        grid-auto-flow:row!important;align-items:stretch!important;gap:12px!important;
        width:100%!important;min-width:0!important;
      }
      #sbiFleetToolbar .dashboard-search-shell,
      #sbiFleetSecondaryToolbar .dashboard-search-shell{
        grid-column:1!important;grid-row:1!important;flex:none!important;
        width:100%!important;max-width:none!important;height:44px!important;min-height:44px!important;
        margin:0!important;
      }
      #sbiFleetToolbar .sbi-fleet-toolbar-tools,
      #sbiFleetSecondaryToolbar .sbi-fleet-toolbar-tools{
        grid-column:1!important;grid-row:2!important;display:grid!important;
        grid-template-columns:repeat(2,minmax(0,1fr))!important;
        width:100%!important;min-width:0!important;justify-content:stretch!important;
      }
      #sbiFleetToolbar .sbi-fleet-toolbar-tools>*,
      #sbiFleetSecondaryToolbar .sbi-fleet-toolbar-tools>*{
        width:100%!important;min-width:0!important;box-sizing:border-box!important;
      }
      #sbiFleetToolbar .dashboard-search-shell input,
      #sbiFleetSecondaryToolbar .dashboard-search-shell input{
        font-size:13px!important;padding:0 10px!important;
      }
      #sbiFleetToolbar .dashboard-search-shell .search-action,
      #sbiFleetSecondaryToolbar .dashboard-search-shell .search-action{
        flex-basis:42px!important;width:42px!important;min-width:42px!important;
      }
    }
    @media(max-width:380px){
      #sbiFleetToolbar .dashboard-search-shell input::placeholder,
      #sbiFleetSecondaryToolbar .dashboard-search-shell input::placeholder{
        font-size:11px!important;color:rgba(255,255,255,.78)!important;
      }
    }
    /* The toolbar now owns the dashboard-style global search; avoid a duplicate in the header. */
    body.sbi-fleet-page-active header.top .sbi-global-search-wrap{display:none!important}
    /* On phones, sticky edge columns overlap the horizontally scrolling cells
       and visually cover their text. Let every column scroll normally. */
    @media(max-width:800px){
      /* The page has its own fleet search. Hide the duplicate shared global
         search in the header on phones, keeping the menu and user controls. */
      body.sbi-fleet-page-active header.top .sbi-global-search-wrap{
        display:none!important;
      }
      body.sbi-fleet-page-active header.top{
        min-height:64px!important;height:auto!important;
      }
      .chariot-data-table.sbi-fleet-table th:first-child,
      .chariot-data-table.sbi-fleet-table td:first-child,
      .chariot-data-table.sbi-fleet-table th[data-fleet-column="actions"],
      .chariot-data-table.sbi-fleet-table td[data-fleet-column="actions"]{
        position:static!important;left:auto!important;right:auto!important;
        z-index:auto!important;box-shadow:none!important;
      }
      .chariot-data-table.sbi-fleet-table thead th:first-child,
      .chariot-data-table.sbi-fleet-table thead th[data-fleet-column="actions"]{
        z-index:auto!important;
      }
    }
  `;
  document.head.appendChild(style);
}
function setupSbiFleetDirectoryToolbar(searchInput){
  ensureSbiFleetDirectoryStyles();
  ensureSbiFleetColumnAndActionFixes();
  if(document.getElementById('sbiFleetToolbar'))return;
  const list=document.getElementById('list');
  const card=list?.closest('.card');
  const main=document.querySelector('main.content');
  if(!card||!main)return;
  main.classList.add('sbi-fleet-page');
  document.body.classList.add('sbi-fleet-page-active');
  document.body.classList.add('sbi-fleet-modern-font');
  card.classList.add('sbi-fleet-directory-card');
  const details=card.querySelector('.sbi-filter-collapse');
  if(details){details.classList.add('sbi-fleet-filter-details');details.open=false}
  const summary=document.getElementById('count')?.parentElement;
  if(summary)summary.classList.add('sbi-fleet-summary');
  const toolbar=document.createElement('section');toolbar.id='sbiFleetToolbar';toolbar.className='sbi-fleet-toolbar';
  toolbar.innerHTML='<div class="sbi-fleet-toolbar-top"><div class="sbi-fleet-toolbar-top-label"><strong>Parc de chariots</strong><span>Gestion du stock et des équipements</span></div><div class="sbi-fleet-toolbar-right"><div id="sbiFleetAddSlot"></div><div class="sbi-fleet-tool-wrap"><button type="button" id="sbiFleetExportBtn" class="sbi-fleet-tool-button" aria-expanded="false"><svg class="sbi-button-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5"/><path d="M5 17v4h14v-4"/></svg> Exporter</button><div id="sbiFleetExportMenu" class="sbi-fleet-menu" hidden><button type="button" data-sbi-fleet-export="pdf"><svg class="sbi-button-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 8V3h10v5M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2"/><path d="M7 14h10v7H7z"/></svg> Exporter PDF</button><button type="button" data-sbi-fleet-export="csv"><svg class="sbi-button-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3h7v7M21 3 11 13"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg> Exporter CSV</button><button type="button" data-sbi-fleet-export="excel"><svg class="sbi-button-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3h7v7M21 3 11 13"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg> Exporter Excel</button></div></div></div></div><div class="sbi-fleet-toolbar-bottom"><div class="search-shell sbi-global-searchbar dashboard-search-shell" role="search"><button type="button" class="search-action" aria-label="Rechercher"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><path d="M16.5 16.5L21 21"></path></svg></button><div id="sbiFleetSearchSlot"></div></div><div class="sbi-fleet-toolbar-tools"><button type="button" id="sbiFleetFilterBtn" class="sbi-fleet-tool-button" aria-expanded="false"><svg class="sbi-button-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M7 12h10m-7 6h4"/></svg> Filtres <span id="sbiFleetFilterCount" class="sbi-fleet-count-pill">0</span></button><div class="sbi-fleet-tool-wrap"><button type="button" id="sbiFleetColumnsBtn" class="sbi-fleet-tool-button" aria-expanded="false"><svg class="sbi-button-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="7" height="7" rx="1"/><rect x="14" y="4" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 15h7M14 19h7"/></svg> Colonnes</button><div id="sbiFleetColumnsMenu" class="sbi-fleet-menu sbi-fleet-column-menu" hidden></div></div></div></div>';
  const pageHead=main.querySelector('.page-head');
  const oldActions=pageHead?.querySelector('.actions');
  const addLink=oldActions?.querySelector('a.admin-only-action');
  const addSlot=toolbar.querySelector('#sbiFleetAddSlot');
  if(addLink){addLink.classList.add('sbi-fleet-add');addLink.innerHTML='<svg class="sbi-button-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg> Nouveau chariot';addSlot.appendChild(addLink)}
  else if(isAdmin()){const link=document.createElement('a');link.href='nouveau-chariot.html';link.className='sbi-fleet-add';link.innerHTML='<svg class="sbi-button-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg> Nouveau chariot';addSlot.appendChild(link)}
  oldActions?.querySelectorAll('button').forEach(button=>button.remove());
  if(oldActions&&!oldActions.children.length)oldActions.remove();
  const searchSlot=toolbar.querySelector('#sbiFleetSearchSlot');
  const searchShell=toolbar.querySelector('.dashboard-search-shell');
  if(searchInput){searchInput.placeholder='Recherche globale : châssis, série, client, moteur...';searchInput.autocomplete='off';searchInput.setAttribute('aria-controls','siteGlobalSearchResults');searchInput.setAttribute('aria-expanded','false');searchSlot.appendChild(searchInput);initDashboardGlobalSearch(searchInput);}
  searchShell.querySelector('.search-action')?.addEventListener('click',()=>{const q=searchInput?.value||'';if(q.trim())goToGlobalSearch(q);else{searchInput?.focus();window.__openDashboardSearch?.()}});
  main.insertBefore(toolbar,card);
  main.classList.add('sbi-fleet-secondary-ready');
  const filterButton=toolbar.querySelector('#sbiFleetFilterBtn');
  filterButton.addEventListener('click',()=>{if(!details)return;details.open=!details.open;filterButton.setAttribute('aria-expanded',String(details.open));});
  const exportButton=toolbar.querySelector('#sbiFleetExportBtn'),exportMenu=toolbar.querySelector('#sbiFleetExportMenu');
  exportButton.addEventListener('click',()=>{const open=exportMenu.hidden;exportMenu.hidden=!open;exportButton.setAttribute('aria-expanded',String(open));});
  exportMenu.addEventListener('click',event=>{const button=event.target.closest('[data-sbi-fleet-export]');if(!button)return;exportMenu.hidden=true;exportButton.setAttribute('aria-expanded','false');const type=button.dataset.sbiFleetExport;if(type==='pdf')exportChariotsPDF();else if(type==='excel')exportChariotsExcel();else if(type==='csv')exportSbiChariotsCSV();});
  const columnsButton=toolbar.querySelector('#sbiFleetColumnsBtn'),columnsMenu=toolbar.querySelector('#sbiFleetColumnsMenu');
  const visible=getSbiFleetVisibleColumns();
  columnsMenu.innerHTML='<div class="sbi-fleet-column-title">Afficher les colonnes</div>'+SBI_FLEET_COLUMNS.map(col=>'<label><input type="checkbox" data-sbi-fleet-column="'+col.key+'" '+(visible.has(col.key)?'checked':'')+' '+(col.fixed?'disabled':'')+'><span>'+col.label+'</span></label>').join('');
  columnsButton.addEventListener('click',()=>{
    const open=columnsMenu.hidden;
    columnsMenu.hidden=!open;
    columnsButton.setAttribute('aria-expanded',String(open));
    if(!open){columnsMenu.style.position='';columnsMenu.style.left='';columnsMenu.style.right='';columnsMenu.style.top='';columnsMenu.style.bottom='';columnsMenu.style.width='';columnsMenu.style.maxHeight='';return;}
    columnsMenu.scrollTop=0;
    if(window.matchMedia('(max-width: 800px)').matches){
      columnsMenu.style.position='fixed';
      columnsMenu.style.right='auto';
      columnsMenu.style.bottom='auto';
      columnsMenu.style.width='min(290px, calc(100vw - 24px))';
      columnsMenu.style.maxHeight='calc(100dvh - 24px)';
      const anchor=columnsButton.getBoundingClientRect();
      const menuWidth=Math.min(290,window.innerWidth-24);
      const left=Math.max(12,Math.min(anchor.right-menuWidth,window.innerWidth-menuWidth-12));
      columnsMenu.style.left=left+'px';
      columnsMenu.style.top='12px';
      const menuHeight=Math.min(columnsMenu.scrollHeight,window.innerHeight-24);
      const below=window.innerHeight-anchor.bottom-8;
      const above=anchor.top-8;
      const top=below>=menuHeight?anchor.bottom+8:(above>=menuHeight?anchor.top-menuHeight-8:Math.max(12,Math.min(anchor.bottom+8,window.innerHeight-menuHeight-12)));
      columnsMenu.style.top=top+'px';
    }
  });
  columnsMenu.addEventListener('change',event=>{const input=event.target.closest('[data-sbi-fleet-column]');if(!input)return;const next=getSbiFleetVisibleColumns();if(input.checked)next.add(input.dataset.sbiFleetColumn);else next.delete(input.dataset.sbiFleetColumn);next.add('reference');next.add('actions');try{localStorage.setItem(SBI_FLEET_COLUMNS_KEY,JSON.stringify([...next]))}catch(_){}applySbiFleetColumnVisibility(document);});
  document.addEventListener('click',event=>{
    if(!event.target.closest('#sbiFleetExportBtn,#sbiFleetExportMenu')){exportMenu.hidden=true;exportButton.setAttribute('aria-expanded','false')}
    if(!event.target.closest('#sbiFleetColumnsBtn,#sbiFleetColumnsMenu')){columnsMenu.hidden=true;columnsButton.setAttribute('aria-expanded','false')}
  });
  document.addEventListener('keydown',event=>{if(event.key==='Escape'){exportMenu.hidden=true;columnsMenu.hidden=true;exportButton.setAttribute('aria-expanded','false');columnsButton.setAttribute('aria-expanded','false')}});
}
async function exportSbiChariotsCSV(){
  try{
    await ensureChariotsForExport();
    const rows=exportMachineRows();
    if(!rows.length){alert('Aucun chariot à exporter.');return}
    const headers=Object.keys(rows[0]);
    const cell=value=>{let text=exportSafeText(value).replace(/\r?\n/g,' ');if(/^[=+@-]/.test(text))text="'"+text;return '"'+text.replace(/"/g,'""')+'"'};
    const csv='\uFEFF'+headers.map(header=>cell(header)).join(';')+'\r\n'+rows.map(row=>headers.map(header=>cell(row[header])).join(';')).join('\r\n');
    const stamp=new Date().toISOString().slice(0,10);
    exportDownloadBlob(new Blob([csv],{type:'text/csv;charset=utf-8'}),'SBI_chariots_'+stamp+'.csv');
  }catch(error){console.error('Export CSV',error);alert(error?.message||'Impossible d’exporter les chariots en CSV.')}
}
async function chariotsPage(){
  if(!await session())return;
  await loadSbiExtraOptions();
  // Show the cached fleet immediately, then refresh the authoritative server data.
  const hadCachedFleet=hydrateCachedChariots();
  if(!hadCachedFleet)await loadChariots();
  if(Array.isArray(DELIVERY_PLANS)&&DELIVERY_PLANS.length===0)DELIVERY_PLANS=readCachedDeliveryPlans();
  if(!DELIVERY_PLANS.length){
    try{await loadDeliveryPlans()}catch(e){DELIVERY_PLANS=readCachedDeliveryPlans()}
  }
  const initialSearch=new URLSearchParams(window.location.search).get('search')||'';
  const searchEl=$('#search');
  if(searchEl)searchEl.value='';
  setupSbiFleetDirectoryToolbar(searchEl);
  // Keep the dashboard-style global search in the top toolbar and add a
  // separate local search dedicated to filtering rows in this table.
  const tableSearch=document.createElement('input');
  tableSearch.type='search';
  tableSearch.id='tableSearch';
  tableSearch.className='search sbi-fleet-secondary-search';
  tableSearch.placeholder='Rechercher dans le tableau : châssis, moteur, client...';
  tableSearch.autocomplete='off';
  tableSearch.value=initialSearch;
  const tableSearchWrap=document.createElement('div');
  tableSearchWrap.className='sbi-fleet-table-search-wrap';
  tableSearchWrap.style.cssText='width:100%;margin:12px 0 10px;';
  tableSearchWrap.appendChild(tableSearch);
  const countRow=$('#count')?.parentElement;
  if(countRow)countRow.parentElement.insertBefore(tableSearchWrap,countRow);
  const ids=['engineFilter','capacityFilter','mastFilter','heightFilter'];
  const stockFilter=$('#stockFilter');
  addSbiExtraOptionsFilter('.sbi-filter-content .filter-grid','extraOptionsFilter');
  const pageSize=10;
  let currentPage=1;
  function fill(){
    const defs=[
      ['engineFilter','engine','Moteur : Tous'],
      ['capacityFilter','capacity','Capacité : Toutes'],
      ['mastFilter','mast_type','Mât : Tous'],
      ['heightFilter','lifting_height','Hauteur : Toutes']
    ];
    defs.forEach(([id,k,label])=>{
      const e=$('#'+id);
      if(!e)return;
      const old=e.value;
      let vals;
      if(id==='capacityFilter')vals=['2.5T','3T','3.8T','3.5T (TT)','5T','7T','10T','12T'];
      else vals=[...new Set(CHARIOTS.map(c=>String(c[k]||'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
      e.innerHTML=`<option value="">${label}</option>`+vals.map(v=>`<option value="${esc(v)}">${esc(v)}</option>`).join('');
      if(vals.includes(old))e.value=old;
    });
  }
  function stockKey(value){return normalizeStatus(value).replace(/[\s_-]/g,'')}
  function updateActiveFilterCount(){
    const active=[tableSearch.value.trim(),$('#statusFilter')?.value,stockFilter?.value,$('#engineFilter')?.value,$('#capacityFilter')?.value,$('#mastFilter')?.value,$('#heightFilter')?.value,$('#extraOptionsFilter')?.value].filter(Boolean).length;
    const badge=$('#sbiActiveFilterCount');
    if(badge)badge.textContent=active+' filtre actif'+(active===1?'':'s');
    const toolbarCount=$('#sbiFleetFilterCount');if(toolbarCount)toolbarCount.textContent=String(active);
  }
  function render(){
    fill();
    let rows=CHARIOTS;
    const sf=$('#statusFilter')?.value||'';
    const location=stockFilter?.value||'';
    if(sf==='stock')rows=rows.filter(isStock);
    if(sf==='planned'){
      const today=localISODateGlobal();
      const bookings=new Set(DELIVERY_PLANS.filter(p=>p.date>=today).map(p=>String(p.qr)));
      rows=rows.filter(c=>!isDelivered(c)&&bookings.has(String(c.qr_id)));
    }
    if(sf==='showroom')rows=rows.filter(c=>!isDelivered(c)&&/^(stock )?showroom( |$)/.test(normalizeStatus(c.stock)));
    if(sf==='incomplete')rows=rows.filter(sbiIncompleteRecord);
    if(sf==='issues')rows=rows.filter(c=>sbiOpenIssues(c).length);
    if(sf==='month')rows=rows.filter(c=>isDelivered(c)&&String(c.delivery_date||'').startsWith(localISODateGlobal().slice(0,7)));
    if(sf==='delivered')rows=rows.filter(isDelivered);
    if(sf==='reserved')rows=rows.filter(c=>normalizeStatus(c.status)==='reserve');
    if(sf==='modification')rows=rows.filter(c=>normalizeStatus(c.status)==='modification production');
    if(sf==='preparation')rows=rows.filter(c=>normalizeStatus(c.status)==='preparation livraison');
    if(sf==='ready-missing')rows=rows.filter(c=>sbiReady(c)&&sbiIncompleteRecord(c));
    if(sf==='ready')rows=rows.filter(c=>normalizeStatus(c.status)==='pret a livrer');
    if(location)rows=rows.filter(c=>stockKey(c.stock)===stockKey(location));
    const q=tableSearch.value.trim().toLowerCase();
    const fs=[['engineFilter','engine'],['capacityFilter','capacity'],['mastFilter','mast_type'],['heightFilter','lifting_height']];
    const optionFilter=$('#extraOptionsFilter')?.value||'';
    rows=rows.filter(c=>(!q||[c.qr_id,c.chassis,c.serial_number,c.engine,c.client,c.capacity,c.color,...getSbiExtraOptions(c.qr_id)].some(v=>String(v||'').toLowerCase().includes(q)))&&fs.every(([id,k])=>!$('#'+id)?.value||norm(c[k])===norm($('#'+id).value))&&(!optionFilter||getSbiExtraOptions(c.qr_id).includes(optionFilter)));
    const sortMode=$('#sortFilter')?.value||'updated_desc';
    const textCompare=(a,b)=>String(a??'').localeCompare(String(b??''),'fr',{numeric:true,sensitivity:'base'});
    const timeValue=c=>{const t=Date.parse(c?.updated_at||c?.created_at||'');return Number.isFinite(t)?t:0};
    const createdValue=c=>{const t=Date.parse(c?.created_at||'');return Number.isFinite(t)?t:0};
    const sorters={
      updated_desc:(a,b)=>timeValue(b)-timeValue(a),
      updated_asc:(a,b)=>timeValue(a)-timeValue(b),
      created_desc:(a,b)=>createdValue(b)-createdValue(a),
      created_asc:(a,b)=>createdValue(a)-createdValue(b),
      chassis_asc:(a,b)=>textCompare(a.chassis,b.chassis),
      chassis_desc:(a,b)=>textCompare(b.chassis,a.chassis),
      capacity_asc:(a,b)=>textCompare(a.capacity,b.capacity),
      capacity_desc:(a,b)=>textCompare(b.capacity,a.capacity),
      client_asc:(a,b)=>textCompare(a.client,b.client),
      client_desc:(a,b)=>textCompare(b.client,a.client),
      status_asc:(a,b)=>textCompare(a.status,b.status),
      status_desc:(a,b)=>textCompare(b.status,a.status)
    };
    sorters.chassis_asc=(a,b)=>textCompare(chariotReference(a),chariotReference(b));sorters.chassis_desc=(a,b)=>textCompare(chariotReference(b),chariotReference(a));
    rows=[...rows].sort(sorters[sortMode]||sorters.updated_desc);
    $('#count').textContent=rows.length+' chariot'+(rows.length!==1?'s':'');
    updateActiveFilterCount();
    const totalPages=Math.max(1,Math.ceil(rows.length/pageSize));
    currentPage=Math.min(Math.max(1,currentPage),totalPages);
    const start=(currentPage-1)*pageSize;
    const pageRows=rows.slice(start,start+pageSize);
    const rangeText=rows.length?'Affichage '+(start+1)+'–'+Math.min(start+pageSize,rows.length)+' sur '+rows.length+' chariots':'';
    const pagination=rows.length>pageSize ? '<nav class="chariot-pagination" aria-label="Pagination des chariots"><span class="chariot-pagination-range">'+rangeText+'</span><div class="chariot-pagination-controls"><button type="button" class="btn light chariot-page-btn" data-page="'+(currentPage-1)+'" '+(currentPage===1?'disabled':'')+'>‹ Précédent</button><span class="chariot-page-number">Page '+currentPage+' / '+totalPages+'</span><button type="button" class="btn light chariot-page-btn" data-page="'+(currentPage+1)+'" '+(currentPage===totalPages?'disabled':'')+'>Suivant ›</button></div></nav>' : '';
    $('#list').innerHTML=(pageRows.length?renderChariotTable(pageRows,'',pageSize):'<div class="empty">Aucun résultat.</div>')+pagination;
    applySbiFleetColumnVisibility($('#list'));
    window.SbiFirst?.parc(pageRows);
    $('#list').querySelectorAll('[data-page]').forEach(button=>{button.onclick=()=>{const next=Number(button.dataset.page);if(Number.isFinite(next)&&next>=1&&next<=totalPages&&next!==currentPage){currentPage=next;render();}}});
  }
  $('#extraOptionsFilter')?.addEventListener('change',()=>{currentPage=1;render()});
  $('#sortFilter')?.addEventListener('change',()=>{currentPage=1;render()});
  tableSearch.addEventListener('input',()=>{currentPage=1;render()});
  $('#statusFilter').addEventListener('change',()=>{currentPage=1;render()});
  stockFilter?.addEventListener('change',()=>{currentPage=1;render()});
  ids.forEach(id=>$('#'+id).addEventListener('change',()=>{currentPage=1;render()}));
  $('#clearFilters').onclick=()=>{
    ids.forEach(id=>$('#'+id).value='');
    $('#statusFilter').value='';
    if(stockFilter)stockFilter.value='';
    tableSearch.value='';
    currentPage=1;
    render();
  };
  sbiFleetQuickFilters();
  const memory=sbiViewMemory('fleet'),previous=memory.read();
  const controls=[tableSearch,stockFilter,...['statusFilter','engineFilter','capacityFilter','mastFilter','heightFilter','extraOptionsFilter','sortFilter'].map(k=>document.getElementById(k))].filter(Boolean);
  if(sbiReturning()&&previous.values){
    fill();
    for(const field of controls)if(field.id in previous.values)field.value=previous.values[field.id];
    currentPage=previous.page||1;
    document.querySelectorAll('#sxQuick button').forEach(b=>b.setAttribute('aria-pressed',String(b.value===$('#statusFilter').value)));
  }
  window.addEventListener('pagehide',()=>memory.write({scroll:scrollY,page:currentPage,values:Object.fromEntries(controls.map(el=>[el.id,el.value]))}));
  render();
  if(sbiReturning()&&previous.scroll)requestAnimationFrame(()=>scrollTo(0,previous.scroll));
  // Reveal the page only after the FleetPro toolbar and first table render exist.
  document.documentElement.classList.remove('sbi-fleet-preload');
  window.__SBI_CHARIOT_LIST_REFRESH=async()=>{await loadChariots();try{await loadDeliveryPlans()}catch(e){DELIVERY_PLANS=readCachedDeliveryPlans()}render()};
  if(hadCachedFleet){
    // Do not hold the page open for the network: refresh and redraw when current data arrives.
    Promise.resolve().then(async()=>{
      try{
        await loadChariots();
        try{await loadDeliveryPlans()}catch(e){DELIVERY_PLANS=readCachedDeliveryPlans()}
        render();
      }catch(e){console.warn('Actualisation de Tous les chariots impossible; données en cache conservées.',e)}
    });
  }
  function highlightCard(qr,message=''){
    const el=document.querySelector(`[data-card-id="${CSS.escape(String(qr))}"]`);
    if(!el)return;
    el.classList.add('sbi-live-highlight');
    setTimeout(()=>el.classList.remove('sbi-live-highlight'),3000);
    if(message)toastCardUpdate(qr,message);
  }
  startSbiRealtime(async evt=>{
    if(document.visibilityState==='hidden')return;
    const before=new Map(CHARIOTS.map(c=>[String(c.qr_id),String(c.updated_at||'')]));
    try{
      await loadChariots();
      try{await loadDeliveryPlans()}catch(e){DELIVERY_PLANS=readCachedDeliveryPlans()}
      render();
      const qr=evt?.payload?.new?.qr_id||evt?.payload?.old?.qr_id||'';
      const changed=qr?String(before.get(String(qr))||'')!==String(CHARIOTS.find(c=>String(c.qr_id)===String(qr))?.updated_at||''):true;
      if(evt?.table==='chariots')highlightCard(qr,changed?'Mise à jour':'');
    }catch(e){console.warn('Actualisation temps réel chariots/planning',e)}
  },['chariots','maintenance']);
  window.__SBI_CHARIOTS_LIVE_TIMER=window.__SBI_CHARIOTS_LIVE_TIMER||setInterval(async()=>{
    if(document.visibilityState==='hidden')return;
    try{await loadChariots();await loadDeliveryPlans();render()}catch(e){try{DELIVERY_PLANS=readCachedDeliveryPlans();render()}catch(_){}}
  },30000);
}
function workflowStepState(c,stepIndex,planned){
  const st=normalizeStatus(c?.status);
  const order={'en fabrication':0,'en stock':1,'reserve':2,'modification production':3,'preparation livraison':4,'pret a livrer':5,'livre':6};
  const current=order[st] ?? 0;
  if(stepIndex<current)return'complete';
  if(stepIndex===current)return'current';
  if(stepIndex===2&&current>=2&&planned)return'complete';
  return'pending';
}
function renderWorkflowSteps(c,planned){
  const box=document.getElementById('workflowSteps');
  if(!box)return;
  const steps=[
    {key:'en fabrication',label:'Fabrication'},
    {key:'en stock',label:'En stock'},
    {key:'reserve',label:'Réservé'},
    {key:'modification production',label:'Modification production'},
    {key:'preparation livraison',label:'Préparation livraison'},
    {key:'pret a livrer',label:'Prêt à livrer'},
    {key:'livre',label:'Livré'}
  ];
  const current=normalizeStatus(c?.status);
  const currentIndex=Math.max(0,steps.findIndex(s=>s.key===current));
  const currentLabel=steps[currentIndex]?.label||String(c?.status||'—');
  const segments=steps.map((step,index)=>{
    const state=index<currentIndex?'complete':index===currentIndex?'current':'pending';
    return `<span class="workflow-progress-segment ${state}" aria-hidden="true"></span>`;
  }).join('');
  const plannedBadge=planned?'<span class="workflow-planned">✓ Livraison planifiée</span>':'';
  box.innerHTML=`<section class="workflow-card workflow-card-compact" role="group" aria-label="Progression du workflow livraison">
    <div class="workflow-head">
      <div class="workflow-main-label"><strong>Workflow livraison</strong><div class="workflow-current">Étape actuelle : <b>${esc(currentLabel)}</b></div></div>
      <div class="workflow-summary"><span class="workflow-step-count">Étape ${currentIndex+1} / ${steps.length}</span>${plannedBadge}</div>
    </div>
    <div class="workflow-progress" role="progressbar" aria-label="Avancement de la livraison" aria-valuemin="1" aria-valuemax="${steps.length}" aria-valuenow="${currentIndex+1}" aria-valuetext="Étape ${currentIndex+1} sur ${steps.length} : ${esc(currentLabel)}">${segments}</div>
    <div class="workflow-progress-labels"><span>Fabrication</span><span>Livré</span></div>
  </section>`;
}
function ensureReadinessModalStyles(){
  if(document.getElementById('sbi-readiness-modal-styles'))return;
  const style=document.createElement('style');style.id='sbi-readiness-modal-styles';style.textContent=`
.sbi-readiness-modal-backdrop{position:fixed;inset:0;background:rgba(15,27,39,.52);display:flex;align-items:center;justify-content:center;padding:16px;z-index:10000;backdrop-filter:blur(2px)}
.sbi-readiness-modal{width:min(520px,100%);max-height:min(760px,92vh);overflow:auto;background:#fff;border:1px solid #dbe5ef;border-radius:18px;box-shadow:0 24px 70px rgba(20,35,50,.24)}
.sbi-readiness-head{display:flex;align-items:flex-start;justify-content:space-between;gap:14px;padding:18px 20px 12px;border-bottom:1px solid #e8eef4}.sbi-readiness-head h3{margin:0;font-size:19px;color:#183043}.sbi-readiness-head p{margin:5px 0 0;font-size:12px;color:#6c7d8c}.sbi-readiness-close{border:0;background:transparent;font-size:25px;line-height:1;cursor:pointer;color:#7e8e9d;padding:0 2px}
.sbi-readiness-body{padding:16px 20px}.sbi-readiness-state{display:flex;align-items:center;gap:9px;padding:11px 12px;border-radius:11px;font-size:13px;font-weight:800;margin-bottom:13px}.sbi-readiness-state.warning{background:#fff4df;color:#8a5a00}.sbi-readiness-edit-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.sbi-readiness-field{display:flex;flex-direction:column;gap:6px}.sbi-readiness-field label{font-size:12px;font-weight:800;color:#455868}.sbi-readiness-field label span{display:inline-flex;align-items:center;justify-content:center;min-width:18px;margin-right:4px}.sbi-readiness-field input{width:100%;box-sizing:border-box;border:1px solid #d5e0e9;border-radius:10px;padding:10px 11px;background:#fff;color:#233746;font:inherit}.sbi-readiness-field input:focus{outline:none;border-color:#2d83c5;box-shadow:0 0 0 3px rgba(45,131,197,.12)}.sbi-readiness-note{margin-top:13px;padding:10px 12px;border-radius:10px;background:#f6f9fc;color:#5b6d7b;font-size:12px;line-height:1.45}
.sbi-readiness-actions{display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap;padding:14px 20px 18px;border-top:1px solid #e8eef4}.sbi-readiness-actions .btn{min-height:42px}.sbi-readiness-pass{box-shadow:0 6px 16px rgba(28,117,205,.16)}.sbi-readiness-pass.warning{background:#e08b00;border-color:#e08b00;color:#fff}
@media(max-width:560px){.sbi-readiness-head,.sbi-readiness-body,.sbi-readiness-actions{padding-left:14px;padding-right:14px}.sbi-readiness-edit-grid{grid-template-columns:1fr}.sbi-readiness-actions{justify-content:stretch}.sbi-readiness-actions .btn{flex:1 1 100%}.sbi-readiness-pass{order:-1}}
`;document.head.appendChild(style)
}
function openReadinessConfirmation(c,plan){
  ensureReadinessModalStyles();
  return new Promise(resolve=>{
    const old=document.getElementById('sbiReadinessModal');if(old)old.remove();
    const p=plan||{};
    const values={date:String(p.date||''),time:String(p.time||''),driver:String(p.driver||''),destination:String(p.destination||'')};
    const escv=v=>esc(String(v||''));
    const backdrop=document.createElement('div');backdrop.id='sbiReadinessModal';backdrop.className='sbi-readiness-modal-backdrop';
    backdrop.innerHTML=`<div class="sbi-readiness-modal" role="dialog" aria-modal="true" aria-labelledby="sbiReadinessTitle">
      <div class="sbi-readiness-head"><div><h3 id="sbiReadinessTitle">Contrôle avant livraison</h3><p>${escv(c?.chassis||c?.qr_id||'Chariot')} · Avant « Prêt à livrer »</p></div><button type="button" class="sbi-readiness-close" aria-label="Fermer">×</button></div>
      <div class="sbi-readiness-body">
        <div class="sbi-readiness-state warning"><span>!</span><span>${plan?'Vérifiez la livraison prévue.':'Indiquez une date pour créer une livraison.'}</span></div>
        <div class="sbi-readiness-note">Vous pouvez compléter ou modifier les informations ci-dessous. Rien n'est obligatoire pour passer à « Prêt à livrer ».</div>
        <div class="sbi-readiness-edit-grid">
          <div class="sbi-readiness-field"><label for="sbiReadyDate"><span data-field-state="date">!</span> Date</label><input id="sbiReadyDate" type="date" value="${escv(values.date)}"></div>
          <div class="sbi-readiness-field"><label for="sbiReadyTime"><span data-field-state="time">!</span> Heure</label><input id="sbiReadyTime" type="time" value="${escv(values.time)}"></div>
          <div class="sbi-readiness-field"><label for="sbiReadyDriver"><span data-field-state="driver">!</span> Chauffeur</label><input id="sbiReadyDriver" type="text" value="${escv(values.driver)}" placeholder="Chauffeur"></div>
          <div class="sbi-readiness-field"><label for="sbiReadyDestination"><span data-field-state="destination">!</span> Destination</label><input id="sbiReadyDestination" type="text" value="${escv(values.destination)}" placeholder="Destination"></div>
        </div>
      </div>
      <div class="sbi-readiness-actions"><button type="button" class="btn light" data-cancel>Annuler</button><button type="button" class="btn light" data-skip>Passer sans compléter</button><button type="button" class="btn sbi-readiness-pass" data-pass>Enregistrer et passer</button></div>
    </div>`;
    document.body.appendChild(backdrop);
    const fields={date:backdrop.querySelector('#sbiReadyDate'),time:backdrop.querySelector('#sbiReadyTime'),driver:backdrop.querySelector('#sbiReadyDriver'),destination:backdrop.querySelector('#sbiReadyDestination')};
    const updateStates=()=>Object.entries(fields).forEach(([key,el])=>{const state=backdrop.querySelector(`[data-field-state="${key}"]`);if(!state)return;state.textContent=String(el?.value||'').trim()?'✓':'!';});
    Object.values(fields).forEach(el=>el?.addEventListener('input',updateStates));
    updateStates();
    const cleanup=value=>{document.removeEventListener('keydown',onKey);backdrop.remove();resolve(value)};
    const onKey=e=>{if(e.key==='Escape')cleanup(null)};
    document.addEventListener('keydown',onKey);
    backdrop.querySelector('.sbi-readiness-close').onclick=()=>cleanup(null);
    backdrop.querySelector('[data-cancel]').onclick=()=>cleanup(null);
    backdrop.querySelector('[data-skip]').onclick=()=>cleanup({save:false});
    backdrop.querySelector('[data-pass]').onclick=()=>{
      if(!fields.date.value&&!plan){
        fields.date.focus();alert('Indiquez une date pour créer le planning ou choisissez « Passer sans compléter ».');return;
      }
      cleanup({save:true,date:String(fields.date?.value||'').trim(),time:String(fields.time?.value||'').trim(),driver:String(fields.driver?.value||'').trim(),destination:String(fields.destination?.value||'').trim()});};
    backdrop.addEventListener('click',e=>{if(e.target===backdrop)cleanup(null)});
    setTimeout(()=>fields.driver?.focus(),20);
  });
}
function deliveryModalStylesLoaded(){return document.getElementById('sbi-delivery-modal-styles')}
function ensureDeliveryModalStyles(){
  if(deliveryModalStylesLoaded())return;
  const style=document.createElement('style');style.id='sbi-delivery-modal-styles';style.textContent=`
.sbi-delivery-modal-backdrop{position:fixed;inset:0;background:rgba(15,27,39,.48);display:flex;align-items:center;justify-content:center;padding:16px;z-index:9999;backdrop-filter:blur(2px)}
.sbi-delivery-modal{width:min(620px,100%);max-height:min(760px,92vh);overflow:auto;background:#fff;border:1px solid #dfe7ef;border-radius:18px;box-shadow:0 24px 70px rgba(20,35,50,.22)}
.sbi-delivery-modal-head{display:flex;align-items:flex-start;justify-content:space-between;gap:14px;padding:18px 20px 12px;border-bottom:1px solid #e8eef4}
.sbi-delivery-modal-head h3{margin:0;font-size:18px;color:#183043}.sbi-delivery-modal-head p{margin:5px 0 0;font-size:12px;color:#6c7d8c}.sbi-delivery-modal-close{border:0;background:transparent;font-size:25px;line-height:1;cursor:pointer;color:#7e8e9d;padding:0 2px}
.sbi-delivery-modal-body{padding:16px 20px}.sbi-delivery-modal-note{padding:10px 12px;border-radius:10px;background:#f6f9fc;color:#5b6d7b;font-size:12px;margin-bottom:14px}.sbi-delivery-modal-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.sbi-delivery-modal-field{display:flex;flex-direction:column;gap:6px}.sbi-delivery-modal-field.full{grid-column:1/-1}.sbi-delivery-modal-field label{font-size:12px;font-weight:800;color:#455868}.sbi-delivery-modal-field input,.sbi-delivery-modal-field select,.sbi-delivery-modal-field textarea{width:100%;min-height:44px;box-sizing:border-box;border:1px solid #d5e0e9;border-radius:10px;padding:10px 11px;background:#fff;color:#233746;font:inherit}.sbi-delivery-modal-field textarea{min-height:76px;resize:vertical}.sbi-delivery-modal-field input:focus,.sbi-delivery-modal-field select:focus,.sbi-delivery-modal-field textarea:focus{outline:none;border-color:#2d83c5;box-shadow:0 0 0 3px rgba(45,131,197,.12)}
.sbi-delivery-modal-actions{display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap;padding:14px 20px 18px;border-top:1px solid #e8eef4}.sbi-delivery-modal-actions .btn{min-height:40px}.sbi-delivery-skip{margin-right:auto}
@media(max-width:560px){.sbi-delivery-modal-grid{grid-template-columns:1fr}.sbi-delivery-modal-field.full{grid-column:auto}.sbi-delivery-modal-head,.sbi-delivery-modal-body,.sbi-delivery-modal-actions{padding-left:14px;padding-right:14px}.sbi-delivery-modal-actions{justify-content:stretch}.sbi-delivery-modal-actions .btn{flex:1 1 auto}.sbi-delivery-skip{margin-right:0;flex-basis:100%}}
`;document.head.appendChild(style)
}
let SBI_DELIVERY_DRIVER_NAMES=['AISSA','YOUNES','BILLAL','HAMZA'];
async function loadSharedDeliveryDriverNames(){
  const configType='Configuration chauffeurs',configQr='SYSTEM',cacheKey='sbi_delivery_drivers_v1';
  const normalize=values=>[...new Set((values||[]).map(value=>String(value||'').trim().split(/\s+/).filter(Boolean).join(' ').toLocaleUpperCase('fr')).filter(Boolean))];
  try{
    const {data,error}=await supabaseClient.from('maintenance').select('travaux,created_at').eq('qr_id',configQr).eq('type',configType).order('created_at',{ascending:false}).limit(1);
    if(error)throw error;
    let names=null;
    if(data&&data.length){try{const payload=JSON.parse(String(data[0].travaux||'{}'));if(Array.isArray(payload))names=payload;else if(Array.isArray(payload.drivers))names=payload.drivers}catch(_){}}
    if(names===null){try{const cached=JSON.parse(localStorage.getItem(cacheKey)||'null');names=Array.isArray(cached)?cached:['AISSA','YOUNES','BILLAL','HAMZA']}catch(_){names=['AISSA','YOUNES','BILLAL','HAMZA']}}
    SBI_DELIVERY_DRIVER_NAMES=normalize(names);
    try{localStorage.setItem(cacheKey,JSON.stringify(SBI_DELIVERY_DRIVER_NAMES))}catch(_){}
  }catch(error){
    try{const cached=JSON.parse(localStorage.getItem(cacheKey)||'null');if(Array.isArray(cached))SBI_DELIVERY_DRIVER_NAMES=normalize(cached)}catch(_){}
    console.warn('Liste des chauffeurs partagée indisponible ; utilisation de la dernière liste en cache.',error);
  }
  return [...SBI_DELIVERY_DRIVER_NAMES];
}
async function openDeliveryConfirmation(c,plan){
  await loadSharedDeliveryDriverNames();
  ensureDeliveryModalStyles();
  return new Promise(resolve=>{
    const old=document.getElementById('sbiDeliveryModal');if(old)old.remove();
    const now=new Date(),today=localISODateGlobal(now),time=String(now.getHours()).padStart(2,'0')+':'+String(now.getMinutes()).padStart(2,'0');
    const entryDate=today;
    const entryTime=time;
    // Reuse the chauffeur and destination already saved in the delivery plan.
    const entryDriver=String(plan?.driver||'').trim();
    const entryDestination=String(plan?.destination||'').trim();
    const entryClient=String(c?.client||'').trim();
    const escv=v=>esc(String(v||''));
    const backdrop=document.createElement('div');backdrop.id='sbiDeliveryModal';backdrop.className='sbi-delivery-modal-backdrop';
    backdrop.innerHTML=`<div class="sbi-delivery-modal" role="dialog" aria-modal="true" aria-labelledby="sbiDeliveryTitle"><div class="sbi-delivery-modal-head"><div><h3 id="sbiDeliveryTitle">Confirmer la livraison</h3><p>${escv(c?.chassis||c?.qr_id||'Chariot')} · Les informations ci-dessous sont facultatives.</p></div><button type="button" class="sbi-delivery-modal-close" aria-label="Fermer">×</button></div><form class="sbi-delivery-modal-body" id="sbiDeliveryForm"><div class="sbi-delivery-modal-note">${plan?.date?'Prévue le '+escv(formatPlannedDate(plan.date))+' · '+escv(plan.time||'heure à préciser'):'Sans date prévue'} · Confirmez la date réelle.</div><div class="sbi-delivery-modal-grid"><div class="sbi-delivery-modal-field"><label for="sbiActualDate">Date de livraison</label><input id="sbiActualDate" name="actualDate" type="date" value="${entryDate}"></div><div class="sbi-delivery-modal-field"><label for="sbiActualTime">Heure de livraison</label><input id="sbiActualTime" name="actualTime" type="time" value="${entryTime}"></div><div class="sbi-delivery-modal-field"><label for="sbiActualDriver">Chauffeur</label><select id="sbiActualDriver" name="driver"><option value="">Sélectionner un chauffeur</option>${[...new Set([...(Array.isArray(SBI_DELIVERY_DRIVER_NAMES)?SBI_DELIVERY_DRIVER_NAMES:[]),entryDriver].map(v=>String(v||'').trim()).filter(Boolean))].map(v=>`<option value="${escv(v)}" ${v===entryDriver?'selected':''}>${escv(v)}</option>`).join('')}</select></div><div class="sbi-delivery-modal-field"><label for="sbiActualDestination">Destination</label><select id="sbiActualDestination" name="destination">${entryDestination&&!"<option value=\"\">Sélectionner une wilaya</option><option value=\"01 - Adrar\">01 - Adrar</option><option value=\"02 - Chlef\">02 - Chlef</option><option value=\"03 - Laghouat\">03 - Laghouat</option><option value=\"04 - Oum El Bouaghi\">04 - Oum El Bouaghi</option><option value=\"05 - Batna\">05 - Batna</option><option value=\"06 - Béjaïa\">06 - Béjaïa</option><option value=\"07 - Biskra\">07 - Biskra</option><option value=\"08 - Béchar\">08 - Béchar</option><option value=\"09 - Blida\">09 - Blida</option><option value=\"10 - Bouira\">10 - Bouira</option><option value=\"11 - Tamanrasset\">11 - Tamanrasset</option><option value=\"12 - Tébessa\">12 - Tébessa</option><option value=\"13 - Tlemcen\">13 - Tlemcen</option><option value=\"14 - Tiaret\">14 - Tiaret</option><option value=\"15 - Tizi Ouzou\">15 - Tizi Ouzou</option><option value=\"16 - Alger\">16 - Alger</option><option value=\"17 - Djelfa\">17 - Djelfa</option><option value=\"18 - Jijel\">18 - Jijel</option><option value=\"19 - Sétif\">19 - Sétif</option><option value=\"20 - Saïda\">20 - Saïda</option><option value=\"21 - Skikda\">21 - Skikda</option><option value=\"22 - Sidi Bel Abbès\">22 - Sidi Bel Abbès</option><option value=\"23 - Annaba\">23 - Annaba</option><option value=\"24 - Guelma\">24 - Guelma</option><option value=\"25 - Constantine\">25 - Constantine</option><option value=\"26 - Médéa\">26 - Médéa</option><option value=\"27 - Mostaganem\">27 - Mostaganem</option><option value=\"28 - M'Sila\">28 - M'Sila</option><option value=\"29 - Mascara\">29 - Mascara</option><option value=\"30 - Ouargla\">30 - Ouargla</option><option value=\"31 - Oran\">31 - Oran</option><option value=\"32 - El Bayadh\">32 - El Bayadh</option><option value=\"33 - Illizi\">33 - Illizi</option><option value=\"34 - Bordj Bou Arréridj\">34 - Bordj Bou Arréridj</option><option value=\"35 - Boumerdès\">35 - Boumerdès</option><option value=\"36 - El Tarf\">36 - El Tarf</option><option value=\"37 - Tindouf\">37 - Tindouf</option><option value=\"38 - Tissemsilt\">38 - Tissemsilt</option><option value=\"39 - El Oued\">39 - El Oued</option><option value=\"40 - Khenchela\">40 - Khenchela</option><option value=\"41 - Souk Ahras\">41 - Souk Ahras</option><option value=\"42 - Tipaza\">42 - Tipaza</option><option value=\"43 - Mila\">43 - Mila</option><option value=\"44 - Aïn Defla\">44 - Aïn Defla</option><option value=\"45 - Naâma\">45 - Naâma</option><option value=\"46 - Aïn Témouchent\">46 - Aïn Témouchent</option><option value=\"47 - Ghardaïa\">47 - Ghardaïa</option><option value=\"48 - Relizane\">48 - Relizane</option><option value=\"49 - Timimoun\">49 - Timimoun</option><option value=\"50 - Bordj Badji Mokhtar\">50 - Bordj Badji Mokhtar</option><option value=\"51 - Ouled Djellal\">51 - Ouled Djellal</option><option value=\"52 - Béni Abbès\">52 - Béni Abbès</option><option value=\"53 - In Salah\">53 - In Salah</option><option value=\"54 - In Guezzam\">54 - In Guezzam</option><option value=\"55 - Touggourt\">55 - Touggourt</option><option value=\"56 - Djanet\">56 - Djanet</option><option value=\"57 - El M'Ghair\">57 - El M'Ghair</option><option value=\"58 - El Meniaa\">58 - El Meniaa</option><option value=\"59 - Aflou\">59 - Aflou</option><option value=\"60 - Barika\">60 - Barika</option><option value=\"61 - El Kantara\">61 - El Kantara</option><option value=\"62 - Bir El Ater\">62 - Bir El Ater</option><option value=\"63 - El Aricha\">63 - El Aricha</option><option value=\"64 - Ksar Chellala\">64 - Ksar Chellala</option><option value=\"65 - Aïn Oussara\">65 - Aïn Oussara</option><option value=\"66 - Messaad\">66 - Messaad</option><option value=\"67 - Ksar El Boukhari\">67 - Ksar El Boukhari</option><option value=\"68 - Bou Saâda\">68 - Bou Saâda</option><option value=\"69 - El Abiodh Sidi Cheikh\">69 - El Abiodh Sidi Cheikh</option>".includes(`value="${entryDestination}"`)?`<option value="${escv(entryDestination)}" selected>${escv(entryDestination)}</option>`:''}<option value="">Sélectionner une wilaya</option><option value="01 - Adrar">01 - Adrar</option><option value="02 - Chlef">02 - Chlef</option><option value="03 - Laghouat">03 - Laghouat</option><option value="04 - Oum El Bouaghi">04 - Oum El Bouaghi</option><option value="05 - Batna">05 - Batna</option><option value="06 - Béjaïa">06 - Béjaïa</option><option value="07 - Biskra">07 - Biskra</option><option value="08 - Béchar">08 - Béchar</option><option value="09 - Blida">09 - Blida</option><option value="10 - Bouira">10 - Bouira</option><option value="11 - Tamanrasset">11 - Tamanrasset</option><option value="12 - Tébessa">12 - Tébessa</option><option value="13 - Tlemcen">13 - Tlemcen</option><option value="14 - Tiaret">14 - Tiaret</option><option value="15 - Tizi Ouzou">15 - Tizi Ouzou</option><option value="16 - Alger">16 - Alger</option><option value="17 - Djelfa">17 - Djelfa</option><option value="18 - Jijel">18 - Jijel</option><option value="19 - Sétif">19 - Sétif</option><option value="20 - Saïda">20 - Saïda</option><option value="21 - Skikda">21 - Skikda</option><option value="22 - Sidi Bel Abbès">22 - Sidi Bel Abbès</option><option value="23 - Annaba">23 - Annaba</option><option value="24 - Guelma">24 - Guelma</option><option value="25 - Constantine">25 - Constantine</option><option value="26 - Médéa">26 - Médéa</option><option value="27 - Mostaganem">27 - Mostaganem</option><option value="28 - M'Sila">28 - M'Sila</option><option value="29 - Mascara">29 - Mascara</option><option value="30 - Ouargla">30 - Ouargla</option><option value="31 - Oran">31 - Oran</option><option value="32 - El Bayadh">32 - El Bayadh</option><option value="33 - Illizi">33 - Illizi</option><option value="34 - Bordj Bou Arréridj">34 - Bordj Bou Arréridj</option><option value="35 - Boumerdès">35 - Boumerdès</option><option value="36 - El Tarf">36 - El Tarf</option><option value="37 - Tindouf">37 - Tindouf</option><option value="38 - Tissemsilt">38 - Tissemsilt</option><option value="39 - El Oued">39 - El Oued</option><option value="40 - Khenchela">40 - Khenchela</option><option value="41 - Souk Ahras">41 - Souk Ahras</option><option value="42 - Tipaza">42 - Tipaza</option><option value="43 - Mila">43 - Mila</option><option value="44 - Aïn Defla">44 - Aïn Defla</option><option value="45 - Naâma">45 - Naâma</option><option value="46 - Aïn Témouchent">46 - Aïn Témouchent</option><option value="47 - Ghardaïa">47 - Ghardaïa</option><option value="48 - Relizane">48 - Relizane</option><option value="49 - Timimoun">49 - Timimoun</option><option value="50 - Bordj Badji Mokhtar">50 - Bordj Badji Mokhtar</option><option value="51 - Ouled Djellal">51 - Ouled Djellal</option><option value="52 - Béni Abbès">52 - Béni Abbès</option><option value="53 - In Salah">53 - In Salah</option><option value="54 - In Guezzam">54 - In Guezzam</option><option value="55 - Touggourt">55 - Touggourt</option><option value="56 - Djanet">56 - Djanet</option><option value="57 - El M'Ghair">57 - El M'Ghair</option><option value="58 - El Meniaa">58 - El Meniaa</option><option value="59 - Aflou">59 - Aflou</option><option value="60 - Barika">60 - Barika</option><option value="61 - El Kantara">61 - El Kantara</option><option value="62 - Bir El Ater">62 - Bir El Ater</option><option value="63 - El Aricha">63 - El Aricha</option><option value="64 - Ksar Chellala">64 - Ksar Chellala</option><option value="65 - Aïn Oussara">65 - Aïn Oussara</option><option value="66 - Messaad">66 - Messaad</option><option value="67 - Ksar El Boukhari">67 - Ksar El Boukhari</option><option value="68 - Bou Saâda">68 - Bou Saâda</option><option value="69 - El Abiodh Sidi Cheikh">69 - El Abiodh Sidi Cheikh</option></select></div><div class="sbi-delivery-modal-field full"><label for="sbiActualClient">Client</label><input id="sbiActualClient" name="client" value="${escv(entryClient)}" placeholder="Client"></div><div class="sbi-delivery-modal-field full"><label for="sbiActualNote">Observation / note</label><textarea id="sbiActualNote" name="note" placeholder="Observation facultative"></textarea></div></div></form><div class="sbi-delivery-modal-actions"><button type="button" class="btn light" data-cancel>Annuler</button><button type="button" class="btn" data-confirm>Confirmer la livraison</button><button type="button" class="btn" data-print-delivery>Livrer et imprimer</button></div></div>`;
    document.body.appendChild(backdrop);
    const destinationSelect=backdrop.querySelector('#sbiActualDestination');
    if(destinationSelect&&entryDestination)destinationSelect.value=entryDestination;
    const cleanup=value=>{document.removeEventListener('keydown',onKey);backdrop.remove();resolve(value)};
    const onKey=e=>{if(e.key==='Escape')cleanup(null)};
    document.addEventListener('keydown',onKey);
    backdrop.querySelector('.sbi-delivery-modal-close').onclick=()=>cleanup(null);
    backdrop.querySelector('[data-cancel]').onclick=()=>cleanup(null);
    let print=false;
    backdrop.querySelector('[data-print-delivery]').onclick=()=>{print=true;backdrop.querySelector('[data-confirm]').click()};
    backdrop.querySelector('[data-confirm]').onclick=()=>{
      const f=new FormData(backdrop.querySelector('#sbiDeliveryForm'));
      // All delivery details are optional; the single confirmation always completes the delivery.
      cleanup({print,date:String(f.get('actualDate')||'').trim(),time:String(f.get('actualTime')||'').trim(),driver:String(f.get('driver')||'').trim(),destination:String(f.get('destination')||'').trim(),client:String(f.get('client')||'').trim(),note:String(f.get('note')||'').trim()});
    };
    backdrop.addEventListener('click',e=>{if(e.target===backdrop)cleanup(null)});
    backdrop.querySelector('#sbiActualDriver')?.focus();
  });
}

const sbiBusyMachines=new Set();
function sbiReady(c){return normalizeStatus(c?.status)==='pret a livrer'}
function sbiCanSelect(p,c){
  return !!p?.eventId&&sbiReady(c)&&!sbiBusyMachines.has(String(c.qr_id));
}
async function sbiCommitSteps(mode,entries){
  if(!requireValidLicense()||!requireAdmin()||!entries.length)return false;
  const items=[];
  for(const {c,plan,details} of entries){
    if(!c||(mode==='ready'?normalizeStatus(c.status)!=='preparation livraison':!sbiReady(c))){
      alert('État incompatible. Vérifiez la préparation de chaque chariot.');return false;
    }
    if(plan&&!plan.eventId){alert('Actualisez le planning avant de confirmer.');return false}
    if(mode==='deliver'){
      const checked=await sbiCheckDelivery(c);
      if(!checked)return false;
      if(checked.updated_at!==c.updated_at&&Date.parse(checked.updated_at)!==Date.parse(c.updated_at)){alert('Fiche modifiée. Actualisez avant de confirmer.');return false}
    }
    items.push({qr:c.qr_id,version:c.updated_at,event:plan?.eventId||null,author:getUserDisplayName(),
      commercial:getSbiCommercialName(),details,save:!!details.save});
  }
  const {data,error}=await supabaseClient.rpc('sbi_dispatch_v1',{p_mode:mode,p_items:items});
  if(error)throw error;
  if(!Array.isArray(data)||data.length!==items.length)throw Error('Réponse incomplète. Vérifiez le planning.');
  for(const {machine,plan,eventId} of data){
    const c=CHARIOTS.find(x=>x.qr_id===machine.qr_id);
    if(c)Object.assign(c,machine);
    if(plan){
      const row={...plan,eventId};
      const idx=DELIVERY_PLANS.findIndex(p=>String(p.id)===String(plan.id));
      if(idx===-1)DELIVERY_PLANS.push(row);else DELIVERY_PLANS[idx]=row;
    }
  }
  cacheDeliveryPlans(DELIVERY_PLANS);
  return true;
}
async function sbiSingleStep(c,action,plan=getDeliveryPlan(c.qr_id)){
  const id=String(c.qr_id);
  if(!requireAdmin()||sbiBusyMachines.has(id))return false;
  const ready=action==='ready';
  if(ready?normalizeStatus(c.status)!=='preparation livraison':!sbiReady(c)){
    alert(ready?'Préparation requise.':'Ce chariot doit être prêt à livrer.');return false;
  }
  sbiBusyMachines.add(id);
  const machine={...c};
  try{
    window.sbiDraftBoundary?.();
    const details=ready?await openReadinessConfirmation(machine,plan):await openDeliveryConfirmation(machine,plan);
    if(!details)return false;
    const draft=window.sbiDraftCheckpoint?.(ready?'sbiReadinessModal':'sbiDeliveryForm');
    if(!await sbiCommitSteps(ready?'ready':'deliver',[{c:machine,plan,details}]))return false;
    if(!ready||details.save)window.sbiDraftComplete?.(draft);
    if(details.print){
      window.sbiPrintRedirect=true;
      const target=window.top||window;
      const url=new URL('fiche-livraison.html',location.href);
      url.searchParams.set('qr',id);
      try{
        const ticket=crypto.randomUUID();
        sessionStorage.setItem('sbi:print:'+ticket,JSON.stringify([currentUser.id,id,Date.now()]));
        url.searchParams.set('imprimer',ticket);
      }catch{}
      target.location.assign(url.href);
    }
    return true;
  }catch(e){alert('Vérifiez la fiche avant de réessayer. '+friendlySupabaseError(e));return false}
  finally{sbiBusyMachines.delete(id)}
}

async function performWorkflowAction(qrId,action){
  const c=CHARIOTS.find(x=>String(x.qr_id)===String(qrId));
  if(!c)return false;
  if(['stock','start-modification','finish-modification','prepare','ready','recover-blocked'].includes(action)&&!requireAdmin())return false;
  if(action==='recover-blocked'){
    if(normalizeStatus(c.status)!=='bloque / non conforme'){alert('Le chariot doit être « Bloqué / Non conforme ».');return false}
    const nextStatus=String(c.client||'').trim()?'Réservé':'En stock';
    if(!confirm(`Réintégrer ${c.chassis||qrId} au workflow avec le statut « ${nextStatus} » ? Vérifiez son état physique avant confirmation.`))return false;
    return await transitionChariotStatus(qrId,nextStatus,'Réintégration après blocage');
  }
  if(action==='stock'){
    if(normalizeStatus(c.status)!=='en fabrication'){alert('Le chariot doit être en « En fabrication » pour passer en stock.');return false}
    if(!confirm(`Passer ${c.chassis||qrId} en « En stock » (Stock 1) ?`))return false;
    return await transitionChariotStatus(qrId,'En stock','Passage en stock depuis fabrication');
  }
  if(action==='start-modification'){
    if(normalizeStatus(c.status)!=='reserve'){alert('Le chariot doit être « Réservé » avant la modification production.');return false}
    if(!confirm(`Envoyer ${c.chassis||qrId} en « Modification production » ?`))return false;
    return await transitionChariotStatus(qrId,'Modification production','Workflow production');
  }
  if(action==='finish-modification'){
    if(normalizeStatus(c.status)!=='modification production'){alert('Le chariot doit être en « Modification production ».');return false}
    if(!confirm(`Confirmer que la modification de ${c.chassis||qrId} est terminée et transférer le chariot vers « Préparation livraison » ?`))return false;
    return await transitionChariotStatus(qrId,'Préparation livraison','Modification production terminée');
  }
  if(action==='prepare'){
    if(!['reserve','modification production'].includes(normalizeStatus(c.status))){alert('Le chariot doit être en « Modification production ».');return false}
    if(!confirm(`Transférer ${c.chassis||qrId} vers « Préparation livraison » ?`))return false;
    return await transitionChariotStatus(qrId,'Préparation livraison','Workflow livraison');
  }
  if(action==='ready'||action==='deliver')return sbiSingleStep(c,action);
  return false;
}

// The original free-text note remains editable and counts as one check.
const sbiIssueKinds={
  repair:['À réparer','🔴'], missing:['Élément manquant','🟠'], check:['À vérifier','🟡']
};
function sbiIssues(c){
  const items=Array.isArray(c?.observation_items)?c.observation_items.filter(x=>x&&typeof x.text==='string'&&Object.hasOwn(sbiIssueKinds,x.kind)):[];
  const note=String(c?.observations||'').trim();
  return note?[...items,{kind:'check',text:note,legacy:true}]:items;
}
function sbiOpenIssues(c){
  return sbiIssues(c).filter(x=>!x.resolvedAt);
}
function sbiIssueLabel(x){
  const [name,dot]=sbiIssueKinds[x.kind];
  return dot+' '+name+' — '+x.text;
}
function sbiIssueText(c){
  return sbiOpenIssues(c).map(sbiIssueLabel).join('\n\n');
}
function sbiIssueCards(c){
  return sbiOpenIssues(c).map(x=>`<small style="display:block;margin-top:6px;overflow-wrap:anywhere">${esc(sbiIssueLabel(x))}</small>`).join('');
}
async function sbiCheckDelivery(c,changes){
  try{
    let row=c;
    if(c?.qr_id){
      const {data,error}=await withTimeout(supabaseClient.from('chariots').select('observations,observation_items,updated_at').eq('qr_id',c.qr_id).single(),8000);
      if(error||!data)throw error;
      row={...c,...data};
    }
    const warnings=new Set([sbiIssueText(row),changes?sbiIssueText({...row,...changes}):''].filter(Boolean));
    if(warnings.size&&!confirm('Anomalies en attente · '+(row.chassis||row.serial_number||row.qr_id||'Chariot')+'\n\n'+[...warnings].join('\n\n')+'\n\nConfirmer la livraison malgré ces anomalies ?'))return null;
    return row;
  }catch{
    alert('Impossible de vérifier les observations. Vérifiez la connexion et réessayez.');
    return null;
  }
}
function sbiRenderIssues(c){
  const box=document.getElementById('sbiIssues');
  if(!box)return;
  const open=sbiOpenIssues(c),history=sbiIssues(c).filter(x=>x.resolvedAt).reverse();
  const admin=isAdmin();
  const entry=(x,i)=>`<article style="padding:10px 0;border-bottom:1px solid #8191a544">
    <div style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(sbiIssueLabel(x))}</div>
    ${x.resolvedAt?'<small>🟢 Résolu · '+esc(new Date(x.resolvedAt).toLocaleString('fr-FR'))+' · '+esc(x.resolvedBy||'')+'</small>':
    admin?'<button class="btn light" style="margin-top:8px" type="button" data-resolve="'+i+'">Marquer comme résolu</button>':''}</article>`;
  box.innerHTML=`<strong>${open.length?'En attente ('+open.length+')':'Aucune anomalie en attente'}</strong>
    ${open.map(entry).join('')}
    ${admin?`<details style="margin:12px 0"><summary style="cursor:pointer">＋ Ajouter une observation</summary>
      <form style="display:grid;gap:10px;margin-top:10px">
      <select aria-label="Type d’anomalie">${Object.entries(sbiIssueKinds).map(([key,[name,dot]])=>'<option value="'+key+'">'+dot+' '+name+'</option>').join('')}</select>
      <textarea aria-label="Observation" rows="3" maxlength="2000" placeholder="Décrire le problème…" required></textarea>
      <button class="btn" type="submit">Enregistrer</button></form></details>`:''}
    ${history.length?'<details style="margin-top:10px"><summary style="cursor:pointer">Historique des résolutions ('+history.length+')</summary>'+history.map(entry).join('')+'</details>':''}`;
  if(!admin)return;
  async function save(item,target){
    if(box.inert||!requireValidLicense()||!requireAdmin())return;
    box.inert=true;
    try{
      const now=new Date().toISOString();
      const items=[...(c.observation_items||[])];
      const patch={updated_at:now,observation_items:items};
      if(target){
        const closed={kind:target.kind,text:target.text,resolvedAt:now,resolvedBy:getUserDisplayName()};
        if(target.legacy){patch.observations=null;items.push({...closed,text:c.observations})}
        else items[items.indexOf(target)]={...target,...closed};
      }else items.push({...item,createdAt:now,createdBy:getUserDisplayName()});
      const {data,error}=await supabaseClient.from('chariots').update(patch).eq('id',c.id).eq('updated_at',c.updated_at)
        .select('observations,observation_items,updated_at').maybeSingle();
      if(error)throw error;
      if(!data)return alert('La fiche a changé. Actualisez-la avant de réessayer.');
      Object.assign(c,data);
      const row=CHARIOTS.find(r=>r.id===c.id);
      if(row){Object.assign(row,data);cacheFleet()}
      sbiRenderIssues(c);
      if(!sbiOpenIssues(c).length)showChariotObservationPopup(c);
      sbiRealtimeNotice(target?'Observation résolue':'Observation ajoutée');
    }catch(e){alert('Enregistrement impossible. '+friendlySupabaseError(e))}
    finally{box.inert=false}
  }
  box.querySelectorAll('[data-resolve]').forEach(b=>b.onclick=()=>{
    const item=open[Number(b.dataset.resolve)];
    if(confirm('Marquer comme résolu ?\n\n'+sbiIssueLabel(item)))save(null,item);
  });
  const form=box.querySelector('form');
  form.onsubmit=e=>{
    e.preventDefault();
    const text=form.querySelector('textarea').value.trim();
    if(text)save({kind:form.querySelector('select').value,text});
  };
}

let observationRequest=0, closeActiveObservation=null;
const seenObservations=new Map();
async function showChariotObservationPopup(chariot){
  const request=++observationRequest;
  const observation=sbiIssueText(chariot);
  const machine=chariot?.qr_id||chariot?.qrId||chariot?.id||chariot?.chassis_number||chariot?.numero_chassis||chariot?.chassis;
  const key='sbi:observation:'+JSON.stringify([currentUser?.id,machine]);
  const persist=Boolean(currentUser?.id&&machine);
  if(!observation){
    closeActiveObservation?.();
    seenObservations.delete(key);
    if(persist)try{localStorage.removeItem(key)}catch{}
    return;
  }
  let fingerprint;
  if(persist)try{
    const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(observation));
    fingerprint=btoa(String.fromCharCode(...new Uint8Array(bytes)));
  }catch{}
  if(request!==observationRequest)return;
  const version=fingerprint||observation;
  if(seenObservations.get(key)===version)return;
  closeActiveObservation?.();
  if(fingerprint)try{if(localStorage.getItem(key)===fingerprint)return}catch{}
  const rootId='sbiChariotObservationPopup';
  const styleId=rootId+'Style';
  if(!document.getElementById(styleId)){
    const style=document.createElement('style');
    style.id=styleId;
    style.textContent=`
      #${rootId}{position:fixed;inset:0;z-index:2147482000;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(12,28,45,.38);box-sizing:border-box}
      #${rootId} .sbi-observation-dialog{width:min(440px,100%);max-height:min(72vh,560px);display:flex;flex-direction:column;overflow:hidden;background:#fff;border:1px solid #dce6ef;border-radius:14px;box-shadow:0 18px 55px rgba(13,35,57,.28);font-family:Arial,Helvetica,sans-serif;animation:sbiObservationIn .16s ease-out}
      #${rootId} .sbi-observation-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:13px 16px;background:#f3f8fc;border-bottom:1px solid #e0e9f1}
      #${rootId} .sbi-observation-heading{min-width:0;color:#173d60;font-size:15px;font-weight:800;line-height:1.3}
      #${rootId} .sbi-observation-close{width:34px;height:34px;flex:0 0 34px;border:1px solid #cbd9e5;border-radius:9px;background:#fff;color:#24425d;font-size:24px;line-height:1;cursor:pointer}
      #${rootId} .sbi-observation-content{padding:15px 16px;overflow:auto;color:#344b60}
      #${rootId} .sbi-observation-machine{margin:0 0 9px;color:#668097;font-size:11px;font-weight:800;letter-spacing:.04em;text-transform:uppercase}
      #${rootId} .sbi-observation-text{margin:0;color:#253b50;font-size:14px;line-height:1.55;white-space:pre-wrap;overflow-wrap:anywhere}
      #${rootId} .sbi-observation-actions{display:flex;justify-content:flex-end;padding:10px 16px 14px;border-top:1px solid #edf1f5}
      #${rootId} .sbi-observation-confirm{min-height:38px;padding:0 16px;border:0;border-radius:9px;background:#1e5b88;color:#fff;font-weight:700;cursor:pointer}
      @keyframes sbiObservationIn{from{opacity:.5;transform:translateY(5px) scale(.99)}to{opacity:1;transform:translateY(0) scale(1)}}
      @media(prefers-reduced-motion:reduce){#${rootId} .sbi-observation-dialog{animation:none}}
    `;
    (document.head||document.documentElement).appendChild(style);
  }
  const root=document.createElement('div');
  root.id=rootId;
  root.setAttribute('aria-hidden','false');
  root.innerHTML=`<section class="sbi-observation-dialog" role="dialog" aria-modal="true" aria-labelledby="sbiObservationTitle"><header class="sbi-observation-head"><div id="sbiObservationTitle" class="sbi-observation-heading">Observation du chariot</div><button type="button" class="sbi-observation-close" data-sbi-observation-close aria-label="Fermer">×</button></header><div class="sbi-observation-content"><p class="sbi-observation-machine">${esc(chariot.chassis||chariot.qr_id||'Chariot')}</p><p class="sbi-observation-text">${esc(observation)}</p></div><footer class="sbi-observation-actions"><button type="button" class="sbi-observation-confirm" data-sbi-observation-close>Fermer</button></footer></section>`;
  document.body.appendChild(root);
  const onKeyDown=event=>{if(event.key==='Escape')closePopup()};
  const closePopup=()=>{
    root.remove();
    document.removeEventListener('keydown',onKeyDown);
    closeActiveObservation=null;
  };
  closeActiveObservation=closePopup;
  seenObservations.set(key,version);
  if(fingerprint)try{localStorage.setItem(key,fingerprint)}catch{}
  root.querySelectorAll('[data-sbi-observation-close]').forEach(button=>button.addEventListener('click',closePopup));
  root.addEventListener('click',event=>{if(event.target===root)closePopup()});
  document.addEventListener('keydown',onKeyDown);
  setTimeout(()=>{const button=root.querySelector('.sbi-observation-confirm');if(button)try{button.focus({preventScroll:true})}catch(e){button.focus()}},50);
}

async function publicSharedChariotPage(){
  document.documentElement.classList.add('public-share-mode','fiche-popup-mode');
  document.getElementById('licenseGate')?.remove();
  const params=new URLSearchParams(location.search);
  const id=String(params.get('id')||'').trim();
  const token=String(params.get('token')||'').trim();
  const detail=document.getElementById('detail');
  const title=document.getElementById('title');
  const status=document.getElementById('status');
  if(!id||!token){detail.textContent='Lien de partage invalide. Demandez à SBI un nouveau lien.';return}
  detail.textContent='Chargement de la fiche…';
  try{
    const {data,error}=await supabaseClient.functions.invoke('sbi-share-chariot',{body:{action:'view',token}});
    if(error)throw error;
    const c=data?.chariot;
    if(!c||String(c.qr_id)!==id)throw new Error(data?.error||'Cette fiche n’est pas disponible.');
    const reference=String(c.chassis||c.serial_number||c.qr_id||'Chariot SBI');
    document.title='SBI — '+reference+' | BENOUATAS INDUSTRIE';
    title.textContent=reference;
    status.textContent=String(c.status||'—');
    detail.replaceChildren();
    const value=v=>v===null||v===undefined||String(v).trim()===''?'—':String(v).trim();
    const addSection=(heading,rows)=>{
      const section=document.createElement('section');
      section.className='card detail-public-card';
      const h=document.createElement('h2');h.textContent=heading;
      const grid=document.createElement('div');grid.className='detail-public-rows';
      rows.forEach(([label,val])=>{
        const row=document.createElement('div');row.className='detail-public-row';
        const name=document.createElement('span');name.textContent=label;
        const content=document.createElement('strong');content.textContent=value(val);
        row.append(name,content);grid.append(row);
      });
      section.append(h,grid);detail.append(section);
    };
    addSection('Identification',[
      ['Client',c.client],['Commercial responsable',c.commercial_name],['N° châssis',c.chassis],
      ['N° de série',c.serial_number],['Modèle',c.engine],['N° moteur',c.engine_number]
    ]);
    addSection('Caractéristiques',[
      ['Capacité',c.capacity],['Hauteur de levage',c.lifting_height],['Type de mât',c.mast_type],
      ['Dimensions des fourches',c.fork_dimension],['Type de pneu',c.tire_type],['Couleur',c.color],['Statut',c.status]
    ]);
    addSection('Informations stock',[['Emplacement',c.stock],['Date d’ajout',c.created_at?String(c.created_at).slice(0,10):'']]);
    addSection('Livraison',[
      ['Date prévue',c.planned_delivery?.date],['Heure prévue',c.planned_delivery?.time],
      ['Chauffeur',c.planned_delivery?.driver],['Destination',c.planned_delivery?.destination],
      ['Date de livraison effective',c.delivery_date]
    ]);
    const notes=document.createElement('section');notes.className='card detail-public-card';
    const heading=document.createElement('h2');heading.textContent='Observations';
    const paragraph=document.createElement('p');paragraph.style.whiteSpace='pre-wrap';paragraph.textContent=value(c.observations);
    notes.append(heading,paragraph);detail.append(notes);
  }catch(error){
    detail.replaceChildren();
    const message=document.createElement('div');message.className='empty';message.setAttribute('role','status');
    message.textContent=error?.message||'Impossible de charger cette fiche. Vérifiez votre connexion et réessayez.';
    detail.append(message);
  }
}

async function detailPage(){
  if(!await session())return false;
  await Promise.all([
    loadChariots(),
    loadDeliveryPlans().catch(()=>{DELIVERY_PLANS=readCachedDeliveryPlans()})
  ]);
  const params=new URLSearchParams(location.search);
  const id=params.get('id');
  const from=params.get('from');
  const backToList=$('#backToList');
  if(backToList){
    if(from==='planning'){backToList.href='planning-livraisons.html?retour=1';backToList.textContent='← Retour au planning'}
    else if(from==='stock'){backToList.href='stock.html';backToList.textContent='← Retour à Chariots en stock';backToList.setAttribute('aria-label','Retour à Chariots en stock')}
    else if(from==='preparation'){backToList.href='preparation-livraison.html';backToList.textContent='← Retour à Préparation livraison';backToList.setAttribute('aria-label','Retour à Préparation livraison')}
    else if(from==='prevus'){backToList.href='chariots-prevus-livraison.html';backToList.textContent='← Retour à Chariots prévus livraison';backToList.setAttribute('aria-label','Retour à Chariots prévus livraison')}
    else if(from==='livres'){backToList.href='livres.html';backToList.textContent='← Retour aux chariots livrés';backToList.setAttribute('aria-label','Retour aux chariots livrés')}
    else {backToList.href='chariots.html?retour=1';backToList.textContent='← Retour aux chariots';backToList.setAttribute('aria-label','Retour aux chariots')}
  }
  current=CHARIOTS.find(c=>String(c.qr_id)===String(id));
  if(!current){$('#detail').innerHTML='<div class="empty">Chariot introuvable.</div>';return}
  $('#title').textContent=chariotReference(current);$('#status').textContent=current.status||'—';
  // Public read-only sharing: link creation is restricted again by the Edge Function.
  const detailActions=document.querySelector('.detail-page-head .actions');
  if(detailActions&&isAdmin()&&!document.getElementById('shareChariot')){
    const shareButton=document.createElement('button');
    shareButton.id='shareChariot';shareButton.type='button';shareButton.className='btn light';
    shareButton.textContent='Partager';shareButton.setAttribute('aria-label','Partager la fiche de ce chariot');
    shareButton.addEventListener('click',()=>{
      if(!requireValidLicense()||!requireAdmin())return;
      if(!window.SbiChariotShare)return alert('Partage indisponible. Rechargez la fiche.');
      // The Android build replaces this base with the public SBI site.
      window.SbiChariotShare.open(supabaseClient,current.qr_id,new URL('chariot.html',location.href));
    });
    detailActions.appendChild(shareButton);
  }
  // These journal entries are independent. Keep a separate fallback for each.
  async function latestEntry(type){
    try{
      const {data,error}=await supabaseClient.from('maintenance').select('travaux,created_at')
        .eq('qr_id',current.qr_id).eq('type',type).order('created_at',{ascending:false}).limit(1);
      if(error)throw error;
      return JSON.parse(data?.[0]?.travaux||'{}')||{};
    }catch(error){console.warn('Lecture impossible : '+type,error);return {}}
  }
  const [commercialInfo,initialPlan,extras]=await Promise.all([
    getChariotCommercial(current.qr_id).catch(error=>{
      console.warn('Lecture du commercial responsable impossible',error);return {name:''};
    }),
    latestEntry('Date prévue livraison'),
    latestEntry('Options supplémentaires')
  ]);
  const savedExtraOptions=Array.isArray(extras.options)?extras.options:[];
  const initialPlannedDeliveryDate=initialPlan.planned_delivery_date?formatPlannedDate(initialPlan.planned_delivery_date):'—';
  const planned=getDeliveryPlan(current.qr_id),plannedDate=planned?.date?formatPlannedDate(planned.date):'—',plannedTime=planned?.time||'—',plannedDriver=planned?.driver||'—',plannedDestination=planned?.destination||'—';
  const planDeliveryButton=$('#planDeliveryAction');
  if(planDeliveryButton){
    if(isAdmin()&&!isDelivered(current)){
      planDeliveryButton.style.display='inline-flex';
      planDeliveryButton.disabled=false;
      planDeliveryButton.className='btn light';
      planDeliveryButton.textContent=planned?'Modifier la livraison':'Planifier';
      planDeliveryButton.onclick=()=>location.href='planning-livraisons.html?qr='+encodeURIComponent(current.qr_id);
    }else{planDeliveryButton.style.display='none';planDeliveryButton.onclick=null}
  }
  renderWorkflowSteps(current,!!planned);

  const normalizedColor=String(current.color||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
  const colorMap={jaune:{bg:'#FFD83D',border:'#D7B400',text:'#3b3000'},yellow:{bg:'#FFD83D',border:'#D7B400',text:'#3b3000'},orange:{bg:'#FF9D3F',border:'#D87513',text:'#3a1d00'},rouge:{bg:'#F04A4A',border:'#C92E2E',text:'#fff'},red:{bg:'#F04A4A',border:'#C92E2E',text:'#fff'},vert:{bg:'#58C978',border:'#2E9C4A',text:'#083b15'},green:{bg:'#58C978',border:'#2E9C4A',text:'#083b15'},gris:{bg:'#AEB7C1',border:'#7C8792',text:'#17202A'},gray:{bg:'#AEB7C1',border:'#7C8792',text:'#17202A'},bleu:{bg:'#3988E8',border:'#1D60B2',text:'#fff'},blue:{bg:'#3988E8',border:'#1D60B2',text:'#fff'},blanc:{bg:'#F5F7FA',border:'#C8D2DC',text:'#24364A'},white:{bg:'#F5F7FA',border:'#C8D2DC',text:'#24364A'},noir:{bg:'#263342',border:'#101923',text:'#fff'},black:{bg:'#263342',border:'#101923',text:'#fff'}};
  const chosenColor=colorMap[normalizedColor]||{bg:'#F4B424',border:'#D49A16',text:'#1e293b'};
  const icon=(name)=>({
    overview:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 17h18M5 17V9h8l3 4h3v4M7 9V6h5v3M6 17a2 2 0 1 0 4 0m6 0a2 2 0 1 0 4 0"/></svg>',
    identification:'<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2.5"/><path d="M5.5 17c.8-2 2-3 3.5-3s2.7 1 3.5 3M15 9h3M15 13h3M15 17h3"/></svg>',
    characteristics:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 14.5 8.5 20.5 9 16 13l1.2 6L12 16.2 6.8 19 8 13l-4.5-4 6-.5L12 3Z"/><path d="M12 7v7M9 11h6"/></svg>',
    stock:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 7 9-4 9 4-9 4-9-4Z"/><path d="M3 7v10l9 4 9-4V7M12 11v10"/></svg>',
    delivery:'<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18M7 14h4M7 17h7"/></svg>',
    observations:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3h10l4 4v14H5zM15 3v5h4M8 12h8M8 16h8"/></svg>'
  }[name]||'');
  const field=(label,value,kind='')=>{
    const safeValue=String(value??'').trim()||'—';
    if(label==='Couleur')return `<div class="detail-kv detail-kv-color"><span class="detail-kv-label">Couleur</span><strong><i class="detail-color-dot" style="--detail-color:${chosenColor.bg};--detail-border:${chosenColor.border}"></i>${esc(safeValue)}</strong></div>`;
    if(label==='Statut')return `<div class="detail-kv"><span class="detail-kv-label">${esc(label)}</span><strong><span class="detail-status-pill ${kind}">${esc(safeValue)}</span></strong></div>`;
    return `<div class="detail-kv"><span class="detail-kv-label">${esc(label)}</span><strong>${esc(safeValue)}</strong></div>`;
  };
  const group=(key,title,rows)=>`<section class="detail-panel detail-panel--${key}"><header class="detail-panel-head"><span class="detail-panel-icon">${icon(key)}</span><h2>${esc(title)}</h2></header><div class="detail-panel-values">${rows.map(([label,value,kind])=>field(label,value,kind||'')).join('')}</div></section>`;
  const specialEquipment=isSbiHandlingEquipment(current.engine);
  const groups=[
    group('identification','Identification',specialEquipment?[
      ['Client',current.client],['Commercial responsable',commercialInfo.name||'Non renseigné'],['Modèle',current.engine],['N° de série',current.serial_number]
    ]:[
      ['Client',current.client],['Commercial responsable',commercialInfo.name||'Non renseigné'],...(current.equipment_type?[['Catégorie',String(current.equipment_type).replace(/^CHARIOT\s+/i,'')]]:[]),['N° châssis',current.chassis],['N° de série',current.serial_number],['Moteur',current.engine],['N° moteur',current.engine_number]
    ]),
    group('characteristics','Caractéristiques du chariot',specialEquipment?[
      ['Capacité',fmtCapacity(current.capacity)],...(String(current.engine||'').trim().toLocaleUpperCase('fr')==='TRANSPALETTE'?[]:[['Hauteur de levage',current.lifting_height]]),['Statut',current.status,normalizeStatus(current.status).replace(/\s+/g,'-')]
    ]:[
      ['Capacité',fmtCapacity(current.capacity)],['Hauteur de levage',current.lifting_height],['Type de mât',String(current.mast_type||'').toUpperCase()],['Dimensions des fourches',current.fork_dimension],['Type de pneu',current.tire_type],['Couleur',current.color],['Statut',current.status,normalizeStatus(current.status).replace(/\s+/g,'-')]
    ]),
    group('stock','Informations stock',[
      ['Emplacement',current.stock],['Statut',current.status,normalizeStatus(current.status).replace(/\s+/g,'-')],['Date d’ajout',current.created_at?String(current.created_at).slice(0,10):'—']
    ]),
    group('delivery','Planning de livraison',[
      ['Date prévue',initialPlannedDeliveryDate],['Date planifiée',plannedDate],['Heure prévue',plannedTime],['Chauffeur',plannedDriver],['Destination',plannedDestination],['Date de livraison effective',current.delivery_date]
    ])
  ];


  const [identificationGroup,characteristicsGroup,stockGroup,deliveryGroup]=groups;
  const extraOptionsPanel=`<section class="detail-panel detail-panel--extra-options"><header class="detail-panel-head"><span class="detail-panel-icon">${icon('characteristics')}</span><h2>Options supplémentaires</h2></header><div class="detail-panel-values">${savedExtraOptions.length?savedExtraOptions.map(option=>`<div class="detail-kv detail-kv-extra-option"><strong>${esc(option)}</strong><span class="detail-option-check" aria-label="Option présente">✓</span></div>`).join(''):'<div class="detail-observation-text">Aucune option sélectionnée.</div>'}</div></section>`;
  $('#detail').innerHTML=`<div class="detail-dashboard-layout detail-layout-compact"><div class="detail-information-grid detail-information-grid--ordered">${identificationGroup}${characteristicsGroup}${stockGroup}${extraOptionsPanel}${deliveryGroup}</div><section class="detail-panel detail-panel--observations"><header class="detail-panel-head"><span class="detail-panel-icon">${icon('observations')}</span><h2>Observations</h2></header><div id="sbiIssues" style="padding:12px;line-height:1.5;min-width:0"></div></section></div>`;
  const identificationPanel=document.querySelector('#detail .detail-panel--identification .detail-panel-head');
  const identificationActions=()=>{
    if(!identificationPanel)return null;
    let actions=identificationPanel.querySelector('.detail-panel-head-actions');
    if(!actions){actions=document.createElement('div');actions.className='detail-panel-head-actions';identificationPanel.appendChild(actions)}
    return actions;
  };
  if(isAdmin()||getSbiCommercialName()){
    const actions=identificationActions();
    if(actions&&!document.getElementById('assignClientBtn')&&!isDelivered(current)){
      const button=document.createElement('button');button.id='assignClientBtn';button.type='button';button.className='btn light';button.textContent=current.client?'Modifier le client':'Affecter un client';button.onclick=()=>assignClientToChariot(current.qr_id);actions.appendChild(button);
    }
  }
  if(isAdmin()){
    const actions=identificationActions();
    if(actions&&!document.getElementById('editCommercialBtn')){
      const button=document.createElement('button');button.id='editCommercialBtn';button.type='button';button.className='btn light';button.textContent='Modifier le commercial';button.onclick=()=>editChariotCommercial(current.qr_id);actions.appendChild(button);
    }
  }
  sbiRenderIssues(current);
  showChariotObservationPopup(current);
  sbiMachinePanel(current);

  const historyToggle=document.getElementById('historyToggle');
  const historyBox=$('#history');
  if(historyBox){historyBox.hidden=true;historyBox.innerHTML=''}
  if(historyToggle){
    historyToggle.setAttribute('aria-expanded','false');
    historyToggle.onclick=async()=>{
      const opening=historyToggle.getAttribute('aria-expanded')!=='true';
      historyToggle.setAttribute('aria-expanded',String(opening));
      if(historyBox){
        historyBox.hidden=!opening;
        if(opening){historyBox.innerHTML='<div class="muted">Chargement de l’historique...</div>';await renderMaintenanceHistory()}
      }
      const chevron=document.getElementById('historyToggleIcon');
      if(chevron)chevron.textContent=opening?'⌃':'⌄';
    };
  }


  const editBtn=$('#edit');
  const modificationCard=document.getElementById('maintenanceModificationCard');
  if(isAdmin()){
    if(editBtn){editBtn.style.display='inline-flex';editBtn.onclick=()=>location.href='nouveau-chariot.html?id='+encodeURIComponent(current.qr_id)}
    if(modificationCard)modificationCard.style.display='';
  }else{
    if(editBtn){editBtn.style.display='none';editBtn.onclick=null}
    if(modificationCard)modificationCard.style.display='none';
  }
  renderWorkflowAction(current,!!planned);
}
async function renderMaintenanceHistory(){const box=$('#history');if(!box||!current)return;const toggle=document.getElementById('historyToggle');if(toggle&&toggle.getAttribute('aria-expanded')!=='true'){box.innerHTML='';box.hidden=true;return}const {data,error}=await supabaseClient.from('maintenance').select('id,date,technicien,type,travaux,created_at').eq('qr_id',current.qr_id).order('date',{ascending:false}).order('created_at',{ascending:false});if(error){box.innerHTML='<div class="notice red">Erreur historique : '+esc(error.message)+'</div>';return}box.innerHTML=(data||[]).filter(x=>!DELIVERY_PLAN_TYPES.includes(String(x.type||''))).map(x=>`<div class="log"><b>${esc(x.date)} — ${esc(x.type||'Intervention')}</b><small>${esc(x.technicien||'—')}</small><div style="margin-top:7px">${esc(x.travaux||'—')}</div>${isAdmin()&&x.id?`<div class="actions"><button class="btn light" onclick="deleteMaintenance('${esc(x.id)}')">Supprimer</button></div>`:''}</div>`).join('')||'<div class="muted">Aucune intervention enregistrée.</div>'}
async function addMaintenance(){if(!requireValidLicense()||!requireAdmin())return;if(!current){alert('Sélectionnez un chariot.');return}if(!currentUser){alert('Connectez-vous.');return}const types=[...document.querySelectorAll('#typeMultiOptions input:checked')].map(x=>x.value).join(', '),travaux=$('#travaux')?.value.trim()||'';if(!types&&!travaux){alert('Sélectionnez un type de modification ou indiquez les détails.');return}const {error}=await supabaseClient.from('maintenance').insert({qr_id:current.qr_id,date:$('#date')?.value||new Date().toISOString().slice(0,10),technicien:$('#technicien')?.value.trim()||currentUser.email,type:types,travaux,created_by:currentUser.id});if(error){alert('Erreur : '+error.message);return}
document.querySelectorAll('#typeMultiOptions input').forEach(x=>x.checked=false);if($('#travaux'))$('#travaux').value='';await renderMaintenanceHistory()}
async function deleteMaintenance(id){if(!requireAdmin())return;if(!confirm('Supprimer définitivement cette intervention ?'))return;const {error}=await supabaseClient.from('maintenance').delete().eq('id',id);if(error)alert('Erreur : '+error.message);else await renderMaintenanceHistory()}
async function insertNewChariot(payload, inventory){
  let last=0;
  for(let attempt=0;attempt<5;attempt++){
    const rows=inventory ?? await readSbiMachineIdentities();
    for(const row of rows){
      // Archived commercial fiches still own their QR IDs.
      for(const qr of [row.qr_id,row.assigned_from]){
        const match=/^CH-(\d+)$/i.exec(qr);
        if(match)last=Math.max(last,Number(match[1]));
      }
    }
    if(!Number.isSafeInteger(++last))throw new Error('Numéro QR hors limite.');
    payload.qr_id='CH-'+String(last).padStart(4,'0');
    const result=await supabaseClient.from('chariots').insert({...payload});
    const error=result.error;
    if(error?.code!=='23505'||!String(error.message).includes('chariots_qr_id_key'))return result;
    inventory=null;
  }
  throw new Error('Plusieurs créations simultanées. Réessayez sans quitter le formulaire.');
}
const CHARIOT_DESTINATION_WILAYAS=[["01","Adrar"],["02","Chlef"],["03","Laghouat"],["04","Oum El Bouaghi"],["05","Batna"],["06","Béjaïa"],["07","Biskra"],["08","Béchar"],["09","Blida"],["10","Bouira"],["11","Tamanrasset"],["12","Tébessa"],["13","Tlemcen"],["14","Tiaret"],["15","Tizi Ouzou"],["16","Alger"],["17","Djelfa"],["18","Jijel"],["19","Sétif"],["20","Saïda"],["21","Skikda"],["22","Sidi Bel Abbès"],["23","Annaba"],["24","Guelma"],["25","Constantine"],["26","Médéa"],["27","Mostaganem"],["28","M'Sila"],["29","Mascara"],["30","Ouargla"],["31","Oran"],["32","El Bayadh"],["33","Illizi"],["34","Bordj Bou Arréridj"],["35","Boumerdès"],["36","El Tarf"],["37","Tindouf"],["38","Tissemsilt"],["39","El Oued"],["40","Khenchela"],["41","Souk Ahras"],["42","Tipaza"],["43","Mila"],["44","Aïn Defla"],["45","Naâma"],["46","Aïn Témouchent"],["47","Ghardaïa"],["48","Relizane"],["49","Timimoun"],["50","Bordj Badji Mokhtar"],["51","Ouled Djellal"],["52","Béni Abbès"],["53","In Salah"],["54","In Guezzam"],["55","Touggourt"],["56","Djanet"],["57","El M'Ghair"],["58","El Meniaa"],["59","Aflou"],["60","Barika"],["61","El Kantara"],["62","Bir El Ater"],["63","El Aricha"],["64","Ksar Chellala"],["65","Aïn Oussara"],["66","Messaad"],["67","Ksar El Boukhari"],["68","Bou Saâda"],["69","El Abiodh Sidi Cheikh"]];
function setupChariotDestinationField(old){
  const valueField=document.querySelector('[name="destination"]'),input=document.getElementById('destinationSearch'),box=document.getElementById('destinationOptions');
  if(!valueField||!input||!box)return;
  const saved=String(valueField.value||old?.destination||old?.delivery_destination||'').trim();
  input.value=saved;valueField.value=saved;
  function render(){
    const q=input.value.trim().toLocaleLowerCase('fr');
    const list=CHARIOT_DESTINATION_WILAYAS.filter(([code,name])=>!q||(code+' '+name+' '+code+' - '+name).toLocaleLowerCase('fr').includes(q));
    box.innerHTML=list.length?list.map(([code,name])=>{const label=code+' - '+name;return '<button type="button" class="chariot-destination-option" role="option" data-wilaya="'+esc(label)+'"><strong>'+esc(label)+'</strong><span>Wilaya d’Algérie</span></button>'}).join(''):'<div class="chariot-destination-empty">Aucune wilaya trouvée. Vous pouvez saisir une adresse libre.</div>';
    box.hidden=false;input.setAttribute('aria-expanded','true');
  }
  input.addEventListener('focus',render);
  input.addEventListener('input',()=>{valueField.value=input.value.trim();render()});
  input.addEventListener('change',()=>{valueField.value=input.value.trim()});
  box.addEventListener('mousedown',event=>{const option=event.target.closest('[data-wilaya]');if(!option)return;event.preventDefault();input.value=option.dataset.wilaya;valueField.value=input.value;box.hidden=true;input.setAttribute('aria-expanded','false')});
  document.addEventListener('click',event=>{if(!event.target.closest('.chariot-destination-picker')){box.hidden=true;input.setAttribute('aria-expanded','false')}});
  input.addEventListener('keydown',event=>{if(event.key==='Escape'){box.hidden=true;input.setAttribute('aria-expanded','false')}});
}
async function newPage(){
  if(!await session())return;
  if(!requireAdmin()){location.replace('dashboard.html');return}
  const params=new URLSearchParams(location.search);
  const popupMode=params.has('popup')&&window.parent!==window;
  if(popupMode){
    document.body.classList.add('sbi-chariot-editor-popup');
    const popupStyle=document.createElement('style');
    popupStyle.textContent='body.sbi-chariot-editor-popup .top,body.sbi-chariot-editor-popup .side,body.sbi-chariot-editor-popup .overlay,body.sbi-chariot-editor-popup footer,body.sbi-chariot-editor-popup #licenseGate{display:none!important}\n'+
      'body.sbi-chariot-editor-popup .layout{display:block;min-height:0}\n'+
      'body.sbi-chariot-editor-popup .content{width:auto;max-width:none;margin:0;padding:14px}\n'+
      'body.sbi-chariot-editor-popup .page-head{display:none!important}\n'+
      'body.sbi-chariot-editor-popup #sbiBulkImportCard{display:none!important}\n'+
      'body.sbi-chariot-editor-popup .content>.card{margin-bottom:0;box-shadow:none}\n'+
      'body.sbi-chariot-editor-popup .form-actions{position:sticky;bottom:0;z-index:5;padding:10px;background:rgba(255,255,255,.96);border-top:1px solid #dce5ed}\n'+
      '@media(max-width:640px){body.sbi-chariot-editor-popup .content{padding:9px}body.sbi-chariot-editor-popup .form-actions{gap:7px}body.sbi-chariot-editor-popup .form-actions .btn{flex:1 1 100%;justify-content:center}}';
    document.head.appendChild(popupStyle);
    const cancelButton=document.getElementById('cancelChariotEdit');
    if(cancelButton){cancelButton.href='#';cancelButton.addEventListener('click',event=>{event.preventDefault();window.parent.postMessage({type:'sbi-chariot-editor-cancelled'},location.origin)})}
  }
  const cancelButton=document.getElementById('cancelChariotEdit');
  if(cancelButton&&params.get('from')==='showrooms'){
    cancelButton.href='gestion-stock-showrooms.html';
    cancelButton.textContent='← Retour au stock central';
    cancelButton.setAttribute('aria-label','Retour au stock central');
  }
  const id=params.get('id');
  const chassisPrefill=String(params.get('chassis')||'').trim().toUpperCase();

  // Editing needs one forklift record, not a full download of the entire fleet.
  // Hydrate the local fleet cache first for duplicate checks and suggestions.
  if(id){
    if(!Array.isArray(CHARIOTS)||!CHARIOTS.length)hydrateCachedChariots();
    let cachedOld=CHARIOTS.find(c=>String(c.qr_id)===String(id));
    try{
      const result=await withTimeout(
        supabaseClient.from('chariots').select('*').eq('qr_id',id).maybeSingle(),
        8000
      );
      const {data,error}=result||{};
      if(error)throw error;
      if(data){
        cachedOld=data;
        const index=CHARIOTS.findIndex(c=>String(c.qr_id)===String(id));
        if(index>=0)CHARIOTS[index]=data;else CHARIOTS.push(data);
      }else if(!cachedOld){
        await loadChariots();
      }
    }catch(error){
      // Keep editing available from the local cache if the single-row request fails.
      if(!cachedOld){
        await loadChariots();
      }else{
        console.warn('Actualisation de la fiche chariot impossible; données en cache utilisées.',error);
      }
    }
  }else{
    await loadChariots();
  }
  let savedExtraOptions=[];
  if(id){try{savedExtraOptions=await loadSbiExtraOptions(id)}catch(error){console.warn('Lecture des options supplémentaires impossible',error)}}
  let savedPlannedDeliveryDate='';
  if(id){
    try{
      const {data,error}=await supabaseClient.from('maintenance').select('travaux,created_at').eq('qr_id',id).eq('type','Date prévue livraison').order('created_at',{ascending:false}).limit(1);
      if(error)throw error;
      const raw=data?.[0]?.travaux||'';
      try{savedPlannedDeliveryDate=String(JSON.parse(raw)?.planned_delivery_date||'')}catch(_){savedPlannedDeliveryDate=''}
    }catch(error){console.warn('Lecture de la date prévue de livraison impossible',error)}
  }
  let showroomCreateName='';
  if(!id&&params.get('showroom')){
    try{
      const {data,error}=await supabaseClient.from('showrooms').select('id,name,active').eq('id',params.get('showroom')).maybeSingle();
      if(error)throw error;
      if(!data||data.active===false||!String(data.name||'').trim())throw new Error('Showroom introuvable ou inactif.');
      showroomCreateName=String(data.name).trim().toUpperCase();
      if(!showroomCreateName.startsWith('SHOWROOM'))showroomCreateName='SHOWROOM '+showroomCreateName;
    }catch(error){
      alert('Impossible de préparer la création pour ce showroom : '+(error.message||'erreur inconnue'));
      location.replace('gestion-stock-showrooms.html');return;
    }
  }
  const old=CHARIOTS.find(c=>String(c.qr_id)===String(id));
  const plannedDateField=document.querySelector('[name="planned_delivery_date"]');
  if(plannedDateField)plannedDateField.value=savedPlannedDeliveryDate;
  if(old&&!isAdmin()){location.href='chariot.html?id='+encodeURIComponent(old.qr_id);return}
  setSelectedSbiExtraOptions(savedExtraOptions);
  initSbiExtraOptionsManager();
  if(old){editingQrId=old.qr_id;$('#formTitle').textContent='Modifier '+old.qr_id;for(const [k,v] of Object.entries(old)){const el=document.querySelector(`[name="${k}"]`);if(el)el.value=v??''}const forkValue=String(old.fork_dimension||'').trim();const forkParts=forkValue.match(/^(.*?)\s*\(longueur\)\s*·\s*(.*?)\s*\(écartement\)$/i);const forkOption=forkParts?forkParts[1].trim():forkValue.replace(/\s*\((?:longueur|écartement)\)\s*$/i,'').trim();const forkField=document.querySelector('[name="fork_dimension"]');if(forkField)forkField.value=forkOption}
  else{$('[name="qr_id"]').placeholder='Attribué à l’enregistrement';editingQrId=null;}
  document.getElementById('deleteChariotButton')?.style.setProperty('display',old?'inline-flex':'none','important');
  const commercialField=document.getElementById('commercialResponsibleSelect');
  const commercialCustom=document.getElementById('commercialResponsibleCustom');
  if(commercialField){
    const wrapper=commercialField.closest('.field');if(wrapper)wrapper.style.display=old?'none':'';
    if(!old)commercialField.value=getSbiCommercialName();
    const syncCustom=()=>{if(!commercialCustom)return;commercialCustom.hidden=commercialField.value!=='__custom__';if(!commercialCustom.hidden)commercialCustom.focus()};
    commercialField.addEventListener('change',syncCustom);syncCustom();
  }
  if(!old&&chassisPrefill){const chassisField=document.querySelector('[name="chassis"]');if(chassisField)chassisField.value=chassisPrefill;}
  setupAutomaticStatusField(old,!!showroomCreateName);
  setupAutomaticHeightMastField();
  const clientField=document.querySelector('[name="client"]');
  if(!old&&showroomCreateName&&clientField)clientField.value=showroomCreateName;
  if(!old&&showroomCreateName){const stockField=document.querySelector('[name="stock"]');if(stockField)stockField.value='STOCK1';}
  // Client : toujours en MAJUSCULES, à la saisie et avant enregistrement.
  if(clientField){
    const forceClientUpper=()=>{
      const start=clientField.selectionStart,end=clientField.selectionEnd;
      const value=String(clientField.value||'');
      const upper=value.toUpperCase();
      if(value!==upper){
        clientField.value=upper;
        try{if(start!==null&&end!==null)clientField.setSelectionRange(start,end)}catch(e){}
      }
    };
    forceClientUpper();
    clientField.addEventListener('input',forceClientUpper);
    clientField.addEventListener('change',forceClientUpper);
  }

  // Préfixe G pour les châssis.
  setupChassisPrefix(old);

  // N° moteur : préfixe automatique selon le type de moteur.
  // XINCHAI = 2610 / MITSUBISHI = S4S- / ISUZU = C240-3336 / GPL = CK25-.
  // YANMAR n'a pas de préfixe imposé tant qu'il n'est pas spécifié.
  setupEngineNumberPrefix();
  setupLiveDuplicateGuard(old);
  setupLastUsedConfiguration(old);
  setupChariotDestinationField(old);
  // Apply the equipment-specific layout after restoring saved form values.
  setupEquipmentTypeFields();
  if(!old&&params.get('reuse')==='1'){
    try{
      const reusable=JSON.parse(localStorage.getItem('sbi:lastChariotPrefill')||'{}');
      localStorage.removeItem('sbi:lastChariotPrefill');
      const form=document.getElementById('chariotForm');
      Object.entries(reusable&&typeof reusable==='object'?reusable:{}).forEach(([name,value])=>{
        const field=form?.querySelector(`[name="${CSS.escape(name)}"]`);
        if(!field||field.disabled||field.type==='hidden')return;
        field.value=String(value??'');
      });
      const engineField=form?.querySelector('[name="engine"]');
      engineField?.dispatchEvent(new Event('change',{bubbles:true}));
      ['capacity','lifting_height','fork_dimension','mast_type','tire_type','color'].forEach(name=>form?.querySelector(`[name="${name}"]`)?.dispatchEvent(new Event('change',{bubbles:true})));
    }catch(error){console.warn('Préremplissage du prochain chariot impossible.',error)}
  }
  setupAllowMissingIdentifiersOption(old);
  const deleteBtn=document.getElementById('deleteChariotButton');
  if(!isAdmin()){
    if(clientField){clientField.value='';clientField.disabled=true;clientField.title='L’affectation d’un client est réservée à l’administrateur.'}
    if(deleteBtn)deleteBtn.style.display='none';
  }else if(deleteBtn){deleteBtn.style.display=old?'inline-flex':'none'}
  const uppercaseFields=['chassis','serial_number','engine_number','client','observations'];
  uppercaseFields.forEach(name=>{const el=document.querySelector(`[name="${name}"]`);if(!el)return;const upper=()=>{const start=el.selectionStart,end=el.selectionEnd,v=String(el.value||''),u=v.toUpperCase();if(v!==u){el.value=u;try{if(start!=null&&end!=null)el.setSelectionRange(start,end)}catch(e){}}};el.addEventListener('input',upper);el.addEventListener('change',upper);upper()});
  document.querySelectorAll('#chariotForm input,#chariotForm select,#chariotForm textarea').forEach(el=>el.addEventListener('input',updateSaveButtonState));
  document.querySelectorAll('#chariotForm select').forEach(el=>el.addEventListener('change',updateSaveButtonState));
  updateSaveButtonState()
}
function setupChassisPrefix(old){
  const field=document.querySelector('[name="chassis"]');
  if(!field)return;
  if(field.dataset.chassisPrefixReady==='1')return;
  const prefix='G';
  field.dataset.chassisPrefixReady='1';
  field.dataset.chassisPrefix=prefix;
  const normalize=()=>{
    const start=field.selectionStart,end=field.selectionEnd;
    const value=String(field.value||'').toUpperCase();
    if(value!==field.value){
      field.value=value;
      try{if(start!=null&&end!=null)field.setSelectionRange(start,end)}catch(e){}
    }
  };
  field.placeholder=prefix;
  field.addEventListener('focus',normalize);
  field.addEventListener('input',normalize);
  field.addEventListener('change',normalize);

}
function setupEngineNumberPrefix(){
  const engineField=document.querySelector('[name="engine"]');
  const numberField=document.querySelector('[name="engine_number"]');
  if(!engineField||!numberField)return;
  const prefixes={
    XINCHAI:'2610',
    MITSUBISHI:'S4S-',
    ISUZU:'C240-3336',
    GPL:'CK25-',
    YANMAR:'',
    'ÉLECTRIQUE':''
  };
  if(numberField.dataset.enginePrefixReady==='1'){
    const currentPrefix=prefixes[String(engineField.value||'').trim().toUpperCase()]||'';
    numberField.placeholder=currentPrefix||'Numéro du moteur';
    return;
  }
  numberField.dataset.enginePrefixReady='1';
  numberField.dataset.enginePrefixes=JSON.stringify(prefixes);

  // Legacy prefixes remain recognized when the user changes motor type.
  const knownPrefixes=[...new Set([...Object.values(prefixes),'2606','C240-'].filter(Boolean))].sort((a,b)=>b.length-a.length);
  const getPrefix=()=>prefixes[String(engineField.value||'').trim().toUpperCase()]||'';
  const stripKnownPrefix=(value)=>{
    let v=String(value||'').toUpperCase().trim();
    for(const prefix of knownPrefixes){
      if(v.startsWith(prefix)){
        v=v.slice(prefix.length);
        break;
      }
    }
    return v;
  };
  const apply=()=>{
    const prefix=getPrefix();
    const old=String(numberField.value||'').toUpperCase();
    const suffix=stripKnownPrefix(old);
    const next=prefix+suffix;
    if(old!==next){
      const hadFocus=document.activeElement===numberField;
      numberField.value=next;
      if(hadFocus){
        try{
          const pos=Math.max(prefix.length, numberField.value.length);
          numberField.setSelectionRange(pos,pos);
        }catch(e){}
      }
      numberField.dispatchEvent(new Event('input',{bubbles:true}));
    }
    numberField.placeholder=prefix||'Numéro du moteur';
  };
  window.applyEngineNumberPrefix=apply;

  // Le changement de type moteur applique le préfixe.
  engineField.addEventListener('change',apply);

  // Au focus, proposer le préfixe si le champ est vide.
  numberField.addEventListener('focus',()=>{
    if(!String(numberField.value||'').trim()) apply();
    else numberField.value=String(numberField.value||'').toUpperCase();
  });

  // Le préfixe est une valeur normale : l'utilisateur peut le supprimer.
  // Il ne sera pas réinjecté à chaque caractère.
  numberField.addEventListener('input',()=>{
    const start=numberField.selectionStart,end=numberField.selectionEnd;
    const value=String(numberField.value||'');
    const upper=value.toUpperCase();
    if(value!==upper){
      numberField.value=upper;
      try{if(start!==null&&end!==null)numberField.setSelectionRange(start,end)}catch(e){}
    }
  });

  // Only propose a prefix for a new/empty number. Do not rewrite saved values
  // just because an existing chariot's form has been opened.
  if(!String(numberField.value||'').trim())apply();
  else numberField.placeholder=getPrefix()||'Numéro du moteur';
}
function applyEngineNumberPrefix(){
  const engineField=document.querySelector('[name="engine"]');
  const numberField=document.querySelector('[name="engine_number"]');
  if(!engineField||!numberField)return;
  const prefixes={XINCHAI:'2610',MITSUBISHI:'S4S-',ISUZU:'C240-3336',GPL:'CK25-',YANMAR:'','ÉLECTRIQUE':''};
  const knownPrefixes=[...new Set([...Object.values(prefixes),'2606','C240-'].filter(Boolean))].sort((a,b)=>b.length-a.length);
  const prefix=prefixes[String(engineField.value||'').trim().toUpperCase()]||'';
  let value=String(numberField.value||'').toUpperCase().trim();
  for(const known of knownPrefixes){if(value.startsWith(known)){value=value.slice(known.length);break}}
  numberField.value=prefix+value;
  numberField.placeholder=prefix||'Numéro du moteur';
}
function setupSmartClientSuggestions(old){
  const clientField=document.querySelector('[name="client"]');
  const list=document.getElementById('clientSuggestions');
  if(!clientField||!list)return;
  const unique=new Map();
  const normalize=value=>String(value||'').normalize('NFD').replace(/[\\u0300-\\u036f]/g,'').toLowerCase().trim();
  const addClient=value=>{
    const name=String(value||'').trim().replace(/\\s+/g,' ').toLocaleUpperCase('fr');
    const key=normalize(name);
    if(name&&key&&!unique.has(key))unique.set(key,name);
  };
  (Array.isArray(CHARIOTS)?CHARIOTS:[]).forEach(c=>addClient(c?.client));
  try{
    const saved=JSON.parse(localStorage.getItem('sbi-fiche-client-names-v1')||'[]');
    if(Array.isArray(saved))saved.forEach(addClient);
  }catch(e){console.warn('Lecture des noms clients de la fiche de livraison impossible.',e)}
  const clients=[...unique.values()];
  const escapeHtml=value=>String(value||'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const close=()=>{list.hidden=true;list.innerHTML='';clientField.setAttribute('aria-expanded','false')};
  const render=()=>{
    const query=normalize(clientField.value);
    if(!query){close();return}
    const matches=clients.filter(name=>normalize(name).includes(query)).sort((x,y)=>{
      const a=normalize(x),b=normalize(y);
      return Number(!a.startsWith(query))-Number(!b.startsWith(query))||a.localeCompare(b,'fr');
    }).slice(0,8);
    list.innerHTML=matches.length
      ?matches.map(name=>'<button type="button" class="sbi-client-option" role="option" data-client="'+escapeHtml(name)+'">'+escapeHtml(name)+'</button>').join('')
      :'<div class="sbi-client-empty">Aucun client correspondant. Vous pouvez saisir un nouveau nom.</div>';
    list.hidden=false;
    clientField.setAttribute('aria-expanded','true');
  };
  clientField.setAttribute('aria-autocomplete','list');
  clientField.setAttribute('aria-controls','clientSuggestions');
  clientField.title='Saisissez quelques lettres pour afficher les clients existants. La saisie reste libre.';
  clientField.addEventListener('input',render);
  clientField.addEventListener('focus',()=>{if(clientField.value.trim())render()});
  list.addEventListener('mousedown',event=>event.preventDefault());
  list.addEventListener('click',event=>{
    const option=event.target.closest('[data-client]');
    if(!option)return;
    clientField.value=option.dataset.client||'';
    clientField.dispatchEvent(new Event('input',{bubbles:true}));
    close();
    clientField.focus();
  });
  clientField.addEventListener('keydown',event=>{if(event.key==='Escape')close()});
  document.addEventListener('click',event=>{
    if(!event.target.closest('.sbi-client-picker'))close();
  });
  clientField.addEventListener('blur',()=>setTimeout(()=>{if(!list.matches(':hover'))close()},120));
}
function showDuplicatePopup(duplicate, fields){
  const existing=document.getElementById('sbiDuplicateModal');
  if(existing) existing.remove();
  const chassis=String(fields?.chassis?.value||duplicate?.chassis||'').trim();
  const engine=String(fields?.engine?.value||duplicate?.engine||'').trim();
  const qr=String(duplicate?.qr_id||'chariot').trim();
  const backdrop=document.createElement('div');
  backdrop.id='sbiDuplicateModal';
  backdrop.className='sbi-duplicate-modal-backdrop';
  backdrop.innerHTML=`<div class="sbi-duplicate-modal" role="dialog" aria-modal="true" aria-labelledby="sbiDuplicateTitle">
    <div class="sbi-duplicate-modal-head">
      <div class="sbi-duplicate-modal-icon" aria-hidden="true">⚠</div>
      <div><h3 id="sbiDuplicateTitle">Doublon détecté</h3><p>Cette combinaison existe déjà dans le stock.</p></div>
      <button type="button" class="sbi-duplicate-modal-close" aria-label="Fermer">×</button>
    </div>
    <div class="sbi-duplicate-modal-body">
      <p>Le chariot avec le châssis <strong>${esc(chassis)}</strong> et le moteur <strong>${esc(engine)}</strong> existe déjà (capacité enregistrée : <strong>${esc(duplicate.capacity||"non renseignée")}</strong>).</p>
      <div class="sbi-duplicate-modal-ref">Référence existante : <strong>${esc(qr)}</strong></div>
    </div>
    <div class="sbi-duplicate-modal-actions"><button type="button" class="btn" data-duplicate-ok>OK</button></div>
  </div>`;
  document.body.appendChild(backdrop);
  const close=()=>backdrop.remove();
  backdrop.querySelector('.sbi-duplicate-modal-close')?.addEventListener('click',close);
  backdrop.querySelector('[data-duplicate-ok]')?.addEventListener('click',close);
  backdrop.addEventListener('click',e=>{if(e.target===backdrop)close()});
}
function setupLiveDuplicateGuard(old){
  const form=document.getElementById('chariotForm'),box=document.getElementById('duplicateSmartWarning');
  if(!form)return;
  if(box){box.hidden=true;box.textContent='';}
  const fields={chassis:form.querySelector('[name="chassis"]'),engine:form.querySelector('[name="engine"]'),capacity:form.querySelector('[name="capacity"]')};
  let lastPopupKey='';
  let lastDuplicate=false;
  let reviewTimer,reviewKey='';
  const check=(event)=>{
    const chassis=norm(normalizeSbiChassis(fields.chassis?.value)),engine=norm(fields.engine?.value);
    const capacity=fields.capacity?.value;
    const {duplicate,available}=capacity?sbiFormMatch({chassis,engine,capacity},old):{};
    clearTimeout(reviewTimer);
    const canAssign=old && norm(old.client) && (!norm(old.chassis)||norm(old.chassis)===chassis);
    const key=canAssign && available ? JSON.stringify([chassis,engine,capacity,available.qr_id]) : '';
    if(!key)reviewKey='';
    if(event && key && key!==reviewKey){
      reviewTimer=setTimeout(async()=>{
        const assign=document.getElementById('assignStockBtn');
        if(!assign?.reviewStockMatch || SBI_CHARIOT_SAVE_PENDING || document.getElementById('stockMatch')?.open)return;
        reviewKey=key;
        await assign.reviewStockMatch(available);
      },350);
    }
    if(box){
      box.hidden=!available;
      box.textContent=available?(old
        ? 'Chariot disponible '+available.qr_id+(canAssign?' · Vérifiez l’affectation avant de confirmer.':' · Vérifiez la fiche client.')
        : 'En stock sans client · La fiche '+available.qr_id+' sera réutilisée à l’enregistrement.'):'';
    }
    if(duplicate){
      const key=[chassis,engine,capacity,String(duplicate.qr_id||'')].join('|');
      if(!lastDuplicate||key!==lastPopupKey){
        showDuplicatePopup(duplicate,fields);
        lastPopupKey=key;
      }
      lastDuplicate=true;
    }else{
      lastDuplicate=false;
      lastPopupKey='';
    }
    updateSaveButtonState();if(duplicate)$('#saveBtn')?.classList.remove('save-ready');
  };
  [fields.chassis,fields.engine,fields.capacity].forEach(el=>{if(!el)return;el.addEventListener(el.tagName==='SELECT'?'change':'input',check)});
  check();
}
function setupLastUsedConfiguration(old){
  const form=document.getElementById('chariotForm');
  if(!form||old||new URLSearchParams(location.search).has('fresh'))return;
  const keys=['engine','capacity','lifting_height','fork_dimension','mast_type','tire_type','color'];
  let saved={};
  try{saved=JSON.parse(localStorage.getItem('sbi:lastChariotConfig')||'{}')||{}}catch(e){saved={}}
  const savedFork=String(saved.fork_dimension||'').trim(),savedParts=savedFork.match(/^(.*?)\s*\(longueur\)\s*·\s*(.*?)\s*\(écartement\)$/i);
  if(savedFork)saved.fork_dimension=savedParts?savedParts[1].trim():savedFork.replace(/\s*\((?:longueur|écartement)\)\s*$/i,'').trim();
  else saved.fork_dimension=String(saved.fork_length||saved.fork_spacing||'').trim();
  keys.forEach(k=>{
    const el=form.querySelector(`[name="${k}"]`);
    if(el&&!String(el.value||'').trim()&&String(saved[k]||'').trim()&&[...el.options].some(o=>String(o.value)===String(saved[k])))el.value=saved[k];
  });
  const remember=()=>{
    const next={};keys.forEach(k=>{const el=form.querySelector(`[name="${k}"]`);if(el&&String(el.value||'').trim())next[k]=el.value});
    try{localStorage.setItem('sbi:lastChariotConfig',JSON.stringify(next))}catch(e){}
  };
  keys.forEach(k=>form.querySelector(`[name="${k}"]`)?.addEventListener('change',remember));
  remember();
}

function setupAllowMissingIdentifiersOption(old){
 const toggle=document.getElementById('allowMissingIdentifiers'),wrapper=document.getElementById('allowMissingIdentifiersField');
 if(!toggle||!wrapper)return;
 const hasIdentifier=!!String(old?.chassis||'').trim()||!!String(old?.serial_number||'').trim();
 wrapper.hidden=!!old&&hasIdentifier;
 toggle.checked=!!old&&!hasIdentifier;
 toggle.addEventListener('change',updateSaveButtonState);
}
function updateSaveButtonState(){
 const model=String(document.querySelector('[name="engine"]')?.value||'').trim().toLocaleUpperCase('fr'),special=isSbiHandlingEquipment(model),trans=model==='TRANSPALETTE';
 const allowMissing=!!document.getElementById('allowMissingIdentifiers')?.checked,editing=new URLSearchParams(location.search).has('id');
 const required=['engine','capacity'];if(!special){required.push('color','fork_dimension','tire_type');if(!allowMissing)required.push('chassis');}else{if(!allowMissing)required.push('serial_number');if(!trans)required.push('lifting_height');}
 if(allowMissing&&!editing)required.push('client');
 const ok=required.every(k=>{const value=String(document.querySelector(`[name="${k}"]`)?.value||'').trim();return k==='chassis'?!!normalizeSbiChassis(value):!!value});$('#saveBtn')?.classList.toggle('save-ready',ok);
}
let SBI_CHARIOT_SAVE_PENDING=false;
async function saveChariot(){
  if(SBI_CHARIOT_SAVE_PENDING)return;
  SBI_CHARIOT_SAVE_PENDING=true;
  const saveButton=document.getElementById('saveBtn');
  const wasDisabled=!!saveButton?.disabled;
  if(saveButton){saveButton.disabled=true;saveButton.textContent='Enregistrement…'}
  try{
    await saveChariotRecord(window.sbiDraftCheckpoint?.('chariotForm'));
  }catch(error){
    alert('Erreur : '+friendlySupabaseError(error));
  }finally{
    SBI_CHARIOT_SAVE_PENDING=false;
    if(saveButton&&!document.getElementById('chariotSavedChoice')){
      saveButton.disabled=wasDisabled;
      saveButton.textContent='Enregistrer le chariot';
      updateSaveButtonState();
    }
  }
}

SBI_EXTRA_OPTION_NAMES=[...SBI_EXTRA_OPTIONS_LABELS];
let SBI_EXTRA_OPTIONS_STATE=[];
function normalizeSbiExtraOptions(values){
  const seen=new Set();
  return (Array.isArray(values)?values:[]).map(v=>String(v||'').trim()).filter(v=>{const key=v.toLocaleLowerCase('fr');if(!v||v.length>80||seen.has(key))return false;seen.add(key);return true;});
}
function renderSbiExtraOptionCheckboxes(selected){
  SBI_EXTRA_OPTIONS_STATE=normalizeSbiExtraOptions(selected);
  const grid=document.querySelector('.sbi-extra-options-grid');if(!grid)return;
  const chosen=new Set(SBI_EXTRA_OPTIONS_STATE);
  grid.innerHTML=SBI_EXTRA_OPTION_NAMES.map((label,index)=>'<label class="sbi-extra-option"><input type="checkbox" name="extra_options" value="'+esc(label)+'" '+(chosen.has(label)?'checked':'')+'><span>'+esc(label)+'</span></label>').join('');
  SBI_EXTRA_OPTIONS_LABELS=[...SBI_EXTRA_OPTION_NAMES];
}
function initSbiExtraOptionsManager(){
  const field=document.querySelector('.sbi-extra-options-field');if(!field||field.dataset.managerReady==='1')return;
  field.dataset.managerReady='1';
  const selected=getSelectedSbiExtraOptions();
  const controls=document.createElement('div');
  controls.className='sbi-extra-options-admin';
  controls.innerHTML='<button type="button" class="btn light" id="sbiManageExtraOptions" aria-expanded="false">Gérer les options</button><div id="sbiExtraOptionsManager" hidden><div class="sbi-extra-options-admin-add"><input id="sbiExtraOptionNewName" type="text" maxlength="80" placeholder="Nouvelle option (ex. Gyrophare)"><button type="button" class="btn" id="sbiAddExtraOption">Ajouter</button></div><div id="sbiExtraOptionsAdminList"></div><small>Les modifications de la liste s’appliquent aux prochains formulaires sur ce navigateur. Les options déjà enregistrées sur les chariots sont conservées.</small></div>';
  field.appendChild(controls);
  const panel=controls.querySelector('#sbiExtraOptionsManager'),toggle=controls.querySelector('#sbiManageExtraOptions'),input=controls.querySelector('#sbiExtraOptionNewName'),list=controls.querySelector('#sbiExtraOptionsAdminList');
  const persist=()=>{try{localStorage.setItem(SBI_EXTRA_OPTIONS_STORAGE_KEY,JSON.stringify(SBI_EXTRA_OPTION_NAMES));return true}catch(e){alert('Impossible d’enregistrer la liste dans ce navigateur.');return false}};
  const draw=()=>{
    list.innerHTML=SBI_EXTRA_OPTION_NAMES.map((name,index)=>'<div class="sbi-extra-options-admin-row"><span>'+esc(name)+'</span><button type="button" class="btn light" data-edit-option="'+index+'">Modifier</button><button type="button" class="btn danger" data-delete-option="'+index+'">Supprimer</button></div>').join('')||'<p>Aucune option. Ajoutez-en une ci-dessus.</p>';
  };
  renderSbiExtraOptionCheckboxes(selected);draw();
  toggle.addEventListener('click',()=>{panel.hidden=!panel.hidden;toggle.setAttribute('aria-expanded',String(!panel.hidden));if(!panel.hidden)input.focus()});
  controls.querySelector('#sbiAddExtraOption').addEventListener('click',()=>{
    const value=input.value.trim();if(!value)return alert('Saisissez le nom de l’option.');
    if(SBI_EXTRA_OPTION_NAMES.some(v=>v.toLocaleLowerCase('fr')===value.toLocaleLowerCase('fr')))return alert('Cette option existe déjà.');
    SBI_EXTRA_OPTION_NAMES.push(value);if(!persist()){SBI_EXTRA_OPTION_NAMES.pop();return}
    input.value='';renderSbiExtraOptionCheckboxes(getSelectedSbiExtraOptions());draw();
  });
  input.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();controls.querySelector('#sbiAddExtraOption').click()}});
  list.addEventListener('click',e=>{
    const edit=e.target.closest('[data-edit-option]'),del=e.target.closest('[data-delete-option]');
    if(edit){
      const index=Number(edit.dataset.editOption),old=SBI_EXTRA_OPTION_NAMES[index];if(!old)return;
      const value=prompt('Modifier le nom de cette option :',old);if(value===null)return;
      const clean=value.trim();if(!clean)return alert('Le nom ne peut pas être vide.');
      if(SBI_EXTRA_OPTION_NAMES.some((v,i)=>i!==index&&v.toLocaleLowerCase('fr')===clean.toLocaleLowerCase('fr')))return alert('Cette option existe déjà.');
      SBI_EXTRA_OPTION_NAMES[index]=clean;
      const current=getSelectedSbiExtraOptions().map(v=>v===old?clean:v);
      if(!persist()){SBI_EXTRA_OPTION_NAMES[index]=old;return}
      renderSbiExtraOptionCheckboxes(current);draw();
    }
    if(del){
      const index=Number(del.dataset.deleteOption),old=SBI_EXTRA_OPTION_NAMES[index];if(!old)return;
      if(!confirm('Supprimer l’option « '+old+' » de la liste ? Les chariots déjà enregistrés conservent leur historique.'))return;
      SBI_EXTRA_OPTION_NAMES.splice(index,1);
      if(!persist()){SBI_EXTRA_OPTION_NAMES.splice(index,0,old);return}
      renderSbiExtraOptionCheckboxes(getSelectedSbiExtraOptions());draw();
    }
  });
}
function getSelectedSbiExtraOptions(){
  const form=document.getElementById('chariotForm');
  const checked=form?[...form.querySelectorAll('input[name="extra_options"]:checked')].map(el=>el.value):[];
  const state=normalizeSbiExtraOptions(SBI_EXTRA_OPTIONS_STATE);
  return normalizeSbiExtraOptions([...state,...checked]);
}
function setSelectedSbiExtraOptions(values){
  SBI_EXTRA_OPTIONS_STATE=normalizeSbiExtraOptions(values);
  const selected=new Set(SBI_EXTRA_OPTIONS_STATE);
  document.querySelectorAll('#chariotForm input[name="extra_options"]').forEach(el=>{el.checked=selected.has(el.value)});
}
document.addEventListener('change',event=>{
  const input=event.target;
  if(!(input instanceof HTMLInputElement)||input.type!=='checkbox'||input.name!=='extra_options')return;
  const values=[...document.querySelectorAll('#chariotForm input[name="extra_options"]:checked')].map(el=>el.value);
  SBI_EXTRA_OPTIONS_STATE=normalizeSbiExtraOptions(values);
},true);
async function loadSbiExtraOptions(qrId){if(!qrId)return [];const {data,error}=await supabaseClient.from('maintenance').select('travaux,created_at').eq('qr_id',qrId).eq('type','Options supplémentaires').order('created_at',{ascending:false}).limit(1);if(error)throw error;try{const parsed=JSON.parse(data?.[0]?.travaux||'{}');return Array.isArray(parsed.options)?normalizeSbiExtraOptions(parsed.options):[]}catch(_){return []}}
async function saveSbiExtraOptions(qrId,options){const {error}=await supabaseClient.from('maintenance').insert({qr_id:qrId,date:new Date().toISOString().slice(0,10),technicien:getUserDisplayName(),type:'Options supplémentaires',travaux:JSON.stringify({options}),created_by:currentUser?.id||null});if(error)throw error;}

async function saveChariotRecord(draft){
  let complete=true;
  if(!requireValidLicense()||!requireAdmin())return;
  const f=$('#chariotForm'),p=Object.fromEntries(new FormData(f).entries());
  delete p.extra_options;
  const plannedDeliveryDate=String(p.planned_delivery_date||'').trim();
  const selectedExtraOptions=getSelectedSbiExtraOptions();
  console.info('[SBI] Options supplémentaires sauvegardées:',selectedExtraOptions);
  delete p.planned_delivery_date;
  const selectedCommercial=String(p.commercial_responsable||'').trim();
  const manualCommercial=String(p.commercial_responsable_custom||'').trim();
  const commercialResponsable=selectedCommercial==='__custom__'?manualCommercial:selectedCommercial==='__none__'?'':selectedCommercial;
  const noCommercialSelected=selectedCommercial==='__none__';
  delete p.commercial_responsable;
  delete p.commercial_responsable_custom;
  let oldId=new URLSearchParams(location.search).get('id')||'';
  const allowMissingIdentifiers=!!document.getElementById('allowMissingIdentifiers')?.checked;
  const telehandler=String(p.equipment_type||'').trim().toLocaleUpperCase('fr')==='CHARIOT TÉLESCOPIQUE';
  if(telehandler){p.engine='CUMMINS';p.capacity='4T';p.lifting_height='18M';p.color='Rouge';}
  const special=isSbiHandlingEquipment(p.engine),trans=String(p.engine||'').trim().toLocaleUpperCase('fr')==='TRANSPALETTE',mainCentre=String(p.engine||'').trim().toLocaleUpperCase('fr')==='GERBEUR MAIN CENTRE';
  p.chassis=normalizeSbiChassis(p.chassis);
  const required=[['engine',special?'Modèle':'Type de moteur'],['capacity','Capacité']];if(special){if(!allowMissingIdentifiers)required.unshift(['serial_number','N° de série']);}else{if(!allowMissingIdentifiers)required.unshift(['chassis','N° châssis']);required.unshift(['color','Couleur']);}
  if(!special)required.push(['fork_dimension','Fourche'],['tire_type','Type de pneu']);if(special&&!trans)required.push(['lifting_height','Hauteur de levage']);if(allowMissingIdentifiers&&!oldId)required.unshift(['client','Client']);
  function revealField(name){
    const control=f.elements.namedItem(name);
    const panel=control?.closest('details');
    if(panel)panel.open=true;
    control?.focus();
    control?.scrollIntoView({block:'center'});
  }
  for(const [k,label] of required)if(!String(p[k]||'').trim()){
    revealField(k);
    alert(label+' obligatoire.');return
  }
  const allowedEngines=SBI_STANDARD_ENGINE_CAPACITY_CHOICES[String(p.capacity||'').trim()];if(!special&&allowedEngines&&!allowedEngines.includes(String(p.engine||'').trim().toLocaleUpperCase('fr'))){alert('Pour '+p.capacity+', choisissez un type moteur : '+allowedEngines.join(', ')+'.');return}
  if(special){p.chassis='';p.color='';if(mainCentre){p.capacity='1.5T';p.lifting_height='3.5M';}if(!trans){const allowed=p.capacity==='2T'?['3.5M','4M']:p.capacity==='1.5T'?['3M','3.5M']:[];if(!allowed.includes(String(p.lifting_height||''))){alert('Hauteur incompatible avec la capacité du gerbeur.');return}}p.engine_number='';p.fork_dimension='';p.mast_type='';p.tire_type='';if(trans)p.lifting_height='';}
  let old=CHARIOTS.find(c=>String(c.qr_id)===String(oldId));
  if(!oldId&&selectedCommercial==='__custom__'&&!manualCommercial){revealField('commercial_responsable_custom');alert('Saisissez le nom du commercial.');return}
  if(oldId&&!isAdmin()){alert('La modification d’un chariot est réservée à l’administrateur.');return}
  // Normalisation définitive : le nom du client est toujours stocké en MAJUSCULES.
  p.client=String(p.client||'').trim().toUpperCase();
  const requestedStatus=String(p.status||'').trim();
  const displayStatus=String(p.status_display||'').trim();
  // Nouveau chariot : un client renseigné impose toujours le statut « Réservé ».
  // Pour les autres cas, conserver le statut choisi et la logique du workflow existant.
  if(!old&&String(p.client||'').trim()){
    p.status='Réservé';
  }else if(isAdmin()&&displayStatus){
    if(!old || normalizeStatus(displayStatus)!==normalizeStatus(old.status)) p.status=displayStatus;
    else p.status=automaticStatusForChariot(old,p);
  }else{
    p.status=automaticStatusForChariot(old,p);
  }
  // A showroom-specific new chariot stays in central SBI stock until dispatched.
  const showroomCreateMode=!oldId&&new URLSearchParams(location.search).has('showroom')&&String(p.client||'').trim().toUpperCase().startsWith('SHOWROOM');
  if(showroomCreateMode){p.status='En stock';p.stock='STOCK1';}
  // Même lors d'une modification directe de la fiche, ces étapes imposent STOCK1.
  if(['en fabrication','modification production'].includes(normalizeStatus(p.status)))p.stock='FABRICATION';
  else if(['preparation livraison','pret a livrer'].includes(normalizeStatus(p.status)))p.stock='STOCK1';
  // « En stock » ne doit jamais conserver l’emplacement FABRICATION :
  // choisir Stock 1 comme emplacement par défaut, sans écraser Stock 2 ou Showroom.
  else if(normalizeStatus(p.status)==='en stock'&&normalizeStatus(p.stock)==='fabrication')p.stock='STOCK1';
  // GERBEUR and TRANSPALETTE always remain in STOCK1 with PRÊT À LIVRER status.
  if(special){p.stock='STOCK1';p.status='Prêt à livrer';}
  // Règle hauteur de levage → type de mât : une suggestion automatique est appliquée,
  // mais la valeur choisie manuellement reste prioritaire et peut être modifiée.
  const heightRule=normalizeHeightValue(p.lifting_height);
  if(!special&&!String(p.mast_type||'').trim())p.mast_type=String(old?.mast_type||'').trim();
  if(!special&&!String(p.mast_type||'').trim()){
    if(['3m','4m'].includes(heightRule))p.mast_type='DUPLEX';
    else if(['4.3m','4.5m','6m'].includes(heightRule))p.mast_type='TRIPLEX';
  }
  delete p.status_display;
  let duplicate,inventory,available;
  if(sbiMachineKey(p) && (!old || sbiMachineKey(old)!==sbiMachineKey(p))){
    inventory=await readSbiMachineIdentities();
    const original=oldId?inventory.find(c=>String(c.qr_id)===String(oldId)):null;
    ({duplicate,available}=sbiFormMatch(p,original,inventory));
    if(available && oldId){
      const assign=document.getElementById('assignStockBtn');
      if(assign?.reviewStockMatch &&
         (!norm(old?.chassis) || norm(old.chassis)===norm(available.chassis))){
        await assign.reviewStockMatch(available);
        return;
      }
      alert('Chariot disponible '+available.qr_id+'. Pour conserver les deux historiques, utilisez « Affecter depuis le stock » sur la fiche initiale.');
      return;
    }
    if(available){
      const {data:row,error}=await supabaseClient.from('chariots').select('*').eq('qr_id',available.qr_id).single();
      if(error)throw error;
      if(!row || !sbiFormMatch(p,null,[row]).available){
        alert('Disponibilité modifiée. Actualisez avant de réessayer.');return;
      }
      old=row;
      oldId=row.qr_id;
      // Empty creation fields must not clear details already recorded in stock.
      for(const key of Object.keys(p)){
        if(!String(p[key]??'').trim() && row[key]!=null)p[key]=row[key];
      }
      if(!showroomCreateMode && ['en stock','reserve'].includes(normalizeStatus(p.status)))p.stock=row.stock;
      if(selectedExtraOptions.length)selectedExtraOptions.push(...(await loadSbiExtraOptions(oldId)).filter(v=>!selectedExtraOptions.includes(v)));
    }
  }
  if(duplicate){if(special){alert('Ce numéro de série existe déjà sur le chariot '+chariotReference(duplicate)+'.');return}showDuplicatePopup(duplicate,{chassis:{value:p.chassis},engine:{value:p.engine},capacity:{value:p.capacity}});return}
  p.updated_at=new Date().toISOString();
  // Keep the date when editing other fields, but clear it when a delivered
  // forklift is moved back to any earlier workflow stage.
  p.delivery_date=deliveryDateAfterStatusEdit(old,p.status,p.delivery_date);
  if(oldId)p.qr_id=oldId;
  if(old&&isDelivered(p)&&!isDelivered(old)){alert('Enregistrez vos modifications sans changer le statut, puis utilisez « Livrer » sur la fiche.');return}
  if(!old&&isDelivered(p)&&!await sbiCheckDelivery({},p))return;
  let error;
  if(oldId){
    let update=supabaseClient.from('chariots').update(p).eq('qr_id',oldId);
    if(available){
      for(const key of ['client','status','stock','chassis','engine','capacity','assigned_from','updated_at']){
        update=old[key]==null?update.is(key,null):update.eq(key,old[key]);
      }
    }else if(old?.updated_at)update=update.eq('updated_at',old.updated_at);
    const saved=await update.select('id').maybeSingle();
    if(!saved.error&&!saved.data){alert('Fiche modifiée. Actualisez avant de réessayer.');return}
    error=saved.error;
  }else ({error}=await insertNewChariot(p,inventory));
  if(error){alert('Erreur : '+error.message);return}
  if(!available||selectedExtraOptions.length)try{await saveSbiExtraOptions(p.qr_id,selectedExtraOptions)}catch(e){complete=false;console.error('Options supplémentaires non enregistrées',e);alert('Chariot enregistré, mais les options supplémentaires n’ont pas pu être enregistrées : '+(e.message||'erreur inconnue'));}
  // Store the forecast independently in maintenance history; do not alter delivery_date or the Supabase schema.
  if(!available||plannedDeliveryDate)try{
    const {error:plannedDateError}=await supabaseClient.from('maintenance').insert({
      qr_id:p.qr_id,
      date:plannedDeliveryDate||new Date().toISOString().slice(0,10),
      technicien:getUserDisplayName(),
      type:'Date prévue livraison',
      travaux:JSON.stringify({planned_delivery_date:plannedDeliveryDate}),
      created_by:currentUser?.id||null
    });
    if(plannedDateError)throw plannedDateError;
  }catch(e){
    complete=false;console.error('Date prévue de livraison non enregistrée',e);
    alert('Chariot enregistré, mais la date prévue de livraison n’a pas pu être enregistrée : '+(e.message||'erreur inconnue'));
  }
  if(oldId&&old){
    const labels={chassis:'N° châssis',serial_number:'N° de série',engine_number:'N° moteur',engine:'Moteur',capacity:'Capacité',lifting_height:'Hauteur de levage',fork_dimension:'Fourche',mast_type:'Type de mât',tire_type:'Type de pneu',color:'Couleur',stock:'Stock',status:'Statut',client:'Client',delivery_date:'Date de livraison',planned_delivery_date:'Date prévue pour livraison',destination:'Destination',observations:'Observations'};
    const changes=Object.keys(labels).filter(k=>(!available||k in p)&&String(old[k]??'')!==String(p[k]??'')).map(k=>`${labels[k]} : ${old[k]||'—'} → ${p[k]||'—'}`);
    if(changes.length){try{await supabaseClient.from('maintenance').insert({qr_id:p.qr_id,date:new Date().toISOString().slice(0,10),technicien:getUserDisplayName(),type:'Modification chariot',travaux:changes.join(' • '),created_by:currentUser.id})}catch(e){console.warn('Notification modification non enregistrée',e)}}
  }else{
    try{await supabaseClient.from('maintenance').insert({qr_id:p.qr_id,date:new Date().toISOString().slice(0,10),technicien:getUserDisplayName(),type:'Création chariot',travaux:`Chariot créé • Châssis : ${p.chassis||'—'} • Série : ${p.serial_number||'—'} • Moteur : ${p.engine||'—'} • Statut initial : ${p.status||'—'}`,created_by:currentUser.id})}catch(e){console.warn('Historique création non enregistré',e)}
  }
  if((!oldId||available)&&commercialResponsable){const saved=await saveChariotCommercial(p.qr_id,commercialResponsable,'Affectation à la création du chariot');if(!saved){complete=false;alert('Chariot créé, mais commercial responsable non enregistré.')}}
  else if(!oldId&&noCommercialSelected){
    const {error}=await supabaseClient.from('maintenance').insert({qr_id:p.qr_id,date:new Date().toISOString().slice(0,10),technicien:getUserDisplayName(),type:'Commercial responsable',travaux:JSON.stringify({commercial:'',reason:'Aucun commercial à la création'}),created_by:currentUser?.id||null});
    if(error){complete=false;alert('Chariot créé, mais le choix « Aucun commercial » n’a pas pu être enregistré.')}
  }
  if(complete)window.sbiDraftComplete?.(draft);
  try{
    const cfg={};['engine','capacity','lifting_height','fork_dimension','mast_type','tire_type','color'].forEach(k=>{if(String(p[k]||'').trim())cfg[k]=p[k]});
    localStorage.setItem('sbi:lastChariotConfig',JSON.stringify(cfg));
    /* Reuse equipment details for the next new record, never its unique identifiers or client/workflow data. */
    const reusable={};
    const excluded=new Set(['qr_id','chassis','serial_number','engine_number','client','status','status_display','delivery_date','planned_delivery_date','stock','commercial_responsable','commercial_responsable_custom']);
    Object.entries(p).forEach(([key,value])=>{if(!excluded.has(key)&&value!==null&&value!==undefined&&String(value).trim()!=='')reusable[key]=value});
    localStorage.setItem('sbi:lastChariotPrefill',JSON.stringify(reusable));
  }catch(e){}
  if(oldId){
    if(new URLSearchParams(location.search).has('popup')&&window.parent!==window){
      window.parent.postMessage({type:'sbi-chariot-editor-saved',qrId:p.qr_id},location.origin);
      return;
    }
    if(new URLSearchParams(location.search).get('from')==='showrooms'){location.replace('gestion-stock-showrooms.html');return;}
    location.href='chariot.html?id='+encodeURIComponent(p.qr_id);return;
  }
  if(showroomCreateMode){location.replace('gestion-stock-showrooms.html');return;}
  location.replace('chariot.html?id='+encodeURIComponent(p.qr_id));return;
}
async function markDelivered(qrId){
  const ok=await performWorkflowAction(qrId,'deliver');
  if(ok&&!window.sbiPrintRedirect){
    const c=CHARIOTS.find(x=>String(x.qr_id)===String(qrId));
    if(c){current=c;}
    location.reload();
  }
}

async function deleteChariot(){if(!requireValidLicense()||!requireAdmin())return;const id=new URLSearchParams(location.search).get('id')||$('#qr_id')?.value;if(!id)return;const c=CHARIOTS.find(x=>String(x.qr_id)===String(id));if(!confirm('Supprimer définitivement le chariot '+id+' ?'))return;try{await supabaseClient.from('maintenance').insert({qr_id:id,date:new Date().toISOString().slice(0,10),technicien:getUserDisplayName(),type:'Suppression chariot',travaux:`Chariot supprimé • Châssis : ${c?.chassis||'—'} • Moteur : ${c?.engine||'—'} • Client : ${c?.client||'—'}`,created_by:currentUser.id})}catch(e){console.warn('Historique suppression non enregistré',e)}const {error}=await supabaseClient.from('chariots').delete().eq('qr_id',id);if(error){alert('Erreur : '+friendlySupabaseError(error));return}location.href=new URLSearchParams(location.search).get('from')==='showrooms'?'gestion-stock-showrooms.html':'chariots.html'}
function stockLabel(value){const v=normalizeStatus(value);return v==='stock1'?'Stock 1':v==='stock2'?'Stock 2':v==='showroom'?'Showroom':v==='fabrication'?'Fabrication':String(value||'—')}
// Display showroom ownership in the fleet list without storing it in the customer field.
function displayChariotClient(c){const client=String(c?.client||'').trim();if(client)return client;const stock=String(c?.stock||'').trim();return /^STOCK\s+SHOWROOM\s+/i.test(stock)?stock.replace(/^STOCK\s+SHOWROOM\s+/i,'SHOWROOM ').trim():''}
async function affectationPage(){
  if(!await session())return;
  await loadChariots();
  if(!isAdmin()){alert('Accès administrateur requis.');location.href='dashboard.html';return}
  const els={client:document.getElementById('affClient'),reqCapacity:document.getElementById('affReqCapacity'),reqEngine:document.getElementById('affReqEngine'),reqMast:document.getElementById('affReqMast'),reqHeight:document.getElementById('affReqHeight'),reqFork:document.getElementById('affReqFork'),reqColor:document.getElementById('affReqColor'),ref:document.getElementById('affRef'),notes:document.getElementById('affNotes'),search:document.getElementById('affSearch'),engine:document.getElementById('affEngine'),capacity:document.getElementById('affCapacity'),mast:document.getElementById('affMast'),height:document.getElementById('affHeight'),reset:document.getElementById('affReset'),count:document.getElementById('affCount'),list:document.getElementById('affList')};
  const stockRows=()=>CHARIOTS.filter(isStock);
  function values(key,label,rows=stockRows()){const vals=[...new Set(rows.map(c=>String(c[key]||'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));return '<option value="">'+label+'</option>'+vals.map(v=>'<option value="'+esc(v)+'">'+esc(v)+'</option>').join('')}
  function buildFilters(){els.engine.innerHTML=values('engine','Moteur : Tous');els.capacity.innerHTML=values('capacity','Capacité : Toutes');els.mast.innerHTML=values('mast_type','Mât : Tous');els.height.innerHTML=values('lifting_height','Hauteur : Toutes');els.reqEngine.innerHTML=values('engine','Tous');els.reqCapacity.innerHTML=values('capacity','Toutes');els.reqMast.innerHTML=values('mast_type','Tous');els.reqHeight.innerHTML=values('lifting_height','Toutes');els.reqFork.innerHTML=values('fork_dimension','Toutes');els.reqColor.innerHTML=values('color','Toutes')}
  function requestMatches(c){return (!els.reqEngine.value||norm(c.engine)===norm(els.reqEngine.value))&&(!els.reqCapacity.value||norm(c.capacity)===norm(els.reqCapacity.value))&&(!els.reqMast.value||norm(c.mast_type)===norm(els.reqMast.value))&&(!els.reqHeight.value||norm(c.lifting_height)===norm(els.reqHeight.value))&&(!els.reqFork.value||norm(c.fork_dimension)===norm(els.reqFork.value))&&(!els.reqColor.value||norm(c.color)===norm(els.reqColor.value))}
  function render(){
    const q=els.search.value.trim().toLowerCase();
    let rows=stockRows().filter(c=>requestMatches(c)).filter(c=>{const text=[c.qr_id,c.chassis,c.engine,c.capacity,c.lifting_height,c.mast_type,c.color,c.fork_dimension].map(v=>String(v||'').toLowerCase());return (!q||text.some(v=>v.includes(q)))&&(!els.engine.value||norm(c.engine)===norm(els.engine.value))&&(!els.capacity.value||norm(c.capacity)===norm(els.capacity.value))&&(!els.mast.value||norm(c.mast_type)===norm(els.mast.value))&&(!els.height.value||norm(c.lifting_height)===norm(els.height.value));});
    els.count.textContent=rows.length+' chariot'+(rows.length!==1?'s':'')+' correspondant'+(rows.length!==1?'s':'')+' à la demande';
    const client=String(els.client.value||'').trim();
    els.list.innerHTML=rows.map(c=>`<article class="card aff-item" data-aff-row="${esc(c.qr_id)}"><div class="aff-main"><div class="aff-title">${esc(c.chassis||c.qr_id||'—')}</div><div class="aff-meta">${esc(c.engine||'—')} · ${esc(fmtCapacity(c.capacity)||'—')} · ${esc(c.lifting_height||'—')} · ${esc(c.mast_type||'—')}</div><div class="aff-meta">Couleur : ${esc(c.color||'—')} · Fourche : ${esc(c.fork_dimension||'—')}</div><div class="aff-stock">Emplacement : <strong>${esc(stockLabel(c.stock))}</strong></div></div><div class="aff-form"><div class="aff-match-note">${client?'Client : <strong>'+esc(client)+'</strong>':'Saisissez d’abord le nom du client ci-dessus.'}</div><button class="btn" type="button" data-affect="${esc(c.qr_id)}" ${client?'':'disabled'}>Affecter ce chariot</button></div><a class="btn light" href="chariot.html?id=${encodeURIComponent(c.qr_id)}&from=affectation">Voir la fiche</a></article>`).join('')||'<div class="empty">Aucun chariot en stock ne correspond à cette demande.</div>';
    els.list.querySelectorAll('[data-affect]').forEach(btn=>btn.onclick=()=>assignClient(btn.dataset.affect));
  }
  async function assignClient(qrId){
    const client=String(els.client.value||'').trim();
    if(!client){alert('Nom du client obligatoire.');els.client.focus();return}
    const c=CHARIOTS.find(x=>String(x.qr_id)===String(qrId));if(!c)return;
    if(!isStock(c)){alert('Ce chariot n’est plus disponible en stock.');await loadChariots();buildFilters();render();return}
    const request=[['Client',client],['Capacité',els.reqCapacity.value],['Moteur',els.reqEngine.value],['Mât',els.reqMast.value],['Hauteur',els.reqHeight.value],['Fourche',els.reqFork.value],['Couleur',els.reqColor.value],['Référence fiche',els.ref.value],['Observations',els.notes.value]].filter(x=>String(x[1]||'').trim()).map(x=>x[0]+' : '+String(x[1]).trim()).join('\n');
    if(!confirm(`Affecter ${c.chassis||qrId} au client « ${client} » ?`))return;
    const now=new Date();const special=isSbiHandlingEquipment(c.engine);const fixedPayload={client,status:special?'Prêt à livrer':'Réservé',...(special?{stock:'STOCK1'}:{}),updated_at:now.toISOString()};const {error}=await supabaseClient.from('chariots').update(fixedPayload).eq('qr_id',qrId);if(error){alert('Erreur : '+friendlySupabaseError(error));return}
    try{await supabaseClient.from('maintenance').insert({qr_id:qrId,date:localISODateGlobal(now),technicien:getUserDisplayName(),type:'Fiche commerciale / Affectation',travaux:`${request}\nChariot affecté : ${c.chassis||qrId}\nStock au moment de l’affectation : ${stockLabel(c.stock)}`,created_by:currentUser.id})}catch(e){console.warn('Fiche commerciale non enregistrée dans l’historique',e)}
    c.client=client;c.status=special?'Prêt à livrer':'Réservé';if(special)c.stock='STOCK1';c.updated_at=now.toISOString();toastCardUpdate(qrId,`${c.status} — ${client}`);
    els.client.value='';els.ref.value='';els.notes.value='';[els.reqEngine,els.reqCapacity,els.reqMast,els.reqHeight,els.reqFork,els.reqColor].forEach(x=>x.value='');buildFilters();render();
  }
  buildFilters();
  ['search','client','reqEngine','reqCapacity','reqMast','reqHeight','reqFork','reqColor','engine','capacity','mast','height'].forEach(k=>{const el=els[k];if(el)el.addEventListener(el.tagName==='SELECT'?'change':'input',render)});
  els.reset.onclick=()=>{['search','client','ref','notes'].forEach(k=>{if(els[k])els[k].value=''});['reqEngine','reqCapacity','reqMast','reqHeight','reqFork','reqColor','engine','capacity','mast','height'].forEach(k=>{if(els[k])els[k].value=''});render()};
  render();startSbiRealtime(async()=>{if(document.visibilityState==='hidden')return;try{await loadChariots();buildFilters();render()}catch(e){console.warn('Actualisation affectation',e)}},['chariots']);
}
async function modificationProductionPage(){
  if(!await session())return;
  await loadChariots();
  if(!isAdmin()){alert('Accès administrateur requis.');location.href='dashboard.html';return}
  const els={search:document.getElementById('modSearch'),status:document.getElementById('modStatus'),engine:document.getElementById('modEngine'),capacity:document.getElementById('modCapacity'),reset:document.getElementById('modReset'),count:document.getElementById('modCount'),list:document.getElementById('modList')};
  function buildFilters(){const rows=CHARIOTS.filter(c=>['reserve','modification production'].includes(normalizeStatus(c.status)));const uniq=k=>[...new Set(rows.map(c=>String(c[k]||'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));els.status.innerHTML='<option value="">Étape : Toutes</option><option value="reserve">Réservé</option><option value="modification production">Modification production</option>';els.engine.innerHTML='<option value="">Moteur : Tous</option>'+uniq('engine').map(v=>`<option value="${esc(v)}">${esc(v)}</option>`).join('');els.capacity.innerHTML='<option value="">Capacité : Toutes</option>'+uniq('capacity').map(v=>`<option value="${esc(v)}">${esc(v)}</option>`).join('')}
  function render(){const q=els.search.value.trim().toLowerCase();const rows=CHARIOTS.filter(c=>['reserve','modification production'].includes(normalizeStatus(c.status))).filter(c=>(!q||[c.qr_id,c.chassis,c.client,c.engine,c.capacity,c.color].some(v=>String(v||'').toLowerCase().includes(q)))&&(!els.status.value||normalizeStatus(c.status)===els.status.value)&&(!els.engine.value||norm(c.engine)===norm(els.engine.value))&&(!els.capacity.value||norm(c.capacity)===norm(els.capacity.value))).sort((a,b)=>new Date(b.updated_at||0)-new Date(a.updated_at||0));els.count.textContent=rows.length+' chariot'+(rows.length!==1?'s':'')+' à traiter';els.list.innerHTML=rows.map(c=>{const st=normalizeStatus(c.status),action=st==='reserve'?`<button class="btn" type="button" data-mod-start="${esc(c.qr_id)}">Démarrer modification</button>`:`<button class="btn save-ready" type="button" data-mod-finish="${esc(c.qr_id)}">Modification terminée</button>`;return `<article class="card mod-item"><div class="mod-main"><div class="mod-title">${esc(c.chassis||c.qr_id||'—')}</div><div class="mod-meta"><strong>Client :</strong> ${esc(c.client||'—')}</div><div class="mod-meta">${esc(c.engine||'—')} · ${esc(fmtCapacity(c.capacity)||'—')} · ${esc(c.lifting_height||'—')} · ${esc(c.mast_type||'—')}</div><div class="mod-meta"><strong>Couleur :</strong> ${esc(c.color||'—')}</div><div class="mod-status">${esc(c.status||'—')}</div></div><div class="mod-actions">${action}<a class="btn light" href="chariot.html?id=${encodeURIComponent(c.qr_id)}&from=modification">Voir la fiche</a></div></article>`}).join('')||'<div class="empty">Aucun chariot en attente de modification production.</div>';els.list.querySelectorAll('[data-mod-start]').forEach(b=>b.onclick=async()=>{if(await performWorkflowAction(b.dataset.modStart,'start-modification')){await loadChariots();buildFilters();render()}});els.list.querySelectorAll('[data-mod-finish]').forEach(b=>b.onclick=async()=>{if(await performWorkflowAction(b.dataset.modFinish,'finish-modification')){await loadChariots();buildFilters();render()}})}
  buildFilters();els.search.addEventListener('input',render);[els.status,els.engine,els.capacity].forEach(el=>el.addEventListener('change',render));els.reset.onclick=()=>{els.search.value='';[els.status,els.engine,els.capacity].forEach(el=>el.value='');render()};render();
  startSbiRealtime(async()=>{if(document.visibilityState==='hidden')return;try{await loadChariots();buildFilters();render()}catch(e){console.warn('Actualisation production',e)}},['chariots','maintenance']);
}

function setupSbiFleetSecondaryListToolbar({listId,searchId,countId,title,subtitle,hasFilters=false}){
  ensureSbiFleetDirectoryStyles();ensureSbiFleetColumnAndActionFixes();
  const list=document.getElementById(listId),card=list?.closest('.card'),main=document.querySelector('main.content');
  if(!list||!card||!main||document.getElementById('sbiFleetSecondaryToolbar'))return;
  main.classList.add('sbi-fleet-page');document.body.classList.add('sbi-fleet-page-active');document.body.classList.add('sbi-fleet-modern-font');card.classList.add('sbi-fleet-directory-card');
  const count=document.getElementById(countId);count?.parentElement?.classList.add('sbi-fleet-summary');
  const toolbar=document.createElement('section');toolbar.id='sbiFleetSecondaryToolbar';toolbar.className='sbi-fleet-toolbar';
  toolbar.innerHTML='<div class="sbi-fleet-toolbar-bottom"><div class="search-shell sbi-global-searchbar dashboard-search-shell" role="search"><button type="button" class="search-action" aria-label="Rechercher"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><path d="M16.5 16.5L21 21"></path></svg></button><div id="sbiFleetSearchSlot"></div></div><div class="sbi-fleet-toolbar-tools"><button type="button" id="sbiFleetFilterBtn" class="sbi-fleet-tool-button" aria-expanded="false"><svg class="sbi-button-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M7 12h10m-7 6h4"/></svg> Filtres <span id="sbiFleetFilterCount" class="sbi-fleet-count-pill">0</span></button><div class="sbi-fleet-tool-wrap"><button type="button" id="sbiFleetColumnsBtn" class="sbi-fleet-tool-button" aria-expanded="false"><svg class="sbi-button-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="7" height="7" rx="1"/><rect x="14" y="4" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 15h7M14 19h7"/></svg> Colonnes</button><div id="sbiFleetColumnsMenu" class="sbi-fleet-menu sbi-fleet-column-menu" hidden></div></div></div></div><div id="sbiFleetFilterPanel" class="sbi-fleet-secondary-filter-panel" hidden></div>';
  const search=document.getElementById(searchId),searchShell=toolbar.querySelector('.dashboard-search-shell');
  if(search){search.placeholder='Recherche globale : châssis, série, client, moteur...';search.autocomplete='off';search.setAttribute('aria-controls','siteGlobalSearchResults');search.setAttribute('aria-expanded','false');toolbar.querySelector('#sbiFleetSearchSlot').appendChild(search);initDashboardGlobalSearch(search);}
  searchShell.querySelector('.search-action')?.addEventListener('click',()=>{const q=search?.value||'';if(q.trim())goToGlobalSearch(q);else{search?.focus();window.__openDashboardSearch?.()}});
  // A second, independent search stays with the table and filters only its rows.
  const tableSearchId=searchId+'Table';
  if(!document.getElementById(tableSearchId)){
    const wrap=document.createElement('div');wrap.className='sbi-fleet-table-search-wrap';
    wrap.style.cssText='display:grid;gap:6px;margin:0 0 12px;';
    const label=document.createElement('label');label.htmlFor=tableSearchId;label.textContent='Recherche dans le tableau';
    label.style.cssText='font-size:12px;font-weight:700;color:var(--muted,#64748b);';
    const input=document.createElement('input');input.type='search';input.id=tableSearchId;input.className='search';input.placeholder='Filtrer les lignes : châssis, moteur, client...';input.autocomplete='off';
    wrap.append(label,input);card.insertBefore(wrap,card.firstChild);
  }
  const filterGrid=card.querySelector('.filter-grid'),filterPanel=toolbar.querySelector('#sbiFleetFilterPanel');
  if(filterGrid){filterGrid.classList.add('sbi-fleet-secondary-filter-grid');filterPanel.appendChild(filterGrid);}
  else if(!hasFilters){filterPanel.innerHTML='<span class="sbi-fleet-no-filters">Aucun filtre supplémentaire disponible.</span>';}
  main.insertBefore(toolbar,card);
  const filterButton=toolbar.querySelector('#sbiFleetFilterBtn'),columnsButton=toolbar.querySelector('#sbiFleetColumnsBtn'),columnsMenu=toolbar.querySelector('#sbiFleetColumnsMenu');
  const updateFilterCount=()=>{
    const active=[...filterPanel.querySelectorAll('select,input')].filter(el=>el.type==='checkbox'?el.checked:el.value!=='').length;
    toolbar.querySelector('#sbiFleetFilterCount').textContent=String(active);
  };
  filterButton.addEventListener('click',()=>{const open=filterPanel.hidden;filterPanel.hidden=!open;filterButton.setAttribute('aria-expanded',String(open));if(open){columnsMenu.hidden=true;columnsButton.setAttribute('aria-expanded','false');}});
  filterPanel.addEventListener('change',updateFilterCount);filterPanel.addEventListener('input',updateFilterCount);updateFilterCount();
  const visible=getSbiFleetVisibleColumns();
  columnsMenu.innerHTML='<div class="sbi-fleet-column-title">Afficher les colonnes</div>'+SBI_FLEET_COLUMNS.map(col=>'<label><input type="checkbox" data-sbi-fleet-column="'+col.key+'" '+(visible.has(col.key)?'checked':'')+' '+(col.fixed?'disabled':'')+'><span>'+col.label+'</span></label>').join('');
  columnsButton.addEventListener('click',()=>{
    const open=columnsMenu.hidden;
    columnsMenu.hidden=!open;
    columnsButton.setAttribute('aria-expanded',String(open));
    if(open){
      filterPanel.hidden=true;filterButton.setAttribute('aria-expanded','false');
      columnsMenu.scrollTop=0;
      if(window.matchMedia('(max-width:800px)').matches){
        columnsMenu.style.position='fixed';columnsMenu.style.zIndex='3000';
        columnsMenu.style.left='12px';columnsMenu.style.right='12px';
        columnsMenu.style.top='auto';columnsMenu.style.bottom='12px';
        columnsMenu.style.width='auto';columnsMenu.style.maxHeight='min(70dvh,560px)';
      }else{
        columnsMenu.style.position='';columnsMenu.style.zIndex='';
        columnsMenu.style.left='';columnsMenu.style.right='';columnsMenu.style.top='';
        columnsMenu.style.bottom='';columnsMenu.style.width='';columnsMenu.style.maxHeight='';
      }
    }else{
      ['position','zIndex','left','right','top','bottom','width','maxHeight'].forEach(k=>columnsMenu.style[k]='');
    }
  });
  columnsMenu.addEventListener('change',event=>{const input=event.target.closest('[data-sbi-fleet-column]');if(!input)return;const next=getSbiFleetVisibleColumns();if(input.checked)next.add(input.dataset.sbiFleetColumn);else next.delete(input.dataset.sbiFleetColumn);next.add('reference');next.add('actions');try{localStorage.setItem(SBI_FLEET_COLUMNS_KEY,JSON.stringify([...next]));}catch(_){}applySbiFleetColumnVisibility(document);});
  document.addEventListener('click',event=>{if(!event.target.closest('#sbiFleetColumnsBtn,#sbiFleetColumnsMenu')){columnsMenu.hidden=true;columnsButton.setAttribute('aria-expanded','false');}if(!event.target.closest('#sbiFleetFilterBtn,#sbiFleetFilterPanel')){filterPanel.hidden=true;filterButton.setAttribute('aria-expanded','false');}});
}
async function stockPage(){
  if(!await session())return;
  await Promise.all([loadChariots(),loadSbiExtraOptions()]);
  setupSbiFleetSecondaryListToolbar({listId:'stockList',searchId:'stockSearch',countId:'stockCount',title:'Chariots en stock',subtitle:'Gestion du stock et des équipements disponibles',hasFilters:true});
  addSbiExtraOptionsFilter('#sbiFleetFilterPanel','stockOptionsFilter');
  const ids=['engineFilter','capacityFilter','mastFilter','heightFilter'];
  const pageSize=10;
  let currentPage=1;
  function fill(){
    const rows=CHARIOTS.filter(isStock);
    const defs=[['engineFilter','engine','Moteur : Tous'],['capacityFilter','capacity','Capacité : Toutes'],['mastFilter','mast_type','Mât : Tous'],['heightFilter','lifting_height','Hauteur : Toutes']];
    defs.forEach(([id,k,label])=>{
      const e=$('#'+id),old=e.value;
      const vals=[...new Set(rows.map(c=>String(c[k]||'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
      e.innerHTML=`<option value="">${label}</option>`+vals.map(v=>`<option value="${esc(v)}">${esc(v)}</option>`).join('');
      if(vals.includes(old))e.value=old;
    });
  }
  function render(){
    fill();
    let rows=CHARIOTS.filter(isStock);
    const q=$('#stockSearchTable')?.value.trim().toLowerCase()||'';
    const fs=[['engineFilter','engine'],['capacityFilter','capacity'],['mastFilter','mast_type'],['heightFilter','lifting_height']];
    const optionFilter=$('#stockOptionsFilter')?.value||'';
    rows=rows.filter(c=>(!q||[c.qr_id,c.chassis,c.serial_number,c.engine,c.client,c.capacity,c.color,...getSbiExtraOptions(c.qr_id)].some(v=>String(v||'').toLowerCase().includes(q)))&&fs.every(([id,k])=>!$('#'+id).value||norm(c[k])===norm($('#'+id).value))&&(!optionFilter||getSbiExtraOptions(c.qr_id).includes(optionFilter)));
    $('#stockCount').textContent=rows.length+' chariot'+(rows.length!==1?'s':'')+' en stock';
    const totalPages=Math.max(1,Math.ceil(rows.length/pageSize));
    currentPage=Math.min(Math.max(1,currentPage),totalPages);
    const start=(currentPage-1)*pageSize;
    const pageRows=rows.slice(start,start+pageSize);
    const pagination=rows.length>pageSize?'<nav class="chariot-pagination" aria-label="Pagination du stock"><span class="chariot-pagination-range">Affichage '+(start+1)+'–'+Math.min(start+pageSize,rows.length)+' sur '+rows.length+' chariots</span><div class="chariot-pagination-controls"><button type="button" class="btn light chariot-page-btn" data-stock-page="'+(currentPage-1)+'" '+(currentPage===1?'disabled':'')+'>‹ Précédent</button><span class="chariot-page-number">Page '+currentPage+' / '+totalPages+'</span><button type="button" class="btn light chariot-page-btn" data-stock-page="'+(currentPage+1)+'" '+(currentPage===totalPages?'disabled':'')+'>Suivant ›</button></div></nav>':'';
    $('#stockList').innerHTML=rows.length?renderChariotTable(pageRows,'stock',pageSize)+pagination:'<div class="empty">Aucun chariot en stock.</div>';
    enableSbiFleetTableTouchScroll($('#stockList'));
    applySbiFleetColumnVisibility($('#stockList'));
    $('#stockList').querySelectorAll('[data-stock-page]').forEach(button=>{button.onclick=()=>{const next=Number(button.dataset.stockPage);if(Number.isFinite(next)&&next>=1&&next<=totalPages&&next!==currentPage){currentPage=next;render();}}});
  }
  $('#stockOptionsFilter')?.addEventListener('change',()=>{currentPage=1;render()});
  $('#stockSearchTable').addEventListener('input',()=>{currentPage=1;render()});
  ids.forEach(id=>$('#'+id).addEventListener('change',()=>{currentPage=1;render()}));
  $('#clearFilters').onclick=()=>{ids.forEach(id=>$('#'+id).value='');$('#stockSearchTable').value='';currentPage=1;render()};
  render();
  window.__SBI_CHARIOT_LIST_REFRESH=async()=>{await loadChariots();render()};
  startSbiRealtime(async evt=>{
    if(document.visibilityState==='hidden')return;
    try{await loadChariots();render();const qr=evt?.payload?.new?.qr_id||evt?.payload?.old?.qr_id||'';if(qr)highlightLiveListItem('stockList',qr,'Stock actualisé');}catch(e){console.warn('Actualisation temps réel stock',e)}
  },['chariots']);
  window.__SBI_STOCK_LIVE_TIMER=window.__SBI_STOCK_LIVE_TIMER||setInterval(async()=>{if(document.visibilityState==='hidden'||sbiHasFocusedEditor()||sbiHasActiveInventory())return;try{await loadChariots();render()}catch(e){}},30000);
}
async function deliveredPage(){
  if(!await session())return;
  await Promise.all([loadChariots(),loadSbiExtraOptions()]);
  setupSbiFleetSecondaryListToolbar({listId:'deliveredList',searchId:'deliveredSearch',countId:'deliveredCount',title:'Chariots livrés',subtitle:'Suivi des chariots livrés aux clients'});
  addSbiExtraOptionsFilter('#sbiFleetFilterPanel','deliveredOptionsFilter');
  const engineFilter=document.getElementById('deliveredEngineFilter'),capacityFilter=document.getElementById('deliveredCapacityFilter');
  const fillDeliveredFilters=()=>{const source=CHARIOTS.filter(isDelivered);[[engineFilter,'engine','Moteur : Tous'],[capacityFilter,'capacity','Capacité : Toutes']].forEach(([el,key,label])=>{if(!el)return;const oldValue=el.value;const values=[...new Set(source.map(x=>String(x[key]||'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));el.innerHTML='<option value="">'+label+'</option>'+values.map(v=>'<option value="'+esc(v)+'">'+esc(v)+'</option>').join('');if(values.includes(oldValue))el.value=oldValue;});};
  const pageSize=10;
  let currentPage=1;
  function render(){
    fillDeliveredFilters();
    const q=$('#deliveredSearchTable').value.trim().toLowerCase();
    const optionFilter=$('#deliveredOptionsFilter')?.value||'';
    const rows=CHARIOTS.filter(isDelivered).filter(c=>!q||[c.qr_id,c.chassis,c.serial_number,c.engine,c.client,c.color,...getSbiExtraOptions(c.qr_id)].some(v=>String(v||'').toLowerCase().includes(q))).filter(c=>(!engineFilter?.value||norm(c.engine)===norm(engineFilter.value))&&(!capacityFilter?.value||norm(c.capacity)===norm(capacityFilter.value))&&(!optionFilter||getSbiExtraOptions(c.qr_id).includes(optionFilter))).sort((a,b)=>{
      const da=new Date(a.delivery_date||0).getTime(),db=new Date(b.delivery_date||0).getTime();
      if(db!==da)return db-da;
      return new Date(b.updated_at||0).getTime()-new Date(a.updated_at||0).getTime();
    });
    $('#deliveredCount').textContent=rows.length+' chariot'+(rows.length!==1?'s':'')+' livré'+(rows.length!==1?'s':'');
    const totalPages=Math.max(1,Math.ceil(rows.length/pageSize));
    currentPage=Math.min(Math.max(1,currentPage),totalPages);
    const start=(currentPage-1)*pageSize;
    const pageRows=rows.slice(start,start+pageSize);
    const pagination=rows.length>pageSize?'<nav class="chariot-pagination" aria-label="Pagination des chariots livrés"><span class="chariot-pagination-range">Affichage '+(start+1)+'–'+Math.min(start+pageSize,rows.length)+' sur '+rows.length+' chariots</span><div class="chariot-pagination-controls"><button type="button" class="btn light chariot-page-btn" data-delivered-page="'+(currentPage-1)+'" '+(currentPage===1?'disabled':'')+'>‹ Précédent</button><span class="chariot-page-number">Page '+currentPage+' / '+totalPages+'</span><button type="button" class="btn light chariot-page-btn" data-delivered-page="'+(currentPage+1)+'" '+(currentPage===totalPages?'disabled':'')+'>Suivant ›</button></div></nav>':'';
    $('#deliveredList').innerHTML=rows.length?renderChariotTable(pageRows,'livres',pageSize)+pagination:'<div class="empty">Aucun chariot livré.</div>';
    enableSbiFleetTableTouchScroll($('#deliveredList'));
    applySbiFleetColumnVisibility($('#deliveredList'));
    $('#deliveredList').querySelectorAll('[data-delivered-page]').forEach(button=>{button.onclick=()=>{const next=Number(button.dataset.deliveredPage);if(Number.isFinite(next)&&next>=1&&next<=totalPages&&next!==currentPage){currentPage=next;render();}}});
  }
  $('#deliveredOptionsFilter')?.addEventListener('change',()=>{currentPage=1;render()});
  $('#deliveredSearchTable').addEventListener('input',()=>{currentPage=1;render()});
  [engineFilter,capacityFilter].forEach(el=>el?.addEventListener('change',()=>{currentPage=1;render()}));
  render();
  window.__SBI_CHARIOT_LIST_REFRESH=async()=>{await loadChariots();render()};
  startSbiRealtime(async evt=>{
    if(document.visibilityState==='hidden')return;
    try{await loadChariots();render();const qr=evt?.payload?.new?.qr_id||evt?.payload?.old?.qr_id||'';if(qr)highlightLiveListItem('deliveredList',qr,'Liste des livrés actualisée');}catch(e){console.warn('Actualisation temps réel livrés',e)}
  },['chariots']);
  window.__SBI_DELIVERED_LIVE_TIMER=window.__SBI_DELIVERED_LIVE_TIMER||setInterval(async()=>{if(document.visibilityState==='hidden'||sbiHasFocusedEditor()||sbiHasActiveInventory())return;try{await loadChariots();render()}catch(e){}},30000);
}
async function qrPage(){if(!await session())return;await loadChariots();const sel=$('#qrSelect');const rows=[...CHARIOTS].sort((a,b)=>Number(b.id)-Number(a.id));sel.innerHTML='<option value="">Choisir un chariot...</option>'+rows.map(c=>`<option value="${esc(c.qr_id)}">${esc(c.qr_id)} — ${esc(chariotReference(c))} — ${esc(c.engine||'')} — ${esc(fmtCapacity(c.capacity))}</option>`).join('');const target=new URLSearchParams(location.search).get('id');sel.value=target?(rows.find(c=>String(c.qr_id)===target)?.qr_id||''):(rows[0]?.qr_id||'');renderQR(sel.value);sel.onchange=()=>renderQR(sel.value)}
function renderQR(id){const box=$('#qr');if(!box)return;box.innerHTML='';const c=CHARIOTS.find(x=>x.qr_id===id);if(!c){$('#qrLabel').textContent='';return}const url=location.origin+location.pathname.replace('qr-codes.html','chariot.html')+'?id='+encodeURIComponent(id);new QRCode(box,{text:url,width:220,height:220,correctLevel:QRCode.CorrectLevel.M});$('#qrLabel').textContent=id}
function printSelectedQrCode(){const box=$('#qr');const source=box?.querySelector('canvas,img');if(!source){alert('QR code introuvable.');return}const src=source.tagName.toLowerCase()==='canvas'?source.toDataURL('image/png'):source.src;const w=window.open('','_blank','width=600,height=700');if(!w){alert('Autorisez les fenêtres popup.');return}w.document.write(`<html><head><title>QR Code</title><style>@page{margin:0}body{margin:0;height:100vh;display:flex;align-items:center;justify-content:center}img{width:70mm;height:70mm}</style></head><body><img src="${src}"></body></html>`);w.document.close();w.onload=()=>{w.print();setTimeout(()=>w.close(),300)}}
let GLOBAL_HISTORY_ROWS=[];
function historyTypeLabel(type){const t=String(type||'').trim();if(!t)return'Modification';return t.replace(/Planification livraison/gi,'Livraison planifiée').replace(/Annulation planification livraison/gi,'Annulation livraison').replace(/Modification chariot/gi,'Modification chariot').replace(/Statut/gi,'Changement de statut');}
function historyIcon(type){const t=String(type||'').toLowerCase();if(t.includes('livraison')&&t.includes('annulation'))return'↩';if(t.includes('livraison'))return'▣';if(t.includes('statut'))return'↻';if(t.includes('création')||t.includes('creation'))return'+';if(t.includes('suppression'))return'×';return'✎'}
function historyChariot(row){return CHARIOTS.find(c=>String(c.qr_id||'')===String(row.qr_id||''))||null}
function historyDisplayDate(row){const iso=row.created_at||row.date;if(!iso)return'—';try{return new Date(iso).toLocaleString('fr-FR',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'})}catch(_){return String(iso)}}
function historySearchText(row){const c=historyChariot(row);return[row.qr_id,c?.chassis,c?.client,c?.engine,c?.engine_number,row.technicien,row.type,row.travaux].map(v=>String(v||'')).join(' ').toLowerCase()}
function renderGlobalHistory(){const box=$('#historyList');if(!box)return;const q=String($('#historySearch')?.value||'').trim().toLowerCase(),type=String($('#historyType')?.value||''),from=String($('#historyFrom')?.value||''),to=String($('#historyTo')?.value||'');const rows=GLOBAL_HISTORY_ROWS.filter(r=>{if(q&&!historySearchText(r).includes(q))return false;if(type&&String(r.type||'')!==type)return false;const day=String(r.date||r.created_at||'').slice(0,10);if(from&&day<from)return false;if(to&&day>to)return false;return true});const count=$('#historyCount');if(count)count.textContent=`${rows.length} modification${rows.length!==1?'s':''}`;if(!rows.length){box.innerHTML='<div class="history-empty"><div class="history-empty-icon">✓</div><b>Aucun événement trouvé</b><span>Modifiez les filtres ou effectuez une autre recherche.</span></div>';return}box.innerHTML=rows.map(r=>{const c=historyChariot(r),href=r.qr_id?'chariot.html?id='+encodeURIComponent(r.qr_id):'#',user=String(r.technicien||'Utilisateur'),label=historyTypeLabel(r.type),details=String(r.travaux||'').trim()||'Modification enregistrée.';return`<article class="history-event"><div class="history-event-icon">${esc(historyIcon(r.type))}</div><div class="history-event-main"><div class="history-event-top"><span class="history-event-type">${esc(label)}</span><span class="history-event-date">${esc(historyDisplayDate(r))}</span></div><div class="history-event-machine">${r.qr_id?`<a href="${href}" class="history-machine-link">${esc(c?.chassis||r.qr_id)}</a>`:'—'}${c?.qr_id?`<span class="history-qr">QR : ${esc(c.qr_id)}</span>`:''}</div><div class="history-event-details">${esc(details)}</div><div class="history-event-user">Utilisateur : <strong>${esc(user)}</strong></div></div></article>`}).join('')}
function populateHistoryTypeFilter(){const sel=$('#historyType');if(!sel)return;const current=sel.value,types=[...new Set(GLOBAL_HISTORY_ROWS.map(x=>String(x.type||'').trim()).filter(Boolean))].sort((a,b)=>historyTypeLabel(a).localeCompare(historyTypeLabel(b),'fr',{sensitivity:'base'}));sel.innerHTML='<option value="">Tous les types</option>'+types.map(t=>`<option value="${esc(t)}">${esc(historyTypeLabel(t))}</option>`).join('');sel.value=types.includes(current)?current:''}
async function historyPage(){if(!await session())return;await loadChariots();const box=$('#historyList');if(box)box.innerHTML='<div class="dash-empty">Chargement de l’historique...</div>';let data=[];try{const r=await withTimeout(supabaseClient.from('maintenance').select('id,qr_id,date,technicien,type,travaux,created_at,created_by').order('created_at',{ascending:false}).limit(1000),10000);if(r.error)throw r.error;data=r.data||[]}catch(e){try{data=await restGetTableRows('maintenance','select=id,qr_id,date,technicien,type,travaux,created_at,created_by&order=created_at.desc&limit=1000',1000)}catch(_){data=[]}}GLOBAL_HISTORY_ROWS=(data||[]).filter(x=>{const type=String(x.type||'').toLowerCase();if(!x.qr_id||String(x.qr_id).toLowerCase()==='system')return false;if(type.includes('connexion utilisateur')||type.includes('déconnexion utilisateur'))return false;if(type.includes('demande changement mot de passe'))return false;return true});populateHistoryTypeFilter();['historySearch','historyType','historyFrom','historyTo'].forEach(id=>{const el=$('#'+id);if(el){el.addEventListener('input',renderGlobalHistory);el.addEventListener('change',renderGlobalHistory)}});$('#historyReset')?.addEventListener('click',()=>{['historySearch','historyType','historyFrom','historyTo'].forEach(id=>{const el=$('#'+id);if(el)el.value=''});renderGlobalHistory()});renderGlobalHistory()}
async function loadConnectionHistory(){
  const box=$('#connectionHistory');
  if(!box)return;
  try{
    const {data,error}=await withTimeout(
      supabaseClient
        .from('sbi_user_connection_logs')
        .select('id,user_id,user_email,action,user_agent,created_at')
        .order('created_at',{ascending:false})
        .limit(500),
      8000
    );
    if(error)throw error;
    const rows=data||[];
    if(!rows.length){box.innerHTML='<div class="empty">Aucune connexion enregistrée.</div>';return}

    // Results are newest-first: keep only the first event for each user.
    const latestByUser=new Map();
    rows.forEach(x=>{
      const user=String(x.user_email||x.user_id||'Utilisateur').trim()||'Utilisateur';
      if(!latestByUser.has(user))latestByUser.set(user,x);
    });

    const latestRows=[...latestByUser.entries()].sort((a,b)=>{
      const ad=new Date(a[1]?.created_at||0).getTime();
      const bd=new Date(b[1]?.created_at||0).getTime();
      return bd-ad;
    });

    box.innerHTML=latestRows.map(([user,latest])=>{
      const latestAction=String(latest.action||'Connexion')==='Connexion'?'Connexion':'Déconnexion';
      const latestDt=latest.created_at?new Date(latest.created_at):null;
      const latestWhen=latestDt&&!Number.isNaN(latestDt.getTime())?latestDt.toLocaleString('fr-FR',{dateStyle:'short',timeStyle:'short'}):String(latest.created_at||'—');
      const device=String(latest.user_agent||'').slice(0,180)||'—';
      return '<section class="connection-user-group"><div class="connection-user-head"><div><div class="connection-user-email">'+esc(user)+'</div><div class="meta">Dernière activité : '+esc(latestWhen)+'<br><strong>Appareil :</strong> <span title="'+esc(device)+'">'+esc(device)+'</span></div></div><span class="badge '+(latestAction==='Connexion'?'connection-green':'red')+'">'+esc(latestAction)+'</span></div></section>';
    }).join('');
  }catch(e){
    box.innerHTML='<div class="notice red">Impossible de charger l’historique des connexions. Exécutez une fois le fichier <strong>SUPABASE_USER_CONNECTION_LOGS.sql</strong> dans Supabase SQL Editor.</div>';
  }
}

async function gestionPage(){if(!await session())return;if(!requireAdmin()){$('#users').innerHTML='<div class="notice red">Accès administrateur requis.</div>';return}await loadSbiUsers();await loadPasswordRequests();await loadConnectionHistory()}
function renderSbiUsers(users){
  const list=$('#users');
  list.innerHTML=users.length?users.map(u=>{
    const email=String(u.email||'—'),role=String(u.role||'user');
    const status=u.disabled?'Désactivé':'Actif';
    const displayName=String(u.display_name||u.full_name||u.name||email.split('@')[0]||'Utilisateur');
    const id=esc(u.id);
    return `<div class="item sbi-user-item" style="cursor:default">
      <div class="item-main sbi-user-main">
        <div class="item-title sbi-user-email" title="${esc(email)}">${esc(email)}</div>
        <div class="field sbi-user-name-field"><label for="sbiDisplayName-${id}">Nom affiché</label><input id="sbiDisplayName-${id}" type="text" maxlength="80" value="${esc(displayName)}" autocomplete="off"></div>
        <div class="meta sbi-user-meta"><span><strong>Statut :</strong> ${esc(status)}</span>
          <label class="sbi-role-control"><strong>Rôle :</strong><select id="sbiRole-${id}"><option value="user" ${role==='user'?'selected':''}>User</option><option value="admin" ${role==='admin'?'selected':''}>Admin</option></select>
          <button class="btn light" type="button" data-sbi-action="role" data-user-id="${id}">Enregistrer le rôle</button></label>
        </div>
      </div>
      <span class="badge ${u.disabled?'red':''} sbi-user-badge">${u.disabled?'Inactif':'Actif'}</span>
      <div class="user-actions sbi-user-actions">
        <button class="btn light" type="button" data-sbi-action="name" data-user-id="${id}">Enregistrer le nom</button>
        <button class="btn light" type="button" data-sbi-action="toggle" data-user-id="${id}" data-disabled="${!u.disabled}">${u.disabled?'Réactiver':'Désactiver'}</button>
        <button class="btn danger" type="button" data-sbi-action="delete" data-user-id="${id}">Supprimer</button>
      </div>
    </div>`;
  }).join(''):'<div class="empty">Aucun utilisateur.</div>';
  if(!list.dataset.sbiActionsBound){
    list.dataset.sbiActionsBound='1';
    list.addEventListener('click',event=>{
      const button=event.target.closest('[data-sbi-action]');
      if(!button||!list.contains(button))return;
      const id=button.dataset.userId;
      if(button.dataset.sbiAction==='name')saveSbiUserDisplayName(id);
      else if(button.dataset.sbiAction==='role')saveSbiUserRole(id);
      else if(button.dataset.sbiAction==='toggle')toggleSbiUser(id,button.dataset.disabled==='true');
      else if(button.dataset.sbiAction==='delete')deleteSbiUser(id);
    });
  }
}
async function loadSbiUsers(){if(!requireAdmin())return;try{const {data,error}=await supabaseClient.rpc('admin_list_sbi_users');if(error)throw error;let users=data||[];let nameFeatureReady=true;try{const namesResult=await supabaseClient.rpc('admin_list_sbi_user_display_names');if(namesResult.error)throw namesResult.error;const namesById=new Map((namesResult.data||[]).map(item=>[String(item.user_id),item.display_name]));users=users.map(user=>({...user,display_name:namesById.get(String(user.id))||user.display_name||user.full_name||user.name||''}));}catch(nameError){nameFeatureReady=false;console.warn('Fonction de gestion des noms non installée. Exécutez SUPABASE_DISPLAY_NAME_MANAGEMENT.sql dans Supabase.',nameError)}renderSbiUsers(users);$('#userAdminMsg').textContent=users.length+' utilisateur(s).'+(nameFeatureReady?'':' Pour activer l’édition des noms, exécutez SUPABASE_DISPLAY_NAME_MANAGEMENT.sql dans Supabase → SQL Editor.')}catch(e){$('#userAdminMsg').textContent='Erreur : '+friendlySupabaseError(e)}}
async function saveSbiUserDisplayName(userId){if(!requireAdmin())return;const input=document.getElementById('sbiDisplayName-'+userId);const msg=$('#userAdminMsg');const displayName=String(input?.value||'').trim();if(!displayName||displayName.length>80){if(msg)msg.textContent='Saisissez un nom entre 1 et 80 caractères.';return}if(msg)msg.textContent='Enregistrement du nom...';try{const {error}=await supabaseClient.rpc('admin_set_sbi_user_display_name',{p_user_id:userId,p_display_name:displayName});if(error)throw error;if(msg)msg.textContent='Nom affiché mis à jour.';await loadSbiUsers()}catch(e){if(msg)msg.textContent='Modification impossible : '+friendlySupabaseError(e)+'. Vérifiez que SUPABASE_DISPLAY_NAME_MANAGEMENT.sql a été exécuté dans Supabase → SQL Editor.'}}
async function saveSbiUserRole(userId){if(!requireAdmin())return;const select=document.getElementById('sbiRole-'+userId);const msg=$('#userAdminMsg');const role=String(select?.value||'');if(!['user','admin'].includes(role)){if(msg)msg.textContent='Sélectionnez un rôle valide.';return}if(msg)msg.textContent='Enregistrement du rôle...';try{const {error}=await supabaseClient.rpc('admin_set_sbi_user_role',{p_user_id:userId,p_role:role});if(error)throw error;if(msg)msg.textContent='Rôle mis à jour.';await loadSbiUsers()}catch(e){if(msg)msg.textContent='Modification du rôle impossible : '+friendlySupabaseError(e)}}
async function createSbiUser(){if(!requireAdmin())return;const email=$('#userAdminEmail').value.trim(),password=$('#userAdminPassword').value,role=$('#userAdminRole').value;if(!email||password.length<6){$('#userAdminMsg').textContent='Email requis et mot de passe de 6 caractères minimum.';return}try{const {data,error}=await supabaseClient.functions.invoke('admin-create-user',{body:{email,password,role}});if(error)throw error;if(data?.error)throw new Error(data.error);$('#userAdminEmail').value='';$('#userAdminPassword').value='';$('#userAdminMsg').textContent='Utilisateur créé avec succès.';await loadSbiUsers()}catch(e){let message=friendlySupabaseError(e);try{const response=e?.context;if(response&&typeof response.clone==='function'){const payload=await response.clone().json();if(payload?.error)message=String(payload.error)}}catch(_){}console.warn('Création utilisateur SBI échouée',e);$('#userAdminMsg').textContent='Erreur : '+message}}
async function toggleSbiUser(id,disabled){if(!requireAdmin())return;const {error}=await supabaseClient.rpc('admin_set_sbi_user_disabled',{p_user_id:id,p_disabled:disabled});if(error){alert('Erreur : '+error.message);return}await loadSbiUsers()}
async function deleteSbiUser(id){if(!requireAdmin()||!confirm('Supprimer définitivement cet utilisateur ?'))return;const {error}=await supabaseClient.rpc('admin_delete_sbi_user',{p_user_id:id});if(error)alert('Erreur : '+error.message);else await loadSbiUsers()}
async function licencePage(){if(!await session())return;if(!isAdmin()){$('#licensePanel').innerHTML='<div class="notice red">Gestion de licence réservée à l’administrateur.</div>';return}const {data,error}=await supabaseClient.from('licenses').select('company_name,status,start_date,expiration_date').eq('company_name',LICENSE_COMPANY).maybeSingle();if(error){$('#licenseMsg').textContent=error.message;return}if(!data){$('#licenseMsg').textContent='Licence introuvable.';return}$('#licenseStatus').value=data.status||'active';$('#licenseStart').value=data.start_date||'';$('#licenseExpiry').value=data.expiration_date||'';await loadInstallAnnouncementSettings()}
async function saveLicense(){if(!requireAdmin())return;const status=$('#licenseStatus').value,start_date=$('#licenseStart').value,expiration_date=$('#licenseExpiry').value||null;if(!start_date)return $('#licenseMsg').textContent='Date de début obligatoire.';if(expiration_date&&expiration_date<start_date)return $('#licenseMsg').textContent='Expiration invalide.';const {error}=await supabaseClient.from('licenses').update({status,start_date,expiration_date}).eq('company_name',LICENSE_COMPANY);if(error){$('#licenseMsg').textContent='Erreur : '+error.message;return}$('#licenseMsg').textContent='Licence mise à jour.';await verifyLicense()}

async function loadInstallAnnouncementSettings(){
  const msg=$('#installAnnouncementMsg');
  try{
    const {data,error}=await supabaseClient.from('sbi_app_install_announcement').select('enabled,title,message,frequency').eq('id','global').maybeSingle();
    if(error)throw error;
    if(!data)throw new Error('Configuration absente. Exécutez SUPABASE_INSTALL_ANNOUNCEMENT_SETUP.sql dans Supabase.');
    $('#installAnnouncementEnabled').checked=!!data.enabled;
    $('#installAnnouncementTitle').value=data.title||'Installez SBI sur votre téléphone !';
    $('#installAnnouncementText').value=data.message||'Accédez à SBI directement depuis votre écran d’accueil.';
    $('#installAnnouncementFrequency').value=data.frequency||'daily';
    if(msg)msg.textContent='Configuration chargée.';
  }catch(e){if(msg)msg.textContent='Configuration indisponible : '+friendlySupabaseError(e)+'. Vérifiez le script SQL SBI.'}
}
async function saveInstallAnnouncementSettings(){
  if(!requireAdmin())return;
  const msg=$('#installAnnouncementMsg');
  const title=String($('#installAnnouncementTitle').value||'').trim();
  const message=String($('#installAnnouncementText').value||'').trim();
  const frequency=$('#installAnnouncementFrequency').value;
  if(!title||title.length>100){if(msg)msg.textContent='Le titre doit contenir entre 1 et 100 caractères.';return}
  if(!message||message.length>500){if(msg)msg.textContent='Le texte doit contenir entre 1 et 500 caractères.';return}
  if(!['always','daily','once'].includes(frequency)){if(msg)msg.textContent='Fréquence invalide.';return}
  if(msg)msg.textContent='Enregistrement...';
  try{
    const {data,error}=await supabaseClient.from('sbi_app_install_announcement').update({
      enabled:$('#installAnnouncementEnabled').checked,title,message,frequency,updated_at:new Date().toISOString(),updated_by:currentUser.id
    }).eq('id','global').select('id').maybeSingle();
    if(error)throw error;
    if(!data)throw new Error('Aucune configuration modifiée. Exécutez le script SQL SBI.');
    if(msg)msg.textContent='Paramètres du popup enregistrés. Ils seront appliqués à la prochaine ouverture du site.';
  }catch(e){if(msg)msg.textContent='Enregistrement impossible : '+friendlySupabaseError(e)}
}


// Live presence: shows which authenticated SBI users are currently active.
let SBI_PRESENCE_CHANNEL=null;
function getPresenceRoleLabel(user=currentUser){
  const role=String(user?.user_metadata?.sbi_role||user?.app_metadata?.sbi_role||'user').toLowerCase();
  return role==='admin'?'Admin':'Utilisateur';
}
function presenceInitial(name){return String(name||'U').trim().charAt(0).toUpperCase()||'U'}
function presenceRows(channel){
  const state=channel?.presenceState?.()||{};
  const map=new Map();
  Object.keys(state).forEach(key=>{
    (state[key]||[]).forEach(p=>{
      const uid=String(p.user_id||key||'').trim()||key;
      const existing=map.get(uid);
      if(!existing||new Date(p.at||0).getTime()>new Date(existing.at||0).getTime())map.set(uid,{...p,user_id:uid});
    });
  });
  return [...map.values()].sort((a,b)=>String(a.name||a.email||'').localeCompare(String(b.name||b.email||''),'fr',{sensitivity:'base'}));
}
function renderPresenceRows(rows){
  const count=rows.length;
  document.querySelectorAll('[data-online-count]').forEach(el=>{el.textContent=String(count)});
  const own=String(currentUser?.id||'');
  document.querySelectorAll('[data-online-list]').forEach(box=>{
    if(!rows.length){box.innerHTML='<div class="presence-empty">Aucun utilisateur connecté.</div>';return}
    box.innerHTML=rows.map(p=>{
      const name=String(p.name||p.email||'Utilisateur').trim()||'Utilisateur';
      const email=String(p.email||'').trim();
      const role=String(p.role||'Utilisateur');
      const isMe=String(p.user_id||'')===own;
      return `<div class="presence-user-row"><span class="presence-avatar">${esc(presenceInitial(name))}</span><div class="presence-user-main"><div class="presence-user-name">${esc(name)}${isMe?' <span class="presence-me">Vous</span>':''}</div><div class="presence-user-meta">${esc(role)}${email&&email.toLowerCase()!==name.toLowerCase()?` · ${esc(email)}`:''}</div></div><span class="presence-online-dot" title="En ligne"></span></div>`;
    }).join('');
  });
}
function stopSbiPresence(){if(!SBI_PRESENCE_CHANNEL)return;try{SBI_PRESENCE_CHANNEL.untrack()}catch(_){}try{if(supabaseClient?.removeChannel)supabaseClient.removeChannel(SBI_PRESENCE_CHANNEL)}catch(_){}SBI_PRESENCE_CHANNEL=null;window.__SBI_PRESENCE_CHANNEL=null}
function showSbiPresenceError(message){
  document.querySelectorAll('[data-online-list]').forEach(box=>{
    box.innerHTML='<div class="presence-empty">'+esc(message)+'</div>';
  });
  document.querySelectorAll('[data-online-count]').forEach(el=>{el.textContent='—'});
}
async function startSbiPresence(){
  // Every authenticated user must publish presence, even on pages without the admin-only list.
  if(!currentUser||!supabaseClient?.channel){stopSbiPresence();return null;}
  stopSbiPresence();
  const channel=supabaseClient.channel('sbi-users-online',{config:{presence:{key:String(currentUser.id)}}});
  channel.on('presence',{event:'sync'},()=>renderPresenceRows(presenceRows(channel)));
  channel.on('presence',{event:'join'},()=>renderPresenceRows(presenceRows(channel)));
  channel.on('presence',{event:'leave'},()=>renderPresenceRows(presenceRows(channel)));
  const name=getUserDisplayName();
  const payload={user_id:String(currentUser.id),name,email:String(currentUser.email||''),role:getPresenceRoleLabel(),at:new Date().toISOString()};
  let timer=null;
  const status=await new Promise(resolve=>{
    let done=false;
    const finish=v=>{if(done)return;done=true;if(timer)clearTimeout(timer);resolve(v)};
    channel.subscribe(async st=>{
      if(st==='SUBSCRIBED'){
        try{
          const result=await channel.track(payload);
          if(result?.error)throw result.error;
          renderPresenceRows(presenceRows(channel));
          finish(st);
        }catch(e){
          console.warn('Présence SBI non enregistrée',e);
          showSbiPresenceError('Connexion au suivi en temps réel impossible. Vérifiez Supabase Realtime et les autorisations.');
          finish('TRACK_ERROR');
        }
      }else if(st==='CHANNEL_ERROR'||st==='TIMED_OUT'||st==='CLOSED'){
        console.warn('Présence SBI indisponible :',st);
        showSbiPresenceError(st==='TIMED_OUT'?'Délai dépassé pour le suivi en temps réel. Réessayez.':'Suivi en temps réel indisponible. Vérifiez la configuration Supabase.');
        finish(st);
      }
    });
    timer=setTimeout(()=>{
      console.warn('Présence SBI : délai dépassé lors de la connexion.');
      showSbiPresenceError('Connexion au suivi en temps réel expirée. Vérifiez votre réseau et Supabase Realtime.');
      finish('TIMEOUT');
    },10000);
  });
  if(status==='SUBSCRIBED'){
    SBI_PRESENCE_CHANNEL=channel;
    window.__SBI_PRESENCE_CHANNEL=channel;
    window.addEventListener('beforeunload',stopSbiPresence,{once:true});
  }else{
    try{if(supabaseClient?.removeChannel)await supabaseClient.removeChannel(channel)}catch(_){}
  }
  return channel;
}

function setupUppercaseTextInputs(){
  if(window.__SBI_UPPERCASE_TEXT_INPUTS)return;
  window.__SBI_UPPERCASE_TEXT_INPUTS=true;
  const excluded=new Set(['email','password','url','tel','number','date','time','datetime-local','month','week','color','file','hidden']);
  const apply=el=>{
    if(!el||!(el.matches('input,textarea'))||el.disabled||el.readOnly)return;
    if(el.dataset.uppercaseDisabled==='1')return;
    const type=String(el.type||'text').toLowerCase();
    if(excluded.has(type))return;
    const start=el.selectionStart,end=el.selectionEnd;
    const value=String(el.value||'');
    const upper=value.toUpperCase();
    if(value!==upper){el.value=upper;try{if(start!==null&&end!==null)el.setSelectionRange(start,end)}catch(e){}}
  };
  document.addEventListener('input',e=>apply(e.target),true);
  document.addEventListener('change',e=>apply(e.target),true);
  document.querySelectorAll('input,textarea').forEach(apply);
}
async function initPage(pageTask){if(!(await enforceMaintenance()))return;if(!(await getSession())){location.href=maintenanceEnabled()?'maintenance.html':'index.html';return}startSbiGlobalSync();applyLicenseCache();await (typeof pageTask==='function'?pageTask():pageTask);await finishSbiPage()}
async function finishSbiPage(){
  setupUppercaseTextInputs();
  if(currentUser&&typeof renderConnectedUser==='function')renderConnectedUser();
  try{await startSbiPresence()}catch(e){console.warn('Présence SBI indisponible',e)}
  verifyLicense();
}


function sbiViewMemory(name){
  const key='sbi:view:v1:'+currentUser.id+':'+name;
  return {
    read(){try{return JSON.parse(sessionStorage.getItem(key)||'{}')||{}}catch{return {}}},
    write(v){try{sessionStorage.setItem(key,JSON.stringify(v))}catch{}}
  };
}
function sbiReturning(){
  return new URLSearchParams(location.search).has('retour')||
    performance.getEntriesByType('navigation')[0]?.type==='back_forward';
}
// Pass the prefill to this tab only. Driver details never enter the URL.
function openMissionOrder(plan, machine){
  const delivery=plan.kind!=='depannage';
  const capacity=machine?.capacity ? ' '+fmtCapacity(machine.capacity) : '';
  const values={
    given:plan.driver||'', destination:plan.destination||'', departure:plan.date||'',
    purpose:delivery?'LIVRAISON – CHARIOT ÉLÉVATEUR'+capacity:(plan.title||'DÉPANNAGE'),
    vehicle:plan.truck||''
  };
  try{
    sessionStorage.setItem('sbi:mission:'+currentUser.id,JSON.stringify(values));
    location.assign('ordre-mission.html?source=planning');
  }catch{
    alert('Impossible de transférer les détails. Ouvrez Ordre de mission dans Documents.');
  }
}
async function deliveryPlanningPage(){
  if(!await session())return;
  await loadChariots();
  try{await loadDeliveryPlans()}catch(e){
    DELIVERY_PLANS=readCachedDeliveryPlans();
    if(!DELIVERY_PLANS.length)alert('Impossible de charger le planning partagé : '+friendlySupabaseError(e));
  }
  let plans=[...DELIVERY_PLANS];
  renderDashboardWatch();
  const els={week:$('#weekDays'),list:$('#deliveryList'),range:$('#rangeTitle'),modal:$('#deliveryModal'),form:$('#deliveryForm'),search:$('#deliverySearch'),searchResults:$('#deliverySearchResults'),clearSearch:$('#clearDeliverySearch'),planSearch:$('#deliveryPlanSearch'),planDateFrom:$('#deliveryPlanDateFrom'),planDateTo:$('#deliveryPlanDateTo'),clearPlanFilters:$('#clearDeliveryPlanFilters'),chariot:$('#deliveryChariot'),date:$('#deliveryDate'),time:$('#deliveryTime'),driver:$('#deliveryDriver'),destination:$('#deliveryDestination'),note:$('#deliveryNote'),noteCount:$('#deliveryNoteCount'),close:$('#closeDeliveryModal'),today:$('#todayBtn'),prev:$('#prevWeek'),next:$('#nextWeek'),plan:$('#planBtn'),cancel:$('#cancelDelivery'),todayCount:$('#todayCount'),weekCount:$('#weekCount'),plannedCount:$('#plannedCount'),manageDrivers:$('#manageDeliveryDrivers'),driverManager:$('#driverManagerModal'),closeDriverManager:$('#closeDriverManager'),doneDriverManager:$('#doneDriverManager'),driverAddForm:$('#driverAddForm'),newDriverName:$('#newDeliveryDriver'),driverList:$('#driverManagerList'),driverWarning:$('#driverManagerWarning')};
  let selectedDate=localDateISO(new Date()), weekStart=startOfWeek(new Date()), refreshBusy=false, planningLocalMutationUntil=0, planSaveBusy=false, viewMode='day';
  const view=sbiViewMemory('planning'),saved=view.read(),query=new URLSearchParams(location.search);
  if(/^\d{4}-\d{2}-\d{2}$/.test(saved.day||'')){selectedDate=saved.day;weekStart=startOfWeek(parseDate(selectedDate))}
  if(sbiReturning()&&!query.has('vue')){
    if(els.planSearch)els.planSearch.value=saved.search||'';
    if(els.planDateFrom)els.planDateFrom.value=saved.from||'';
    if(els.planDateTo)els.planDateTo.value=saved.to||'';
    if(saved.search||saved.from||saved.to)document.getElementById('toggleDeliveryPlanSearch')?.click();
  }
  window.addEventListener('pagehide',()=>view.write({...view.read(),scroll:scrollY}));
  let selectedChariotQrs=[];
  const DEFAULT_DELIVERY_DRIVERS=['AISSA','YOUNES','BILLAL','HAMZA'], DRIVER_CONFIG_TYPE='Configuration chauffeurs', DRIVER_CONFIG_QR='SYSTEM', DRIVER_CACHE_KEY='sbi_delivery_drivers_v1';
  let deliveryDrivers=[...DEFAULT_DELIVERY_DRIVERS],driverConfigReady=false,driverConfigError='',editingDriverIndex=-1;
  function localDateISO(d){const y=d.getFullYear(),m=String(d.getMonth()+1).padStart(2,'0'),day=String(d.getDate()).padStart(2,'0');return `${y}-${m}-${day}`}
  function normalizeDriverNames(values){const out=[],seen=new Set();(Array.isArray(values)?values:[]).forEach(value=>{const name=String(value||'').trim().replace(/\s+/g,' ').toLocaleUpperCase('fr');const key=name.toLocaleLowerCase('fr');if(name&&!seen.has(key)){seen.add(key);out.push(name)}});return out}
  function cachedDriverNames(){try{const parsed=JSON.parse(localStorage.getItem(DRIVER_CACHE_KEY)||'null');return Array.isArray(parsed)?normalizeDriverNames(parsed):null}catch(_){return null}}
  function cacheDriverNames(values){try{localStorage.setItem(DRIVER_CACHE_KEY,JSON.stringify(values||[]))}catch(_){}}
  function renderDriverOptions(preferredValue){if(!els.driver)return;const chosen=preferredValue===undefined?els.driver.value:String(preferredValue||'');els.driver.innerHTML='<option value="">Sélectionner un chauffeur</option>'+deliveryDrivers.map(name=>`<option value="${esc(name)}">${esc(name)}</option>`).join('');if(chosen&&deliveryDrivers.includes(chosen))els.driver.value=chosen;else els.driver.value=''}
  async function loadDeliveryDrivers(){
    try{
      const {data,error}=await supabaseClient.from('maintenance').select('travaux,created_at').eq('qr_id',DRIVER_CONFIG_QR).eq('type',DRIVER_CONFIG_TYPE).order('created_at',{ascending:false}).limit(1);
      if(error)throw error;
      driverConfigReady=true;driverConfigError='';
      let names=null;
      if(data&&data.length){try{const payload=JSON.parse(String(data[0].travaux||'{}'));if(Array.isArray(payload))names=payload;else if(Array.isArray(payload.drivers))names=payload.drivers}catch(_){}}
      if(names===null){const cached=cachedDriverNames();names=cached===null?DEFAULT_DELIVERY_DRIVERS:cached}
      deliveryDrivers=normalizeDriverNames(names);SBI_DELIVERY_DRIVER_NAMES=[...deliveryDrivers];cacheDriverNames(deliveryDrivers);renderDriverOptions();
    }catch(error){driverConfigReady=false;driverConfigError=friendlySupabaseError(error);deliveryDrivers=cachedDriverNames()||[...DEFAULT_DELIVERY_DRIVERS];SBI_DELIVERY_DRIVER_NAMES=[...deliveryDrivers];renderDriverOptions();console.warn('Liste des chauffeurs non chargée depuis Supabase',error)}
  }
  async function persistDriverNames(nextNames,preferredValue){
    if(!requireAdmin())return false;
    if(!driverConfigReady){alert('Impossible de modifier les chauffeurs car la liste partagée n’a pas pu être chargée depuis Supabase. Rechargez la page et réessayez.');return false}
    const clean=normalizeDriverNames(nextNames),date=localDateISO(new Date());
    const {error}=await supabaseClient.from('maintenance').insert({qr_id:DRIVER_CONFIG_QR,date,technicien:getUserDisplayName(),type:DRIVER_CONFIG_TYPE,travaux:JSON.stringify({version:1,drivers:clean}),created_by:currentUser?.id||null});
    if(error){alert('Les chauffeurs n’ont pas été enregistrés : '+friendlySupabaseError(error));return false}
    deliveryDrivers=clean;SBI_DELIVERY_DRIVER_NAMES=[...clean];cacheDriverNames(clean);renderDriverOptions(preferredValue);fillDeliverySuggestions();return true;
  }
  function renderDriverManager(){
    if(!els.driverList)return;
    const canEdit=driverConfigReady;
    if(els.driverWarning){els.driverWarning.textContent=canEdit?'':'La liste partagée n’a pas pu être chargée depuis Supabase. Pour éviter d’écraser les données, la modification est temporairement désactivée. Rechargez la page pour réessayer.';els.driverWarning.classList.toggle('hidden',canEdit)}
    if(els.newDriverName)els.newDriverName.disabled=!canEdit;
    const addButton=els.driverAddForm?.querySelector('button[type="submit"]');if(addButton)addButton.disabled=!canEdit;
    if(!deliveryDrivers.length){els.driverList.innerHTML='<div class="driver-manager-empty">Aucun chauffeur enregistré. Ajoutez un nom ci-dessus.</div>';return}
    els.driverList.innerHTML=deliveryDrivers.map((name,index)=>index===editingDriverIndex?`<div class="driver-manager-row editing"><input type="text" maxlength="80" aria-label="Modifier le nom du chauffeur" data-driver-edit-input value="${esc(name)}"><div class="driver-manager-actions"><button class="btn" type="button" data-save-driver="${index}" ${canEdit?'':'disabled'}>Enregistrer</button><button class="btn light" type="button" data-cancel-driver-edit>Annuler</button></div></div>`:`<div class="driver-manager-row"><span class="driver-manager-name">${esc(name)}</span><div class="driver-manager-actions"><button class="btn light" type="button" data-edit-driver="${index}" ${canEdit?'':'disabled'}>Modifier</button><button class="btn light driver-delete-btn" type="button" data-delete-driver="${index}" ${canEdit?'':'disabled'}>Supprimer</button></div></div>`).join('');
  }
  function openDriverManager(){if(!requireAdmin())return;editingDriverIndex=-1;renderDriverManager();els.modal.classList.add('hidden');els.driverManager.classList.remove('hidden');setTimeout(()=>els.newDriverName?.focus(),20)}
  function closeDriverManager(){els.driverManager.classList.add('hidden');els.modal.classList.remove('hidden');editingDriverIndex=-1;}
  function parseDate(s){const [y,m,d]=String(s).split('-').map(Number);return new Date(y||2000,(m||1)-1,d||1)}
  function startOfWeek(d){const x=new Date(d.getFullYear(),d.getMonth(),d.getDate());const n=x.getDay();const diff=n===6?0:-(n+1);x.setDate(x.getDate()+diff);return x}
  function addDays(d,n){const x=new Date(d);x.setDate(x.getDate()+n);return x}
  function formatLong(s){return parseDate(s).toLocaleDateString('fr-FR',{weekday:'long',day:'2-digit',month:'long',year:'numeric'})}
  function syncPlans(next){plans=Array.isArray(next)?[...next]:[];cacheDeliveryPlans(plans)}
  function changedPlanningIds(beforeItems,afterItems){const a=new Map((beforeItems||[]).map(p=>[String(p.id),p])),b=new Map((afterItems||[]).map(p=>[String(p.id),p]));const ids=new Set();for(const id of new Set([...a.keys(),...b.keys()])){const pa=a.get(id),pb=b.get(id);if(JSON.stringify(pa||null)!==JSON.stringify(pb||null))ids.add(id)}return [...ids]}
  function highlightPlanningRows(ids){if(!ids?.length)return;for(const id of ids){let row=null;try{row=els.list?.querySelector?.(`[data-plan-row-id="${CSS.escape(String(id))}"]`)}catch(_){row=[...els.list?.querySelectorAll?.('[data-plan-row-id]')||[]].find(r=>String(r.dataset.planRowId)===String(id))}if(!row)continue;row.classList.add('delivery-row-live-updated');setTimeout(()=>row.classList.remove('delivery-row-live-updated'),3200)}}
  function getMachine(qr){return CHARIOTS.find(c=>String(c.qr_id)===String(qr))}
  const forecastType='Date prévue livraison';
  let forecastDates=new Map();
  async function loadDeliveryForecasts(){
    if(!isAdmin())return;
    try{
      const rows=await readSbiScheduleEvents([forecastType]);
      const dates=new Map();
      // Oldest first. A later blank value explicitly clears the forecast.
      for(const row of rows){
        const date=String(parseEventPayload(row.travaux)?.planned_delivery_date||'').trim();
        const qr=String(row.qr_id);
        if(/^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(Date.parse(date))&&new Date(date).toISOString().slice(0,10)===date)dates.set(qr,date);
        else dates.delete(qr);
      }
      forecastDates=dates;
    }catch(error){console.warn('Lecture des dates prévues de livraison impossible',error)}
  }
  function availableChariots(excludePlanId=''){
    const excluded=new Set(plans.filter(p=>String(p.id)!==String(excludePlanId)).map(p=>String(p.qr)));
    return CHARIOTS.filter(c=>!isDelivered(c)&&statusClass(c.status)!=='status-blocked'&&!excluded.has(String(c.qr_id)));
  }
  const chassisOrder=new Intl.Collator('fr',{numeric:true,sensitivity:'base'});
  function deliveryMatches(tokens,limit){
    const edit=String(els.form.dataset.edit||'');
    return availableChariots(edit).filter(c=>{
      if(selectedChariotQrs.includes(String(c.qr_id)))return false;
      if(!tokens.length)return true;
      const text=chariotSearchText(c);
      return tokens.every(t=>text.includes(t));
    }).sort((a,b)=>{
      const first=forecastDates.get(String(a.qr_id)),second=forecastDates.get(String(b.qr_id));
      if(first!==second){
        if(!first)return 1;
        if(!second)return -1;
        return first<second?-1:1;
      }
      const hasA=!!String(a.client||'').trim(),hasB=!!String(b.client||'').trim();
      if(hasA!==hasB)return hasA?-1:1;
      return chassisOrder.compare(a.chassis||a.qr_id||'',b.chassis||b.qr_id||'');
    }).slice(0,limit);
  }
  function deliveryOptionInfo(c){
    const date=forecastDates.get(String(c.qr_id));
    const forecast=date?'Livraison prévue · '+formatPlannedDate(date):'Sans date prévue';
    return `<strong class="delivery-option-title">${esc(c.chassis||c.qr_id||'Chariot')}<small class="${date?'has-forecast':''}">${esc(forecast)}</small></strong>
      <span><b>${esc(String(c.client||'').trim()||'Sans client')}</b> · ${esc(c.status||'Statut inconnu')} · ${esc(stockLabel(c.stock))}</span>
      <span>QR : ${esc(c.qr_id||'—')} · N° moteur : ${esc(c.engine_number||'—')} · ${esc(c.engine||'—')} · ${esc(fmtCapacity(c.capacity))} · Couleur : ${esc(c.color||'—')}</span>`;
  }
  function renderSelectedChariots(){
    const box=document.getElementById('deliverySelectedChariots');
    if(box)box.innerHTML=selectedChariotQrs.map(qr=>{const c=getMachine(qr);return '<span class="delivery-selected-chip"><span>'+esc(c?.chassis||qr)+' · '+esc(c?.engine||'—')+' · '+esc(fmtCapacity(c?.capacity))+'</span><button type="button" data-remove-selected-chariot="'+esc(qr)+'" aria-label="Retirer '+esc(c?.chassis||qr)+'">×</button></span>'}).join('');
    if(els.chariot){const first=selectedChariotQrs[0]||'';if(first&&!Array.from(els.chariot.options).some(o=>String(o.value)===first)){const c=getMachine(first),opt=document.createElement('option');opt.value=first;opt.textContent=(c?.chassis||first)+' · Chariot sélectionné';els.chariot.appendChild(opt)}els.chariot.value=first;els.chariot.required=selectedChariotQrs.length===0;}
  }
  function toggleSelectedChariot(qr){
    const id=String(qr||'');if(!id)return;
    if(selectedChariotQrs.includes(id))selectedChariotQrs=selectedChariotQrs.filter(x=>x!==id);
    else {const edit=String(els.form.dataset.edit||'');if(!availableChariots(edit).some(c=>String(c.qr_id)===id)&&!plans.some(p=>String(p.id)===edit&&String(p.qr)===id)){alert('Ce chariot n’est plus disponible pour la planification.');return}selectedChariotQrs.push(id)}
    renderSelectedChariots();renderDeliveryChariotOptions();renderSearchResults();
  }
  function chariotSearchText(c){return Object.values(c||{}).filter(v=>v!==null&&v!==undefined).map(v=>String(v)).join(' ').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase()}
  function searchTokens(s){return norm(s).split(/\s+/).filter(Boolean)}
  function refreshChariotOptions(excludeQr=''){
    const old=els.chariot.value;
    els.chariot.innerHTML='<option value="">Sélectionner un chariot</option>'+availableChariots(excludeQr).map(c=>`<option value="${esc(c.qr_id)}">${esc(c.chassis||c.qr_id)} · ${esc(c.client||'Sans client')} · ${esc(fmtCapacity(c.capacity))}</option>`).join('');
    if(old&&availableChariots(excludeQr).some(c=>String(c.qr_id)===String(old)))els.chariot.value=old; else if(excludeQr)els.chariot.value=excludeQr;
    renderDeliveryChariotOptions();
    renderSearchResults();
  }
  function renderDeliveryChariotOptions(){
    const input=document.getElementById('deliveryChariotSearch'),list=document.getElementById('deliveryChariotOptions');
    if(!input||!list||!els.chariot)return;
    const q=input.value.trim();
    const tokens=searchTokens(q);
    const matches=deliveryMatches(tokens,100);
    list.innerHTML=matches.map(c=>`<button type="button" class="wilaya-option" role="option" aria-selected="false" data-chariot-qr="${esc(c.qr_id)}">${deliveryOptionInfo(c)}</button>`).join('')||'<div class="wilaya-option"><strong>Aucun chariot trouvé</strong></div>';
    list.hidden=matches.length===0;input.setAttribute('aria-expanded',String(!list.hidden));
  }
  (()=>{const input=document.getElementById('deliveryChariotSearch'),list=document.getElementById('deliveryChariotOptions');if(!input||!list)return;
    input.addEventListener('focus',()=>{renderDeliveryChariotOptions();if(!input.value.trim()){list.hidden=false;input.setAttribute('aria-expanded','true')}});
    input.addEventListener('input',()=>renderDeliveryChariotOptions());
    list.addEventListener('mousedown',e=>{const b=e.target.closest('[data-chariot-qr]');if(!b)return;e.preventDefault();toggleSelectedChariot(b.dataset.chariotQr);input.value='';input.focus({preventScroll:true})});
    document.getElementById('deliverySelectedChariots')?.addEventListener('click',e=>{const b=e.target.closest('[data-remove-selected-chariot]');if(!b)return;selectedChariotQrs=selectedChariotQrs.filter(q=>q!==b.dataset.removeSelectedChariot);renderSelectedChariots();renderDeliveryChariotOptions()});
    document.addEventListener('click',e=>{if(!e.target.closest('.chariot-autocomplete')){list.hidden=true;input.setAttribute('aria-expanded','false')}});
    input.addEventListener('keydown',e=>{if(e.key==='Escape'){list.hidden=true;input.setAttribute('aria-expanded','false')}});
  })();
  function renderSearchResults({showSuggestions=false}={}){
    if(!els.searchResults||!els.search)return;
    const raw=String(els.search.value||'').trim();
    const tokens=searchTokens(raw);
    if(!tokens.length&&!showSuggestions){
      els.searchResults.innerHTML='';
      els.searchResults.hidden=true;
      els.searchResults.style.display='none';
      els.search.setAttribute('aria-expanded','false');
      return;
    }
    const matches=deliveryMatches(tokens,20);
    els.searchResults.innerHTML=matches.length
      ?matches.map(c=>`<button type="button" class="delivery-search-result" role="option" data-qr="${esc(c.qr_id)}">${deliveryOptionInfo(c)}</button>`).join('')
      :'<div class="delivery-search-empty" role="status">Aucun chariot disponible correspondant. Vérifiez le châssis, le moteur ou le nom du client.</div>';
    // Explicitly reveal the result panel on mobile browsers as well as desktop.
    // The HTML hidden attribute and inherited modal styles can otherwise leave
    // the live results panel collapsed while the input continues accepting text.
    els.searchResults.hidden=false;
    els.searchResults.style.display='grid';
    els.searchResults.style.visibility='visible';
    els.searchResults.style.opacity='1';
    els.search.setAttribute('aria-expanded','true');
  }
  function selectSearchResult(qr){
    const c=getMachine(qr);
    if(!c||(!availableChariots(String(els.form.dataset.edit||'')).some(item=>String(item.qr_id)===String(qr))&&!selectedChariotQrs.includes(String(qr))))return;
    if(!selectedChariotQrs.includes(String(qr)))selectedChariotQrs.push(String(qr));
    renderSelectedChariots();renderDeliveryChariotOptions();
    const visibleInput=document.getElementById('deliveryChariotSearch');
    const optionsList=document.getElementById('deliveryChariotOptions');
    if(visibleInput){
      visibleInput.value='';
      visibleInput.setAttribute('aria-expanded','false');
    }
    if(optionsList)optionsList.hidden=true;
    els.search.value='';
    els.searchResults.innerHTML='';
    els.searchResults.hidden=true;
    els.search.setAttribute('aria-expanded','false');
    els.chariot.dispatchEvent(new Event('change',{bubbles:true}));
  }
  els.searchResults?.addEventListener('click',e=>{
    const button=e.target.closest('[data-qr]');
    if(button)selectSearchResult(button.dataset.qr);
  });
  // Collapse the search suggestions when the user taps anywhere outside
  // the search field/results, or presses Escape. Focusing the field reopens it.
  function collapseDeliverySearchResults(){
    if(!els.searchResults||!els.search)return;
    els.searchResults.hidden=true;
    els.searchResults.style.display='none';
    els.search.setAttribute('aria-expanded','false');
  }
  document.addEventListener('click',e=>{
    if(!e.target.closest('#deliverySearch')&&
       !e.target.closest('#deliverySearchResults')&&
       !e.target.closest('#clearDeliverySearch')){
      collapseDeliverySearchResults();
    }
  });
  els.search?.addEventListener('keydown',e=>{
    if(e.key==='Escape'){
      collapseDeliverySearchResults();
      els.search.blur();
    }
  });
  els.search?.addEventListener('focus',()=>renderSearchResults({showSuggestions:true}));

  function weekPlans(){const a=localDateISO(weekStart),b=localDateISO(addDays(weekStart,5));return plans.filter(p=>p.date>=a&&p.date<=b)}
  function renderStats(){const today=localDateISO(new Date());els.todayCount.textContent=plans.filter(p=>p.date===today).length;els.weekCount.textContent=weekPlans().length;els.plannedCount.textContent=plans.length}
  function renderWeek(){const dates=Array.from({length:6},(_,i)=>addDays(weekStart,i));els.range.textContent=`Semaine du ${dates[0].toLocaleDateString('fr-FR',{day:'2-digit',month:'long'})} au ${dates[5].toLocaleDateString('fr-FR',{day:'2-digit',month:'long',year:'numeric'})}`;els.week.innerHTML=dates.map(d=>{const iso=localDateISO(d);const dayPlans=plans.filter(p=>p.date===iso);const n=dayPlans.length;const delivered=dayPlans.filter(p=>isDelivered(getMachine(p.qr))).length;return `<button type="button" class="delivery-day" data-date="${iso}"><div class="dow">${esc(d.toLocaleDateString('fr-FR',{weekday:'long'}))}</div><div class="date">${esc(d.toLocaleDateString('fr-FR',{day:'2-digit',month:'short'}))}</div><div class="num">${n} livraison${n!==1?'s':''}</div><div class="delivered-num">${delivered} chariot${delivered!==1?'s':''} livré${delivered!==1?'s':''}</div></button>`}).join('');els.week.querySelectorAll('[data-date]').forEach(b=>{b.classList.toggle('active',b.dataset.date===selectedDate);b.onclick=()=>{selectedDate=b.dataset.date;setViewMode('day');renderWeek();renderList()};if(isAdmin()){b.addEventListener('dragover',e=>{e.preventDefault();b.classList.add('delivery-day-drop-target');if(e.dataTransfer)e.dataTransfer.dropEffect='move'});b.addEventListener('dragleave',()=>b.classList.remove('delivery-day-drop-target'));b.addEventListener('drop',async e=>{e.preventDefault();b.classList.remove('delivery-day-drop-target');const id=e.dataTransfer?.getData('text/sbi-plan-id')||'';if(id)await movePlanToDate(id,b.dataset.date)})}})}
  function renderList(){
    view.write({day:selectedDate,mode:viewMode,search:els.planSearch?.value,from:els.planDateFrom?.value,to:els.planDateTo?.value});
    const today=localDateISO(new Date());
    let rows=[];
    let emptyMessage='';
    let summary='';
    if(viewMode==='late'){
      rows=plans.filter(p=>p.date<today&&getMachine(p.qr)&&!isDelivered(getMachine(p.qr))).sort((a,b)=>a.date.localeCompare(b.date));
      emptyMessage='Aucune livraison en retard.';
    }else if(viewMode==='today'){
      rows=plans.filter(p=>p.date===today).sort((a,b)=>(a.time||'99:99').localeCompare(b.time||'99:99'));
      emptyMessage=`Aucune livraison planifiée pour aujourd'hui.`;
    }else if(viewMode==='upcoming'){
      rows=plans.filter(p=>String(p.date)>=today&&!isDelivered(getMachine(p.qr))).sort((a,b)=>String(a.date+' '+(a.time||'99:99')).localeCompare(String(b.date+' '+(b.time||'99:99'))));
      if(rows.length){const first=rows[0], c=getMachine(first.qr);summary=`<div class="delivery-next-summary"><div><strong>Prochaine livraison</strong><div><span>${esc(formatLong(first.date))}${first.time?' • '+esc(first.time):''}</span></div></div><div><strong>${esc(c?.chassis||first.qr||'Chariot')}</strong><div><span>${esc(first.destination||'Destination non définie')}${first.driver?' · '+esc(first.driver):''}</span></div></div></div>`}
      emptyMessage='Aucune livraison à venir dans le planning.';
    }else{
      rows=plans.filter(p=>p.date===selectedDate).sort((a,b)=>(a.time||'99:99').localeCompare(b.time||'99:99'));
      emptyMessage=`Aucune livraison planifiée pour ${esc(formatLong(selectedDate))}.`;
    }
    const planningQuery=String(els.planSearch?.value||'').trim();
    const dateFrom=String(els.planDateFrom?.value||'').trim();
    const dateTo=String(els.planDateTo?.value||'').trim();
    const filterTokens=searchTokens(planningQuery);
    const planningFiltersActive=!!(filterTokens.length||dateFrom||dateTo);
    if(planningFiltersActive){
      if(dateFrom&&dateTo&&dateFrom>dateTo){
        rows=[];
        summary='<div class="delivery-search-summary delivery-search-invalid" role="status">La date « Date du » doit être antérieure ou égale à « Date au ».</div>';
        emptyMessage='Corrigez la période de recherche.';
      }else{
        rows=(['late','upcoming'].includes(viewMode)?rows:plans).filter(p=>{
          const planDate=String(p.date||'').slice(0,10);
          if(dateFrom&&planDate<dateFrom)return false;
          if(dateTo&&planDate>dateTo)return false;
          if(!filterTokens.length)return true;
          const c=getMachine(p.qr);
          const searchable=norm([p.date,p.time,p.driver,p.destination,p.note,p.qr,...Object.values(c||{})].filter(v=>v!==null&&v!==undefined).map(String).join(' '));
          return filterTokens.every(token=>searchable.includes(token));
        }).sort((a,b)=>String(a.date+' '+(a.time||'99:99')).localeCompare(String(b.date+' '+(b.time||'99:99'))));
        const dateLabel=dateFrom&&dateTo?`${formatLong(dateFrom)} — ${formatLong(dateTo)}`:dateFrom?`À partir du ${formatLong(dateFrom)}`:dateTo?`Jusqu’au ${formatLong(dateTo)}`:'';
        const criteria=[planningQuery?`« ${esc(planningQuery)} »`: '',dateLabel?`Période : ${esc(dateLabel)}`:''].filter(Boolean).join(' · ');
        summary=`<div class="delivery-search-summary" role="status"><strong>${rows.length} résultat${rows.length!==1?'s':''}</strong><span> Recherche dans le planning${criteria?' · '+criteria:''}</span></div>`;
        emptyMessage='Aucune livraison ne correspond à votre recherche.';
      }
    }
    const admin=isAdmin();
    visiblePlans=rows;
    els.list.innerHTML=summary+(rows.length?rows.map((p,index)=>{const c=getMachine(p.qr);const isNearest=!planningFiltersActive&&viewMode==='upcoming'&&index===0;const actionHtml=admin&&!isDelivered(c)?`<div class="delivery-actions">${eligible(p)?'<label class="sbi-select-plan"><input type="checkbox" data-select-plan="'+esc(p.id)+'" '+(selection.has(p.id)?'checked':'')+'> Sélectionner</label>':''}<button class="btn light delivery-move-btn" type="button" data-move-plan="${esc(p.id)}" aria-label="Déplacer la livraison">Déplacer</button>${eligible(p)?`<button class="btn deliver-plan-btn" type="button" data-deliver-plan="${esc(p.qr)}" data-plan-id="${esc(p.id)}">Livrer</button>`:''}<button class="btn light" type="button" data-mission="${esc(p.id)}">Ordre de mission</button><button class="btn light" type="button" data-edit="${esc(p.id)}">Modifier</button><button class="btn light" type="button" data-delete="${esc(p.id)}">Supprimer</button></div>`:`<div class="delivery-actions delivery-readonly-label"><span class="badge">Lecture seule</span></div>`;return `<div class="delivery-row delivery-row-clickable ${isNearest?'delivery-list-nearest':''} ${admin?'':'delivery-row-readonly'}" draggable="${admin&&!isDelivered(c)?'true':'false'}" data-plan-row-id="${esc(p.id)}" title="${admin?'Cliquer sur les informations du chariot pour ouvrir sa fiche • Cliquer ailleurs pour modifier la livraison • Glisser vers un autre jour ou utiliser « Déplacer »':'Consultation du planning (lecture seule)'}"><div class="delivery-time"><span class="delivery-drag-hint" aria-hidden="true">${admin?'↕':'•'}</span>${esc(p.time||'—')}</div><a class="delivery-main delivery-chariot-card-link" href="chariot.html?id=${encodeURIComponent(c?.qr_id||p.qr||'')}&amp;from=planning" aria-label="Ouvrir la fiche du chariot ${esc(c?.chassis||p.qr||'Chariot')}"><div class="delivery-title">${esc(c?.chassis||p.qr||'Chariot')}</div>${planInfo(p,c)}<div class="delivery-meta">${esc(c?.engine||'—')} · ${esc(fmtCapacity(c?.capacity))} · ${esc(c?.client||'Sans client')}</div><div class="delivery-meta"><strong>Couleur :</strong> ${esc(c?.color||'—')}</div>${p.driver?`<div class="delivery-meta"><strong>Chauffeur :</strong> ${esc(p.driver)}</div>`:''}${p.destination?`<div class="delivery-meta"><strong>Destination :</strong> ${esc(p.destination)}</div>`:''}${p.note?`<div class="delivery-meta">${esc(p.note)}</div>`:''}</a>${actionHtml}</div>`}).join(''):`<div class="delivery-empty">${emptyMessage}</div>`);
    syncSelection();
    els.list.querySelectorAll('[data-select-plan]').forEach(box=>box.onchange=()=>{
      if(sending)return syncSelection();
      const p=visiblePlans.find(p=>p.id===box.dataset.selectPlan);
      if(!p||!eligible(p))return renderList();
      if(box.checked)selection.set(p.id,signature(p));else selection.delete(p.id);
      syncSelection();
    });
    els.list.querySelectorAll('[data-plan-row-id]').forEach(row=>{if(admin&&row.draggable){row.addEventListener('click',e=>{if(e.target.closest('a,button,label,input,select,textarea'))return;openEdit(row.dataset.planRowId)});row.addEventListener('dragstart',e=>{if(e.dataTransfer){e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/sbi-plan-id',row.dataset.planRowId);e.dataTransfer.setData('text/plain',row.dataset.planRowId)}row.classList.add('delivery-row-dragging')});row.addEventListener('dragend',()=>{row.classList.remove('delivery-row-dragging');els.week.querySelectorAll('.delivery-day-drop-target').forEach(d=>d.classList.remove('delivery-day-drop-target'))})}});
    // Delegate action clicks from the list container so buttons continue working
    // after every re-render and on rows loaded from Agenda synchronization.
    els.list.onclick=e=>{
      const mission=e.target.closest('[data-mission]');
      if(mission){
        const plan=plans.find(p=>String(p.id)===mission.dataset.mission);
        if(plan&&requireAdmin())openMissionOrder(plan,getMachine(plan.qr));
        return;
      }
      const editButton=e.target.closest('[data-edit]');
      if(editButton){e.preventDefault();e.stopPropagation();if(!requireAdmin())return;openEdit(editButton.dataset.edit);return}
      const deleteButton=e.target.closest('[data-delete]');
      if(deleteButton){e.preventDefault();e.stopPropagation();if(!requireAdmin())return;removePlan(deleteButton.dataset.delete);return}
      const deliverButton=e.target.closest('[data-deliver-plan]');
      if(deliverButton){e.preventDefault();e.stopPropagation();deliverPlanned(deliverButton.dataset.deliverPlan,deliverButton.dataset.planId);return}
      const moveButton=e.target.closest('[data-move-plan]');
      if(moveButton){e.preventDefault();e.stopPropagation();if(!requireAdmin())return;openMovePicker(moveButton.dataset.movePlan)}
    };
    renderStats();
    const lateButton=document.querySelector('[data-view-mode="late"]');
    if(lateButton)lateButton.textContent='En retard ('+plans.filter(p=>p.date<today&&getMachine(p.qr)&&!isDelivered(getMachine(p.qr))).length+')';
  }
  function setViewMode(mode){viewMode=['day','today','upcoming','late'].includes(mode)?mode:'day';document.querySelectorAll('#deliveryViewFilters [data-view-mode]').forEach(b=>{b.classList.toggle('active',b.dataset.viewMode===viewMode);b.setAttribute('aria-pressed',b.dataset.viewMode===viewMode?'true':'false')});if(viewMode==='today'){selectedDate=localDateISO(new Date());weekStart=startOfWeek(new Date());renderWeek()}renderList()}

  function openMovePicker(id){
    if(!requireAdmin())return;
    const p=plans.find(x=>String(x.id)===String(id));
    if(!p)return;
    const currentDate=String(p.date||'');
    const dates=Array.from({length:6},(_,i)=>addDays(weekStart,i));
    const overlay=document.createElement('div');
    overlay.className='delivery-move-overlay';
    overlay.innerHTML=`<div class="delivery-move-dialog" role="dialog" aria-modal="true" aria-labelledby="deliveryMoveTitle"><div class="delivery-move-head"><div><h2 id="deliveryMoveTitle">Déplacer la livraison</h2><div class="sub">${esc(getMachine(p.qr)?.chassis||p.qr||'Chariot')}</div></div><button type="button" class="delivery-move-close" aria-label="Fermer">×</button></div><div class="delivery-move-days">${dates.map(d=>{const iso=localDateISO(d),active=iso===currentDate;const count=plans.filter(x=>x.date===iso).length;return `<button type="button" class="delivery-move-day ${active?'active':''}" data-move-date="${iso}"><strong>${esc(d.toLocaleDateString('fr-FR',{weekday:'long'}))}</strong><span>${esc(d.toLocaleDateString('fr-FR',{day:'2-digit',month:'short'}))}</span><small>${count} livraison${count!==1?'s':''}</small></button>`}).join('')}</div><div class="delivery-move-footer"><button type="button" class="btn light" data-move-cancel>Annuler</button></div></div>`;
    document.body.appendChild(overlay);
    const close=()=>{overlay.remove()};
    overlay.addEventListener('click',e=>{if(e.target===overlay)close()});
    overlay.querySelector('.delivery-move-close')?.addEventListener('click',close);
    overlay.querySelector('[data-move-cancel]')?.addEventListener('click',close);
    overlay.querySelectorAll('[data-move-date]').forEach(btn=>btn.addEventListener('click',async()=>{const date=btn.dataset.moveDate;if(!date||date===currentDate){close();return}close();await movePlanToDate(id,date)}));
    setTimeout(()=>overlay.querySelector(`[data-move-date="${CSS.escape(currentDate)}"]`)?.focus(),20);
  }
  async function movePlanToDate(id,newDate){if(!requireAdmin()||isDelivered(getMachine(plans.find(p=>p.id===id)?.qr)))return;const p=plans.find(x=>String(x.id)===String(id));if(!p||!newDate||String(p.date)===String(newDate))return;planningLocalMutationUntil=Date.now()+4000;const c=getMachine(p.qr);const payload={groupId:p.groupId,source:p.source,agendaId:p.agendaId,id:String(p.id),qr:String(p.qr),date:String(newDate),time:String(p.time||''),driver:String(p.driver||''),destination:String(p.destination||''),note:String(p.note||'')};const oldDate=String(p.date||'');const label=c?.chassis||p.qr;if(!confirm(`Déplacer la livraison ${label} du ${formatLong(oldDate)} au ${formatLong(newDate)} ?`))return;const now=new Date().toISOString();const {error}=await supabaseClient.from('maintenance').insert({qr_id:p.qr,date:newDate,technicien:getUserDisplayName(),type:'Planification livraison',travaux:JSON.stringify(payload),created_by:currentUser?.id||null});if(error){alert('Erreur : '+friendlySupabaseError(error));return}try{await supabaseClient.from('maintenance').insert({qr_id:p.qr,date:newDate,technicien:getUserDisplayName(),type:'Modification planification livraison',travaux:`Date : ${oldDate||'—'} → ${newDate}`,created_by:currentUser?.id||null})}catch(e){console.warn('Historique déplacement non enregistré',e)}try{await loadDeliveryPlans()}catch(e){}syncPlans(DELIVERY_PLANS);selectedDate=newDate;weekStart=startOfWeek(parseDate(newDate));renderWeek();renderList();toastPlanning(`Livraison ${label} déplacée au ${formatLong(newDate)}`)}
  async function deliverPlanned(qr,id){
    const plan=visiblePlans.find(p=>p.qr===qr&&p.id===id);
    if(plan&&eligible(plan)&&!sending&&await sbiSingleStep(getMachine(qr),'deliver',plan)){
      syncPlans(DELIVERY_PLANS);renderWeek();renderList();
      if(!window.sbiPrintRedirect)toastPlanning('Livraison confirmée.');
    }
  }
  function fillDeliverySuggestions(){const drivers=[...new Set(plans.map(p=>String(p.driver||'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'fr'));const destinations=[...new Set(plans.map(p=>String(p.destination||'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'fr'));if(els.driverOptions)els.driverOptions.innerHTML=drivers.map(v=>`<option value="${esc(v)}"></option>`).join('');if(els.destinationOptions)els.destinationOptions.innerHTML=destinations.map(v=>`<option value="${esc(v)}"></option>`).join('')}
  await Promise.all([loadDeliveryDrivers(),loadDeliveryForecasts()]);
  els.manageDrivers?.addEventListener('click',openDriverManager);
  els.closeDriverManager?.addEventListener('click',closeDriverManager);
  els.doneDriverManager?.addEventListener('click',closeDriverManager);
  els.driverManager?.addEventListener('click',event=>{if(event.target===els.driverManager)closeDriverManager()});
  els.driverAddForm?.addEventListener('submit',async event=>{event.preventDefault();if(!requireAdmin())return;const input=els.newDriverName,name=String(input?.value||'').trim().replace(/\s+/g,' ').toLocaleUpperCase('fr');if(!name){input?.focus();return}if(deliveryDrivers.some(x=>x.toLocaleLowerCase('fr')===name.toLocaleLowerCase('fr'))){alert('Ce chauffeur existe déjà.');input?.focus();return}const next=[...deliveryDrivers,name];if(await persistDriverNames(next,'')){input.value='';editingDriverIndex=-1;renderDriverManager();input.focus()}});
  els.driverList?.addEventListener('click',async event=>{const button=event.target.closest('button');if(!button)return;
    if(button.hasAttribute('data-edit-driver')){if(!driverConfigReady)return;editingDriverIndex=Number(button.dataset.editDriver);renderDriverManager();els.driverList.querySelector('[data-driver-edit-input]')?.focus();return}
    if(button.hasAttribute('data-cancel-driver-edit')){editingDriverIndex=-1;renderDriverManager();return}
    if(button.hasAttribute('data-save-driver')){if(!driverConfigReady)return;const index=Number(button.dataset.saveDriver),input=els.driverList.querySelector('[data-driver-edit-input]'),name=String(input?.value||'').trim().replace(/\s+/g,' ').toLocaleUpperCase('fr');if(!name){alert('Saisissez un nom de chauffeur.');input?.focus();return}if(deliveryDrivers.some((x,i)=>i!==index&&x.toLocaleLowerCase('fr')===name.toLocaleLowerCase('fr'))){alert('Ce chauffeur existe déjà.');input?.focus();return}const oldName=deliveryDrivers[index],next=[...deliveryDrivers];next[index]=name;const preferred=els.driver.value===oldName?name:els.driver.value;if(await persistDriverNames(next,preferred)){editingDriverIndex=-1;renderDriverManager()}return}
    if(button.hasAttribute('data-delete-driver')){if(!driverConfigReady)return;const index=Number(button.dataset.deleteDriver),name=deliveryDrivers[index];if(!name||!confirm(`Supprimer le chauffeur « ${name} » de la liste ? Les livraisons déjà enregistrées ne seront pas modifiées.`))return;const next=deliveryDrivers.filter((_,i)=>i!==index),preferred=els.driver.value===name?'':els.driver.value;if(await persistDriverNames(next,preferred)){editingDriverIndex=-1;renderDriverManager()}}
  });
  function updateNoteCount(){if(els.noteCount&&els.note)els.noteCount.textContent=`${els.note.value.length}/200`}
  function setSelectValue(select,value,labelPrefix=''){
    if(!select)return;
    const v=String(value||'');
    if(!v){select.value='';return}
    const exists=Array.from(select.options||[]).some(o=>String(o.value)===v);
    if(!exists){const opt=document.createElement('option');opt.value=v;opt.textContent=labelPrefix?`${labelPrefix} : ${v}`:v;select.appendChild(opt)}
    select.value=v;
  }
  // A planned forklift may no longer be in the general availability list
  // (for example, its status/location changed after planning). Keep it in the
  // edit form so the existing delivery's forklift is always visible/selected.
  function selectPlannedChariot(qr){
    const id=String(qr||'').trim();
    if(!id||!els.chariot)return;
    const c=getMachine(id);
    let option=Array.from(els.chariot.options||[]).find(o=>String(o.value)===id);
    if(!option){
      option=document.createElement('option');
      option.value=id;
      option.textContent=c
        ? `${c.chassis||c.qr_id||id} · ${c.engine||'—'} · ${fmtCapacity(c.capacity)||'—'} · Chariot planifié`
        : `Chariot planifié · ${id}`;
      els.chariot.appendChild(option);
    }
    els.chariot.value=id;
    // The visible searchable input is separate from the hidden select; keep both in sync
    // when opening an existing delivery for editing.
    const searchInput=document.getElementById('deliveryChariotSearch');
    const optionsList=document.getElementById('deliveryChariotOptions');
    if(searchInput){
      searchInput.value=c
        ? `${c.chassis||c.qr_id||id} · ${c.engine_number||'—'} · ${c.engine||'—'} · ${fmtCapacity(c.capacity)||'—'} · ${c.client||'Sans client'}`
        : `Chariot planifié · ${id}`;
      searchInput.setAttribute('aria-expanded','false');
    }
    if(optionsList)optionsList.hidden=true;
  }
  function openModal(date=selectedDate,qr=''){
    if(!requireAdmin())return;
    window.sbiDraftBoundary?.();
    // A new delivery must never inherit the previous chariot/search selection.
    els.form.dataset.edit='';
    selectedChariotQrs=[];
    const chariotSearch=document.getElementById('deliveryChariotSearch');
    const chariotOptions=document.getElementById('deliveryChariotOptions');
    if(chariotSearch){chariotSearch.value='';chariotSearch.setAttribute('aria-expanded','false')}
    if(chariotOptions)chariotOptions.hidden=true;
    const selectedBox=document.getElementById('deliverySelectedChariots');
    if(selectedBox)selectedBox.innerHTML='';
    els.chariot.value='';
    refreshChariotOptions();
    fillDeliverySuggestions();
    els.date.value=date;
    els.time.value='';
    els.driver.value='';
    els.destination.value='';
    els.note.value='';
    updateNoteCount();
    if(qr&&availableChariots().some(c=>String(c.qr_id)===String(qr))){selectPlannedChariot(qr);selectedChariotQrs=[String(qr)]}
    renderSelectedChariots();
    renderDeliveryChariotOptions();
    els.search.value='';
    els.searchResults.innerHTML='';
    els.searchResults.hidden=true;
    els.searchResults.style.display='none';
    els.modal.classList.remove('hidden');
    setTimeout(()=>els.search.focus(),20);
  }
  function openEdit(id){if(!requireAdmin())return;window.sbiDraftBoundary?.();const p=plans.find(x=>String(x.id)===String(id));if(!p){console.warn('Livraison à modifier introuvable',id,plans.map(x=>x.id));alert('Cette livraison n’a pas été retrouvée dans le planning. Actualisez la page et réessayez.');return}try{refreshChariotOptions(id);selectedChariotQrs=[String(p.qr)];selectPlannedChariot(p.qr);els.form.dataset.edit=String(id);renderSelectedChariots();renderDeliveryChariotOptions();fillDeliverySuggestions();els.date.value=String(p.date||'');els.time.value=p.time||'';els.note.value=p.note||'';updateNoteCount();setSelectValue(els.driver,p.driver,'Ancien chauffeur');setSelectValue(els.destination,p.destination,'Ancienne destination');els.search.value='';els.searchResults.innerHTML='';els.modal.classList.remove('hidden');setTimeout(()=>els.date.focus(),20)}catch(error){console.error('Ouverture de la modification impossible',error);alert('Impossible d’ouvrir la modification : '+friendlySupabaseError(error))}}
  function closeModal(){els.modal.classList.add('hidden');els.form.dataset.edit=''}
  async function refreshFromServer({remoteEvent=false}={}){if(refreshBusy||document.visibilityState==='hidden'||sbiHasFocusedEditor()||sbiHasActiveInventory())return;refreshBusy=true;try{const beforeItems=[...plans];const remote=await loadDeliveryPlans();const changedIds=changedPlanningIds(beforeItems,remote);if(changedIds.length){syncPlans(remote);renderWeek();renderList();highlightPlanningRows(changedIds);if(remoteEvent&&Date.now()>planningLocalMutationUntil){const changed=changedIds.map(id=>remote.find(p=>String(p.id)===String(id))||beforeItems.find(p=>String(p.id)===String(id))).find(Boolean);const c=changed?getMachine(changed.qr):null;const label=c?.chassis||changed?.qr||'une livraison';toastPlanning(`Planning mis à jour en temps réel : ${label}`)}}}catch(e){console.warn('Actualisation planning',e)}finally{refreshBusy=false}}
  function toastPlanning(message){let box=document.getElementById('planningToast');if(!box){box=document.createElement('div');box.id='planningToast';box.className='card-action-toast';document.body.appendChild(box)}box.textContent=message;box.classList.add('show');clearTimeout(window.__planningToastTimer);window.__planningToastTimer=setTimeout(()=>box.classList.remove('show'),3200)}
  async function removePlan(id){if(!requireAdmin())return;if(!confirm('Supprimer cette livraison du planning ?'))return;planningLocalMutationUntil=Date.now()+4000;const p=plans.find(x=>x.id===id);if(!p)return;const payload={id:p.id,qr:p.qr,date:p.date,time:p.time||'',note:p.note||''};const {error}=await supabaseClient.from('maintenance').insert({qr_id:p.qr,date:p.date,technicien:getUserDisplayName(),type:'Annulation planification livraison',travaux:JSON.stringify(payload),created_by:currentUser?.id||null});if(error){alert('Erreur : '+friendlySupabaseError(error));return}try{await loadDeliveryPlans()}catch(e){}syncPlans(DELIVERY_PLANS);renderWeek();renderList()}
  els.form.onsubmit=async e=>{
    e.preventDefault();
    if(planSaveBusy||!requireAdmin())return;
    const draft=window.sbiDraftCheckpoint?.('deliveryForm');
    planSaveBusy=true;
    const submitButton=els.form.querySelector('button[type="submit"],input[type="submit"]');
    const previousSubmitText=submitButton?.textContent||'';
    if(submitButton){submitButton.disabled=true;submitButton.textContent='Enregistrement…'}
    try{
      const selectedQrs=[...new Set(selectedChariotQrs.map(q=>String(q||'').trim()).filter(Boolean))];
      const qr=selectedQrs[0]||String(els.chariot.value||'').trim();
      if(qr&&!selectedQrs.includes(qr))selectedQrs.unshift(qr);
      const date=els.date.value||localDateISO(new Date());
      const time=els.time.value||'';
      const driver=els.driver.value.trim();
      const destination=els.destination.value.trim();
      const note=els.note.value.trim();
      if(!selectedQrs.length){alert('Veuillez sélectionner au moins un chariot.');return}
      const edit=String(els.form.dataset.edit||'');
      for(const selectedQr of selectedQrs){
        const machine=getMachine(selectedQr);
        if(!machine){alert('Chariot introuvable : '+selectedQr+'. Actualisez la page puis réessayez.');return}
        if(isDelivered(machine)){alert('Le chariot '+(machine.chassis||selectedQr)+' est déjà livré et ne peut pas être planifié.');return}
        const duplicate=plans.some(p=>String(p.qr)===selectedQr&&String(p.id)!==edit);
        if(duplicate){alert('Le chariot '+(machine.chassis||selectedQr)+' est déjà planifié pour une livraison.');return}
      }
      planningLocalMutationUntil=Date.now()+4000;
      const logicalId=edit||('dp_'+Date.now()+'_'+Math.random().toString(36).slice(2,8));
      const previous=edit?plans.find(x=>String(x.id)===edit):null;
      const payload={id:logicalId,qr,date:String(date),time:String(time||''),driver:String(driver||''),destination:String(destination||''),note:String(note||''),...(previous?.source==='agenda-planning'?{source:previous.source,agendaId:previous.agendaId}: {})};
      let planHistory='';
      if(previous){
        const changed=[];
        for(const [k,label] of [['date','Date'],['time','Heure'],['driver','Chauffeur'],['destination','Destination'],['note','Note']]){
          const a=String(previous[k]||''),b=String(payload[k]||'');
          if(a!==b)changed.push(`${label} : ${a||'—'} → ${b||'—'}`);
        }
        planHistory=changed.join(' • ');
      }
      const groupId=previous?.groupId||('dg_'+Date.now()+'_'+Math.random().toString(36).slice(2,10));
      const savedPayloads=selectedQrs.map((selectedQr,index)=>({
        ...payload,id:index===0?logicalId:logicalId+'_'+index,qr:selectedQr,groupId
      }));
      const result=await supabaseClient.from('maintenance').insert(savedPayloads.map(item=>({
        qr_id:item.qr,date,technicien:getUserDisplayName(),type:'Planification livraison',
        travaux:JSON.stringify(item),created_by:currentUser?.id||null
      })));
      if(result.error){
        alert('Planification impossible : '+friendlySupabaseError(result.error)+'\nAucune modification de cette sélection n’a été enregistrée.');
        return;
      }
      if(edit&&previous?.source==='agenda-planning'&&previous.agendaId){
        // Update the Agenda's own logical record as well, so both pages stay in sync.
        try{
          const agendaRows=await readSbiScheduleEvents(['Agenda opérationnelle']);
          const matching=(agendaRows||[]).map(row=>{try{return {row,item:JSON.parse(String(row.travaux||'{}'))}}catch(_){return null}}).filter(Boolean).filter(x=>String(x.item.id)===String(previous.agendaId)).pop();
          if(matching){
            const agendaItem={...matching.item,date:String(date),time:String(time||''),driver:String(driver||''),destination:String(destination||''),notes:String(note||'')};
            const {error:agendaWriteError}=await supabaseClient.from('maintenance').insert({qr_id:'SYSTEM',date:String(date),technicien:getUserDisplayName(),type:'Agenda opérationnelle',travaux:JSON.stringify(agendaItem),created_by:currentUser?.id||matching.row.created_by||null});
            if(agendaWriteError)throw agendaWriteError;
          }else console.warn('Original Agenda activity not found for delivery',previous.agendaId);
        }catch(agendaSyncError){console.warn('Synchronisation vers Agenda impossible',agendaSyncError);alert('La livraison a été modifiée dans Planning, mais la mise à jour de l’Agenda a échoué : '+friendlySupabaseError(agendaSyncError))}
      }
      if(edit&&planHistory){
        try{
          const {error:historyError}=await supabaseClient.from('maintenance').insert({
            qr_id:qr,date,technicien:getUserDisplayName(),type:'Modification planification livraison',
            travaux:planHistory,created_by:currentUser?.id||null
          });
          if(historyError)console.warn('Historique modification planification non enregistré',historyError);
        }catch(historyError){console.warn('Historique modification planification non enregistré',historyError)}
      }
      // Update the screen from the successful insert response path without waiting
      // for a second full planning query. Refresh shared data in the background.
      if(edit)plans=plans.filter(p=>String(p.id)!==edit);
      plans=[...plans,...savedPayloads];
      syncPlans(plans);
      loadDeliveryPlans().then(remote=>{
        syncPlans(remote);
        renderWeek();
        renderList();
        refreshChariotOptions();
      }).catch(refreshError=>console.warn('Actualisation du planning en arrière-plan',refreshError));
      window.sbiDraftComplete?.(draft);
      selectedDate=date;
      weekStart=startOfWeek(parseDate(date));
      closeModal();
      refreshChariotOptions();
      renderWeek();
      renderList();
      if(savedPayloads.length>1)toastPlanning(savedPayloads.length+' chariots planifiés pour '+(driver||'le chauffeur sélectionné')+'.');
    }catch(error){
      alert('Erreur lors de l’enregistrement : '+friendlySupabaseError(error));
    }finally{
      planSaveBusy=false;
      if(submitButton){submitButton.disabled=false;submitButton.textContent=previousSubmitText}
    }
  };
  const selection=new Map();
  const groupButton=document.getElementById('deliverAllTodayBtn');
  let visiblePlans=[],sending=false;
  const signature=p=>JSON.stringify([p.eventId,getMachine(p.qr)?.updated_at]);
  const eligible=p=>sbiCanSelect(p,getMachine(p.qr));
  const selectAllReady=document.getElementById('selectAllReady');
  const readyCount=document.getElementById('readyPlanCount');
  selectAllReady?.addEventListener('change',()=>{
    if(sending||!isAdmin())return syncSelection();
    selection.clear();
    if(selectAllReady.checked){
      for(const p of visiblePlans)if(eligible(p))selection.set(p.id,signature(p));
    }
    syncSelection();
  });
  function syncSelection(){
    const ready=isAdmin()?visiblePlans.filter(eligible):[];
    const valid=new Set(ready.filter(p=>selection.get(p.id)===signature(p)).map(p=>p.id));
    for(const id of selection.keys())if(!valid.has(id))selection.delete(id);
    els.list.querySelectorAll('[data-select-plan]').forEach(box=>{
      box.checked=selection.has(box.dataset.selectPlan);
      box.disabled=sending;
    });
    if(selectAllReady){
      selectAllReady.closest('.sbi-select-ready').hidden=!isAdmin()||!visiblePlans.length;
      selectAllReady.disabled=sending||!ready.length;
      selectAllReady.checked=ready.length>0&&selection.size===ready.length;
      selectAllReady.indeterminate=selection.size>0&&!selectAllReady.checked;
      readyCount.textContent=ready.length===0?'Aucun chariot prêt à livrer':
        ready.length===1?'1 chariot prêt à livrer':ready.length+' chariots prêts à livrer';
    }
    groupButton.disabled=sending||!selection.size;
    groupButton.textContent=sending?'Enregistrement…':'Livrer la sélection ('+selection.size+')';
  }
  function planInfo(p,c){
    const missing=[!p.driver&&'chauffeur',!p.destination&&'destination',!p.time&&'heure',!c?.client&&'client'].filter(Boolean);
    const done=isDelivered(c);
    const note=done?'Livré le '+formatPlannedDate(c.delivery_date||p.actualDate||p.date)+(p.actualTime?' à '+p.actualTime:''):
      (missing.length?'À compléter · '+missing.join(', '):'');
    return '<div class="delivery-meta"><strong>'+esc(c?.status||'Indisponible')+'</strong> · Prévue le '+esc(formatPlannedDate(p.date))+'</div>'+
      (note?'<div class="sbi-plan-note">'+esc(note)+'</div>':'');
  }
  groupButton.style.display=isAdmin()?'':'none';
  groupButton.onclick=async()=>{
    if(sending||!requireAdminForDelivery())return;
    syncSelection();
    const rows=visiblePlans.filter(p=>selection.has(p.id)&&eligible(p));
    if(!rows.length||rows.length!==selection.size)return;
    const now=new Date(),date=localDateISO(now),time=now.toTimeString().slice(0,5);
    const entries=rows.map(plan=>({c:{...getMachine(plan.qr)},plan,details:{date,time}}));
    const names=entries.map(({c,plan})=>[c.chassis||c.qr_id,c.client,plan.destination,formatPlannedDate(plan.date)].filter(Boolean).join(' · '));
    if(!confirm('Confirmer '+entries.length+' livraison(s) le '+formatLong(date)+' ?\n\n'+names.join('\n')+'\n\nLes dates prévues seront conservées.'))return;
    sending=true;syncSelection();
    try{
      if(await sbiCommitSteps('deliver',entries)){
        selection.clear();syncPlans(DELIVERY_PLANS);renderWeek();renderList();
        toastPlanning(entries.length+' livraison(s) enregistrée(s).');
      }
    }catch(e){alert('Vérifiez le planning avant de réessayer. '+friendlySupabaseError(e))}
    finally{sending=false;syncSelection()}
  };
  if(els.plan){els.plan.style.display=isAdmin()?'':'none'}
  els.cancel.onclick=closeModal;document.querySelectorAll('#deliveryViewFilters [data-view-mode]').forEach(b=>{b.addEventListener('click',()=>setViewMode(b.dataset.viewMode))});els.planSearch?.addEventListener('input',renderList);els.planDateFrom?.addEventListener('change',renderList);els.planDateTo?.addEventListener('change',renderList);els.clearPlanFilters?.addEventListener('click',()=>{if(els.planSearch)els.planSearch.value='';if(els.planDateFrom)els.planDateFrom.value='';if(els.planDateTo)els.planDateTo.value='';renderList();els.planSearch?.focus()});els.close?.addEventListener('click',closeModal);els.clearSearch?.addEventListener('click',()=>{els.search.value='';renderSearchResults();els.search.focus()});els.modal.addEventListener('click',e=>{if(e.target===els.modal)closeModal()});els.search?.addEventListener('input',()=>renderSearchResults());els.search?.addEventListener('search',()=>renderSearchResults());els.chariot?.addEventListener('change',()=>{if(els.search){els.search.value='';els.searchResults.innerHTML='';els.searchResults.hidden=true;els.search.setAttribute('aria-expanded','false')}});els.note?.addEventListener('input',updateNoteCount);document.addEventListener('keydown',e=>{if(e.key!=='Escape')return;if(els.driverManager&&!els.driverManager.classList.contains('hidden')){closeDriverManager();return}if(!els.modal.classList.contains('hidden'))closeModal()});els.plan.onclick=()=>openModal(selectedDate);els.today.onclick=()=>{selectedDate=localDateISO(new Date());weekStart=startOfWeek(new Date());setViewMode('today');renderWeek();renderList()};els.prev.onclick=()=>{weekStart=addDays(weekStart,-7);setViewMode('day');renderWeek();renderList()};els.next.onclick=()=>{weekStart=addDays(weekStart,7);setViewMode('day');renderWeek();renderList()};
  window.addEventListener('focus',refreshFromServer);document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')refreshFromServer()});
  // Realtime makes planning changes visible to every connected user without F5.
  // The 15s refresh remains as a safety fallback for browsers/networks where
  // Supabase Realtime is unavailable.
  const realtimeChannel=startSbiRealtime(({table,payload})=>{
    if(table==='maintenance'&&[payload?.new?.type,payload?.old?.type].includes(forecastType))loadDeliveryForecasts();
    if(document.visibilityState==='hidden')return;
    if(table==='maintenance'&&(payload?.new?.type===DRIVER_CONFIG_TYPE||payload?.old?.type===DRIVER_CONFIG_TYPE)){const actor=String(payload?.new?.created_by||payload?.old?.created_by||'');if(!currentUser?.id||actor!==String(currentUser.id)){loadDeliveryDrivers().then(()=>{if(els.driverManager&&!els.driverManager.classList.contains('hidden'))renderDriverManager()}).catch(e=>console.warn('Actualisation de la liste des chauffeurs',e))}}refreshFromServer({remoteEvent:true})},['maintenance','chariots']);
  setInterval(()=>{if(!sbiHasFocusedEditor()&&!sbiHasActiveInventory())refreshFromServer()},15000);
  renderWeek();setViewMode(query.get('vue')||(sbiReturning()?saved.mode:'day'));
  if(sbiReturning()&&saved.scroll)requestAnimationFrame(()=>scrollTo(0,saved.scroll));
  const requestedQr=new URLSearchParams(location.search).get('qr')||'';
  if(requestedQr&&isAdmin()){
    const target=plans.find(p=>String(p.qr)===String(requestedQr));
    if(target&&!isDelivered(getMachine(requestedQr))){
      selectedDate=String(target.date||selectedDate);
      weekStart=startOfWeek(parseDate(selectedDate));
      renderWeek();renderList();
      setTimeout(()=>openEdit(target.id),40);
    }else if(getMachine(requestedQr)&&!isDelivered(getMachine(requestedQr))){
      setTimeout(()=>openModal(selectedDate,requestedQr),40);
    }
  }
}

async function renderUpcomingDeliveriesFromPlanning(){
  const today=localISODateGlobal(new Date());
  let plans,offline=false;
  try{
    plans=await loadDeliveryPlans();
  }catch(error){
    offline=true; console.warn('Lecture du planning impossible',error);
    plans=readCachedDeliveryPlans().filter(p=>p?.qr&&p.date);
  }

  sbiOverview(plans,offline);
  const getMachine=(qr)=>CHARIOTS.find(x=>String(x.qr_id)===String(qr));
  const upcoming=plans
    .filter(p=>String(p.date)>=today&&!isDelivered(getMachine(p.qr)))
    .sort((a,b)=>String(a.date+' '+(a.time||'99:99')).localeCompare(String(b.date+' '+(b.time||'99:99'))));

  const planned=document.getElementById('plannedKpi');
  if(planned)planned.textContent=String(upcoming.length);

  const el=document.getElementById('dashboardUpcomingTimeline');
  if(!el)return;

  const rows=upcoming.slice(0,4);
  if(!rows.length){
    el.innerHTML='<div class="dash-empty">Aucune livraison à venir dans le planning.</div>';
    return;
  }

  const todayObj=parseLocalDate(today);
  const tomorrowObj=parseLocalDate(today); tomorrowObj.setDate(tomorrowObj.getDate()+1);
  const dayLabel=(iso)=>{
    const d=parseLocalDate(iso);
    if(d.getTime()===todayObj.getTime())return "Aujourd'hui";
    if(d.getTime()===tomorrowObj.getTime())return 'Demain';
    return d.toLocaleDateString('fr-FR',{day:'2-digit',month:'short'}).replace('.', '');
  };

  el.innerHTML=rows.map((p,index)=>{
    const c=getMachine(p.qr);
    const chassis=c?.chassis||c?.qr_id||p.qr;
    const time=String(p.time||'').trim()||'—';
    const destination=String(p.destination||'').trim()||'Destination non définie';
    const client=String(c?.client||'').trim();
    return `<a class="timeline-item" href="planning-livraisons.html?qr=${encodeURIComponent(p.qr)}" title="Ouvrir la modification de cette livraison">\
      <div class="timeline-date"><strong>${esc(time)}</strong><span>${esc(dayLabel(p.date))}</span></div>\
      <div class="timeline-track"><span class="timeline-dot ${index===0?'active':''}"></span>${index<rows.length-1?'<span class="timeline-line"></span>':''}</div>\
      <div class="timeline-main"><div class="timeline-title">${esc(chassis)}</div><div class="timeline-meta">${esc(destination)}${client?' · '+esc(client):''}</div></div>\
      <span class="timeline-status">Prévu</span>\
    </a>`;
  }).join('');
}

// Kept as a compatibility wrapper for older code paths.
function renderProfessionalDashboard(){
  renderUpcomingDeliveriesFromPlanning().catch(e=>console.warn('Rendu dashboard',e));
}


// SBI V67.5 — Global search across forklift records and maintenance/planning history.
async function globalSearchPage(){
  if(!await session())return;
  const els={form:$('#globalSearchForm'),query:$('#globalQuery'),from:$('#globalFrom'),to:$('#globalTo'),statusFilter:$('#globalStatus'),stockFilter:$('#globalStock'),engineFilter:$('#globalEngine'),capacityFilter:$('#globalCapacity'),heightFilter:$('#globalHeight'),mastFilter:$('#globalMast'),clientFilter:$('#globalClient'),sortBy:$('#globalSortBy'),sortOrder:$('#globalSortOrder'),status:$('#globalSearchStatus'),chariots:$('#globalChariotResults'),chariotCount:$('#globalChariotCount'),reset:$('#globalSearchReset'),exportBtn:$('#globalSearchExport')};
  if(!els.form||!els.query)return;
  await loadChariots();
  const params=new URLSearchParams(location.search);
  els.query.value=params.get('q')||'';els.clientFilter.value=params.get('client')||'';els.from.value=params.get('from')||'';els.to.value=params.get('to')||'';if(els.sortBy&&['updated_at','chassis','engine','client','status','stock','capacity'].includes(params.get('sortBy')))els.sortBy.value=params.get('sortBy');if(els.sortOrder&&['asc','desc'].includes(params.get('sortOrder')))els.sortOrder.value=params.get('sortOrder');
  let latestMachines=[];
  const fillSelect=(el,placeholder,key,formatter=v=>v)=>{
    if(!el)return;
    const current=params.get(key)||el.value||'';
    const vals=[...new Set(CHARIOTS.map(c=>String(formatter(c?.[key]??'')||'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'fr',{numeric:true}));
    el.innerHTML=`<option value="">${placeholder}</option>`+vals.map(v=>`<option value="${esc(v)}">${esc(v)}</option>`).join('');
    if(vals.includes(current))el.value=current;
  };
  const stockValue=c=>stockLabel(c?.stock);
  const filterValues=()=>{
    fillSelect(els.statusFilter,'Tous les statuts','status');
    if(els.stockFilter){const vals=[...new Set(CHARIOTS.map(c=>stockValue(c)).filter(v=>v&&v!=='—'))].sort((a,b)=>a.localeCompare(b,'fr',{numeric:true}));const cur=params.get('stock')||'';els.stockFilter.innerHTML='<option value="">Tous les stocks</option>'+vals.map(v=>`<option value="${esc(v)}">${esc(v)}</option>`).join('');if(vals.includes(cur))els.stockFilter.value=cur;}
    fillSelect(els.engineFilter,'Tous les moteurs','engine');
    fillSelect(els.capacityFilter,'Toutes','capacity',fmtCapacity);
    fillSelect(els.heightFilter,'Toutes','lifting_height');
    fillSelect(els.mastFilter,'Tous','mast_type');
  };
  filterValues();
  const dateOnly=v=>String(v||'').slice(0,10);
  const chariotText=c=>Object.entries(c||{}).map(([k,v])=>typeof v==='string'||typeof v==='number'?String(v):'').join(' ');
  const hasTerms=(text,q)=>{const terms=norm(q).split(/\s+/).filter(Boolean);if(!terms.length)return true;const t=norm(text);return terms.every(term=>t.includes(term))};
  // Prefer an exact client-name match when that full name exists; only use
  // partial matching when the entered text is not itself a complete client name.
  const clientNameMatches=(value,query)=>{
    const target=norm(query);
    if(!target)return true;
    const exactClientExists=CHARIOTS.some(c=>norm(c?.client)===target);
    return exactClientExists?norm(value)===target:norm(value).includes(target);
  };
  const dateInRange=(dates,from,to)=>{const valid=dates.map(dateOnly).filter(x=>/^\d{4}-\d{2}-\d{2}$/.test(x));if(!from&&!to)return true;if(!valid.length)return false;return valid.some(d=>(!from||d>=from)&&(!to||d<=to))};
  const rowDates=c=>Object.entries(c||{}).filter(([k,v])=>/(date|_at|timestamp|time)$/i.test(k)&&v).map(([,v])=>v);
  const setLatest=rows=>{latestMachines=rows; if(els.exportBtn)els.exportBtn.disabled=!rows.length};
  function exportCurrentResults(){
    if(!latestMachines.length){alert('Aucun résultat à exporter. Lancez une recherche avec au moins un critère.');return;}
    const headers=['QR ID','N° châssis','N° de série','Couleur','Type de moteur','N° moteur','Capacité','Hauteur de levage','Type de mât','Dimension de fourche','Statut','Stock','Client','Date de livraison','Observations','Créé le','Modifié le'];
    const rows=latestMachines.map(c=>[
      c.qr_id,c.chassis,c.serial_number,c.color,c.engine,c.engine_number,fmtCapacity(c.capacity),c.lifting_height,c.mast_type,c.fork_dimension,c.status,stockLabel(c.stock),displayChariotClient(c),c.delivery_date,c.observations,c.created_at,c.updated_at
    ]);
    const cell=value=>{let text=exportSafeText(value).replace(/\r?\n/g,' ');if(/^[=+@\-]/.test(text))text="'"+text;return '"'+text.replace(/"/g,'""')+'"'};
    const csv='\uFEFF'+headers.map(cell).join(';')+'\r\n'+rows.map(row=>row.map(cell).join(';')).join('\r\n');
    const now=new Date(),stamp=now.getFullYear()+String(now.getMonth()+1).padStart(2,'0')+String(now.getDate()).padStart(2,'0')+'_'+String(now.getHours()).padStart(2,'0')+String(now.getMinutes()).padStart(2,'0');
    exportDownloadBlob(new Blob([csv],{type:'text/csv;charset=utf-8'}),`SBI_recherche_globale_${stamp}.csv`);
  }
  const sortText=(a,b)=>String(a??'').localeCompare(String(b??''),'fr',{numeric:true,sensitivity:'base'});
  const sortDate=c=>{const v=c?.updated_at||c?.created_at||0;const t=Date.parse(v);return Number.isFinite(t)?t:0};
  const sortCapacity=c=>{const raw=String(fmtCapacity(c?.capacity)||c?.capacity||'');const n=parseFloat(raw.replace(',','.'));return Number.isFinite(n)?n:Number.MAX_SAFE_INTEGER};
  function sortMachines(rows){
    const key=els.sortBy?.value||'updated_at';
    const direction=els.sortOrder?.value==='asc'?1:-1;
    return rows.sort((a,b)=>{
      let result=0;
      if(key==='updated_at') result=sortDate(a)-sortDate(b);
      else if(key==='chassis') result=sortText(a.chassis||a.qr_id,b.chassis||b.qr_id);
      else if(key==='engine') result=sortText(a.engine,b.engine);
      else if(key==='client') result=sortText(displayChariotClient(a),displayChariotClient(b));
      else if(key==='status') result=sortText(a.status,b.status);
      else if(key==='stock') result=sortText(stockValue(a),stockValue(b));
      else if(key==='capacity') result=sortCapacity(a)-sortCapacity(b);
      if(result===0) result=sortText(a.chassis||a.qr_id,b.chassis||b.qr_id);
      return result*direction;
    });
  }
  function looksLikeChassisQuery(value){
    const q=String(value||'').trim().toUpperCase();
    // Chassis identifiers are compact and contain at least one digit. Do not restrict
    // this action to the currently common G6 prefix because users may search older IDs.
    return q.length>=3 && /[0-9]/.test(q) && /^[A-Z0-9-]+$/.test(q);
  }
  function renderEmptySearch(q,from,to,anyFilter){
    const value=String(q||'').trim();
    if(looksLikeChassisQuery(value)&&!isAdmin()){
      return '<div class="global-search-empty">Aucun chariot trouvé pour ces critères. La création d’un chariot est réservée à l’administrateur.</div>';
    }
    return '<div class="global-search-empty">Aucun chariot trouvé pour ces critères.</div>';
  }
  function renderChassisCreateAction(query){
    const value=String(query||'').trim().toUpperCase();
    if(!looksLikeChassisQuery(value))return '';
    if(!isAdmin())return '<div class="global-search-empty global-create-permission">Pour créer un chariot avec ce numéro de châssis, connectez-vous avec un compte administrateur.</div>';
    const exists=CHARIOTS.some(c=>normalizeSbiChassis(c.chassis)===normalizeSbiChassis(value));
    const intro=exists
      ? 'Ce numéro de châssis est déjà utilisé. Vous pouvez créer un autre chariot avec ce numéro si le moteur est différent.'
      : 'Aucun châssis correspondant n’a été trouvé. Le numéro sera prérempli dans le formulaire.';
    const label=exists?'Créer un autre chariot avec ce numéro':'Créer un chariot avec ce numéro';
    return '<div class="global-create-card"><div class="global-create-icon">＋</div><div class="global-create-copy"><strong>Création de chariot</strong><p>'+intro+'</p><small>La règle de contrôle des doublons châssis + moteur reste appliquée.</small></div><a class="btn global-create-btn" href="nouveau-chariot.html?chassis='+encodeURIComponent(value)+'">'+label+'</a></div>';
  }
  function render(){
    const q=els.query.value.trim(),from=els.from.value,to=els.to.value;
    const filters={status:els.statusFilter?.value||'',stock:els.stockFilter?.value||'',engine:els.engineFilter?.value||'',capacity:els.capacityFilter?.value||'',height:els.heightFilter?.value||'',mast:els.mastFilter?.value||'',client:els.clientFilter?.value.trim()||''};
    const anyFilter=Object.values(filters).some(Boolean);
    // When the keyword matches a client name, treat it as a client-only search
    // so unrelated matches in chassis, engine, notes, etc. are not shown.
    const queryNorm=norm(q);
    const clientSearchMode=queryNorm.length>=3&&CHARIOTS.some(c=>norm(c?.client).includes(queryNorm));
    const exactClientQuery=clientSearchMode&&CHARIOTS.some(c=>norm(c?.client)===queryNorm);
    if(from&&to&&from>to){setLatest([]);els.status.textContent='La date de début doit être antérieure ou égale à la date de fin.';els.chariots.innerHTML='';els.chariotCount.textContent='0';return}
    if(!q&&!from&&!to&&!anyFilter){setLatest([]);els.status.textContent='Saisissez un mot-clé, choisissez une date ou activez un filtre pour lancer la recherche.';els.chariots.innerHTML='<div class="global-search-empty">Exemples : numéro de châssis, client, moteur, statut ou période.</div>';els.chariotCount.textContent='0';return}
    const machines=CHARIOTS.filter(c=>{
      const keywordMatches=clientSearchMode
        ? (exactClientQuery?norm(c?.client)===queryNorm:norm(c?.client).includes(queryNorm))
        : hasTerms(chariotText(c),q);
      if(!keywordMatches||!dateInRange(rowDates(c),from,to))return false;
      if(filters.client&&!clientNameMatches(c?.client,filters.client))return false;
      if(filters.status&&norm(c.status)!==norm(filters.status))return false;
      if(filters.stock&&stockValue(c)!==filters.stock)return false;
      if(filters.engine&&norm(c.engine)!==norm(filters.engine))return false;
      if(filters.capacity&&String(fmtCapacity(c.capacity)||'')!==String(filters.capacity))return false;
      if(filters.height&&norm(c.lifting_height)!==norm(filters.height))return false;
      if(filters.mast&&norm(c.mast_type)!==norm(filters.mast))return false;
      return true;
    });
    sortMachines(machines);
    setLatest(machines);
    els.chariotCount.textContent=String(machines.length);
    els.chariots.innerHTML=machines.length?renderChariotTable(machines,'search'):renderEmptySearch(q,from,to,anyFilter);
    applySbiFleetColumnVisibility(els.chariots);
    const createAction=renderChassisCreateAction(q);
    if(createAction)els.chariots.insertAdjacentHTML('beforeend',createAction);
    els.status.textContent=`Recherche terminée : ${machines.length} chariot(s).`;
  }
  els.form.addEventListener('submit',e=>{e.preventDefault();render()});
  els.exportBtn?.addEventListener('click',exportCurrentResults);
  [els.query,els.from,els.to,els.statusFilter,els.stockFilter,els.engineFilter,els.capacityFilter,els.heightFilter,els.mastFilter,els.clientFilter,els.sortBy,els.sortOrder].forEach(el=>{el?.addEventListener('input',render);el?.addEventListener('change',render)});
  els.reset?.addEventListener('click',()=>{els.query.value='';els.from.value='';els.to.value='';if(els.clientFilter)els.clientFilter.value='';if(els.sortBy)els.sortBy.value='updated_at';if(els.sortOrder)els.sortOrder.value='desc';[els.statusFilter,els.stockFilter,els.engineFilter,els.capacityFilter,els.heightFilter,els.mastFilter].forEach(el=>{if(el)el.value=''});render();els.query.focus()});
  window.__SBI_CHARIOT_LIST_REFRESH=async()=>{await loadChariots();render()};
  if(params.get('focusDate')==='1')setTimeout(()=>els.from.focus(),80);
  render();
}




function sbiIncompleteRecord(c){
  return sbiMissingFields(c).length>0;
}
const sbiAuditLabels={chassis:'Châssis',serial_number:'Série',engine_number:'N° moteur',engine:'Moteur',client:'Client',capacity:'Capacité',lifting_height:'Hauteur',mast_type:'Mât',fork_dimension:'Fourches',tire_type:'Pneus',color:'Couleur',status:'Statut'};
function sbiMissingFields(c){
  return Object.keys(sbiAuditLabels).filter(k=>!(k==='client'&&normalizeStatus(c.status)==='en stock')&&['','—','-','–','n/a','na','null','undefined','aucun','none'].includes(String(c[k]??'').trim().toLowerCase()));
}
function sbiFleetQuickFilters(){
  const select=$('#statusFilter'),bar=$('#sbiFleetToolbar');
  if(!bar||!select||$('#sxQuick'))return;
  select.add(new Option('Livrés ce mois','month'));
  select.add(new Option('Planifiés','planned'));
  select.add(new Option('Showroom','showroom'));
  select.add(new Option('À contrôler','incomplete'));
  select.add(new Option('Prêts · fiche à compléter','ready-missing'));
  select.add(new Option('Anomalies en attente','issues'));
  const choice=new URLSearchParams(location.search).get('vue');
  if(choice&&[...select.options].some(o=>o.value===choice))select.value=choice;
  const tabs=document.createElement('div');tabs.id='sxQuick';tabs.className='sx-tabs';
  const sync=()=>{for(const b of tabs.children)b.setAttribute('aria-pressed',String(b.value===select.value))};
  for(const [value,label] of [['','Tous'],['issues','Anomalies'],['stock','Disponible'],['planned','Planifié'],['showroom','Showroom'],['incomplete','Contrôle'],['reserved','Réservés'],['preparation','Préparation'],['ready','Prêts'],['delivered','Livrés']]){
    const b=document.createElement('button');b.type='button';b.textContent=label;b.value=value;
    b.onclick=()=>{select.value=value;select.dispatchEvent(new Event('change',{bubbles:true}))};tabs.append(b);
  }
  bar.after(tabs);sync();select.addEventListener('change',sync);$('#clearFilters')?.addEventListener('click',sync);
}
function sbiShortcuts(){
  const box=$('#sbiShortcuts');
  if(!box||!currentUser?.id)return;
  const key='sbi:favorites:'+currentUser.id;
  const allowed=new Map();
  for(const a of document.querySelectorAll('.dash-menu .nav-group a:not(.hidden)')){
    const href=a.getAttribute('href');
    if(href!=='dashboard.html'&&(!a.classList.contains('admin-only-nav')||isAdmin()))allowed.set(href,a.textContent.trim());
  }
  let saved=[];
  try{saved=JSON.parse(localStorage.getItem(key)||'[]').filter(x=>allowed.has(x))}catch{}
  const save=()=>{try{localStorage.setItem(key,JSON.stringify(saved));draw()}catch{alert('Enregistrement local indisponible')}};
  function draw(){
    box.replaceChildren();
    for(const href of saved){
      const a=document.createElement('a');a.href=href;a.textContent='★ '+allowed.get(href);box.append(a);
    }
    const menu=document.createElement('select');menu.setAttribute('aria-label','Modifier les favoris sur cet appareil');
    menu.add(new Option('☆ Mes favoris',''));
    for(const [href,label] of allowed)menu.add(new Option((saved.includes(href)?'Retirer · ':'Ajouter · ')+label,href));
    menu.onchange=()=>{const h=menu.value;if(!h)return;saved=saved.includes(h)?saved.filter(x=>x!==h):[...saved,h];save()};
    box.append(menu);
  }
  draw();
}
async function sbiLoadAgenda(){
  const version=++sbiOverview.request;
  try{
    const rows=await readSbiScheduleEvents(['Agenda opérationnelle']);
    if(version!==sbiOverview.request)return;
    const items=new Map();
    for(const row of rows){
      const p=parseEventPayload(row.travaux);
      if(p?.id)items.set(String(p.id),p);
    }
    sbiOverview.agenda=[...items.values()].filter(p=>p.date&&p.kind&&!p.deleted&&!['Annulée','Reportée'].includes(p.status));
  }catch{sbiOverview.agenda=null}
  sbiOverview();
}
sbiOverview.request=0;
function sbiOverview(plans,offline){
  const root=$('#sxMetrics');if(!root)return;
  if(plans){sbiOverview.plans=plans;sbiOverview.offline=offline}
  sbiRemind();
  if(plans&&!offline&&!window.sbiDriverLoading&&Date.now()-(window.sbiDriverTime||0)>300000){
    window.sbiDriverLoading=true;
    loadSharedDeliveryDriverNames().then(names=>{
      window.sbiHomeDrivers=names;window.sbiDriverTime=Date.now();sbiOverview();
    }).finally(()=>{window.sbiDriverLoading=false});
  }
  if(plans||sbiSnapshot.live!==sbiSnapshot.last){sbiSnapshot();sbiSnapshot.last=sbiSnapshot.live}
  const today=localISODateGlobal(),month=today.slice(0,7);
  const delivered=CHARIOTS.filter(isDelivered);
  const counts=status=>CHARIOTS.filter(c=>normalizeStatus(c.status)===status).length;
  const done=m=>delivered.filter(c=>String(c.delivery_date||'').startsWith(m)).length;
  const metrics=[['Parc total','',CHARIOTS.length],['Disponibles','stock',CHARIOTS.filter(isStock).length],['Réservés','reserved',counts('reserve')],['En préparation','preparation',counts('preparation livraison')],['Prêts à livrer','ready',counts('pret a livrer')],['Livrés ce mois','month',done(month)]];
  root.innerHTML=metrics.map(([label,view,n])=>`<a href="chariots.html?vue=${view}">${label}<b>${n}</b></a>`).join('');
  const agenda=sbiOverview.agenda;
  const months=Array.from({length:6},(_,i)=>new Date(+today.slice(0,4),+today.slice(5,7)-1-i,1));
  $('#sxMonths').innerHTML='<table><thead><tr><th>Mois</th><th>Ajouts</th><th>Modif. production planifiées</th><th>Livrés</th></tr></thead><tbody>'+months.map(d=>{
    const m=localISODateGlobal(d).slice(0,7);
    const created=CHARIOTS.filter(c=>c.created_at&&localISODateGlobal(new Date(c.created_at)).startsWith(m)).length;
    const production=agenda?.filter(p=>p.kind==='modification'&&String(p.date).startsWith(m)).length??'—';
    return '<tr><td>'+d.toLocaleDateString('fr-FR',{month:'short',year:'numeric'})+'</td><td>'+created+'</td><td>'+production+'</td><td>'+done(m)+'</td></tr>';
  }).join('')+'</tbody></table>';
  const fleet=new Map(CHARIOTS.map(c=>[String(c.qr_id),c]));
  const open=(sbiOverview.plans||[]).filter(p=>fleet.has(String(p.qr))&&!isDelivered(fleet.get(String(p.qr)))&&p.date<=today)
    .sort((a,b)=>String(a.date+a.time).localeCompare(String(b.date+b.time)));
  const late=open.filter(p=>p.date<today);
  const missing=CHARIOTS.filter(sbiIncompleteRecord).length;
  const tasks=agenda?.filter(p=>p.date===today&&p.status!=='Prêt / Terminé'&&!open.some(o=>o.agendaId&&String(o.agendaId)===String(p.id)))||[];
  const delivery=p=>`<li><a href="chariot.html?id=${encodeURIComponent(p.qr)}">${esc(p.date===today?p.time||'Aujourd’hui':formatPlannedDate(p.date))} · ${esc(chariotReference(fleet.get(String(p.qr))))}</a></li>`;
  $('#sxTasks').innerHTML=`<strong>Aujourd’hui</strong> · <a href="agenda-planning.html">Agenda</a> · <a href="planning-livraisons.html">Livraisons</a>
    <p>${sbiOverview.plans?open.length-late.length+' livraison(s) aujourd’hui':'Lecture du planning…'} ${sbiOverview.offline?'(hors ligne, données en cache)':''} · <a href="controle-informations.html">${missing} fiche(s) incomplète(s)</a></p>
    ${late.length?'<details><summary>⚠ '+late.length+' livraison(s) en retard</summary><ol>'+late.map(delivery).join('')+'</ol></details>':''}
    <ol>${open.filter(p=>p.date===today).map(delivery).join('')}${tasks.map(t=>'<li><a href="agenda-planning.html">'+esc([t.time,t.title||t.kind,t.chassis].filter(Boolean).join(' · '))+'</a></li>').join('')}</ol>
    ${agenda===null?'Agenda indisponible':''}`;
  if($('#fvHero'))window.SbiFirst?.dashboard({fleet,open,late,today,missing,tasks,agenda,plans:sbiOverview.plans,offline:sbiOverview.offline});
}


function sbiMachinePanel(c){
  const history=$('#historyToggle')?.closest('.card');
  if(!history||!c.id||$('#sxMachine'))return;
  const panel=document.createElement('section');panel.id='sxMachine';panel.className='sx-files';
  panel.innerHTML='<details class="sx-panel"><summary>Parcours de l’engin</summary><div></div></details><details class="sx-panel"><summary>Photos et documents</summary><div></div></details>';
  history.before(panel);
  const [timeline,files]=panel.querySelectorAll('details');
  const load=(el,fn)=>el.ontoggle=async()=>{
    if(!el.open)return;
    const box=el.querySelector('div');box.textContent='Chargement…';
    try{await fn(box)}catch{box.textContent='Lecture impossible. Fermez puis rouvrez pour réessayer.'}
  };
  const folder=String(c.id);
  const bucket=supabaseClient.storage.from('sbi-machines');
  async function list(){
    const rows=[];
    for(;;){
      const {data,error}=await bucket.list(folder,{limit:100,offset:rows.length,sortBy:{column:'name',order:'desc'}});
      if(error)throw error;
      rows.push(...data);if(data.length<100)return rows;
    }
  }
  load(files,async box=>{
    const rows=await list();
    box.textContent='';
    if(isAdmin()){
      const input=document.createElement('input');input.type='file';input.accept='image/jpeg,image/png,image/webp,application/pdf';
      input.setAttribute('aria-label','Joindre un fichier');
      const msg=document.createElement('p');msg.textContent='JPG, PNG, WebP ou PDF · 5 Mo maximum';
      box.append(msg,input);
      input.onchange=async()=>{
        const file=input.files[0];if(!file)return;
        const ext={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','application/pdf':'pdf'}[file.type];
        if(!ext||!file.size||file.size>5242880){msg.textContent='Format ou taille non accepté (5 Mo maximum).';return}
        const label=file.name.replace(/\.[^.]*$/,'').normalize('NFKD').replace(/[^a-zA-Z0-9_-]/g,'_').slice(0,75)||'document';
        input.disabled=true;msg.textContent='Envoi…';
        try{
          const {error}=await bucket.upload(folder+'/'+Date.now()+'-'+crypto.randomUUID()+'-'+label+'.'+ext,file,{upsert:false});
          if(error)throw error;
          await files.ontoggle();
        }catch{input.disabled=false;msg.textContent='Envoi impossible. Vérifiez vos droits et la connexion.'}
      };
    }
    const ul=document.createElement('ul');box.append(ul);
    if(!rows.length)ul.textContent='Aucune pièce jointe.';
    for(const row of rows){
      const li=document.createElement('li'),b=document.createElement('button');b.type='button';
      b.textContent='↓ '+row.name.replace(/^\d+-[0-9a-f-]{36}-/,'');
      b.onclick=async()=>{
        b.disabled=true;
        try{
          const {data,error}=await bucket.download(folder+'/'+row.name);if(error)throw error;
          const a=document.createElement('a');a.href=URL.createObjectURL(data);a.download=b.textContent.slice(2);a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
        }catch{alert('Téléchargement impossible')}finally{b.disabled=false}
      };
      li.append(b);ul.append(li);
    }
  });
  load(timeline,async box=>{
    const [logs,edits,docs]=await Promise.all([
      readSbiPages(first=>supabaseClient.from('maintenance').select('id,type,date,travaux,technicien,created_at,qr_id',first?{count:'exact'}:{}).eq('qr_id',c.qr_id).order('id')),
      readSbiPages(first=>supabaseClient.from('sbi_machine_events').select('*',first?{count:'exact'}:{}).eq('machine',c.id).order('id',{ascending:false})),
      list().catch(()=>null)
    ]);
    const labels={color:'Couleur',observations:'Observations',tire_type:'Pneus',fork_dimension:'Fourches',mast_type:'Mât',lifting_height:'Hauteur'};
    const events=[{at:c.created_at,title:'Création de la fiche',note:chariotReference(c)}];
    if(c.delivery_date&&isDelivered(c))events.push({at:c.delivery_date,title:'Livraison effective'});
    for(const r of logs){
      const ev=formatMaintenanceEvent(r,c);
      events.push({at:r.created_at||r.date,title:ev.title,note:[r.technicien,ev.details].filter(Boolean).join(' · ')});
    }
    for(const r of docs||[])events.push({at:r.created_at,title:'Pièce jointe',note:r.name.replace(/^\d+-[0-9a-f-]{36}-/,'')});
    for(const e of edits){
      const fields=Object.keys(e.after_values);
      const note=fields.map(k=>(labels[k]||k)+' : '+(e.before_values[k]??'—')+' → '+(e.after_values[k]??'—')).join(' · ');
      events.push({at:e.created_at,title:e.reversed_event?'Annulation #'+e.reversed_event:'Modification #'+e.id,note,
        undo:isAdmin()&&e===edits[0]&&!e.reversed_event&&fields.every(k=>Object.hasOwn(labels,k))?e.id:null});
    }
    box.textContent=docs?'':'Pièces jointes indisponibles';
    const ol=document.createElement('ol');box.append(ol);
    for(const e of events.sort((a,b)=>Date.parse(b.at)-Date.parse(a.at))){
      const li=document.createElement('li'),title=document.createElement('strong');
      title.textContent=(e.at?new Date(e.at).toLocaleString('fr-FR',{dateStyle:'short',timeStyle:'short'}):'—')+' · '+e.title;
      li.append(title);if(e.note)li.append(document.createElement('br'),String(e.note));
      if(e.undo){
        const b=document.createElement('button');b.type='button';b.textContent='Annuler cette modification';
        b.onclick=async()=>{
          if(!confirm('Rétablir les valeurs précédentes ?\n'+e.note))return;
          b.disabled=true;
          try{
            const {error}=await supabaseClient.rpc('sbi_undo_machine',{p_machine:c.id,p_event:e.undo});
            if(error)throw error;
            location.reload();
          }catch{alert('Annulation impossible. Actualisez la fiche pour vérifier la dernière modification.');b.disabled=false}
        };
        li.append(document.createElement('br'),b);
      }
      ol.append(li);
    }
  });
}


function sbiSnapshot(){
 if(!$('#sxMetrics')||!currentUser||!sbiOverview.plans||sbiOverview.offline||!sbiSnapshot.live)return;
 try{
  const uid=currentUser.id,license=getCachedLicense();
  validateLicenseData(license);
  const checked=JSON.parse(localStorage.getItem('sbi-license-check-v1')).checkedAt;
  const until=Math.min(checked+3600000,license.expiration_date?Date.parse(license.expiration_date+'T23:59:59'):Infinity);
  const dates=new Map();
  for(const p of sbiOverview.plans){
   const k=String(p.qr);
   dates.set(k,[...(dates.get(k)||[]),p.date+' '+(p.time||'')]);
  }
  const admin=isAdmin(),rows=CHARIOTS.map(c=>({id:c.id,qr:c.qr_id,stamp:c.updated_at,base:admin?c.observations:null,
   label:[c.chassis,c.serial_number,c.qr_id,c.status,c.stock,...(isDelivered(c)?[]:dates.get(String(c.qr_id))||[])].filter(Boolean).join(' · ')}));
  localStorage.setItem('sbi:offline:'+uid,JSON.stringify({rows,admin,until,at:sbiSnapshot.live}));
  const hint=$('#sxOffline');if(hint)hint.textContent='Parc hors ligne · '+new Date(sbiSnapshot.live).toLocaleTimeString('fr-FR');
 }catch{}
}
async function sbiSendNotes(){
 const uid=currentUser?.id;
 if(!uid||!isAdmin()||!navigator.onLine||sbiSendNotes.busy)return;
 const prefix='sbi:note:'+uid+':',keys=Object.keys(localStorage).filter(k=>k.startsWith(prefix));
 if(!keys.length)return;
 sbiSendNotes.busy=true;
 try{
  const {data:ok,error}=await supabaseClient.rpc('is_sbi_admin');
  if(error||ok!==true||!await verifyLicense({wait:true}))return;
  for(const key of keys){
   const raw=localStorage.getItem(key);if(!raw)continue;
   const n=JSON.parse(raw);
   if(currentUser?.id!==uid||key!==prefix+n.id||!n.text||n.text.length>500)continue;
   const next=[n.base,n.text].filter(Boolean).join('\n');
   const match=q=>q.eq('id',n.id).eq('qr_id',n.qr);
   let q=match(supabaseClient.from('chariots').update({observations:next,updated_at:new Date().toISOString()}));
   q=n.stamp?q.eq('updated_at',n.stamp):q.is('updated_at',null);
   q=n.base==null?q.is('observations',null):q.eq('observations',n.base);
   const res=await q.select('id');
   if(res.error)continue;
   if(!res.data?.length){
    const check=await match(supabaseClient.from('chariots').select('observations')).maybeSingle();
    if(check.error||check.data?.observations!==next)continue;
   }
   if(localStorage.getItem(key)===raw)localStorage.removeItem(key);
  }
 }catch(e){console.warn('Synchronisation différée',e)}
 finally{
  sbiSendNotes.busy=false;
  const box=$('#sxPending');if(box){
   box.replaceChildren();
   for(const key of keys){
    const n=JSON.parse(localStorage.getItem(key)||'null');if(!n)continue;
    const row=document.createElement('p'),a=document.createElement('a'),b=document.createElement('button');
    a.href='chariot.html?id='+encodeURIComponent(n.qr);a.textContent=n.qr;
    b.textContent='Retirer de la file';b.onclick=()=>{if(confirm('Retirer cette observation locale non synchronisée ?')){localStorage.removeItem(key);row.remove()}};
    row.append('En attente · Vérifiez la fiche ',a,' · '+n.text+' ',b);box.append(row);
   }
  }
 }
}
function sbiRemind(){
 const box=$('#sxReminder');if(!box)return;
 const today=localISODateGlobal(),now=new Date(),mins=now.getHours()*60+now.getMinutes();
 const soon=p=>{
  const [h,m]=String(p.time||'').split(':').map(Number);
  return p.date===today&&h*60+m>=mins&&h*60+m<=mins+60;
 };
 const active=new Map(CHARIOTS.filter(c=>!isDelivered(c)).map(c=>[String(c.qr_id),c]));
 const alerts=(sbiOverview.plans||[]).filter(p=>soon(p)&&active.has(String(p.qr))).map(p=>p.time+' · Livraison · '+chariotReference(active.get(String(p.qr))));
 for(const t of sbiOverview.agenda||[])if(t.kind==='preparation'&&soon(t)&&t.status!=='Prêt / Terminé')alerts.push(t.time+' · Préparation · '+(t.title||t.chassis||''));
 const message=alerts.length?'Dans les 60 prochaines minutes · '+alerts.join(' / '):'';
 if(box.textContent!==message)box.textContent=message;
 box.hidden=!message;
}
function sbiStartSync(){
 if(!$('#sxMetrics')||sbiStartSync.ready)return;
 sbiStartSync.ready=true;
 const refresh=async()=>{
  if(!navigator.onLine||document.hidden||sbiStartSync.running)return;
  sbiStartSync.running=true;
  try{
   await sbiSendNotes();
   await loadChariots();renderDashboardLatest();
   await Promise.all([renderUpcomingDeliveriesFromPlanning(),sbiLoadAgenda()]);
  }catch(e){console.warn('Actualisation différée',e)}finally{sbiStartSync.running=false}
 };
 window.addEventListener('online',refresh);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden&&Date.now()-(sbiSnapshot.live||0)>60000)refresh()});
 setInterval(()=>{sbiRemind();if(Date.now()-(sbiSnapshot.live||0)>300000||$('#sxPending')?.childElementCount)refresh()},60000);
 return sbiSendNotes().catch(()=>{});
}
