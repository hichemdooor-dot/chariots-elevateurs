// Shared by the navigation scanner and stock inventory.
const sbiQr = (() => {
  let loading;
  function loadDecoder(){
    if(window.jsQR || loading)return;
    const script=document.createElement('script');
    loading=true;
    script.src='https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js';
    script.onload=script.onerror=()=>{loading=false;};
    document.head.appendChild(script);
  }
  async function open(){
    const stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{
      facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}
    }});
    const track=stream.getVideoTracks()[0];
    try{
      if(track.getCapabilities?.().focusMode?.includes('continuous'))
        track.applyConstraints({advanced:[{focusMode:'continuous'}]}).catch(()=>{});
    }catch{}
    return stream;
  }
  function reader(){
    let detector,misses=0,pending=false,requested=false;
    try{detector=new BarcodeDetector({formats:['qr_code']});}catch{}
    if(!detector)loadDecoder();
    const canvas=document.createElement('canvas');
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    return async video=>{
      const w=video.videoWidth,h=video.videoHeight;
      if(video.readyState<2||!w||!h)return '';
      if(detector&&!pending){
        let timer;
        try{
          pending=true;
          const result=detector.detect(video).finally(()=>{pending=false;});
          const codes=await Promise.race([result,new Promise(resolve=>{timer=setTimeout(()=>resolve([]),450);})]);
          if(codes[0]?.rawValue)return codes[0].rawValue;
          if(++misses<3&&!pending)return '';
        }catch{detector=null;loadDecoder();}
        finally{clearTimeout(timer);}
      }
      if(!window.jsQR){
        if(detector&&!requested){requested=true;loadDecoder();}
        if(!loading&&!detector)throw Error('Lecture QR indisponible. Vérifiez votre connexion et réessayez.');
        return '';
      }
      if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
      ctx.drawImage(video,0,0,w,h);
      return window.jsQR(ctx.getImageData(0,0,w,h).data,w,h,{inversionAttempts:'attemptBoth'})?.data||'';
    };
  }
  return {open,reader};
})();

(()=>{
  const header=document.querySelector('.dash-header,header.top');
  if(!header)return;
  document.body.classList.add("industrial");
  const qr='<svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h4v4M14 19v2M21 13v2"/></svg>';
  const tools=document.createElement('div');
  tools.className='ip-tools';
  tools.innerHTML='<button aria-label="Scanner un QR" data-scan>'+qr+'</button><button aria-label="Mode sombre" id="ipTheme">◐</button>';
  const actions=header.querySelector('.header-actions,.user-menu-wrap,.avatar');
  header.insertBefore(tools,actions?.parentElement===header?actions:null);
  document.body.insertAdjacentHTML('beforeend',`<nav class="ip-mobile" aria-label="Accès rapide"><a href="dashboard.html">Accueil</a><a href="chariots.html">Parc</a><button data-scan aria-label="Scanner un QR">${qr}</button><a href="agenda-planning.html">Planning</a><button id="ipMenu">Plus</button></nav>
  <dialog id="ipReader"><form method="dialog"><button>Fermer</button></form><h2>Scanner un code QR</h2><video muted playsinline></video><p role="status"></p>
  <form action="recherche.html"><input name="q" required placeholder="Châssis, série ou client" aria-label="Recherche manuelle"><button>Rechercher</button></form></dialog>`);
  document.querySelector('#ipMenu').onclick=()=>toggleMenu();
  const theme=document.querySelector('#ipTheme');
  function apply(dark){
    document.documentElement.classList.toggle('ip-dark',dark);
    theme.setAttribute('aria-pressed',String(dark));
  }
  const themeKey='sbi-industrial-theme';
  const read=key=>{try{return localStorage.getItem(key)}catch{return null}};
  const write=(key,value)=>{
    try { if(value===null)localStorage.removeItem(key); else localStorage.setItem(key,value); } catch {}
  };
  let account, pending, busy=false, again=false;
  const key=()=>themeKey+':'+account;
  const valid=value=>value==='dark'||value==='light';
  async function syncTheme(){
    if(busy){again=true;return}
    busy=true;
    try {
      if(typeof supabaseClient==='undefined')return;
      const {data,error}=await supabaseClient.auth.getSession();
      if(error)throw error;
      const id=data.session?.user?.id||null;
      if(account!==id){
        account=id;
        theme.disabled=!id;
        pending=id?read(key()+':pending'):null;
        apply((pending||read(key())||read(themeKey))==='dark');
      }
      if(!id)return;
      const table=()=>supabaseClient.from('sbi_user_themes');
      if(valid(pending)){
        const choice=pending;
        const result=await table().upsert({user_id:id,theme:choice},{onConflict:'user_id'});
        if(result.error)throw result.error;
        if(pending===choice){
          pending=null;
          if(read(key()+':pending')===choice)write(key()+':pending',null);
        }
        write(themeKey,null);
        return;
      }
      const fetchTheme=async()=>{
        const result=await table().select('theme').eq('user_id',id).maybeSingle();
        if(result.error)throw result.error;
        return result.data?.theme;
      };
      let saved=await fetchTheme();
      const legacy=read(themeKey);
      if(!saved && valid(legacy) && !pending){
        const result=await table().upsert({user_id:id,theme:legacy},{onConflict:'user_id',ignoreDuplicates:true});
        if(result.error)throw result.error;
        saved=await fetchTheme();
      }
      if(!pending&&!again){
        if(saved)write(themeKey,null);
        write(key(),saved||'light');
        apply(saved==='dark');
      }
    } catch(error){
      console.warn('SBI theme sync deferred',error.message);
    } finally {
      busy=false;
      if(again){again=false;void syncTheme()}
    }
  }
  apply(document.documentElement.classList.contains('ip-dark'));
  theme.disabled=true;
  function startTheme(){
    if(typeof supabaseClient!=='undefined'){
      supabaseClient.auth.onAuthStateChange(event=>{
        if(['SIGNED_IN','SIGNED_OUT'].includes(event))setTimeout(syncTheme,0);
      });
    }
    void syncTheme();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',startTheme,{once:true});
  else startTheme();
  for(const event of ['pageshow','online','focus'])window.addEventListener(event,syncTheme);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)void syncTheme()});
  setInterval(()=>{if(!document.hidden&&account)void syncTheme()},30000);
  window.addEventListener('storage',event=>{
    if(account&&event.key===key()&&valid(event.newValue)){
      pending=null;
      apply(event.newValue==='dark');
      if(busy)again=true;
    }
  });
  theme.onclick=()=>{
    const dark=!document.documentElement.classList.contains('ip-dark');
    apply(dark);
    pending=dark?'dark':'light';
    write(key()+':pending',pending);
    write(key(),pending);
    void syncTheme();
  };
  const dialog=document.querySelector('#ipReader'),video=dialog.querySelector('video'),hint=dialog.querySelector('p');
  let session=0;
  function stop(){
    session++;
    video.srcObject?.getTracks().forEach(t=>t.stop());
    video.srcObject=null;
  }
  dialog.onclose=stop;
  window.addEventListener('pagehide',stop);
  async function scan(){
    dialog.showModal();
    const id=++session;
    hint.textContent='Placez le QR du chariot devant la caméra.';
    try{
      const read=sbiQr.reader();
      const stream=await sbiQr.open();
      if(id!==session)return stream.getTracks().forEach(t=>t.stop());
      video.srcObject=stream;
      await video.play();
      while(session===id && dialog.open){
        const code=await read(video);
        if(id!==session||!dialog.open)return;
        if(code){
          const raw=code.trim();
          const url=new URL(raw,location.href);
          const key=url.searchParams.get('id')||url.searchParams.get('qr')||(!raw.includes('/')&&raw);
          if(!key)throw Error();
          stop();
          location.assign('chariot.html?id='+encodeURIComponent(key));
          return;
        }
        await new Promise(resolve=>setTimeout(resolve,180));
      }
    }catch{
      if(session!==id)return;
      stop();
      hint.textContent='Lecture impossible. Utilisez la recherche manuelle ou la caméra de votre téléphone.';
    }
  }
  document.querySelectorAll('[data-scan]').forEach(b=>b.onclick=scan);
})();

async function renderIndustrialStock(){
  document.getElementById('ipTotal').textContent=CHARIOTS.length;
  const box=document.getElementById('ipStock');
  try {
    const read=(table,fields)=>readSbiPages(first=>supabaseClient.from(table)
      .select(fields,first?{count:'exact'}:{}).order('id',{ascending:true}));
    const [stock,sites]=await Promise.all([read('showroom_stock','id,qr_id,showroom_id'),read('showrooms','id,name')]);
    const rows=SBIShowroomState.inventory(stock,CHARIOTS,sites).filter(r=>r.present);
    const count=status=>rows.filter(r=>SBIShowroomState.norm(r.status)===status).length;
    const free=rows.filter(r=>r.active).length, reserved=count('RESERVE'),ready=count('PRET A LIVRER');
    const other=rows.length-free-ready-reserved;
    box.innerHTML=`<div class="ip-count"><span><b>${rows.length}</b>présents</span><span><b>${free}</b>disponibles</span></div>
      <div class="ip-bar"><i style="flex:${reserved}"></i><i style="flex:${ready}"></i><i style="flex:${free}"></i><i style="flex:${other}"></i></div>
      <div class="ip-key"><span>${reserved} réservés</span><span>${ready} prêts à livrer</span>${other?'<span>'+other+' autres</span>':''}</div>`;
  } catch(error) {
    box.textContent='Stock indisponible';
    console.warn('Stock showrooms',error);
  }
}


// The existing dashboard updates these cells after cached, live and realtime loads.
(()=>{
  const total=document.querySelector('#ipTotal');
  const stock=document.querySelector('#stock');
  const latest=document.querySelector('#latestRows');
  if(!total||!stock||!latest)return;
  let timer;
  function refresh(){
    for(const badge of latest.querySelectorAll('.dash-status')){
      const name=statusClass(badge.textContent);
      if(name)badge.classList.add(name);
    }
    clearTimeout(timer);
    if(!/^\d+$/.test(stock.textContent.trim())){
      total.textContent='—';
      document.querySelector('#ipStock').textContent='Données indisponibles';
      return;
    }
    timer=setTimeout(renderIndustrialStock,150);
  }
  const observer=new MutationObserver(refresh);
  for(const el of [stock,latest])observer.observe(el,{childList:true,subtree:true,characterData:true});
  if(latest.children.length)refresh();
})();

// Use the original controls so search, notifications and account permissions stay intact.
function mountIndustrialHeader(){
  const bar=document.querySelector('.dash-header,header.top');
  if(!bar||!bar.querySelector('.ip-tools'))return;
  bar.classList.add('ip-bar-top');
  if(!bar.nextElementSibling?.classList.contains('ip-top-space'))bar.insertAdjacentHTML('afterend','<div class="ip-top-space" aria-hidden="true"></div>');
  const menu=bar.querySelector('.menu-btn');
  menu.setAttribute('aria-label','Afficher ou réduire le menu');
  menu.onclick=()=>toggleSidebar();
  const tools=bar.querySelector('.ip-tools');
  tools.querySelector('#ipTheme').innerHTML='<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18Z" fill="currentColor"/></svg>';
  if(!bar.querySelector('.notification-bell')){
    tools.insertAdjacentHTML('beforeend','<a class="ip-bell" href="notifications.html" aria-label="Notifications"><svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M5 11a7 7 0 0 1 14 0v4l2 3H3l2-3zM10 21h4M12 2v2"/></svg></a>');
  }
  // Fleet pages construct their search asynchronously after the session loads.
  function attachSearch(){
    const fleet=document.querySelector('#sbiFleetToolbar .dashboard-search-shell,#sbiFleetSecondaryToolbar .dashboard-search-shell');
    const search=fleet||bar.querySelector('.sbi-global-search-wrap,.dashboard-search-shell');
    if(!search)return false;
    if(fleet){
      bar.querySelector('.sbi-global-search-wrap')?.remove();
      if(!fleet.querySelector('.sbi-global-date-btn')){
        const calendar=document.createElement('button');
        calendar.type='button';
        calendar.className='sbi-global-date-btn';
        calendar.setAttribute('aria-label','Recherche par date');
        calendar.innerHTML='<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v5M16 3v5"/></svg>';
        calendar.onclick=openGlobalDateSearch;
        fleet.append(calendar);
      }
    }
    search.classList.add('ip-search');
    bar.insertBefore(search,tools);
    const input=search.querySelector("input");
    if(input){
      const narrow=matchMedia("(max-width: 600px)");
      const label=()=>{input.placeholder=narrow.matches?"Rechercher…":"Recherche globale : châssis, série, client, moteur…"};
      label();
      narrow.addEventListener("change",label);
    }
    return true;
  }
  if(!attachSearch()){
    const observer=new MutationObserver(()=>{if(attachSearch())observer.disconnect()});
    observer.observe(document.querySelector('main')||document.body,{subtree:true,childList:true});
    window.addEventListener('pagehide',()=>observer.disconnect(),{once:true});
  }
}
if(document.readyState!=='complete'&&!document.querySelector('.dash-menu'))document.addEventListener('DOMContentLoaded',mountIndustrialHeader);
else mountIndustrialHeader();

// Decorate the existing menu without replacing links or permission-controlled groups.
function styleIndustrialMenu(){
  const forklift='M2 17v-6h8V5H5v6m5-6 4 8v4M2 17h1m4 0h4m4 0h2V3m2 3v13h4 M7 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0m8 0a2 2 0 1 1-4 0 2 2 0 1 1 4 0';
  const factory='M2 21V10l6-3v4l6-4v4l3-1 1-7h3l1 18H2Zm4-5h1m4 0h1m4 0h1';
  const truck='M2 17V5h13v12H8m7-9h4l3 5v4h-2m-5 0h1M8 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0m12 0a2 2 0 1 1-4 0 2 2 0 1 1 4 0M16 13h6';
  const tools='M14 6a5 5 0 0 0-1 5L3 19l2 2 9-9a5 5 0 0 0 7-6l-3 3-3-3 3-3a5 5 0 0 0-4 3ZM3 3l4 2 1 2-1 1-2-1-2-4Zm5 5 2 2m4 5 5 6 2-2-5-5';
  const grid='M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z';
  const boxes='M3 12h18v9H3zM12 12v9M7 12V4h10v8m-5-8v3m-5 5v3m10-3v3';
  const groups={pilotage:grid,stock:boxes,documents:grid,parc:forklift,commercial:factory,livraisons:truck,sav:tools,
    administration:'M12 2 3 6v5c0 5 5 9 9 11 4-2 9-6 9-11V6zM8 12l3 3 5-6'};
  const links={dashboard:grid,chariots:forklift,stock:boxes,'gestion-stock-showrooms':'M2 10 12 3l10 7M4 9v12h16V9M8 21v-9h8v9M8 16h8',
    'modification-production':factory,'retours-clients':tools,livres:truck,
    'documents-production':'M5 2h9l6 6v14H5zM14 2v6h6M9 13h7m-7 4h7'};
  for(const menu of document.querySelectorAll('.dash-menu')){
    for(const group of menu.querySelectorAll('[data-nav-group]')){
      const button=group.querySelector('.nav-group-toggle'),path=groups[group.dataset.navGroup];
      if(!button||!path||button.querySelector('.ip-group-icon'))continue;
      button.insertAdjacentHTML('afterbegin','<svg class="ip-group-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.65"><path d="'+path+'"/></svg>');
    }
    for(const link of menu.querySelectorAll('a[href]')){
      const icon=link.querySelector('.nav-svg'),path=links[link.getAttribute('href').replace(/\.html$/,'')];
      if(icon&&path)icon.innerHTML='<path d="'+path+'"/>';
    }
  }
}
if(document.readyState!=='complete'&&!document.querySelector('.dash-menu'))document.addEventListener('DOMContentLoaded',styleIndustrialMenu);
else styleIndustrialMenu();
