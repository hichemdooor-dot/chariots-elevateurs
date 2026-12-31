const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const read = name => fs.readFileSync('www/'+name, 'utf8');
const site = 'https://hichemdooor-dot.github.io/chariots-elevateurs/';

test('all SBI screens and static references are packaged locally', () => {
  for (const file of fs.readdirSync('..').filter(f=>f.endsWith('.html') && f !== 'testxlsx.html')) {
    const src = read(file);
    assert.ok(src.includes('<script src="js/refresh.js"></script>'), file);
    assert.match(src, /<head><script src="js\/android.js">/, file);
    assert.doesNotMatch(src, /<script[^>]+src=["']https?:/i);
    for (const [,url] of src.matchAll(/(?:src|href)="([^"]+)"/g)) {
      if (/^[\w.-]+[\/\w.%-]*\.(js|css|html|svg|jpg|png|webp)(?:\?|$)/.test(url))
        assert.ok(fs.existsSync('www/'+decodeURIComponent(url.split('?')[0])), file+' -> '+url);
    }
    if (src.includes('emergency=')) assert.ok(src.includes(site+'maintenance-config.js?emergency='));
  }
  for (const name of ['supabase','tests','service-worker.js','.github']) assert.ok(!fs.existsSync('www/'+name));
  assert.doesNotMatch(read('js/app.js')+read('js/pwa.js'), /serviceWorker.register/);
});
test('public share links and printed QR codes never use the local app origin', () => {
  assert.equal(read('js/app.js').split(site+'chariot.html').length-1,2);
  assert.ok(read('fiche-livraison.html').includes(site+'digital-business-card/index.html'));
  assert.ok(read('js/app.js').includes(site+'maintenance-config.js'));
});
function phone() {
  const calls = [], listeners = {};
  const App = {addListener(k,f){ listeners[k]=f; }, minimizeApp(){calls.push('minimize')}};
  const BarcodeScanner = {isGoogleBarcodeScannerModuleAvailable:async()=>({available:true}),
    scan:async()=>({barcodes:[{rawValue:site+'chariot.html?id=CH-002'}]})};
  const context = { URL, Capacitor:{ isNativePlatform:()=>true, Plugins:{App,BarcodeScanner} },
    document:{addEventListener(k,f){ listeners[k]=f; },querySelector(){},body:{classList:{contains:()=>false}}},
    addEventListener(){}, history:{back(){calls.push('back')}},
    location:{pathname:'/chariots.html',href:'https://localhost/chariots.html',assign(path){calls.push(path)}}};
  context.window=context.top=context;
  vm.createContext(context);
  vm.runInContext(read('js/android.js'),context);
  vm.runInContext(read('js/industrial.js').split('return {open,reader,keyFor};')[0]+'return {open,reader,keyFor};})();',context);
  const scan = () => listeners.click({preventDefault(){},stopImmediatePropagation(){},
    target:{closest:()=>({onclick:()=>calls.push('fallback')})}});
  return {context, calls, listeners, scan, BarcodeScanner};
}
test('Back closes dialogs first, navigates, then minimizes at the dashboard', () => {
  const {listeners,context,calls}=phone();
  context.document.querySelector=()=>({close(){calls.push('close')}});
  listeners.backButton({canGoBack:true});
  context.document.querySelector=()=>null;
  listeners.backButton({canGoBack:true});
  context.location.pathname='/dashboard.html';
  listeners.backButton({canGoBack:true});
  assert.deepEqual(calls,['close','back','minimize']);
});
test('native QR scan passes only a validated machine ID to the existing detail page', async () => {
  const {scan,calls,BarcodeScanner}=phone();
  await Promise.all([scan(),scan()]);
  BarcodeScanner.scan=async()=>({barcodes:[{rawValue:'javascript:alert(1)'}]});
  await scan();
  BarcodeScanner.scan=async()=>{throw Error('scan canceled.')};
  await scan();
  BarcodeScanner.isGoogleBarcodeScannerModuleAvailable=async()=>({available:false});
  await scan();
  assert.deepEqual(calls,['chariot.html?id=CH-002','fallback','fallback']);
});
test('existing rules for inventory, Planning and Showrooms are retained', () => {
  for (const file of ['js/central-stock.js','js/showroom-state.js','js/industrial.js'])
    assert.equal(read(file),fs.readFileSync('../'+file,'utf8'));
  for (const file of ['agenda-planning.html','inventaire-stock.html'])
    assert.equal(read(file).split('<body').at(-1).replaceAll('js/vendor/sheet.js','https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js'),
      fs.readFileSync('../'+file,'utf8').split('<body').at(-1));
});

function androidUpdates({web='0.1.2',versions=['0.1.0-'],accept=false,online=true,SbiPush,SbiWeb,CapacitorHttp}={}) {
  const calls=[], listeners={}, downloads=[], prompts=[], storage=new Map();
  const buttons=[0,1].map(()=> {
    const small={},label={},status={dataset:{}};
    return {small,label,nextElementSibling:status,setAttribute(){},querySelector:s=>s==='small'?small:label};
  });
  const releases=versions.map((v,i)=>{
    const tag_name=i?'android-v'+v:'v4.3.1', name='SBI-Android-'+v+'.apk';
    return {tag_name,assets:[{name,size:5000,state:'uploaded',browser_download_url:
      'https://github.com/hichemdooor-dot/chariots-elevateurs/releases/download/'+tag_name+'/'+name}]};
  });
  const App={getInfo:async()=>({id:'dz.benouatas.sbi.preview',version:'0.1.2-preview',build:'3'}),
    addListener:(k,f)=>listeners[k]=f};
  const context={Capacitor:{isNativePlatform:()=>true,Plugins:{App,SbiPush,SbiWeb,CapacitorHttp}},navigator:{onLine:online},
    location:{pathname:'/dashboard.html',assign:url=>downloads.push(url)},addEventListener:(k,f)=>listeners[k]=f,
    document:{readyState:'loading',addEventListener:(k,f)=>listeners[k]=f,querySelectorAll:()=>buttons,querySelector:()=>null},
    localStorage:storage,sessionStorage:storage,confirm:msg=>{prompts.push(msg);return accept},
    fetch:async url=>{calls.push(url);return {ok:true,json:async()=>releases}},setInterval(){},setTimeout,clearTimeout,AbortController};
  storage.getItem=k=>storage.get(k); storage.removeItem=k=>storage.delete(k); storage.setItem=(k,v)=>storage.set(k,v);
  context.window=context.top=context;
  // Use a fixed active version for simulated releases, or null to exercise the CI stamp.
  const source=read('js/pwa.js');
  vm.runInNewContext(web===null ? source : source.replace(/const bundledVersion = '[^']+';/,"const bundledVersion = '"+web+"';"),context);
  return {calls,listeners,buttons,downloads,prompts,releases,context,start:listeners.DOMContentLoaded,manual:context.SbiUpdates.check};
}

test('Android shows the numeric APK version in both menus and ignores the misleading web tag',async()=>{
  const a=androidUpdates();
  await a.start(); await a.listeners.resume();
  assert.equal(a.calls.length,1);
  await a.manual();
  assert.equal(a.calls.length,2);
  assert.equal(a.prompts.length,0);
  for(const b of a.buttons){
    assert.equal(b.small.textContent,'Version active 0.1.2');
    assert.equal(b.nextElementSibling.textContent,'SBI 0.1.2 est à jour.');
  }
});
test('Android shows the active OTA version and ignores stale APK offers',async()=>{
  const a=androidUpdates({web:'0.1.108',versions:['0.1.105-preview','0.1.108-preview']});
  await a.manual();
  assert.equal(a.context.SbiUpdates.versions().apk,'0.1.2');
  assert.equal(a.prompts.length,0);
  for(const b of a.buttons){
    assert.equal(b.small.textContent,'Version active 0.1.108');
    assert.equal(b.nextElementSibling.textContent,'SBI 0.1.108 est à jour.');
  }
});

test('Android prompts once, compares numbers correctly and only downloads on request',async()=>{
  const a=androidUpdates({versions:['0.1.0-','0.1.10-preview','0.1.3','0.1.99']});
  a.releases[3].draft=true;
  a.releases[1].body='## Nouveautés\n- Affichage du moteur\n\nSHA-256 — abc';
  await a.start();await a.listeners.resume();
  assert.equal(a.prompts.length,1);
  assert.match(a.prompts[0],/0\.1\.10/);
  assert.equal(a.downloads.length,0);
  await a.manual();
  assert.equal(a.prompts.length,2);
  for (const prompt of a.prompts) {
    assert.match(prompt,/Affichage du moteur/);
    assert.doesNotMatch(prompt,/SHA-256/);
  }
  assert.equal(a.downloads.length,0);
  const b=androidUpdates({versions:['0.1.3'],accept:true});
  await b.start();
  assert.deepEqual(b.downloads,[b.releases[0].assets[0].browser_download_url]);
});
test('Android refuses untrusted download links, offline checks and missing APKs',async()=>{
  const a=androidUpdates({versions:['0.1.3'],online:false});
  await a.start();await a.manual();
  assert.match(a.buttons[0].nextElementSibling.textContent,/Hors ligne/);
  assert.equal(a.calls.length,0);
  a.context.navigator.onLine=true;
  a.releases[0].assets[0].browser_download_url='https://example.com/test.apk';
  await a.manual();
  assert.match(a.buttons[0].nextElementSibling.textContent,/impossible/);
  a.releases.length=0;
  await a.manual();
  assert.equal(a.buttons[0].nextElementSibling.dataset.state,'error');
  assert.equal(a.downloads.length,0);
});

test('Android alerts carry the latest verified download and notes even away from dashboard',async()=>{
  const alerts=[];
  const a=androidUpdates({versions:['0.1.3','0.1.19-preview'], SbiPush:{
    async notifyUpdate(release){alerts.push(release);return {handled:true}}
  }});
  a.context.location.pathname='/nouveau-chariot.html';
  const newest=a.releases[1];
  newest.tag_name='android-v0.1.19';
  const url='https://github.com/hichemdooor-dot/chariots-elevateurs/releases/download/android-v0.1.19/SBI-Android-0.1.19-preview.apk';
  newest.assets[0].browser_download_url=url;
  newest.body='## Nouveautés\n- Nouveau formulaire\n\nSHA-256 — abc';
  await a.start();
  assert.equal(alerts[0].url,url);
  assert.equal(alerts[0].version,'0.1.19');
  assert.equal(alerts[0].notes,'• Nouveau formulaire');
  a.context.location.pathname='/dashboard.html';
  await a.listeners.resume();
  assert.equal(a.prompts.length,0);
  assert.equal(a.downloads.length,0);
  await a.manual();
  assert.equal(a.prompts.length,1);
  assert.equal(alerts.length,2);
});
test('Android retains in-app prompts when alerts are disabled and never notifies for an untrusted APK',async()=>{
  const a=androidUpdates({versions:['0.1.5-preview'],SbiPush:{async notifyUpdate(){return {handled:false}}}});
  await a.start();
  assert.equal(a.prompts.length,1);
  const calls=[];
  const b=androidUpdates({versions:['0.1.8-preview'],SbiPush:{async notifyUpdate(r){calls.push(r)}}});
  b.releases[0].assets[0].browser_download_url='https://example.com/other.apk';
  await b.start();
  assert.equal(calls.length,0);
  assert.equal(b.downloads.length,0);
});

test('signed web updates skip APK prompts, preserve cache and fall back on incompatible builds',async()=>{
  for (const state of ['pending','current','apk']) {
    const runtime='a'.repeat(64), calls=[];
    let restarts=0;
    const a=androidUpdates({versions:['0.1.0-','0.1.33-preview'],SbiWeb:{restartForUpdate:async()=>{restarts++},stage: async r=>{
      calls.push(r.runtime); return {state,active:3};
    }}});
    a.releases[1].assets.push({name:'SBI-Web-'+runtime+'.bin',state:'uploaded'});
    await a.start(); await a.listeners.resume();
    assert.deepEqual(calls,[runtime,runtime]);
    assert.equal(a.prompts.length,state==='apk'?1:0);
    const updates=a.context.SbiUpdates;
    assert.equal(updates.versions().pending,state==='pending');
    if(state==='pending') await updates.restart();
    else await assert.rejects(updates.restart());
    assert.equal(restarts,state==='pending'?1:0);
    if(state==='pending') assert.match(a.buttons[0].nextElementSibling.textContent,/Relancer SBI/);
  }
});

test('About identifies the loaded web release independently of the APK offline',async()=>{
  const a=androidUpdates({online:false,web:null});
  await a.start();
  const info=a.context.SbiUpdates.versions();
  assert.equal(info.apk,'0.1.2');
  assert.equal(info.web,process.env.VERSION || '0.1.2');
  assert.ok(Array.isArray(info.notes));
  assert.ok(info.notes.every(note=>typeof note==='string' && note.length>0));
  if(process.env.GITHUB_EVENT_NAME==='push') assert.ok(info.notes.length);
  assert.equal(a.calls.length,0);
});

test('Android home shows actionable fleet filters, today and overdue deliveries only when needed', () => {
  function dashboard(path, native=true) {
    const classes=new Set();
    const nodes={fvHero:{append(node){this.focus=node.innerHTML}},fvToday:{querySelector:()=>null}};
    const context={
      URL, location:new URL('https://localhost/'+path),
      Capacitor:{isNativePlatform:()=>native,Plugins:{App:{addListener(){}}}},
      document:{documentElement:{classList:{add:key=>classes.add(key),contains:key=>classes.has(key)}},
        addEventListener(){},createElement:()=>({setAttribute(){}}),getElementById:id=>nodes[id]},
      CHARIOTS:[],addEventListener(){},esc:s=>String(s).replaceAll('<','&lt;'),
      sbiReady:c=>c.status==='pret a livrer',sbiIncompleteRecord:c=>!c.serial_number,
      normalizeStatus:s=>s,isStock:c=>c.status==='en stock',isDelivered:c=>c.status==='livre',sbiOpenIssues:c=>c.issues||[],
      displayChariotClient:c=>c.client,chariotReference:c=>c.chassis,
      fmtCapacity:n=>n+' T',formatPlannedDate:d=>d
    };
    context.window=context.top=context;
    vm.createContext(context);
    vm.runInContext(read('js/android.js'),context);
    vm.runInContext(read('js/first-view.js'),context);
    return {nodes,fleet:context.CHARIOTS,render:context.SbiFirst.dashboard};
  }
  const today='2026-12-28';
  const data={today,plans:[],agenda:[],open:[],late:[],tasks:[],missing:0};
  for(const [path,native] of [['dashboard.html?vue=complete',true],['dashboard.html',false]]){
    const full=dashboard(path,native);
    full.render(data);
    assert.match(full.nodes.fvHero.innerHTML,/Parc total/);
  }
  const {render,nodes:{fvHero,fvToday},fleet}=dashboard('dashboard.html');
  render(data);
  assert.match(fvHero.innerHTML,/class="fv-hero" href="chariots\.html".*assets\/sbi-forklift\.svg.*Parc total.*<strong>0<\/strong>/s);
  assert.doesNotMatch(fvHero.innerHTML,/vue=issues/);
  assert.match(fvToday.innerHTML,/Aucune opération/);
  render({...data,offline:true,agenda:null});
  assert.match(fvToday.innerHTML,/offline-fleet.html/);
  assert.match(fvToday.innerHTML,/Agenda indisponible/);
  assert.doesNotMatch(fvToday.innerHTML,/Aucune opération/);
  const machine={qr_id:'CH 2',client:'A < B',chassis:'HC01',capacity:3,engine:'Diesel',issues:['check'],status:'pret a livrer'};
  fleet.push(machine,{status:'en stock'},{status:'preparation livraison'});
  const late={date:'2026-12-27',qr:machine.qr_id};
  render({...data,fleet:new Map([[machine.qr_id,machine]]),late:[late],
    plans:[{date:today,qr:machine.qr_id},{date:today,qr:machine.qr_id}],
    open:[late,{qr:machine.qr_id,date:today,time:'11:00'}],tasks:[{title:'Préparation',time:'09:00'}]});
  for(const view of ['stock','preparation','ready','issues'])assert.ok(fvHero.innerHTML.includes('chariots.html?vue='+view+'"'));
  assert.equal(fvHero.innerHTML.match(/class="fv-hero"/g).length,1);
  assert.match(fvHero.innerHTML,/<strong>3<\/strong>.*fv-meter.*1 dispo\..*1 planifiés.*0 showroom.*1 autres/s);
  assert.equal(fvHero.innerHTML.match(/<b>1<\/b>/g).length,3);
  assert.match(fvToday.innerHTML,/1 livraison en retard/);
  assert.ok(fvToday.innerHTML.includes('planning-livraisons.html?vue=late'));
  assert.ok(fvHero.focus.includes('chariots.html?vue=ready-missing'));
  assert.match(fvHero.focus,/<b>1<\/b> Prêts/);
  assert.doesNotMatch(fvToday.innerHTML,/#sxTasks/);
  assert.match(fvToday.innerHTML,/chariot.html\?id=CH%202/);
  assert.match(fvToday.innerHTML,/09:00.*11:00.*A &lt; B.*HC01 · 3 T · Diesel/s);
});

test('Android dashboard packages the forklift and the four quick actions', () => {
  assert.ok(fs.existsSync('www/assets/sbi-forklift.svg'));
  const actions=read('dashboard.html').match(/<h2>Actions rapides<\/h2>\s*<nav class="db-actions"[^>]*>([\s\S]*?)<\/nav>/);
  assert.ok(actions);
  assert.match(actions[1],/data-scan/);
  for(const page of ['transfert-parcs','controle-informations','inventaire-stock']){
    assert.ok(actions[1].includes('href="'+page+'.html"'));
  }
  const styles=read('css/first-view.css');
  assert.doesNotMatch(styles,/\.apk-home[^{]*\.db-actions[^{]*\{[^}]*display:\s*none/);
});

test('Android retries a failed WebView request through the native client and validates the same feed',async()=>{
  for(const valid of [true,false]){
    const native=[];
    const a=androidUpdates({versions:['0.1.36-preview'],accept:true,CapacitorHttp:{async get(opts){
      native.push(opts.url);
      return {status:200,data:JSON.stringify(a.releases)};
    }}});
    const asset=a.releases[0].assets[0];
    if(!valid) asset.browser_download_url='https://example.org/SBI.apk';
    a.context.fetch=async()=>{throw Error('Failed to fetch')};
    await a.manual();
    assert.deepEqual(native,['https://api.github.com/repos/hichemdooor-dot/chariots-elevateurs/releases?per_page=10']);
    assert.deepEqual(a.downloads,valid?[asset.browser_download_url]:[]);
    assert.equal(a.prompts.length,valid?1:0);
  }
});

test('Android limits automatic retries and offers only the project release page on a manual network failure',async()=>{
  for(const status of [403,429,503]){
    let calls=0, retries=0;
    const a=androidUpdates({accept:true,CapacitorHttp:{async get(){retries++;throw Error('Unavailable')}}});
    a.context.fetch=async()=>{calls++;return {ok:false,status}};
    await a.start(); await a.listeners.resume();
    assert.equal(calls,2); // API and static mirror, then back off across resumes
    assert.equal(a.prompts.length,0);
    await a.manual();
    assert.equal(calls,4);
    assert.equal(retries,status===503?4:0);
    assert.match(a.prompts[0],status===503?/Connexion à GitHub impossible/:/limité/);
    assert.deepEqual(a.downloads,['https://github.com/hichemdooor-dot/chariots-elevateurs/releases']);
    assert.equal(a.buttons[0].disabled,false);
    a.context.fetch=async()=>({ok:true,json:async()=>a.releases});
    await a.manual();
    assert.equal(a.buttons[0].nextElementSibling.textContent,'SBI 0.1.2 est à jour.');
  }
});

test('A failed signed bundle offers the validated APK and requires confirmation',async()=>{
  for(const accept of [false,true]){
    const a=androidUpdates({accept,versions:['0.1.0-','0.1.36-preview'],SbiWeb:{
      async stage(){throw Error('Mise à jour différée')}
    }});
    const release=a.releases[1];
    release.tag_name='android-v0.1.36';
    const url='https://github.com/hichemdooor-dot/chariots-elevateurs/releases/download/android-v0.1.36/SBI-Android-0.1.36-preview.apk';
    release.assets[0].browser_download_url=url;
    release.assets.push({name:'SBI-Web-'+'a'.repeat(64)+'.bin',state:'uploaded'});
    await a.manual();
    assert.match(a.prompts[0],/0\.1\.36.*APK/s);
    assert.deepEqual(a.downloads,accept?[url]:[]);
    assert.equal(a.buttons[0].label.textContent,'Voir la version 0.1.36');
  }
});

test('Android home keeps the admin add button visible and opens quick creation', () => {
  const title=read('dashboard.html').match(/<section class="ip-title">([\s\S]*?)<\/section>/)[1];
  assert.match(title,/<a class="admin-only-nav hidden" aria-label="Ajouter un chariot" href="nouveau-chariot\.html">/);
  const styles=read('css/first-view.css');
  assert.doesNotMatch(styles,/\.apk-home[^{]*\.ip-title\s+a[^{]*\{[^}]*display:\s*none/);
  assert.match(read('nouveau-chariot.html'),/get\('id'\) \? 'full' : 'quick'/);
});

test('Android detects 0.1.43 and later releases through the public fallback on startup and resume',async()=>{
  for(const status of [403,429]){
    const a=androidUpdates({versions:['0.1.0-','0.1.43-preview','0.1.44-preview']});
    const requests=[];
    let version=1;
    for(const [i,number] of [[1,43],[2,44]]){
      const release=a.releases[i];
      release.tag_name='android-v0.1.'+number;
      release.assets[0].browser_download_url='https://github.com/hichemdooor-dot/chariots-elevateurs/releases/download/'+release.tag_name+'/'+release.assets[0].name;
    }
    a.context.fetch=async url=>{
      requests.push(url);
      if(url.startsWith('https://api.github.com/'))return {ok:false,status};
      assert.equal(url,'https://raw.githubusercontent.com/hichemdooor-dot/chariots-elevateurs/android-update-feed/android.json');
      return {ok:true,json:async()=>[a.releases[version]]};
    };
    await a.start();
    assert.match(a.prompts[0],/0\.1\.43/);
    await a.listeners.resume();
    assert.equal(requests.length,2);
    version=2;
    a.context.Date={now:()=>Date.now()+301000};
    await a.listeners.resume();
    assert.match(a.prompts[1],/0\.1\.44/);
    assert.equal(requests.length,4);
    assert.equal(a.downloads.length,0);
  }
});
test('Android validates mirror downloads before prompting',async()=>{
  const a=androidUpdates({versions:['0.1.43-preview'],accept:true});
  a.releases[0].assets[0].browser_download_url='https://example.org/not-sbi.apk';
  a.context.fetch=async url=>url.includes('api.github.com')?{ok:false,status:403}:{ok:true,json:async()=>a.releases};
  await a.start();
  assert.equal(a.prompts.length,0);
  assert.equal(a.downloads.length,0);
});
