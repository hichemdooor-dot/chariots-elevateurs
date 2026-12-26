(()=>{
  const header=document.querySelector('.dash-header,header.top');
  if(!header)return;
  document.body.classList.add('industrial','sidebar-pinned');
  document.body.classList.remove('sidebar-rail');
  const qr='<svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h4v4M14 19v2M21 13v2"/></svg>';
  const tools=document.createElement('div');
  tools.className='ip-tools';
  tools.innerHTML='<button aria-label="Scanner un QR" data-scan>'+qr+'</button><button aria-label="Mode sombre" id="ipTheme">◐</button>';
  const actions=header.querySelector('.header-actions,.user-menu-wrap,.avatar');
  header.insertBefore(tools,actions?.parentElement===header?actions:null);
  document.body.insertAdjacentHTML('beforeend',`<nav class="ip-mobile" aria-label="Accès rapide"><a href="dashboard.html">Accueil</a><a href="chariots.html">Parc</a><button data-scan aria-label="Scanner un QR">${qr}</button><a href="agenda-planning.html">Agenda</a><button id="ipMenu">Menu</button></nav>
  <dialog id="ipReader"><form method="dialog"><button>Fermer</button></form><h2>Scanner un code QR</h2><video muted playsinline></video><p role="status"></p>
  <form action="recherche.html"><input name="q" required placeholder="Châssis, série ou client" aria-label="Recherche manuelle"><button>Rechercher</button></form></dialog>`);
  document.querySelector('#ipMenu').onclick=()=>toggleMenu();
  const theme=document.querySelector('#ipTheme');
  function apply(dark){
    document.documentElement.classList.toggle('ip-dark',dark);
    theme.setAttribute('aria-pressed',String(dark));
  }
  apply(localStorage.getItem('sbi-industrial-theme')==='dark');
  theme.onclick=()=>{
    apply(!document.documentElement.classList.contains('ip-dark'));
    localStorage.setItem('sbi-industrial-theme',theme.getAttribute('aria-pressed')==='true'?'dark':'light');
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
      const detector=new BarcodeDetector({formats:['qr_code']});
      const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}}});
      if(id!==session)return stream.getTracks().forEach(t=>t.stop());
      video.srcObject=stream;
      await video.play();
      while(session===id && dialog.open){
        const [code]=await detector.detect(video);
        if(id!==session||!dialog.open)return;
        if(code){
          const raw=code.rawValue.trim();
          const url=new URL(raw,location.href);
          const key=url.searchParams.get('id')||(!raw.includes('/')&&raw);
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

// Move existing links to preserve permissions, handlers and a single active route.
function mountIndustrialLinks(){
  for(const menu of document.querySelectorAll('.dash-sidebar .dash-menu,.side.desktop .dash-menu')){
    if(menu.querySelector('.ip-links'))continue;
    const shortcuts=document.createElement('div');
    shortcuts.className='ip-links';
    for(const [path,label] of [
      ['dashboard','Tableau de bord'],['chariots','Chariots'],
      ['modification-production','Production'],['gestion-stock-showrooms','Stock & showrooms'],
      ['planning-livraisons','Livraisons'],['agenda-planning','Agenda'],
      ['retours-clients','Maintenance'],['qr-codes','Codes QR'],['documents-production','Documents']
    ]){
      const source=menu.querySelector('a[href="'+path+'.html"]');
      if(!source&&path!=='qr-codes')continue;
      const link=source||document.createElement('a');
      if(!source){
        link.href='qr-codes.html';
        link.append(document.querySelector('.ip-tools svg').cloneNode(true),document.createElement('span'));
      }
      link.title=link.querySelector('span').textContent||label;
      link.querySelector('span').textContent=label;
      if(location.pathname.endsWith('/'+path+'.html')){
        link.classList.add('active');
        link.setAttribute('aria-current','page');
      }
      shortcuts.append(link);
    }
    const extra=document.createElement('details');
    extra.className='ip-extra';
    extra.innerHTML='<summary title="Autres outils">Autres outils</summary>';
    for(const group of menu.querySelectorAll('.nav-group')){
      // Administration remains directly accessible, even when the other tools are collapsed.
      if(group.dataset.navGroup==='administration')continue;
      for(const link of group.querySelectorAll('a')){
        if(link.classList.contains('active'))extra.open=true;
        extra.append(link);
      }
      group.remove();
    }
    menu.prepend(shortcuts,extra);
  }
}
if(document.readyState!=='complete'&&!document.querySelector('.dash-menu'))document.addEventListener('DOMContentLoaded',mountIndustrialLinks);
else mountIndustrialLinks();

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
  bar.insertAdjacentHTML('afterend','<div class="ip-top-space" aria-hidden="true"></div>');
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
