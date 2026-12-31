(function(){
  const touchDevice = navigator.maxTouchPoints > 0;
  const smallScreen = Math.min(window.screen?.width || 9999, window.screen?.height || 9999) <= 800;
  const narrowViewport = window.innerWidth <= 800;
  if (touchDevice && (smallScreen || narrowViewport)) document.documentElement.classList.add('mobile-device');
})();

(function ensureSbiButtonIcons(){
  function loadIcons(){
    if(document.querySelector('script[data-sbi-button-icons-v68]'))return;
    const script=document.createElement('script');
    script.src='js/button-icons.js?v=68.0';
    script.defer=true;
    script.dataset.sbiButtonIconsV68='1';
    document.head.appendChild(script);
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',loadIcons,{once:true});
  else loadIcons();
})();

// Enhance both copies of the shared navigation. Keep the original route and role nodes.
function initSbiNavigation(){
  // Keep the normal Parc URL (including filters) when online.
  document.addEventListener('click',event=>{
    if(navigator.onLine || event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey)return;
    const link=event.target.closest('.dash-menu a[href="chariots.html"],.ip-mobile a[href="chariots.html"]');
    if(link){event.preventDefault();location.assign('offline-fleet.html')}
  },true);
  const menus=[...document.querySelectorAll('[data-nav] > .dash-menu')];
  if(!menus.length)return;
  const svg=path=>'<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+path+'"/></svg>';
  const brand='<span class="sm-brand"><b>SB<i>I</i></b><small>GESTION<br>DU PARC</small></span>';
  const theme=document.getElementById('ipTheme');
  const scanner=document.querySelector('.ip-tools [data-scan]');
  const normalize=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
  const style=document.createElement('style');
  style.textContent=`
@layer sbiNavigation {
.sm-side{--paper:#fff;--text:#17283c;--muted:#50637a;--sm-thumb:#8799ac;--edge:#e4eaf0;--wash:#f3f6fa;--accent:#a83c06;--tint:#ffefe5}
.ip-dark .sm-side{--paper:#152539;--text:#edf3fa;--muted:#bfd0e2;--sm-thumb:#637e9c;--edge:#30445b;--wash:#203349;--accent:#ffa46e;--tint:#432b21}
.sm-side,.sm-host,.sm-host .dash-menu,.sm-side .mobile-drawer-title{box-sizing:border-box!important;background:var(--paper)!important;color:var(--text)!important;border-color:var(--edge)!important}
.sm-side,.sm-host{padding:0!important;overflow:hidden!important}
.sm-side :is(.dash-logo,.sidebar-foot,.sidebar-promo){display:none!important}
.sm-side .mobile-drawer-title{padding:0 17px!important;height:64px!important;min-height:64px!important;position:static!important}
.sm-side .mobile-drawer-close{background:var(--wash)!important;border-color:var(--edge)!important}
.sm-side .mobile-drawer-close::after{background:linear-gradient(45deg,transparent 45%,currentColor 46% 54%,transparent 55%),linear-gradient(-45deg,transparent 45%,currentColor 46% 54%,transparent 55%)!important;color:var(--text)!important;-webkit-text-fill-color:currentColor!important}
.sm-host{display:flex!important;flex-direction:column!important;gap:0!important;min-height:0!important;margin:0!important}
.sm-side>.sm-host{width:100%!important;height:100%!important}
.dashboard-mobile-drawer>.sm-host{height:calc(100% - 64px)!important}
.sm-host .dash-menu{display:block!important;flex:1 1 auto!important;width:100%!important;min-height:0!important;margin:0!important;padding:0 11px 12px!important;overflow-x:hidden!important;overflow-y:auto!important;overscroll-behavior:contain}
.sm-host,.sm-host .dash-menu{scrollbar-width:thin!important;scrollbar-color:var(--sm-thumb) transparent!important}
.sm-host::-webkit-scrollbar,.sm-host .dash-menu::-webkit-scrollbar{width:6px!important}
.sm-host::-webkit-scrollbar-thumb,.sm-host .dash-menu::-webkit-scrollbar-thumb{background:var(--sm-thumb)!important;border-radius:10px!important}
.sm-host::-webkit-scrollbar-track,.sm-host .dash-menu::-webkit-scrollbar-track{background:transparent!important}
.sm-host::-webkit-scrollbar-button,.sm-host .dash-menu::-webkit-scrollbar-button{display:none!important;height:0!important}
.sm-head,.sm-footer{flex:none;padding:0 13px}
.sm-brand{display:flex!important;flex:1!important;align-items:center;gap:12px;letter-spacing:normal;height:64px;color:var(--text);-webkit-text-fill-color:currentColor}
.sm-brand b{font:italic 1000 30px/1 Arial;letter-spacing:-2px;color:var(--text)!important}
.sm-brand i{color:#ea580c;-webkit-text-fill-color:currentColor}
.sm-brand small{font:700 9px/1.4 Arial;letter-spacing:1.3px;color:var(--muted);border-left:1px solid var(--edge);padding-left:10px}
.sm-profile,.sm-search{display:flex!important;align-items:center;gap:10px;box-sizing:border-box!important;border-radius:12px!important;color:var(--text)!important;text-decoration:none!important;margin:0 0 10px!important;padding:10px!important}
.sm-profile{background:var(--wash)!important;text-align:left!important}
.sm-avatar{width:36px;height:36px;flex:none;display:grid;place-items:center;border-radius:11px;color:white;background:#183551;font:bold 16px Arial}
.sm-profile span:nth-child(2){flex:1;min-width:0}
.sm-profile :is(b,small){display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;line-height:1.5}
.sm-profile b{font-size:14px}
.sm-profile small{font-size:12px;color:var(--muted)}
.sm-search{border:1px solid var(--edge);padding:0 10px!important;color:var(--muted)!important}
.sm-search:focus-within{border-color:var(--accent)}
.sm-search input{flex:1!important;min-width:0!important;height:40px!important;min-height:0!important;width:100%!important;border:none!important;background:transparent!important;padding:0!important;margin:0!important;box-shadow:none!important;color:var(--text)!important;font:14px Arial!important;outline:none!important}
.sm-search input::placeholder{color:var(--muted)!important}
.sm-heading{font:700 11px/1.4 Arial;letter-spacing:1.2px;text-transform:uppercase;padding:15px 11px 6px;color:var(--muted)}
.sm-empty{color:var(--muted);font-size:13px;text-align:center}
.sm-host .nav-group,.sm-host .nav-group-items{background:none!important;border:none!important;box-shadow:none!important;padding:0!important;margin:0!important}
.sm-host :is(.nav-group-toggle,a:not(.sm-profile),.sm-scan,.sm-theme,.sm-update,.sm-about){
 display:flex!important;align-items:center!important;justify-content:flex-start!important;gap:12px!important;min-height:44px!important;height:auto!important;width:100%!important;box-sizing:border-box!important;
 font:600 15px/1.35 Arial,sans-serif!important;letter-spacing:normal!important;text-transform:none!important;white-space:normal!important;text-align:left!important;
 border:0!important;border-radius:11px!important;margin:2px 0!important;padding:10px!important;box-shadow:none!important;color:var(--text)!important;-webkit-text-fill-color:currentColor!important;background:transparent!important;text-decoration:none!important}
.sm-host :is(.nav-group-label,a>span:not(.sm-avatar),.sm-footer button>span,.sm-scan>span){min-width:0!important;max-width:none!important;overflow-wrap:anywhere;white-space:normal!important;color:inherit!important;font:inherit!important;letter-spacing:inherit!important;text-transform:none!important}
.sm-host :is(svg,.ip-group-icon,.nav-svg){width:20px!important;height:20px!important;min-width:20px!important;flex:0 0 20px!important;margin:0!important;color:var(--muted)!important}
.sm-host .nav-group-chevron,.sm-profile svg{width:15px!important;height:15px!important;min-width:15px!important;flex-basis:15px!important;margin-left:auto!important}
.sm-host :is(.nav-group-toggle,a,.sm-scan,.sm-theme,.sm-update,.sm-about):hover{background:var(--wash)!important}
.sm-host :is(a.active,.nav-group:has(a.active)>.nav-group-toggle){background:var(--tint)!important;color:var(--accent)!important}
.sm-host :is(.is-open>.nav-group-toggle,.is-open>.nav-group-toggle svg,.active svg,.sm-scan svg){color:var(--accent)!important}
.sm-host .nav-group:not(.is-open,.sm-direct)>.nav-group-items{display:none!important}
.sm-host :is(.is-open,.sm-direct)>.nav-group-items,.sm-host .sm-filtered .nav-group>.nav-group-items{display:block!important}
.sm-host .nav-group:not(.sm-direct)>.nav-group-items{border-left:1px solid var(--edge)!important;margin-left:19px!important;padding-left:9px!important}
.sm-host .nav-group:not(.sm-direct) a{font-size:14px!important;gap:9px!important;min-height:44px!important;font-weight:500!important;padding:8px!important}
.sm-host .nav-group:not(.sm-direct) a svg{display:none!important}
.sm-host .nav-group:not(.sm-direct) a::before{content:""!important;display:block!important;position:static!important;background:currentColor!important;opacity:.6!important;width:5px!important;height:5px!important;flex:none;border-radius:50%}
.sm-count{font:700 10px Arial;background:var(--tint);color:var(--accent);padding:3px 5px;border-radius:6px}
.sm-host :is(.hidden,[hidden],.sm-miss,.sm-filtered .sm-heading,.sm-count:empty,.sm-filtered .nav-group-chevron),.sm-host .nav-group:not(:has(a:not(.hidden),.sm-about)){display:none!important}
.sm-footer{border-top:1px solid var(--edge);padding:6px 12px max(6px,env(safe-area-inset-bottom))}
.sm-footer .logout-link,.sm-footer .logout-link svg{color:#b53232!important}
.ip-dark .sm-footer .logout-link,.ip-dark .sm-footer .logout-link svg{color:#ff9389!important}
.sm-theme i{flex:none;margin-left:auto;border-radius:20px;background:#abb8c7;width:32px;padding:3px}
.sm-theme i:before{content:"";display:block;width:13px;height:13px;background:white;border-radius:50%}
.sm-theme[aria-checked=true] i{background:#ea580c}
.sm-theme[aria-checked=true] i:before{transform:translateX(13px)}
.sm-theme:disabled{opacity:.6}
.sm-update,.sm-about{cursor:pointer}
.sm-about:focus-visible{outline:2px solid var(--accent)!important}
dialog.sm-info{width:min(350px,90vw);max-height:85dvh;overflow:auto;box-sizing:border-box;margin:auto;border:1px solid var(--edge);border-radius:20px;padding:22px;background:var(--paper);color:var(--text);font:14px/1.5 Arial,sans-serif;box-shadow:0 18px 60px #061b3533;text-align:left}
.sm-info::backdrop{background:rgba(4,18,31,.55)}
.sm-info h2{font:700 20px/1.3 Arial,sans-serif;margin:0;color:var(--text)}
.sm-info p{color:var(--muted);font-size:13px;margin:4px 0 12px}
.sm-info dl{margin:18px 0}
.sm-info dl div{display:flex;justify-content:space-between;gap:14px;padding:11px 0;border-top:1px solid var(--edge)}
.sm-info dt{color:var(--muted)}
.sm-info dd{margin:0;text-align:right;overflow-wrap:anywhere;font-weight:600;font-variant-numeric:tabular-nums}
.sm-info h3{margin:0 0 8px;font:700 15px/1.4 Arial,sans-serif;color:var(--text)}
.sm-info ul{padding:0 0 0 18px;margin:0 0 16px;list-style:disc;overflow-wrap:anywhere}
.sm-info li+li{margin-top:7px}
.sm-info li::marker{color:var(--accent)}
.sm-info button{cursor:pointer;width:100%;min-height:44px;border:none;border-radius:12px;background:var(--tint);color:var(--accent);font-weight:700}
.sm-info .sm-restart:not([hidden]){display:flex;justify-content:center;align-items:center;gap:8px;margin-bottom:10px;background:#00695f!important;color:white!important}
.sm-info .sm-restart[hidden]{display:none!important}
.sm-update:disabled{cursor:wait}
.sm-update:focus-visible{outline:2px solid var(--accent)!important;outline-offset:-2px}
.sm-update small,.sm-update-status{display:block;color:var(--muted)!important;-webkit-text-fill-color:currentColor!important;font:500 12px/1.4 Arial,sans-serif!important;letter-spacing:normal!important;text-transform:none!important}
.sm-update small{margin-top:2px;font-variant-numeric:tabular-nums}
.sm-update-status{padding:0 8px 7px 40px;text-align:left;overflow-wrap:anywhere}
.sm-update-status:empty{display:none}
.sm-update-status[data-state=ok]{color:#08734a!important}
.ip-dark .sm-update-status[data-state=ok]{color:#74ddb3!important}
.sm-update-status[data-state=error],.sm-host .sm-update[aria-busy=true] svg{color:var(--accent)!important}
@media(prefers-reduced-motion:no-preference){
  .sm-update[aria-busy=true] svg{animation:smRotate 1s linear infinite}
  @keyframes smRotate{to{transform:rotate(360deg)}}
}
/* A pinned sidebar reserves its width. Hover expansion overlays the page. */
@media(min-width:801px){
 body:is(.sidebar-pinned,.sidebar-hover-expanded){--sm-width:280px}
 body:is(.sidebar-pinned,.sidebar-hover-expanded) :is(.dash-sidebar,.side.desktop).sm-side{
   width:var(--sm-width)!important;max-width:var(--sm-width)!important;flex-basis:var(--sm-width)!important
 }
 body.dashboard-page.sidebar-pinned :is(.dash-main,.pro-site-footer){
   margin-left:var(--sm-width)!important;width:calc(100% - var(--sm-width))!important
 }
 body.dashboard-page.sidebar-hover-expanded .pro-menu-btn{left:calc(var(--sm-width) + 3px)!important}
}
@media(min-width:1001px){
 body.industrial.sidebar-pinned .layout{grid-template-columns:var(--sm-width) minmax(0,1fr)!important}
}
.overlay.open>.dashboard-mobile-drawer.sm-side{
 width:min(90vw,356px)!important;max-width:calc(100vw - 36px)!important
}
@media(max-width:800px){.side.desktop.sm-host{display:none!important}}
@media(min-width:801px){
.sidebar-rail:not(.sidebar-hover-expanded) .sm-side:not(.dashboard-mobile-drawer) :is(.sm-head,.sm-heading,.sm-count,.nav-group-label,.nav-group-chevron,.sm-footer span,.sm-theme i,.sm-scan span,.sm-direct a span){display:none!important}
.sidebar-rail:not(.sidebar-hover-expanded) .sm-side:not(.dashboard-mobile-drawer) :is(.dash-menu,.sm-footer){padding:8px 5px!important}
.sidebar-rail:not(.sidebar-hover-expanded) .sm-side:not(.dashboard-mobile-drawer) :is(.nav-group-toggle,.sm-scan,.sm-direct a,.sm-footer>* ){justify-content:center!important}
.sidebar-rail:not(.sidebar-hover-expanded) .sm-side:not(.dashboard-mobile-drawer) .nav-group:not(.sm-direct) .nav-group-items{display:none!important}
}
#mobileMenu.open,#mobileMenu.open>.dashboard-mobile-drawer{transition:none!important}
#mobileMenu.open{
  background:rgba(4,18,31,calc(.52 * var(--sm-progress,0)))!important;
  backdrop-filter:none!important;-webkit-backdrop-filter:none!important;
}
#mobileMenu.open>.dashboard-mobile-drawer{
  transform:translate3d(calc((var(--sm-progress,0) - 1) * 100%),0,0)!important;
  box-shadow:8px 0 28px rgba(0,0,0,calc(.24 * var(--sm-progress,0)))!important;
}
@media(prefers-reduced-motion:no-preference){
  #mobileMenu.open:not(.sm-dragging){transition:background-color .22s ease-out!important}
  #mobileMenu.open:not(.sm-dragging)>.dashboard-mobile-drawer{
    transition:transform .22s cubic-bezier(.2,.75,.25,1),box-shadow .22s ease-out!important;
  }
}
@media(max-height:640px){
.sm-host{overflow-y:auto!important}
.sm-host .dash-menu{flex:none!important;overflow:visible!important}
}
}

  `;
  style.media="screen";
  document.head.prepend(style);
  menus.forEach((menu,index)=>{
    const host=menu.parentElement,side=host.closest('aside')||host;
    host.classList.add('sm-host');
    side.classList.add('sm-side');
    const mobile=!!host.closest('.overlay');
    const title=side.querySelector('.mobile-drawer-title-text');
    if(title)title.outerHTML=brand;
    host.insertAdjacentHTML('afterbegin',`
      <div class="sm-head">
        ${mobile?'':brand}
        <a class="sm-profile" href="profile.html">
          <span class="sm-avatar"></span><span><b></b><small></small></span>${svg('m9 6 6 6-6 6')}
        </a>
        <label class="sm-search">${svg('M3 10a7 7 0 1 0 14 0a7 7 0 1 0-14 0M15 15l6 6')}
          <input type="search" autocomplete="off" placeholder="Rechercher un menu…" aria-label="Rechercher un menu">
        </label>
      </div>`);
    const groups=[...menu.querySelectorAll('.nav-group')];
    const group=id=>menu.querySelector('[data-nav-group="'+id+'"]');
    // Single destinations are direct links, with no redundant expansion step.
    for(const id of ['pilotage','sav']){
      const item=group(id);
      item.classList.add('sm-direct');
      item.querySelector('button').remove();
    }
    for(const item of groups){
      const toggle=item.querySelector('.nav-group-toggle');
      if(!toggle)continue;
      const list=item.querySelector('.nav-group-items');
      list.id+='-'+index;
      toggle.setAttribute('aria-controls',list.id);
      toggle.title=toggle.textContent.trim();
    }
    for(const id of ['parc','livraisons']){
      const count=document.createElement('span');
      count.className='sm-count';
      group(id).querySelector('.nav-group-label').after(count);
    }
    const shortcut=document.createElement('button');
    shortcut.type='button';
    shortcut.className='sm-scan';
    shortcut.innerHTML=svg('M3 3h6v6H3zM15 3h6v6h-6zM3 15h6v6H3zM15 15h3v3h3v3h-6')+'<span>Scanner QR</span>';
    shortcut.hidden=!scanner;
    shortcut.onclick=()=>{if(mobile)closeMobileMenu();scanner?.click()};
    if(!mobile)menu.append(shortcut);
    const empty=document.createElement('p');
    empty.className='sm-empty';
    empty.textContent='Aucun menu trouvé';
    empty.hidden=true;
    menu.append(empty);
    const footer=document.createElement('div');
    footer.className='sm-footer';
    if(theme){
      footer.innerHTML='<button type="button" class="sm-theme" role="switch">'+svg('M20 15A9 9 0 0 1 9 3a9 9 0 1 0 11 12z')+'<span>Mode sombre</span><i></i></button>';
      footer.firstElementChild.onclick=()=>theme.click();
    }
    const update=document.createElement('button');
    update.type='button';
    update.className='sm-update';
    update.title='Vérifier les mises à jour';
    update.setAttribute('aria-label',update.title);
    update.setAttribute('aria-describedby','sm-version-'+index+' sm-status-'+index);
    update.innerHTML=svg('M20 11a8 8 0 0 0-14-4L3 10m0-6v6h6M4 13a8 8 0 0 0 14 4l3-3m0 6v-6h-6')+
      '<span><span class="sm-update-label">Vérifier les mises à jour</span><small id="sm-version-'+index+'">Version 4.3</small></span>';
    const status=document.createElement('span');
    status.className='sm-update-status';
    status.id='sm-status-'+index;
    status.setAttribute('role','status');
    update.onclick=()=>{
      if(window.SbiUpdates)window.SbiUpdates.check();
      else status.textContent='Vérification indisponible. Réessayez dans un instant.';
    };
    const about=document.createElement('button');
    about.type='button';
    about.className='sm-about';
    about.title='À propos de SBI';
    about.setAttribute('aria-label',about.title);
    about.setAttribute('aria-haspopup','dialog');
    about.innerHTML=svg('M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 11v6m0-10v.5')+'<span>À propos de SBI</span>';
    about.onclick=()=>{
      const dialog=document.createElement('dialog');
      dialog.className='sm-info';
      dialog.setAttribute('aria-labelledby','sm-info-title-'+index);
      dialog.innerHTML='<h2 id="sm-info-title-'+index+'">À propos de SBI</h2>'+
        '<p>Gestion des chariots élévateurs</p><dl></dl><p role="status"></p><button type="button" autofocus>Fermer</button>';
      const close=dialog.querySelector('button');
      const restart=document.createElement('button');
      restart.type='button';
      restart.className='sm-restart';
      restart.hidden=true;
      restart.textContent='Relancer SBI';
      close.before(restart);
      restart.onclick=async()=>{
        if(restart.disabled)return;
        restart.disabled=true;
        try{
          await window.SbiUpdates.restart();
        }catch{
          restart.disabled=false;
          dialog.querySelector('[role=status]').textContent='Relance impossible. Fermez puis rouvrez SBI.';
        }
      };
      const renderInfo=()=>{
        const list=dialog.querySelector('dl');
        list.replaceChildren();
        const row=(label,value)=>{
          const pair=document.createElement('div'),term=document.createElement('dt'),detail=document.createElement('dd');
          term.textContent=label;
          detail.textContent=value;
          pair.append(term,detail);
          list.append(pair);
        };
        if(window.Capacitor?.isNativePlatform?.()){
          const versions=window.SbiUpdates?.versions?.();
          restart.hidden=!versions?.pending || update.disabled;
          row('Version APK',versions?.apk || 'Chargement…');
          row('Version web active',versions?.web || 'Chargement…');
          if(versions?.web && versions.notes?.length && !dialog.querySelector('h3')){
            const title=document.createElement('h3'),changes=document.createElement('ul');
            title.textContent='Nouveautés de la version '+versions.web;
            for(const note of versions.notes){
              const item=document.createElement('li');
              item.textContent=note;
              changes.append(item);
            }
            list.after(title,changes);
          }
        }else{
          row('Version web',update.querySelector('small').textContent.replace(/^Version /,''));
        }
        dialog.querySelector('[role=status]').textContent=update.disabled?'Vérification en cours…':status.textContent;
      };
      const watcher=new MutationObserver(renderInfo);
      watcher.observe(update,{childList:true,subtree:true,attributes:true,attributeFilter:['disabled']});
      watcher.observe(status,{childList:true});
      dialog.onclose=()=>{watcher.disconnect();dialog.remove()};
      close.onclick=()=>dialog.close();
      dialog.onkeydown=e=>{if(e.key==='Escape')e.stopPropagation()};
      side.append(dialog);
      renderInfo();
      dialog.showModal();
    };
    group('settings').querySelector('.nav-group-items').append(about,update,status);
    footer.append(menu.querySelector('.logout-link'));
    menu.querySelector('.nav-separator').remove();
    host.append(footer);
    const input=host.querySelector('.sm-search input');
    function filter(){
      const q=normalize(input.value);
      let found=false;
      for(const item of groups){
        const parent=normalize(item.querySelector('.nav-group-label')?.textContent||'').includes(q);
        let visible=false;
        for(const a of item.querySelectorAll('a,.sm-about,.sm-update')){
          const match=parent||normalize(a.textContent).includes(q);
          a.classList.toggle('sm-miss',!match);
          if(match&&!a.hidden&&!a.classList.contains('hidden'))visible=true;
        }
        item.classList.toggle('sm-miss',!!q&&!visible);
        found||=visible&&!item.hidden;
        const toggle=item.querySelector('button');
        if(toggle){
          toggle.disabled=!!q;
          toggle.setAttribute('aria-expanded',String(q?visible:item.classList.contains('is-open')));
        }
      }
      menu.classList.toggle('sm-filtered',!!q);
      shortcut.hidden=mobile||!scanner||!normalize(shortcut.textContent).includes(q);
      empty.hidden=!q||found||!shortcut.hidden;
    }
    input.oninput=()=>{filter();menu.scrollTop=0};
    input.onkeydown=e=>{
      if(e.key==='Escape'&&input.value){e.preventDefault();e.stopPropagation();input.value='';filter()}
    };
    const roles=new MutationObserver(()=>{if(input.value)filter()});
    for(const a of menu.querySelectorAll('.admin-only-nav')){
      roles.observe(a,{attributes:true,attributeFilter:['class']});
    }
  });
  const byId=id=>document.getElementById(id);
  function syncAccount(){
    for(const profile of document.querySelectorAll('.sm-profile')){
      profile.querySelector('b').textContent=byId('userTopName')?.textContent||'Mon profil';
      profile.querySelector('small').textContent=byId('userTopRole')?.textContent||'';
      profile.querySelector('.sm-avatar').textContent=byId('userTopAvatar')?.textContent||'U';
    }
    for(const button of document.querySelectorAll('.sm-theme')){
      button.disabled=theme.disabled;
      button.setAttribute('aria-checked',String(document.documentElement.classList.contains('ip-dark')));
    }
  }
  const account=new MutationObserver(syncAccount);
  for(const id of ['userTopName','userTopRole','userTopAvatar']){
    if(byId(id))account.observe(byId(id),{childList:true,subtree:true,characterData:true});
  }
  if(theme)account.observe(theme,{attributes:true,attributeFilter:['aria-pressed','disabled']});
  syncAccount();
  // Reuse the dashboard's rendered totals, including its existing offline rules.
  const tasks=byId('sxTasks');
  if(tasks){
    const refresh=()=>{
      const summary=tasks.querySelector('p');
      const today=summary?.firstChild?.textContent.match(/^(\d+) livraison/);
      const pending=summary?.querySelector('a[href="controle-informations.html"]')?.textContent.match(/^(\d+)/);
      for(const [id,value,label] of [['parc',pending,'Fiches incomplètes'],['livraisons',today,'Livraisons aujourd’hui']]){
        for(const count of document.querySelectorAll('[data-nav-group="'+id+'"] .sm-count')){
          count.textContent=Number(value?.[1])?value[1]:'';
          count.title=label;
          count.setAttribute('aria-label',label+' '+count.textContent);
        }
      }
    };
    new MutationObserver(refresh).observe(tasks,{childList:true,subtree:true});
    refresh();
  }
}

function menuHTML(){
  const icon=(d)=>`<svg class="nav-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const link=(href,label,d,extra='')=>`<a href="${href}"${extra?` class="${extra}"`:''}>${icon(d)}<span>${label}</span></a>`;
  const group=(id,label,items)=>`<section class="nav-group" data-nav-group="${id}">
    <button type="button" class="nav-group-toggle" aria-expanded="false" aria-controls="nav-items-${id}">
      <span class="nav-group-label">${label}</span>
      <svg class="nav-group-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
    </button>
    <div class="nav-group-items" id="nav-items-${id}">${items}</div>
  </section>`;
  return `<div class="nav dash-menu">
    ${group('pilotage','Accueil',
      link('dashboard.html','Tableau de bord','<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>'))}
    ${group('parc','Parc',
      link('chariots.html','Tous les engins','<path d="M3 16l2-7h10l5 4v3"/><path d="M5 16h14"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/><path d="M15 9V5h3v5"/>')+
      link('controle-informations.html','Contrôle des fiches','<path d="M8 3h8l4 4v14H4V3z"/><path d="M8 11h8M8 15h8M8 7h3"/>')+
      link('affectation.html','Affectation commerciale','<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M16 11h6"/>'))}
    ${group('stock','Stock',
      link('gestion-stock-showrooms.html','Stock central & showrooms','<path d="M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6M9 9h.01M15 9h.01"/>')+
      link('transfert-parcs.html','Transfert entre les parcs','<path d="M4 7h13l-3-3M20 17H7l3 3M17 7l3 3-3 3M7 17l-3-3 3-3"/>')+
      link('inventaire-stock.html','Inventaire du stock','<path d="M5 4h14v16H5z"/><path d="m8 11 2 2 5-5M8 17h8"/>'))}
    ${group('commercial','Production',
      link('production.html?gestion','Parc Production','<path d="M3 17V9h6V4h5l3 6v7m-8-8v8M20 3v16h3"/><circle cx="6" cy="18" r="2"/><circle cx="14" cy="18" r="2"/>','production-owner hidden')+
      link('modification-production.html','Modification production','<path d="M4 7h16v10H4z"/><path d="M8 17v3M16 17v3M7 4h10M9 8l2 2 4-4"/>','admin-only-nav hidden'))}
    ${group('livraisons','Planning',
      link('agenda-planning.html','Agenda','<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M7 2v4M17 2v4M3 9h18M8 13h3M8 17h5"/>')+
      link('preparation-livraison.html','Préparation','<path d="M5 3h14v18H5zM8 12l3 3 5-6"/>')+
      link('planning-livraisons.html','Livraisons','<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M7 2v4M17 2v4M3 9h18"/><path d="M8 13h2M12 13h2M16 13h0M8 17h2M12 17h2"/>'))}
    ${group('documents','Documents',
      link('ordre-mission.html','Ordre de mission','<path d="M5 3h10l4 4v14H5zM14 3v5h5M8 11h4m-4 4h2m4 1 2 2 4-5"/>')+
      link('fiche-livraison.html','Fiche de livraison','<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v5h4M9 12h7M9 16h7"/>')+
      link('demande-fourches.html','Demande de fourches ou de matériel','<path d="M5 3v18M5 8h13v4H5M18 8v4M18 12v8M15 20h6"/>')+
      link('documents-production.html','Fiches de production & essais','<path d="M7 3h8l4 4v14H5V3z"/><path d="M15 3v5h4M8 12h8M8 16h8"/>'))}
    ${group('sav','SAV',
      link('retours-clients.html','Pannes & retours clients','<path d="M3 12h4l3 8 4-16 3 8h4"/><circle cx="12" cy="12" r="10"/>'))}
    ${group('settings','Paramètres',
      link('gestion.html','Gestion utilisateurs','<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3.3 2.7-5 6-5s6 1.7 6 5"/><path d="M17 11a3 3 0 1 0 0-6M17 15c2.4 0 4 1.5 4 4"/>','admin-only-nav hidden')+
      link('licence.html','Gestion de la licence','<path d="M12 3l2.2 1.5 2.7-.1.8 2.6 2.2 1.6-1 2.5.5 2.7-2.5 1.1-.9 2.5-2.7-.2L12 21l-2.3-1.6-2.7.2-.9-2.5-2.5-1.1.5-2.7-1-2.5L5.3 8.6l.8-2.6 2.7.1L12 3z"/><circle cx="12" cy="12" r="3"/>','admin-only-nav hidden'))}
    <div class="nav-separator"></div>
    ${link('#','Déconnexion','<path d="M9 5H4v14h5M13 8l4 4-4 4M17 12H8"/>','logout-link')}
  </div>`;
}
function nav(){
  const page=location.pathname.split('/').pop()||'dashboard.html';
  document.querySelectorAll('.nav a').forEach(a=>a.classList.toggle('active',a.getAttribute('href')===page));
  document.querySelectorAll('.nav-group').forEach(group=>{
    const active=!!group.querySelector('a.active') || (page==='offline-fleet.html' && group.dataset.navGroup==='parc');
    group.classList.toggle('is-open',active);
    const toggle=group.querySelector('.nav-group-toggle');
    if(toggle)toggle.setAttribute('aria-expanded',active?'true':'false');
  });
}
function wireNavGroups(root=document){
  root.querySelectorAll('.nav-group-toggle').forEach(toggle=>{
    if(toggle.dataset.groupWired==='1')return;
    toggle.dataset.groupWired='1';
    toggle.addEventListener('click',()=>{
      const group=toggle.closest('.nav-group');
      const menu=toggle.closest('.dash-menu');
      if(!group||!menu)return;
      const shouldOpen=!group.classList.contains('is-open');
      menu.querySelectorAll('.nav-group.is-open').forEach(other=>{
        if(other!==group){other.classList.remove('is-open');other.querySelector('.nav-group-toggle')?.setAttribute('aria-expanded','false');}
      });
      group.classList.toggle('is-open',shouldOpen);
      toggle.setAttribute('aria-expanded',shouldOpen?'true':'false');
    });
  });
}
let mobileDrawer;
function toggleMenu(force){
  mobileDrawer?.(force);
}
function initMobileDrawer(){
  const overlay=document.getElementById('mobileMenu');
  const side=overlay?.querySelector('.dashboard-mobile-drawer');
  if(!side)return;
  const mobile=matchMedia('(max-width:800px), (hover:none) and (pointer:coarse)');
  const reduced=matchMedia('(prefers-reduced-motion:reduce)');
  const buttons=document.querySelectorAll('.menu-btn,#ipMenu');
  let open=false,gesture=null,closeTimer;
  const progress=value=>overlay.style.setProperty('--sm-progress',Math.max(0,Math.min(1,value)));
  function mount(){
    clearTimeout(closeTimer);
    overlay.classList.add('open');
    // Measure once after display:none, before starting the slide.
    return side.offsetWidth;
  }
  function hide(){
    if(!open&&!gesture?.dragging)overlay.classList.remove('open');
  }
  function setOpen(next){
    const dragged=gesture?.dragging;
    resetGesture();
    if(next===open&&!dragged)return;
    open=next;
    if(open)mount();
    overlay.classList.remove('sm-dragging');
    progress(open?1:0);
    document.body.classList.toggle('menu-open',open);
    side.inert=!open;
    for(const button of buttons){
      button.setAttribute('aria-expanded',String(open));
      if(button.id==='ipMenu')continue;
      button.setAttribute('aria-label',open?'Fermer le menu':'Ouvrir le menu');
      button.classList.toggle('is-open',open);
    }
    if(!open){
      if(reduced.matches||!mobile.matches)hide();
      else closeTimer=setTimeout(hide,260);
    }
  }
  mobileDrawer=force=>setOpen(typeof force==='boolean'?force:!open);
  for(const button of buttons){
    button.setAttribute('aria-controls',overlay.id);
    button.setAttribute('aria-expanded','false');
  }
  side.inert=true;
  side.addEventListener('transitionend',event=>{
    if(event.target===side&&event.propertyName==='transform')hide();
  });
  function resetGesture(){
    document.removeEventListener('touchmove',move,true);
    gesture=null;
  }
  function cancel(){setOpen(open)}
  function start(event){
    if(gesture)cancel();
    if(!mobile.matches||event.touches.length!==1||window.top!==window.self)return;
    const touch=event.touches[0],target=event.target;
    if(open ? !overlay.contains(target) : touch.clientX>44)return;
    if(target.closest('input,textarea,select,[contenteditable],video,canvas,dialog,[role="dialog"],.modal,.chariot-table-wrap'))return;
    if(!open&&document.querySelector('dialog[open],.sbi-popup-open,.cs-modal-open,.public-share-mode'))return;
    gesture={x:touch.clientX,y:touch.clientY,started:event.timeStamp,dragging:false};
    // Only a potential edge swipe needs a cancellable listener. Leave normal scrolling alone.
    document.addEventListener('touchmove',move,{capture:true,passive:false});
  }
  function move(event){
    const touch=event.touches[0];
    if(!gesture||event.touches.length!==1||!event.cancelable)return cancel();
    const dx=touch.clientX-gesture.x,dy=touch.clientY-gesture.y;
    if(!gesture.dragging){
      if(Math.max(Math.abs(dx),Math.abs(dy))<8)return;
      if((open ? -dx : dx)<=Math.abs(dy)*1.3)return resetGesture();
      gesture.dragging=true;
      overlay.classList.add('sm-dragging');
      gesture.width=mount();
    }
    event.preventDefault();
    progress((open?1:0)+dx/gesture.width);
  }
  function end(event){
    if(!gesture?.dragging)return resetGesture();
    if(event.cancelable)event.preventDefault();
    const distance=(event.changedTouches[0].clientX-gesture.x)*(open?-1:1);
    const flick=distance>=36&&distance/(event.timeStamp-gesture.started)>.45;
    const commit=distance>=gesture.width*.32||flick;
    setOpen(commit ? !open : open);
  }
  document.addEventListener('touchstart',start,{passive:true,capture:true});
  document.addEventListener('touchend',end,{passive:false,capture:true});
  document.addEventListener('touchcancel',cancel,{passive:true,capture:true});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)cancel()});
  window.addEventListener('resize',()=>{if(!mobile.matches)setOpen(false);else cancel()});
}
function closeMobileMenu(){toggleMenu(false)}
function handleMobileNavClick(e){
  const a=e.currentTarget;
  if(!a || a.getAttribute('href')==='#') return;
  // Give the tap a deterministic visual response, then close the drawer.
  a.classList.add('tap-active');
  window.setTimeout(()=>a.classList.remove('tap-active'),180);
  closeMobileMenu();
}
function initDashboardHoverSidebar(){
  const body=document.body;
  const isDashboard=body.classList.contains('professional-dashboard');
  const sidebar=isDashboard
    ? body.querySelector('.professional-dashboard .dash-sidebar')
    : body.querySelector('.layout > .side.desktop');
  if(!sidebar)return;
  const touchLike=()=>window.innerWidth<=800||
    document.documentElement.classList.contains('mobile-device')||
    !!(window.matchMedia&&window.matchMedia('(hover: none) and (pointer: coarse)').matches);
  const syncMode=()=>{
    if(touchLike()){
      body.classList.remove('sidebar-rail','sidebar-hover-expanded','sidebar-pinned');
      return;
    }
    if(!body.classList.contains('sidebar-pinned'))body.classList.add('sidebar-rail');
  };
  syncMode();
  const menuBtn=document.querySelector('.pro-menu-btn');
  if(menuBtn){
    menuBtn.setAttribute('aria-expanded',body.classList.contains('sidebar-pinned')?'true':'false');
    menuBtn.setAttribute('aria-label',body.classList.contains('sidebar-pinned')?'Réduire le menu':'Ouvrir le menu au survol');
    menuBtn.title=menuBtn.getAttribute('aria-label');
  }
  sidebar.querySelectorAll('.nav a,.dash-menu a').forEach(a=>{
    const label=(a.querySelector('span')?.textContent||a.textContent||'').trim();
    if(label){a.setAttribute('aria-label',label);a.title=label;}
  });
  if(sidebar.dataset.hoverExpandReady==='1')return;
  sidebar.dataset.hoverExpandReady='1';
  const expand=()=>{
    if(!touchLike()&&body.classList.contains('sidebar-rail')&&!body.classList.contains('sidebar-pinned')){
      body.classList.add('sidebar-hover-expanded');
      if(menuBtn)menuBtn.setAttribute('aria-expanded','true');
    }
  };
  const collapse=()=>{
    if(!touchLike()&&body.classList.contains('sidebar-rail')&&!body.classList.contains('sidebar-pinned')){
      body.classList.remove('sidebar-hover-expanded');
      if(menuBtn)menuBtn.setAttribute('aria-expanded','false');
    }
  };
  sidebar.addEventListener('mouseenter',expand);
  sidebar.addEventListener('mouseleave',collapse);
  sidebar.addEventListener('focusin',expand);
  sidebar.addEventListener('focusout',()=>{
    window.setTimeout(()=>{if(!sidebar.contains(document.activeElement))collapse()},0);
  });
  window.addEventListener('resize',syncMode);
}
function toggleSidebar(force){
  if(matchMedia('(max-width:800px), (hover:none) and (pointer:coarse)').matches){toggleMenu(force);return}
  // Clicking the dashboard menu button pins the sidebar open; clicking again returns it to hover mode.
  const pinned=typeof force==='boolean'?!force:!document.body.classList.contains('sidebar-pinned');
  document.body.classList.toggle('sidebar-pinned',pinned);
  document.body.classList.toggle('sidebar-rail',!pinned);
  document.body.classList.remove('sidebar-hover-expanded');
  const sidebar=document.querySelector('.professional-dashboard .dash-sidebar');
  if(!pinned&&sidebar?.matches(':hover'))document.body.classList.add('sidebar-hover-expanded');
  const btn=document.querySelector('.pro-menu-btn');
  if(btn){
    btn.setAttribute('aria-expanded',pinned?'true':'false');
    btn.setAttribute('aria-label',pinned?'Réduire le menu':'Garder le menu ouvert');
    btn.title=pinned?'Réduire le menu':'Garder le menu ouvert';
  }
}
function goToGlobalSearch(query='',from='',to='',focusDate=false){
  const url=new URL('recherche.html',location.href);
  if(String(query||'').trim())url.searchParams.set('q',String(query).trim());
  if(from)url.searchParams.set('from',from);
  if(to)url.searchParams.set('to',to);
  if(focusDate)url.searchParams.set('focusDate','1');
  location.href=url.href;
}
function openGlobalDateSearch(){
  const input=document.getElementById('siteGlobalSearchInput')||document.getElementById('dashboardSearch');
  goToGlobalSearch(input?.value||'','','',true);
}
function isSbiChassisSearchValue(value){
  const q=String(value||'').trim().toUpperCase();
  return q.length>=3 && /^G6[A-Z0-9-]+$/.test(q);
}
function sbiChassisCreateSuggestionHTML(value){
  const chassis=String(value||'').trim().toUpperCase();
  if(!isSbiChassisSearchValue(chassis))return '';
  const url='nouveau-chariot.html?chassis='+encodeURIComponent(chassis);
  let exists=false;
  try{exists=typeof CHARIOTS!=='undefined'&&Array.isArray(CHARIOTS)&&CHARIOTS.some(c=>String(c?.chassis||'').trim().toUpperCase()===chassis)}catch(_){}
  const admin=typeof isAdmin==='function'&&isAdmin();
  if(!admin)return '<div class="sbi-chassis-create-note">Créer un chariot avec ce numéro : option réservée à l’administrateur.</div>';
  const note=exists
    ? 'Ce numéro existe déjà. Le contrôle châssis + moteur reste appliqué.'
    : 'Numéro non trouvé : il sera prérempli dans le formulaire.';
  return '<a class="sbi-chassis-create-action" href="'+url+'"><span class="sbi-chassis-create-plus" aria-hidden="true">＋</span><span class="sbi-chassis-create-copy"><strong>Créer un chariot avec ce numéro</strong><small>'+note+'</small></span><span class="sbi-chassis-create-arrow" aria-hidden="true">→</span></a>';
}
function initSbiChassisCreateSuggestion(input,wrapper,panel){
  if(!input||!wrapper||!panel||input.dataset.chassisCreateReady==='1')return;
  input.dataset.chassisCreateReady='1';
  const render=()=>{
    // The shared live results dropdown now owns search suggestions on app pages.
    // Keep this legacy chassis-only panel as a fallback if the shared search is unavailable.
    if(typeof window.__openDashboardSearch==='function'){
      panel.innerHTML='';
      panel.classList.remove('open');
      panel.setAttribute('aria-hidden','true');
      return;
    }
    const html=sbiChassisCreateSuggestionHTML(input.value);
    panel.innerHTML=html;
    panel.classList.toggle('open',!!html);
    panel.setAttribute('aria-hidden',html?'false':'true');
  };
  input.addEventListener('input',render);
  input.addEventListener('focus',render);
  input.addEventListener('keydown',e=>{if(e.key==='Escape'){panel.classList.remove('open');panel.setAttribute('aria-hidden','true')}});
  document.addEventListener('click',e=>{
    if(!wrapper.contains(e.target)){panel.classList.remove('open');panel.setAttribute('aria-hidden','true')}
  });
}
function initSiteGlobalSearch(){
  const page=location.pathname.split('/').pop()||'dashboard.html';
  if(['index.html','maintenance.html'].includes(page))return;
  const dashboard=document.querySelector('.pro-header');
  if(dashboard){
    const shell=dashboard.querySelector('.dashboard-search-shell');
    if(shell&&!shell.querySelector('.sbi-global-date-btn')){
      const btn=document.createElement('button');btn.type='button';btn.className='sbi-global-date-btn';btn.title='Recherche par date';btn.setAttribute('aria-label','Recherche globale par date');btn.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18M8 14h3M8 17h6"/></svg>';
      btn.addEventListener('click',openGlobalDateSearch);shell.appendChild(btn);
    }
    return;
  }
  const header=document.querySelector('header.top');
  if(!header||header.querySelector('.sbi-global-searchbar'))return;
  const form=document.createElement('form');form.className='sbi-global-searchbar';form.setAttribute('role','search');form.setAttribute('aria-label','Recherche globale dans le site');
  form.innerHTML='<input id="siteGlobalSearchInput" type="search" autocomplete="off" placeholder="Recherche globale : châssis, série, client, moteur..." aria-label="Rechercher dans tout le site"><button class="sbi-global-submit" type="submit" aria-label="Lancer la recherche"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m16 16 5 5"/></svg></button><button class="sbi-global-date-btn" type="button" title="Rechercher par date" aria-label="Recherche par date"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18M8 14h3M8 17h6"/></svg></button>';
  form.addEventListener('submit',e=>{e.preventDefault();goToGlobalSearch(form.querySelector('input')?.value||'')});
  form.querySelector('.sbi-global-date-btn')?.addEventListener('click',()=>openGlobalDateSearch());
  const wrapper=document.createElement('div');wrapper.className='sbi-global-search-wrap';
  wrapper.appendChild(form);
  const panel=document.createElement('div');panel.className='sbi-chassis-create-panel';panel.setAttribute('aria-hidden','true');
  wrapper.appendChild(panel);
  const avatar=header.querySelector('.avatar');
  const notification=header.querySelector('.notification-bell,[data-notifications],.notifications-btn');
  const firstRightControl=notification||avatar;
  if(firstRightControl)header.insertBefore(wrapper,firstRightControl);else header.appendChild(wrapper);
  initSbiChassisCreateSuggestion(form.querySelector('input'),wrapper,panel);
}

/* SBI shared account header — consistent across pages */
(function(){
  if(document.getElementById('sbiSharedHeaderSkin'))return;
  const s=document.createElement('style');s.id='sbiSharedHeaderSkin';
  s.textContent=`
    header.top{
      display:flex;align-items:center;justify-content:space-between;flex-wrap:nowrap;
      position:relative!important;min-height:96px;height:auto;padding:10px 28px;gap:14px;
      background:#102f4b;border-top:3px solid #1689e8;
      border-radius:0 0 16px 16px;
      box-shadow:0 7px 22px rgba(16,47,75,.12);
    }
    /* Hide the SBI logo/brand in every shared page header */
    header.top .brand,.pro-header .brand{display:none!important}
    header.top .sbi-global-search-wrap{margin-left:0!important}
    header.top .brand{flex:0 1 220px;min-width:0}
    header.top .sbi-global-search-wrap{flex:1;min-width:120px;max-width:620px}
    header.top .sbi-global-searchbar{border-radius:12px}
    header.top .sbi-global-search-wrap{box-sizing:border-box}
    header.top .sbi-global-searchbar{
      display:flex;align-items:center;min-width:0;width:100%;height:42px;
      overflow:hidden;border:1px solid rgba(164,202,232,.62);
      background:rgba(255,255,255,.10);box-shadow:inset 0 1px 2px rgba(0,0,0,.08)
    }
    header.top .sbi-global-searchbar input{
      flex:1 1 auto;min-width:0;width:100%;height:100%;padding:0 13px;
      border:0!important;outline:0!important;border-radius:0!important;
      background:transparent!important;color:#fff!important;font-size:14px!important;
      box-shadow:none!important
    }
    header.top .sbi-global-searchbar input::placeholder{color:rgba(255,255,255,.76)}
    header.top .sbi-global-searchbar .sbi-global-submit,
    header.top .sbi-global-searchbar .sbi-global-date-btn{
      display:grid;place-items:center;flex:0 0 40px;width:40px;height:100%;
      margin:0;padding:0;border:0;border-left:1px solid rgba(255,255,255,.15);
      border-radius:0;background:transparent;color:#fff;cursor:pointer
    }
    header.top .sbi-global-searchbar svg{width:19px;height:19px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
    @media(max-width:800px){
      header.top{gap:8px;padding:9px 12px;flex-wrap:wrap}
      header.top .brand{flex:0 1 auto;max-width:42%}
      header.top .sbi-global-search-wrap{order:3;flex:1 1 100%;width:100%;max-width:none;margin:3px 0 0}
      header.top .sbi-global-searchbar{height:48px;border-radius:12px}
      header.top .sbi-global-searchbar input{font-size:16px!important;padding:0 14px}
      header.top .sbi-global-searchbar .sbi-global-submit,
      header.top .sbi-global-searchbar .sbi-global-date-btn{flex-basis:44px;width:44px}
    }
    header.top .user-menu-wrap{margin-left:0}
    header.top .user-menu-button,
    .professional-dashboard .user-menu-button{
      min-width:0;min-height:42px;padding:4px 12px 4px 7px;gap:9px;
      border:1px solid rgba(255,255,255,.14);border-radius:999px;
      background:rgba(255,255,255,.08);color:#fff;
      transition:background .16s ease,border-color .16s ease;
    }
    header.top .user-menu-button:hover,
    .professional-dashboard .user-menu-button:hover{
      background:rgba(255,255,255,.13);border-color:rgba(255,255,255,.28)
    }
    header.top .user-circle,
    .professional-dashboard .user-circle{
      width:36px;height:36px;flex:0 0 36px;border:0;
      background:#1689e8;color:#fff;font-size:17px
    }
    header.top .user-menu-name b,
    .professional-dashboard .user-menu-name b{font-size:13px;color:#fff}
    header.top .user-menu-name small,
    .professional-dashboard .user-menu-name small{font-size:10px;color:#c1d3e3}
    header.top .user-menu-chevron,
    .professional-dashboard .user-menu-chevron{color:#dce9f5}
    header.top .user-menu,
    .professional-dashboard .user-menu{
      border:1px solid #dce6ef;border-radius:12px;
      box-shadow:0 14px 34px rgba(10,35,58,.22);overflow:hidden
    }
    .notification-bell{
      width:42px;height:42px;border-radius:12px;
      border:1px solid rgba(255,255,255,.16);
      background:rgba(255,255,255,.08);color:#fff;
      display:inline-flex;align-items:center;justify-content:center
    }
    .notification-bell svg{width:20px;height:20px}
    .notification-count{right:-3px;top:-4px;min-width:16px;height:16px;font-size:10px;border:2px solid #102f4b}
    @media(max-width:800px){
      header.top{min-height:64px;padding:8px 10px;gap:8px;border-radius:0 0 13px 13px}
      header.top .brand{flex:0 1 105px;max-width:105px}
      header.top .brand .site-logo{max-width:100%;height:auto}
      header.top .sbi-global-search-wrap{min-width:0}
      header.top .user-menu-button{width:auto;min-width:42px;padding:3px 7px}
      header.top .user-menu-name,header.top .user-menu-chevron{display:none}
      .professional-dashboard .user-menu-button{width:42px;min-width:42px;height:42px;padding:3px;justify-content:center}
    }


    /* Compact, understated search field for the shared header */
    header.top .sbi-global-search-wrap,
    .pro-header .dashboard-search-shell{
      position:absolute!important;left:50%!important;top:50%!important;
      transform:translate(-50%,-50%)!important;flex:none!important;
      width:min(560px,calc(100% - 520px))!important;min-width:300px!important;
      max-width:560px!important;height:42px!important;margin:0!important;
      box-sizing:border-box!important;z-index:5!important;
    }
    header.top .sbi-global-searchbar,
    .pro-header .dashboard-search-shell{
      display:flex!important;align-items:center!important;overflow:hidden!important;
      background:#f5f8fc!important;border:1px solid #9fb7cc!important;
      border-radius:10px!important;box-shadow:none!important;
    }
    header.top .sbi-global-searchbar input,
    .pro-header .dashboard-search-shell #dashboardSearch{
      color:#173b58!important;font-size:14px!important;font-weight:400!important;
      background:transparent!important;min-width:0!important;padding:0 12px!important;
    }
    header.top .sbi-global-searchbar input::placeholder,
    .pro-header .dashboard-search-shell #dashboardSearch::placeholder{
      color:#687f93!important;opacity:1!important;font-size:13px!important;font-weight:400!important;
    }
    header.top .sbi-global-searchbar .sbi-global-submit,
    header.top .sbi-global-searchbar .sbi-global-date-btn,
    .pro-header .dashboard-search-shell .search-action,
    .pro-header .dashboard-search-shell .sbi-global-date-btn{
      flex:0 0 38px!important;width:38px!important;min-width:38px!important;
      border-left:1px solid #d8e2eb!important;background:transparent!important;color:#285a82!important;
    }
    header.top .sbi-global-searchbar .sbi-global-submit:hover,
    header.top .sbi-global-searchbar .sbi-global-date-btn:hover,
    .pro-header .dashboard-search-shell .search-action:hover,
    .pro-header .dashboard-search-shell .sbi-global-date-btn:hover{background:#e7f0f8!important}
    header.top .sbi-global-searchbar svg,
    .pro-header .dashboard-search-shell .search-action svg,
    .pro-header .dashboard-search-shell .sbi-global-date-btn svg{
      width:17px!important;height:17px!important;color:#285a82!important;
    }
    @media(max-width:800px){
      header.top{flex-wrap:wrap!important}
      header.top .sbi-global-search-wrap,
      .pro-header .dashboard-search-shell{
        position:static!important;left:auto!important;top:auto!important;transform:none!important;
        order:20!important;flex:1 1 100%!important;width:100%!important;
        min-width:0!important;max-width:none!important;height:42px!important;margin:2px 0 0!important;
      }
      header.top .sbi-global-searchbar,
      .pro-header .dashboard-search-shell{height:42px!important}
      header.top .sbi-global-searchbar input,
      .pro-header .dashboard-search-shell #dashboardSearch{
        font-size:16px!important;padding:0 12px!important;
      }
      header.top .sbi-global-searchbar input::placeholder,
      .pro-header .dashboard-search-shell #dashboardSearch::placeholder{font-size:13px!important}
      header.top .sbi-global-searchbar .sbi-global-submit,
      header.top .sbi-global-searchbar .sbi-global-date-btn,
      .pro-header .dashboard-search-shell .search-action,
      .pro-header .dashboard-search-shell .sbi-global-date-btn{
        flex-basis:38px!important;width:38px!important;min-width:38px!important;
      }
    }
  `;
  /* Force the dashboard account-control styling on every standard page.
     Page-specific styles previously overrode the shared button background and spacing. */
  s.textContent += `
    header.top .user-menu-wrap{display:flex!important;align-items:center!important;flex:0 0 auto!important;margin-left:auto!important;position:relative!important}
    header.top .user-menu-button{
      display:flex!important;align-items:center!important;justify-content:flex-start!important;
      gap:9px!important;min-width:0!important;min-height:42px!important;height:42px!important;
      padding:4px 12px 4px 7px!important;border:1px solid rgba(255,255,255,.18)!important;
      border-radius:999px!important;background:rgba(255,255,255,.08)!important;
      color:#fff!important;box-shadow:none!important;line-height:normal!important;
    }
    header.top .user-menu-button:hover,
    header.top .user-menu-button:focus-visible{background:rgba(255,255,255,.13)!important;border-color:rgba(255,255,255,.30)!important}
    header.top .user-menu-button .user-circle{
      display:grid!important;place-items:center!important;flex:0 0 36px!important;
      width:36px!important;height:36px!important;min-width:36px!important;min-height:36px!important;
      margin:0!important;border:0!important;border-radius:50%!important;background:#1689e8!important;
      color:#fff!important;font-size:17px!important;font-weight:800!important;
    }
    header.top .user-menu-button .user-menu-name{display:flex!important;flex-direction:column!important;gap:2px!important;min-width:0!important}
    header.top .user-menu-button .user-menu-name b{display:block!important;color:#fff!important;font-size:13px!important;line-height:1.2!important;font-weight:750!important}
    header.top .user-menu-button .user-menu-name small{display:block!important;color:#c1d3e3!important;font-size:10px!important;line-height:1.2!important}
    header.top .user-menu-button .user-menu-chevron{display:inline-block!important;color:#dce9f5!important;font-size:14px!important;margin-left:4px!important}
    header.top .user-menu{z-index:1500!important}
    @media(max-width:800px){
      header.top .user-menu-button{height:42px!important;min-height:42px!important;padding:3px 7px!important}
      header.top .user-menu-button .user-menu-name,
      header.top .user-menu-button .user-menu-chevron{display:none!important}
      /* Keep the account menu compact and anchored to the profile button on phones. */
      header.top .user-menu-wrap{position:relative!important;z-index:1600!important}
      header.top .user-menu-wrap .user-menu{
        position:absolute!important;top:calc(100% + 8px)!important;right:0!important;left:auto!important;
        width:min(220px,calc(100vw - 24px))!important;min-width:0!important;max-width:calc(100vw - 24px)!important;
        max-height:calc(100dvh - 110px)!important;overflow-y:auto!important;box-sizing:border-box!important;
        margin:0!important;z-index:1600!important;border-radius:12px!important;
      }
      header.top .user-menu-wrap .user-menu a,
      header.top .user-menu-wrap .user-menu button{box-sizing:border-box!important;white-space:normal!important}
    }
  `;
  (document.head||document.documentElement).appendChild(s);
})();


/* SBI shared page Retour button — shared across all authenticated app pages */
function initSbiPageBackButton(){
  const page=location.pathname.split('/').pop()||'dashboard.html';
  if(['index.html','maintenance.html'].includes(page))return;

  const title=document.querySelector('.content .page-title,main .page-title,.page-title,main h1,.content h1');
  const host=title?.parentNode||document.querySelector('main,.content,.dash-main,.layout');
  if(!host)return;

  if(!document.getElementById('sbiPageBackStyles')){
    const style=document.createElement('style');
    style.id='sbiPageBackStyles';
    style.textContent='.sbi-page-back{position:static!important;inset:auto!important;display:inline-flex!important;align-self:flex-start!important;align-items:center!important;justify-content:center!important;gap:8px;min-height:40px;margin:0 0 10px!important;padding:0 15px;border:1px solid #cbd9e7;border-radius:999px;background:#fff;color:#245273;font-size:13px;font-weight:700;cursor:pointer;box-shadow:0 3px 12px rgba(20,55,90,.12);text-decoration:none!important;transition:background .15s,border-color .15s,box-shadow .15s}.sbi-page-back:hover{background:#edf5fc;border-color:#8ebce2;box-shadow:0 5px 16px rgba(20,55,90,.16)}.sbi-page-back:focus-visible{outline:3px solid #1689e855;outline-offset:2px}.sbi-page-back svg{width:17px;height:17px;flex:0 0 17px}';
    (document.head||document.documentElement).appendChild(style);
  }

  const existing=Array.from(document.querySelectorAll('a,button,[role="button"]')).find(el=>{
    const labels=[el.getAttribute('aria-label'),el.getAttribute('title'),el.textContent]
      .filter(Boolean).map(value=>value.replace(/[←→↩︎]/g,'').trim());
    return labels.some(label=>/^retour(?:\s|$)/i.test(label));
  });
  if(existing){
    existing.classList.add('sbi-page-back');
    return;
  }

  const button=document.createElement('button');
  button.type='button';
  button.className='sbi-page-back';
  button.setAttribute('aria-label','Retour à la page précédente');
  button.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/><path d="M20 12H9"/></svg><span>Retour</span>';
  button.addEventListener('click',()=>{
    let internalPreviousPage=false;
    try{internalPreviousPage=!!document.referrer&&new URL(document.referrer).origin===location.origin}catch(_){}
    if(internalPreviousPage&&history.length>1)history.back();
    else location.href='dashboard.html';
  });
  if(title?.parentNode===host)host.insertBefore(button,title);
  else host.insertBefore(button,host.firstChild);
}
document.addEventListener('DOMContentLoaded',()=>{
  // Use the exact dashboard hamburger drawer on every page.
  document.querySelectorAll('.overlay').forEach((ov,i)=>{
    ov.id=i?'mobileMenu'+i:'mobileMenu';
    const side=ov.querySelector('.side');
    if(side && !side.classList.contains('mobile-notifications-sidebar') && !side.classList.contains('dash-sidebar')){
      side.classList.add('dashboard-mobile-drawer');
      // Keep the drawer shell separate from the desktop data-nav container so the close button survives rendering.
      side.removeAttribute('data-nav');
      side.innerHTML=`<div class="mobile-drawer-title" aria-hidden="false"><span class="mobile-drawer-title-text">Menu</span>
        <button type="button" class="mobile-drawer-close dashboard-menu-close" aria-label="Fermer le menu" title="Fermer le menu">×</button></div>
        <nav class="dash-nav" data-nav aria-label="Navigation principale"></nav>`;
    }
  });
  document.querySelectorAll('[data-nav]').forEach(x=>{
    x.innerHTML=menuHTML();
    const production=x.querySelector('.production-owner');
    const adminLink=x.querySelector('a[href="modification-production.html"]');
    if(production && adminLink){
      const showProduction=()=>{
        const owner=typeof currentUser!=='undefined' && currentUser && typeof ADMIN_EMAIL!=='undefined'
          && String(currentUser.email||'').toLowerCase()===ADMIN_EMAIL.toLowerCase();
        production.classList.toggle('hidden',!owner || adminLink.classList.contains('hidden'));
      };
      new MutationObserver(showProduction).observe(adminLink,{attributes:true,attributeFilter:['class']});
      showProduction();
    }
    // Admin-only links must be available in the shared navigation on every page,
    // not only through dashboard quick actions. The final role check still lives
    // in app.js; this simply syncs the freshly-rendered menu as soon as the
    // shared shell is mounted.
    if(typeof isAdmin==='function') x.querySelectorAll('.admin-only-nav').forEach(el=>el.classList.toggle('hidden',!isAdmin()));
  });
  wireNavGroups();
  if(typeof styleIndustrialMenu==="function")styleIndustrialMenu();
  // Fleet directory pages render the dashboard-style search inside their list toolbar.
  // Do not create a second header search or bind a competing results dropdown there.
  const hasFleetDirectorySearch=!!document.querySelector('#list,#stockList,#deliveredList');
  if(!hasFleetDirectorySearch){
    initSiteGlobalSearch();
    if(typeof initDashboardGlobalSearch==='function')initDashboardGlobalSearch();
  }
  document.querySelectorAll('.overlay').forEach((ov,i)=>{
    const side=ov.querySelector('.side');
    const close=side?.querySelector('.mobile-drawer-close');
    if(close) close.addEventListener('click',(e)=>{e.preventDefault();e.stopPropagation();closeMobileMenu();},{passive:false});
    ov.querySelectorAll('.nav a').forEach(a=>{
      a.addEventListener('click',handleMobileNavClick);
    });
  });
  // The hamburger menu renders Déconnexion as an anchor with href="#".
  // Wire it explicitly so both desktop and mobile navigation use the same
  // real logout flow as the user dropdown.
  document.querySelectorAll('.logout-link').forEach(a=>{
    if(a.dataset.logoutWired==='1')return;
    a.dataset.logoutWired='1';
    a.addEventListener('click',async e=>{
      e.preventDefault();
      e.stopPropagation();
      a.classList.add('tap-active');
      try{
        closeMobileMenu();
        if(typeof logout==='function') await logout();
        else location.href='index.html';
      }catch(err){
        location.href='index.html';
      }
    });
  });
  document.querySelectorAll('.brand').forEach(el=>{el.innerHTML='<img class="site-logo" src="assets/sbi-benouatas-logo.webp?v=20261015f" alt="SBI BENOUATAS INDUSTRIE · ALGÉRIE">';});
  document.querySelectorAll('.avatar').forEach(el=>{
    const wrap=document.createElement('div');
    wrap.className='user-menu-wrap';
    wrap.innerHTML=`<button class="user-menu-button" type="button" onclick="toggleUserMenu();event.stopPropagation()" aria-label="Menu utilisateur"><span class="user-circle" id="userTopAvatar">U</span><span class="user-menu-name"><b id="userTopName">Utilisateur</b><small id="userTopRole">Utilisateur</small></span><span class="user-menu-chevron">⌄</span></button><div id="userMenu" class="user-menu hidden"><a href="profile.html">👤&nbsp; Mon profil</a><a id="userMenuAdmin" class="hidden" href="gestion.html">👥&nbsp; Gestion utilisateurs</a><button type="button" onclick="logout()">↪&nbsp; Déconnexion</button></div>`;
    el.replaceWith(wrap);
  });
  // The shared header is created after the initial auth render on non-dashboard pages.
  // Populate its newly-created user fields from the active session and role.
  if(typeof renderConnectedUser==='function')renderConnectedUser();
  initSbiPageBackButton();
  nav();
  initSbiNavigation();
  initDashboardHoverSidebar();
  initMobileDrawer();
  document.querySelectorAll('.overlay').forEach(ov=>{
    ov.addEventListener('click',e=>{if(e.target===ov)closeMobileMenu()});
  });
  document.addEventListener('keydown',e=>{if(e.key==='Escape')closeMobileMenu()});
});


/* SBI SMART FILTER — enhances existing filter controls without replacing page logic. */
(function(){
  function smartFilterStyles(){
    if(document.getElementById('sbiSmartFilterStyles'))return;
    const style=document.createElement('style');
    style.id='sbiSmartFilterStyles';
    style.textContent=[
      '.sbi-smart-filter-panel{box-sizing:border-box;min-width:0;margin:0 0 14px;padding:15px;border:1px solid #d7e3ef;border-radius:15px;background:linear-gradient(180deg,#fff 0%,#f8fbff 100%);box-shadow:0 4px 18px rgba(18,56,88,.045)}',
      '.sbi-smart-filter-head{display:flex;align-items:center;gap:11px;min-width:0;margin:0 0 13px}',
      '.sbi-smart-filter-mark{display:grid;place-items:center;flex:0 0 40px;height:40px;border-radius:11px;background:#eaf3ff;color:#155b9a}',
      '.sbi-smart-filter-mark svg{width:21px;height:21px;display:block}',
      '.sbi-smart-filter-heading{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px}',
      '.sbi-smart-filter-heading strong{font-size:15px;line-height:1.3;color:#183b5a;font-weight:800}',
      '.sbi-smart-filter-heading small{font-size:12px;line-height:1.4;color:#6b7e91}',
      '.sbi-smart-filter-head-actions{display:flex;align-items:center;gap:8px;flex:0 0 auto}',
      '.sbi-smart-filter-count{display:inline-flex;align-items:center;justify-content:center;min-height:28px;padding:0 10px;border-radius:999px;background:#edf3f9;color:#385875;font-size:11px;font-weight:800;white-space:nowrap}',
      '.sbi-smart-filter-reset{border:1px solid #d5e0ea!important;border-radius:9px!important;background:#fff!important;color:#31516e!important;padding:8px 11px!important;font-size:12px!important;font-weight:700!important;white-space:nowrap;cursor:pointer}',
      '.sbi-smart-filter-panel input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]),.sbi-smart-filter-panel select{box-sizing:border-box;min-width:0;max-width:100%;min-height:42px;border-radius:10px}',
      '.sbi-smart-filter-panel .filter-grid,.sbi-smart-filter-panel .prep-filter-grid,.sbi-smart-filter-panel .pl-filter-grid{margin-top:0!important;margin-bottom:0!important}',
      '.sbi-smart-filter-panel .sbi-smart-filter-chips{display:flex;align-items:center;gap:7px;flex-wrap:wrap;margin-top:12px;min-width:0}',
      '.sbi-smart-filter-chip{display:inline-flex;align-items:center;gap:8px;max-width:100%;border:1px solid #cfe0f2;border-radius:999px;background:#f0f7ff;color:#214c70;padding:6px 10px;font-size:12px;line-height:1.25;cursor:pointer}',
      '.sbi-smart-filter-chip-label{min-width:0;overflow-wrap:anywhere}',
      '.sbi-smart-filter-chip-x{font-size:16px;line-height:12px;font-weight:700;color:#52718c}',
      '.sbi-smart-filter-empty{font-size:12px;color:#8998a8;padding:2px 0}',
      '.sbi-smart-filter-panel .global-search-form{margin:0}',
      '.sbi-smart-filter-panel .global-search-actions{align-self:end}',
      '.sbi-smart-filter-panel .global-search-date-tip{margin-top:10px}',
      '.sbi-smart-filter-panel .search{width:100%;box-sizing:border-box}',
      '.sbi-smart-filter-panel #globalQuery,.sbi-smart-filter-panel input[name="globalQuery"],.sbi-smart-filter-panel .global-search-form input[type="search"],.sbi-smart-filter-panel .global-search-form input[type="text"]{display:block;width:100%!important;max-width:100%;min-width:0;min-height:56px!important;padding:14px 16px!important;font-size:18px!important;line-height:1.35;border:1px solid #cbd8e3;border-radius:14px!important;box-sizing:border-box}',
      '@media(max-width:650px){.sbi-smart-filter-panel #globalQuery,.sbi-smart-filter-panel input[name="globalQuery"],.sbi-smart-filter-panel .global-search-form input[type="search"],.sbi-smart-filter-panel .global-search-form input[type="text"]{min-height:58px!important;font-size:18px!important;padding:15px 16px!important}}',
      '@media(max-width:650px){.sbi-smart-filter-panel{padding:12px;border-radius:12px}.sbi-smart-filter-head{align-items:flex-start;gap:9px}.sbi-smart-filter-mark{flex-basis:36px;height:36px}.sbi-smart-filter-heading strong{font-size:14px}.sbi-smart-filter-heading small{font-size:11px}.sbi-smart-filter-head-actions{gap:5px;flex-direction:column;align-items:flex-end}.sbi-smart-filter-count{min-height:24px;padding:0 8px}.sbi-smart-filter-reset{padding:7px 8px!important;font-size:11px!important}.sbi-smart-filter-chip{font-size:11px;padding:6px 8px}}'
    ].join('');
    (document.head||document.documentElement).appendChild(style);
  }
  const excludedIds=new Set(['globalSortBy','globalSortOrder']);
  function labelFor(el){
    const known={globalQuery:'Mot-clé',globalFrom:'Date du',globalTo:'Date au',globalStatus:'Statut',globalStock:'Stock',globalEngine:'Moteur',globalCapacity:'Capacité',globalHeight:'Hauteur de levage',globalMast:'Type de mât',globalClient:'Client',stockSearch:'Recherche',search:'Recherche',prepSearch:'Recherche',plSearch:'Recherche',affSearch:'Recherche',modSearch:'Recherche',deliveredSearch:'Recherche',auditSearch:'Recherche',returnSearch:'Recherche',historySearch:'Recherche'};
    if(known[el.id])return known[el.id];
    const lbl=el.id?document.querySelector('label[for="'+el.id+'"]'):null;
    const raw=(lbl?.textContent||el.getAttribute('aria-label')||el.getAttribute('placeholder')||el.id||'Filtre').trim();
    return raw.replace(/[.…]+$/,'').trim()||'Filtre';
  }
  function valueFor(el){
    if(!el||excludedIds.has(el.id)||el.disabled)return '';
    if(el.tagName==='SELECT'){
      const value=String(el.value||'').trim();
      const option=el.options?.[el.selectedIndex];
      const text=String(option?.textContent||value).trim();
      if(!value)return '';
      if(el.selectedIndex===0&&/^(tous|toutes|statut\s*:\s*tous|moteur\s*:\s*tous|capacité\s*:\s*toutes|mât\s*:\s*tous|hauteur\s*:\s*toutes|stock\s*:\s*tous|étape\s*:\s*toutes|sélectionner|choisir)/i.test(text))return '';
      return text;
    }
    return String(el.value||'').trim();
  }
  function dispatchFilterChange(el){
    el.dispatchEvent(new Event('input',{bubbles:true}));
    el.dispatchEvent(new Event('change',{bubbles:true}));
  }
  function initPanel(key,nodes){
    nodes=(nodes||[]).filter(Boolean);
    if(!nodes.length||nodes.some(n=>n.dataset.sbiSmartFilterWrapped==='1'))return;
    const parent=nodes[0].parentElement;
    if(!parent||nodes.some(n=>n.parentElement!==parent))return;
    const panel=document.createElement('section');
    panel.className='sbi-smart-filter-panel';
    panel.dataset.sbiSmartFilter=key;
    panel.setAttribute('aria-label','Smart Filter');
    const head=document.createElement('div');
    head.className='sbi-smart-filter-head';
    head.innerHTML='<div class="sbi-smart-filter-mark" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M7 12h10M10 17h4"/><circle cx="8" cy="7" r="2" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="2" fill="currentColor" stroke="none"/></svg></div><div class="sbi-smart-filter-heading"><strong>Smart Filter</strong><small>Combinez les critères pour affiner les résultats</small></div><div class="sbi-smart-filter-head-actions"><span class="sbi-smart-filter-count" aria-live="polite">0 actif</span></div>';
    const chips=document.createElement('div');
    chips.className='sbi-smart-filter-chips';
    chips.setAttribute('aria-live','polite');
    panel.appendChild(head);
    parent.insertBefore(panel,nodes[0]);
    nodes.forEach(node=>{node.dataset.sbiSmartFilterWrapped='1';panel.appendChild(node)});
    panel.appendChild(chips);
    let controls=()=>Array.from(panel.querySelectorAll('input,select')).filter(el=>!el.disabled&&el.type!=='hidden'&&el.type!=='button'&&el.type!=='submit'&&el.type!=='reset'&&!excludedIds.has(el.id));
    const resetExisting=panel.querySelector('button[type="reset"],button[id*="reset" i],button[id*="clear" i],input[type="reset"]');
    if(!resetExisting){
      const reset=document.createElement('button');
      reset.type='button';reset.className='sbi-smart-filter-reset';reset.textContent='Réinitialiser';
      reset.addEventListener('click',()=>{
        controls().forEach(el=>{if(el.tagName==='SELECT')el.selectedIndex=0;else el.value='';dispatchFilterChange(el)});
        renderChips();
      });
      head.querySelector('.sbi-smart-filter-head-actions').appendChild(reset);
    }else resetExisting.classList.add('sbi-smart-filter-reset');
    function renderChips(){
      const active=controls().map(el=>({el,label:labelFor(el),value:valueFor(el)})).filter(x=>x.value);
      head.querySelector('.sbi-smart-filter-count').textContent=active.length+' filtre'+(active.length>1?'s':'')+' actif'+(active.length>1?'s':'');
      chips.replaceChildren();
      if(!active.length){
        const empty=document.createElement('span');empty.className='sbi-smart-filter-empty';empty.textContent='Aucun filtre actif. Choisissez un ou plusieurs critères.';chips.appendChild(empty);return;
      }
      active.forEach(item=>{
        const chip=document.createElement('button');
        chip.type='button';chip.className='sbi-smart-filter-chip';
        chip.title='Retirer le filtre : '+item.label;
        const text=document.createElement('span');text.className='sbi-smart-filter-chip-label';text.textContent=item.label+' : '+item.value;
        const x=document.createElement('span');x.className='sbi-smart-filter-chip-x';x.setAttribute('aria-hidden','true');x.textContent='×';
        chip.append(text,x);
        chip.addEventListener('click',()=>{
          if(item.el.tagName==='SELECT')item.el.selectedIndex=0;else item.el.value='';
          dispatchFilterChange(item.el);renderChips();
        });
        chips.appendChild(chip);
      });
    }
    controls().forEach(el=>{
      ['input','change','search'].forEach(eventName=>el.addEventListener(eventName,renderChips));
    });
    renderChips();
  }
  function initSmartFilters(){
    smartFilterStyles();
    const $=selector=>document.querySelector(selector);
    function siblingSearchGroup(inputSelector,gridClass){
      const input=$(inputSelector);if(!input)return;
      const parent=input.parentElement;
      const grid=Array.from(parent?.children||[]).find(n=>n.classList?.contains(gridClass));
      initPanel(input.id||inputSelector.replace('#',''),[input,grid].filter(Boolean));
    }
    const globalForm=$('#globalSearchForm');
    if(globalForm)initPanel('global-search',[globalForm]);
    siblingSearchGroup('#stockSearch','filter-grid');
    siblingSearchGroup('#search','filter-grid');
    const prep=$('#prepSearch')?.closest('.prep-filter-grid');
    if(prep)initPanel('preparation-livraison',[prep]);
    const planned=$('#plSearch')?.closest('.pl-filter-grid');
    if(planned)initPanel('livraisons-prevues',[planned]);
    const aff=$('#affSearch')?.closest('.filter-grid');
    if(aff)initPanel('affectation', [aff]);
    const mod=$('#modSearch')?.closest('.filter-grid');
    if(mod)initPanel('modification-production',[mod]);
    const audit=$('#auditSearch')?.closest('.audit-filters');
    if(audit)initPanel('controle-fiches',[audit]);
    const returns=$('#returnSearch')?.closest('.return-toolbar');
    if(returns)initPanel('retours-sav',[returns]);
    const delivered=$('#deliveredSearch');
    if(delivered)initPanel('chariots-livres',[delivered]);
    const history=$('#historySearch');
    if(history&&!history.closest('.sbi-smart-filter-panel')){
      const group=history.closest('.filter-grid,.history-toolbar,.search-toolbar')||history;
      initPanel('historique',[group]);
    }
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',initSmartFilters,{once:true});
  else initSmartFilters();
})();


/* SBI PWA — shared registration and install prompt */
(function(){var s=document.createElement('script');s.src='js/pwa.js?v=5';s.defer=true;(document.head||document.documentElement).appendChild(s)})();





/* SBI GLOBAL UPPERCASE INPUTS */
(function(){
  const uppercaseText = (el) => {
    if (!el || el.disabled || el.readOnly || el.dataset?.uppercaseDisabled === '1') return;
    if (el.tagName === 'TEXTAREA') return true;
    if (el.tagName !== 'INPUT') return false;
    return ['text','search'].includes(String(el.type || 'text').toLowerCase());
  };
  document.addEventListener('input', function(event){
    const el = event.target;
    if (!uppercaseText(el) || event.isComposing || el.isComposing) return;
    const current = String(el.value || '');
    const upper = current.toLocaleUpperCase('fr-FR');
    if (current === upper) return;
    const start = typeof el.selectionStart === 'number' ? el.selectionStart : null;
    const end = typeof el.selectionEnd === 'number' ? el.selectionEnd : null;
    el.value = upper;
    if (start !== null && end !== null) {
      try { el.setSelectionRange(start, end); } catch (_) {}
    }
  }, true);
})();


/* SBI INTERNAL NAVIGATION — keep app pages inside the installed webapp */
(function(){
  function keepInternalPageInApp(anchor){
    if(!anchor || anchor.tagName!=='A' || !anchor.hasAttribute('target') || anchor.hasAttribute('download')) return;
    const target=String(anchor.getAttribute('target')||'').toLowerCase();
    if(target==='_self' || target==='_parent' || target==='_top') return;
    let url;
    try{ url=new URL(anchor.href,document.baseURI); }catch(_){ return; }
    if(url.origin!==location.origin || !/^https?:$/.test(url.protocol)) return;
    // Only normalize real SBI page navigation. Leave files, exports and other resources alone.
    if(!/\.html$/i.test(url.pathname) && !url.pathname.endsWith('/')) return;
    anchor.setAttribute('target','_self');
  }
  function scan(root){
    if(root && root.nodeType===1 && root.matches && root.matches('a[target]')) keepInternalPageInApp(root);
    (root||document).querySelectorAll?.('a[target]').forEach(keepInternalPageInApp);
  }
  scan(document);
  document.addEventListener('click',function(event){
    const anchor=event.target?.closest?.('a[target]');
    if(anchor) keepInternalPageInApp(anchor);
  },true);
  new MutationObserver(records=>{
    records.forEach(record=>{
      if(record.type==='attributes') keepInternalPageInApp(record.target);
      record.addedNodes.forEach(node=>scan(node));
    });
  }).observe(document.documentElement,{subtree:true,childList:true,attributes:true,attributeFilter:['target']});
})();

document.addEventListener('DOMContentLoaded',()=>{
  const style=document.createElement('style');
  style.textContent=`
  .nav-group[hidden],.dash-menu .nav-group:not(:has(a:not(.hidden),.sm-about)){display:none!important}
  .sx-tabs{display:flex;flex-wrap:wrap;gap:7px;margin:10px 0 15px;align-items:center}
  .sx-tabs :is(a,button,select),.sx-panel button{background:transparent;color:inherit;border:1px solid #8495aa66;border-radius:10px;padding:9px 13px;font-family:inherit;font-weight:600;font-size:13px;text-decoration:none;cursor:pointer;max-width:100%}
  .sx-tabs [aria-current=page],.sx-tabs [aria-pressed=true]{background:#1956ba!important;color:white!important}
  .sx-panel,#sxMetrics a{display:block;border:1px solid #8495aa50;border-radius:15px;padding:16px;margin-bottom:14px;color:inherit;overflow-wrap:anywhere;background:rgba(140,163,190,.055)}
  .sx-panel .ip-stock{max-width:400px;container-type:inline-size;padding:14px;margin-top:12px}
  .sx-panel summary{cursor:pointer;font-weight:650}
  .sx-panel :is(li,p){margin:9px 0;line-height:1.45}
  .sx-panel a{color:inherit;text-decoration:underline;text-underline-offset:3px}
  .sx-panel table{width:100%;text-align:left;margin-top:12px;font-size:13px}
  .sx-panel :is(th,td){padding:7px 3px;border-bottom:1px solid #8495aa44}
  #sxMetrics{display:grid;gap:10px;grid-template-columns:repeat(6,minmax(0,1fr))}
  #sxMetrics a{font-size:13px;font-weight:600;text-decoration:none;padding:13px}
  #sxMetrics b{display:block;font-size:26px;margin-top:6px}
  #sxMetrics a:first-child{background:#164ca2;color:white}
  #sxMetrics a:hover,.sx-tabs a:hover{border-color:#4087ea}
  .sx-panel ol{padding-left:19px}
  .sx-panel li::marker{color:#488ae9}
  .sx-panel input{max-width:100%}
  @media(max-width:1150px){#sxMetrics{grid-template-columns:repeat(3,minmax(0,1fr))}}
  @media(max-width:600px){#sxMetrics{grid-template-columns:repeat(2,minmax(0,1fr))}#sxMetrics a{margin-bottom:0}#sxMetrics{margin-bottom:12px}}
  @media print{.sx-tabs,.sx-files{display:none!important}}`;
  document.head.append(style);
  const page=location.pathname.split('/').pop();
  const families=[['livraisons','Planning'],['stock','Stock'],['parc','Parc']];
  for(const [key,label] of families){
    const links=[...document.querySelectorAll('[data-nav-group="'+key+'"] a')];
    if(!links.some(a=>a.getAttribute('href')===page))continue;
    const tabs=document.createElement('nav');tabs.className='sx-tabs';tabs.setAttribute('aria-label',label);
    for(const href of new Set(links.map(a=>a.getAttribute('href')))){
      const a=document.createElement('a');a.href=href;
      a.textContent=links.find(x=>x.getAttribute('href')===href).textContent.trim();
      if(href===page)a.setAttribute('aria-current','page');
      tabs.append(a);
    }
    document.querySelector('main.content')?.prepend(tabs);
  }
});



// Keep the outgoing screen for an internal profile navigation only.
// The browser owns the snapshot and the normal history entry.
if (window === window.top && 'onpageswap' in window && !new URLSearchParams(location.search).has('token')) {
  const style = document.createElement('style');
  style.textContent = '@view-transition { navigation: auto; }';
  document.head.appendChild(style);
  window.addEventListener('pageswap', event => {
    if (!event.viewTransition) return;
    const url = event.activation?.entry?.url;
    const next = url && new URL(url);
    if (!next || next.origin !== location.origin || !next.pathname.endsWith('/chariot.html') ||
        !next.searchParams.get('id') || next.searchParams.has('token') ||
        event.activation.navigationType === 'traverse') {
      event.viewTransition.skipTransition();
    }
  });
}
