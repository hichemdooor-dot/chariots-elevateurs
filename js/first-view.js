// Presentation only. Use SBI's existing permissions, fleet, schedule and workflow handlers.
window.SbiFirst=(()=>{
 const el=id=>document.getElementById(id);
 const compact=document.documentElement.classList.contains('apk-home');
 const paths={
 edit:'M4 16 16 4l4 4L8 20H4zM13 7l4 4',
 copy:'M9 9h12v12H9z M5 15H3V3h12v2',
 tick:'m4 12 5 5L20 6',close:'M6 6l12 12M6 18 18 6',
 dots:'M5 11a1 1 0 1 1 0 2 1 1 0 0 1 0-2M12 11a1 1 0 1 1 0 2 1 1 0 0 1 0-2M19 11a1 1 0 1 1 0 2 1 1 0 0 1 0-2',
 file:'M5 3h10l4 4v14H5zM15 3v5h4M8 12h8M8 16h5',
 history:'M3 10a9 9 0 1 1 1 6M3 5v5h5M12 7v6l4 2',
 wrench:'M14 4a6 6 0 0 0-5 8L3 18l3 3 6-6a6 6 0 0 0 8-7l-4 4-4-4 4-4z',
 headset:'M3 15v-3a9 9 0 0 1 18 0v5q0 4-5 4h-3M3 12h4v6H3zM21 12h-4v6h4',
 home:'M3 10 12 3l9 7v10H3z M9 20v-7h6v7',
 fleet:'M3 17V7h10v10M6 7V4h5v3M13 12h4l2 4M17 4v12h5M3 18H2M8 18h5M4 18a2 2 0 1 0 4 0a2 2 0 1 0-4 0M13 18a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
 calendar:'M4 5h16v16H4zM4 10h16M8 3v4M16 3v4M8 14h2M14 14h2M8 17h2',
 more:'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
 truck:'M2 6h12v12H8M2 18V6M14 10h4l4 5v3h-2M4 18a2 2 0 1 0 4 0a2 2 0 1 0-4 0M16 18a2 2 0 1 0 4 0a2 2 0 1 0-4 0M14 18h2',
 check:'M9 5H5v16h14V5h-4M9 3h6v4H9zM8 14l3 3 5-6',
 alert:'M12 3 2 21h20zM12 9v5M12 17h.1',
 pin:'M12 22S4 14 4 9a8 8 0 0 1 16 0c0 5-8 13-8 13M9 9a3 3 0 1 0 6 0a3 3 0 1 0-6 0',
 search:'M3 10a7 7 0 1 0 14 0a7 7 0 1 0-14 0M15 15l6 6',
 next:'m9 6 6 6-6 6',qr:'M3 3h6v6H3zM15 3h6v6h-6zM3 15h6v6H3zM15 15h2v2h-2zM21 15v6h-6'
 };
 const icon=(key,n=20)=>`<svg width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[key]}"/></svg>`;
 const illustration='<img class="fv-lift" alt="" src="assets/sbi-forklift.svg">';
 const picture=c=>isSbiHandlingEquipment(c.engine)?icon('fleet',42):illustration;
 const ref=c=>chariotReference(c)||c.qr_id;
 function cardIdentity(c){
   const chassis=String(c.chassis||'').trim();
   const serial=String(c.serial_number||'').trim();
   const mast=String(c.mast_type||'').trim();
   const reference=[
     chassis||!isSbiHandlingEquipment(c.engine) ? 'N° châssis '+(chassis||'—') : '',
     'N° série '+(serial||'—')
   ].filter(Boolean).join(' · ');
   return `<b>${esc(displayChariotClient(c)||'Client non renseigné')}</b>
     <small>${esc(reference)}</small>
     <small>Capacité ${esc(fmtCapacity(c.capacity))} · Moteur ${esc(String(c.engine||'').trim()||'—')}</small>
     ${mast&&mast!=='—'?'<small>Type de mât '+esc(mast)+'</small>':''}`;
 }
 const status=s=>['en stock','pret a livrer','pret','pret / termine','livre'].includes(normalizeStatus(s))?'green':normalizeStatus(s)==='reserve'?'blue':'orange';
 const badge=s=>`<span class="fv-badge ${status(s)}">${esc(s||'—')}</span>`;
 const route=c=>'chariot.html?id='+encodeURIComponent(c.qr_id);
 function event(time,label,sub,state,url){
   const tag=url?'a':'div';
   return `<${tag} class="fv-event" ${url?'href="'+url+'"':''}><time>${esc(time||'—')}</time><i class="${status(state)}"></i><span><b>${esc(label)}</b><small>${esc(sub)}</small></span>${state?badge(state):''}${url?icon('next',14):''}</${tag}>`;
 }
 function renderFleetSummary({plans,today,due,missing,pending}){
   const planned=new Set((plans||[]).filter(p=>p.date>=today).map(p=>String(p.qr)));
   // Disjoint segments. Count each machine once, even with multiple bookings.
   const counts=[0,0,0,0];
   for(const c of CHARIOTS){
     const inShowroom=/^(stock )?showroom( |$)/.test(normalizeStatus(c.stock));
     const i=isStock(c)?0:isDelivered(c)?3:inShowroom?2:planned.has(String(c.qr_id))?1:3;
     counts[i]++;
   }
   const colors=['#32c497','#ff792e','#75a7ff','#8296ae'];
   const labels=['dispo.','planifiés','showroom','autres'];
   const stat=(key,n,text,link,tip)=>`<a href="${link}" title="${tip}"><span><i>${icon(key,19)}</i>${icon('next',14)}</span><b>${n}</b><small>${text}</small></a>`;
   const banner=`<a class="fv-hero" href="chariots.html">${illustration}
    <span>Parc total</span><strong>${CHARIOTS.length}</strong><small>Machines enregistrées</small>
    <b>Explorer le parc →</b>
    <div class="fv-meter">${counts.map((n,i)=>n?'<i style="flex:'+n+';background:'+colors[i]+'"></i>':'').join('')}</div>
    <div class="fv-legend">${labels.map((s,i)=>'<span><i style="background:'+colors[i]+'"></i>'+(i===1&&!plans?'—':counts[i])+' '+s+'</span>').join('')}</div></a>`;
   el('fvHero').innerHTML=banner+(compact?androidSummary(counts[0],pending):`
    <div class="fv-stats">${stat('truck',plans?due.length:'—','Livraisons','planning-livraisons.html?vue=today','Livraisons du jour')}${stat('check',counts[0],'Disponibles','chariots.html?vue=stock','Parc disponible')}${stat('alert',missing,'À contrôler','controle-informations.html','Fiches incomplètes')}</div>
    <a class="fv-machine" style="display:flex;align-items:center;gap:10px;margin-top:10px" href="chariots.html?vue=issues"><span style="color:var(--fire)">${icon('alert',18)}</span><b style="flex:1">Anomalies en attente</b><strong>${pending}</strong>${icon('next',16)}</a>`);
 }
 function androidSummary(available,pending){
   const count=status=>CHARIOTS.filter(c=>normalizeStatus(c.status)===status).length;
   const tile=(key,view,n,label)=>`<a href="chariots.html?vue=${view}"><span><i>${icon(key,19)}</i><b>${n}</b></span><small>${label}</small></a>`;
   return `<nav class="fv-stats" aria-label="Parc machines">
     ${tile('fleet','stock',available,'Disponibles')}
     ${tile('check','preparation',count('preparation livraison'),'En préparation')}
     ${tile('truck','ready',count('pret a livrer'),'Prêts à livrer')}
   </nav>`+(pending?`<a class="apk-issues" href="chariots.html?vue=issues">${icon('alert',18)}${pending} anomalie${pending>1?'s':''} en attente${icon('next',16)}</a>`:'');
 }
 function dashboard({fleet,open,late,today,missing,tasks,agenda,plans,offline}){
   const pending=CHARIOTS.reduce((n,c)=>n+sbiOpenIssues(c).length,0);
   const due=open.filter(p=>p.date===today);
   renderFleetSummary({plans,today,due,missing,pending});
   const ready=CHARIOTS.filter(sbiReady);
   const count=ready.filter(sbiIncompleteRecord).length;
   const focus=document.createElement('nav');
   focus.className='sbi-focus';focus.setAttribute('aria-label','Livraisons à traiter');
   focus.innerHTML=(!compact&&plans?'<a href="planning-livraisons.html?vue=late"><b>'+late.length+'</b> En retard</a>':'')+
     (compact?'':'<a href="chariots.html?vue=ready"><b>'+ready.length+'</b> Prêts à livrer</a>')+
     '<a href="chariots.html?vue=ready-missing"><b>'+count+'</b> Prêts · fiche à compléter</a>';
   if(plans&&!offline&&agenda&&window.sbiHomeDrivers){
     const slot=new Date().toTimeString().slice(0,5);
     const free=sbiAvailableDrivers(window.sbiHomeDrivers,today,slot,plans,agenda);
     focus.innerHTML+='<a href="planning-livraisons.html?vue=today">Chauffeurs disponibles à '+slot+' · '+esc(free.join(', ')||'aucun')+'</a>';
   }
   el('fvHero').append(focus);
   const events=due.map(p=>{
     const c=fleet.get(String(p.qr));
     if(compact){
       const label=displayChariotClient(c)||p.destination||'Livraison';
       const info=[ref(c),c.capacity?fmtCapacity(c.capacity):'',c.engine].filter(Boolean).join(' · ');
       return [p.time,event(p.time,label,info,'Livraison',route(c))];
     }
     return [p.time,event(p.time,[c.qr_id,fmtCapacity(c.capacity)].join(' · '),['Livraison',p.destination||ref(c)].filter(Boolean).join(' · '),c.status,route(c))];
   });
   for(const a of tasks)events.push([a.time,event(a.time,a.title||a.kind,a.chassis||a.destination||'Agenda',a.status,'agenda-planning.html')]);
   const notes=[!plans?'Lecture du planning…':'',offline?'Hors ligne · données en cache':'',agenda===null?'Agenda indisponible':''].filter(Boolean);
   if(compact){
     if(agenda===undefined)notes.push('Lecture de l’agenda…');
     if(offline)notes.push('<a href="offline-fleet.html">Parc hors ligne</a>');
  
   }
   const delays=compact&&late.length?'<a class="fv-overdue" href="planning-livraisons.html?vue=late">'+late.length+' livraison'+(late.length>1?'s':'')+' en retard →</a>':'';
   el('fvToday').innerHTML=delays+
    events.sort((a,b)=>String(a[0]||'99').localeCompare(b[0]||'99')).map(x=>x[1]).join('')+
    (notes.length||!events.length?'<div class="fv-note">'+(notes.join(' · ')||'Aucune opération prévue aujourd’hui.')+'</div>':'');
 }
 let mobileParc;
 function orderParcTable(){
   const table=el('list').querySelector('.sbi-fleet-table');
   if(!table)return;
   const priority=['serial','capacity','mast','engine'];
   const order=mobileParc.matches?priority:table.desktopColumns;
   if(!order)return;
   // Move existing cells, keeping each action and the user's column visibility intact.
   if(!table.desktopColumns)table.desktopColumns=Array.from(table.tHead.rows[0].cells,c=>c.dataset.fleetColumn);
   for(const row of table.rows){
     const cells=new Map(Array.from(row.cells,c=>[c.dataset.fleetColumn,c]));
     if(!cells.has('reference')||!order.every(key=>cells.has(key)))continue;
     if(mobileParc.matches)cells.get('reference').after(...order.map(key=>cells.get(key)));
     else row.append(...order.map(key=>cells.get(key)));
   }
 }
 function setupParcJump(bar,list){
   const jump=document.createElement('select');
   jump.id='fvJump';
   jump.setAttribute('aria-label','Aller à une colonne');
   bar.append(jump);
   function update(){
     if(!mobileParc.matches)return;
     const headers=list.querySelectorAll('th[data-fleet-column]');
     jump.replaceChildren(new Option('Aller à…',''));
     for(const cell of headers){
       if(cell.style.display!=='none')jump.add(new Option(cell.textContent,cell.dataset.fleetColumn));
     }
   }
   jump.onchange=()=>{
     const wrap=list.querySelector('.sbi-fleet-table-wrap');
     const target=wrap?.querySelector('th[data-fleet-column="'+jump.value+'"]');
     if(target){
       const pinned=wrap.querySelector('th[data-fleet-column="reference"]');
       wrap.scrollLeft=target===pinned?0:target.offsetLeft-pinned.offsetWidth;
     }
     jump.selectedIndex=0;
   };
   el('sbiFleetColumnsMenu')?.addEventListener('change',update);
   mobileParc.addEventListener('change',()=>{orderParcTable();update()});
   return update;
 }
 let updateParcJump;
 function parc(rows){
   const list=el('list');
   if(!el('fvMode')){
     mobileParc=matchMedia('(max-width: 800px)');
     const bar=document.createElement('div');
     bar.className='fv-mode';bar.id='fvMode';
     bar.innerHTML='<button type="button" aria-pressed="true">Cartes</button><button type="button" aria-pressed="false">Tableau</button>';
     list.before(bar);
     const buttons=[...bar.children];
     const modeKey='sbi:parc:mobile-view';
     buttons.forEach((button,i)=>button.onclick=()=>{
       list.classList.toggle('fv-table',!!i);
       for(const b of buttons)b.setAttribute('aria-pressed',String(b===button));
       if(mobileParc.matches){
         try{localStorage.setItem(modeKey,i?'table':'cards')}catch{}
       }
     });
     // Only a direct tap should scroll. Restoring the view and opening Colonnes use onclick().
     buttons[1].addEventListener('click',()=>{
       if(!mobileParc.matches)return;
       const table=list.querySelector('.sbi-fleet-table-wrap');
       if(!table)return;
       const headerBottom=document.querySelector('.ip-bar-top')?.getBoundingClientRect().bottom||0;
       window.scrollBy({top:table.getBoundingClientRect().top-headerBottom-4,behavior:'instant'});
     });
     updateParcJump=setupParcJump(bar,list);
     if(mobileParc.matches){
       try{if(localStorage.getItem(modeKey)==='table')buttons[1].onclick()}catch{}
     }
     const add=el('sbiFleetAddSlot')?.querySelector('a');
     if(add&&add.lastChild?.nodeType===3)add.lastChild.textContent=' Ajouter';
     el('tableSearch').placeholder='Châssis, série, moteur, client, QR…';
     el('sbiFleetColumnsBtn')?.addEventListener('click',()=>buttons[1].onclick());
     const scanner=document.createElement('button');
     scanner.className='fv-scan-field';scanner.type='button';scanner.setAttribute('aria-label','Scanner un code QR');scanner.innerHTML=icon('qr');
     scanner.onclick=()=>document.querySelector('.ip-tools [data-scan]')?.click();
     el('tableSearch').after(scanner);
     const title=document.querySelector('.sbi-fleet-toolbar-top-label strong');
     if(title)title.textContent='Parc machines';
   }
   orderParcTable();
   updateParcJump();
   if(!rows.length)return;
   const grid=document.createElement('div');
   grid.className='fv-cards';
   grid.innerHTML=rows.map(c=>`<a class="fv-machine" href="${route(c)}">
      <div><span class="fv-thumb">${picture(c)}</span><div>${cardIdentity(c)}${badge(c.status)}</div>${icon('next',18)}</div>
      ${sbiIssueCards(c)}
      <footer><span>${icon('pin',15)} ${esc(stockLabel(c.stock)||'—')}</span><strong>Ouvrir la fiche →</strong></footer></a>`).join('');
   list.prepend(grid);
 }
 function tool(label,shape,click,button=document.createElement('button')){
   button.type='button';
   button.className='machine-tool';
   button.title=label;
   button.setAttribute('aria-label',label);
   button.innerHTML=icon(shape,18);
   if(click)button.onclick=click;
   return button;
 }
 function copyTool(value,label){
   const b=tool('Copier '+label,'copy',async()=>{
     try{
       await navigator.clipboard.writeText(String(value));
       b.innerHTML=icon('tick',18);
       setTimeout(()=>b.innerHTML=icon('copy',18),1500);
     }catch{window.prompt('Copier '+label,String(value))}
   });
   return b;
 }
 function identify(details,c,card){
   const identity=details.querySelector('.detail-panel--identification');
   const values=identity.querySelector('.detail-panel-values');
   const capacity=details.querySelector('.detail-panel--characteristics .detail-kv');
   if(capacity)values.append(capacity.cloneNode(true));
   const edit=el('edit');
   const editable=isAdmin()&&edit?.onclick&&edit.style.display!=='none';
   const rows=new Map([...values.children].map(row=>[row.querySelector('.detail-kv-label').textContent,row]));
   const chassis=String(c.chassis||'').trim();
   if(chassis){
     rows.get('N° châssis')?.remove();
     card.querySelector('.machine-id').append(copyTool(chassis,'le numéro de châssis'));
   }
   for(const [name,row] of rows){
     const value=row.querySelector('strong');
     const empty=['—','Non renseigné'].includes(value.textContent);
     const client=name==='Client',commercial=name==='Commercial responsable';
     if(commercial)row.firstElementChild.textContent='Commercial';
     const button=client?el('assignClientBtn'):commercial?el('editCommercialBtn'):null;
     if(button)row.append(tool(button.textContent,'edit',null,button));
     else if(editable&&['N° de série','Capacité'].includes(name))
       row.append(tool('Modifier · '+name,'edit',()=>edit.click()));
     if(empty&&row.querySelector('button'))value.textContent='À renseigner';
     if(!empty&&['N° moteur','N° de série'].includes(name))row.append(copyTool(value.textContent,name));
   }
   identity.querySelector('.detail-panel-head-actions:empty')?.remove();
   return identity;
 }
 function documentCount(panel,c,tab){
   if(!panel)return;
   const count=document.createElement('span');
   count.hidden=true;
   count.title='Photos et documents joints';
   tab.append(count);
   const files=panel.children[1];
   function show(n){
     count.hidden=false;
     count.textContent=n;
     count.setAttribute('aria-label',n+' pièces jointes');
   }
   // The existing Documents panel refreshes the complete list after uploads.
   new MutationObserver(()=>{
     const list=files.querySelector('ul');
     if(list)show(list.children.length);
   }).observe(files,{childList:true,subtree:true});
   supabaseClient.storage.from('sbi-machines').list(String(c.id),{limit:101}).then(({data,error})=>{
     if(!error&&data&&count.hidden)show(data.length>100?'100+':data.length);
   }).catch(()=>{});
 }
 function profileActions(main,head,summary,c){
   const actions=head.querySelector('.actions');
   const dialog=document.createElement('dialog');
   dialog.id='machineMenu';
   dialog.setAttribute('aria-labelledby','machineMenuTitle');
   dialog.innerHTML='<header><h2 id="machineMenuTitle">Actions du chariot</h2></header>';
   dialog.firstChild.append(tool('Fermer','close',()=>dialog.close()));
   main.append(dialog);
   for(const node of [actions,el('assignStockBtn')?.parentElement])if(node)dialog.append(node);
   const links=document.createElement('div');links.className='fv-buttons';
   const base=encodeURIComponent(c.qr_id);
   links.innerHTML=(isAdmin()&&!isDelivered(c)?'<a href="gestion-stock-showrooms.html">Transférer</a>':'')+
     '<a href="controle-informations.html?qr='+base+'">Contrôler</a>';
   dialog.append(links);
   // Close before the chosen handler opens its own confirmation or print window.
   document.addEventListener('click',event=>{
     if(dialog.open&&dialog.contains(event.target)&&(event.target===dialog||event.target.closest('button,a')))dialog.close();
   },true);
   const dock=document.createElement('div');
   dock.id='machineActions';
   const workflow=el('workflowAction');
   const status=normalizeStatus(c.status);
   const primary=status==='pret a livrer'&&!getDeliveryPlan(c.qr_id)?el('planDeliveryAction'):workflow;
   if(primary?.onclick&&primary.style.display!=='none'){
     if(status==='preparation livraison'){
       primary.innerHTML=icon('tick',21)+'Marquer prêt';
     }
     dock.append(primary);
   }else{
     const docs=document.createElement('button');
     docs.type='button';
     docs.textContent='Voir les documents';
     docs.onclick=()=>main.querySelector('.fv-tabs').children[2].click();
     dock.append(docs);
   }
   const menu=tool('Toutes les actions du chariot','dots',()=>dialog.showModal());
   menu.setAttribute('aria-haspopup','dialog');
   dock.append(menu);
   summary.append(dock);
   let nav=document.querySelector('.ip-mobile');
   const header=document.querySelector('.ip-bar-top');
   function measure(){
     main.style.setProperty('--profile-nav',(nav?.offsetHeight||0)+'px');
     main.style.setProperty('--profile-head',(header?.offsetHeight||0)+'px');
     main.style.setProperty('--profile-actions',dock.offsetHeight+'px');
     document.documentElement.style.setProperty('--machine-clearance',((nav?.offsetHeight||0)+dock.offsetHeight+8)+'px');
   }
   const sizes=new ResizeObserver(measure);
   [nav,header,dock].filter(Boolean).forEach(node=>sizes.observe(node));
   measure();
   // Quick creation may be inserted later, once the licence has been verified.
   function addShortcut(){
     if(!nav){
       nav=document.querySelector('.ip-mobile');
       if(nav)sizes.observe(nav);
     }
     const link=el('sbiQuickAdd');
     if(link&&link.parentElement!==head)head.append(link);
   }
   addShortcut();
   new MutationObserver(addShortcut).observe(document.body,{childList:true});
 }
 function profile(){
   if(!current||!el('detail')?.querySelector('.detail-panel')||el('fvProfile'))return;
   const c=current;
   const main=document.querySelector('.detail-content');
   const head=main.querySelector('.detail-page-head');
   const details=el('detail');
   const card=document.createElement('section');
   card.id='fvProfile';
   const special=isSbiHandlingEquipment(c.engine);
   const chassis=String(c.chassis||'').trim();
   card.innerHTML=`<div class="machine-heading">${badge(c.status)}
     <h1>${esc(displayChariotClient(c)||'Client non renseigné')}</h1>
     <div class="machine-meta"><span class="machine-id">${chassis?'Châssis ':''}<b>${esc(chassis||ref(c))}</b></span>
     <span>${icon('pin',17)}${esc(c.stock||'—')}</span></div></div>
     ${special?icon('fleet',72):'<img src="assets/chariot-editor.webp" alt="">'}`;
   const summary=document.createElement('div');
   summary.id='machineSummary';
   summary.innerHTML=`<section id="inspectionOverview"><header><i>${icon('check')}</i>
     <h2>Préparation</h2><small>Facultatif</small><strong>—</strong></header>
     <progress aria-label="Progression de l’inspection"></progress><div class="inspection-links"></div></section>`;
   summary.prepend(identify(details,c,card));
   const overview=summary.lastElementChild;
   if(document.documentElement.classList.contains('fiche-popup-mode'))main.style.setProperty('--profile-head','0px');
   const extra=document.createElement('div');
   extra.className='machine-extra';
   extra.innerHTML=`<span>${esc(c.qr_id)} · ${esc(c.equipment_type||c.engine||'Chariot')}</span>`;
   extra.prepend(tool('Code QR','qr',()=>location.href='qr-codes.html?id='+encodeURIComponent(c.qr_id)));
   const missing=sbiMissingFields(c);
   const total=Object.keys(sbiAuditLabels).length-(normalizeStatus(c.status)==='en stock'?1:0);
   const progress=document.createElement('div');progress.className='sbi-completion';
   progress.innerHTML='<b>Fiche · '+(total-missing.length)+'/'+total+'</b><progress aria-label="Fiche complétée" max="'+total+'" value="'+(total-missing.length)+'"></progress><small>'+esc(missing.map(k=>sbiAuditLabels[k]).join(' · ')||'Informations complètes')+'</small>';
   extra.append(progress);
   const tabs=document.createElement('div');tabs.className='fv-tabs';
   const panel=el('sxMachine'),history=main.querySelector('.detail-history-card');
   const sav=document.createElement('section');sav.className='fv-sav';
   sav.innerHTML='<a href="retours-clients.html">Pannes & retours clients →</a><div></div>';
   const layout=document.createElement('div');layout.className='fv-profile-layout';
   const right=document.createElement('div');right.className='fv-right';
   details.before(layout);layout.append(card,right);right.append(tabs,summary,extra,details);
   const steps=el('workflowSteps');
   if(steps){steps.classList.add('detail-workflow-fullwidth');extra.after(steps)}
   if(!document.documentElement.classList.contains('fiche-popup-mode'))profileActions(main,head,overview,c);
   if(panel)right.append(panel);
   right.append(history,sav);
   const technical='.detail-panel--characteristics,.detail-panel--extra-options';
   const docs=document.createElement('nav');docs.className='sbi-focus';docs.hidden=true;
   const id=encodeURIComponent(c.qr_id);
   docs.innerHTML='<a href="documents-production.html?type=production&qr='+id+'">Production</a><a href="documents-production.html?type=tests&qr='+id+'">Tests et essais</a><a href="fiche-livraison.html?qr='+id+'">Fiche de livraison</a><a href="historique-impressions.html?qr='+id+'">Impressions</a>';
   tabs.after(docs);
   async function select(i){
     docs.hidden=i!==2;
     for(const node of [summary,extra,steps,el('prep')])if(node)node.hidden=i!==0;
     const dock=el('machineActions');
     if(dock){if(i===0)overview.append(dock);else tabs.after(dock)}
     [...tabs.children].forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)));
     details.classList.toggle('fv-hide',i>1);
     for(const row of details.querySelectorAll('.detail-panel'))row.classList.toggle('fv-hide',row.matches(technical)!==(i===1));
     history.classList.toggle('fv-hide',i!==3);
     sav.classList.toggle('fv-hide',i!==4);
     if(panel){
       panel.classList.toggle('fv-hide',i!==2&&i!==3);
       [...panel.children].forEach((d,j)=>{
         const show=(j===0&&i===3)||(j===1&&i===2);
         d.classList.toggle('fv-hide',!show);
         if(show)d.open=true;
       });
     }
     if(!panel&&i===3&&el('historyToggle').getAttribute('aria-expanded')==='false')el('historyToggle').click();
     if(i===4&&!sav.dataset.loaded){
       const content=sav.lastElementChild;
       sav.dataset.loaded='1';content.textContent='Chargement…';
       try{
         const {data,error}=await supabaseClient.from('sbi_sav_returns').select('return_date,problem,status').eq('qr_id',c.qr_id).order('return_date',{ascending:false});
         if(error)throw error;
         content.innerHTML=data.map(r=>event('',r.problem||'Intervention',r.return_date,r.status)).join('')||'Aucun retour enregistré.';
       }catch{delete sav.dataset.loaded;content.textContent='Lecture indisponible. Réessayez.'}
     }
   }
   ['Aperçu','Technique','Documents','Historique','SAV'].forEach((t,i)=>{
     const b=document.createElement('button');b.type='button';b.textContent=t;
     b.insertAdjacentHTML('afterbegin',icon(['file','wrench','file','history','headset'][i],18));
     if(i===2)documentCount(panel,c,b);
     b.onclick=()=>{
       select(i);
       if(tabs.getBoundingClientRect().top<=(document.querySelector('.ip-bar-top')?.offsetHeight||0)+1)
         tabs.scrollIntoView({block:'start'});
     };
     tabs.append(b);
   });
   if(panel)history.querySelector('#historyToggle')?.setAttribute('title','Journal détaillé');
   select(0);
   main.classList.add('fv-profile');
 }
 function week(root,getEvents){
   let date=new Date();
   function show(){
     const day=d=>localISODateGlobal(d);
     const shift=(d,n)=>new Date(d.getFullYear(),d.getMonth(),d.getDate()+n);
     const monday=shift(date,-((date.getDay()+6)%7));
     const dates=Array.from({length:7},(_,j)=>shift(monday,j));
     const rows=getEvents(day(date)).sort((a,b)=>String(a.time||'99').localeCompare(b.time||'99'));
     root.innerHTML=`<div class="fv-calendar"><button data-step="-7" aria-label="Semaine précédente">‹</button><b>${date.toLocaleDateString('fr-FR',{month:'long',year:'numeric'})}</b><button data-step="7" aria-label="Semaine suivante">›</button><button data-step="0">Aujourd’hui</button></div>
     <div class="fv-week">${dates.map((d,j)=>'<button data-day="'+j+'" aria-pressed="'+(day(date)===day(d))+'">'+d.toLocaleDateString('fr-FR',{weekday:'short'}).slice(0,3)+'<b>'+d.getDate()+'</b></button>').join('')}</div>
     <h2>${day(date)===day(new Date())?'Aujourd’hui':date.toLocaleDateString('fr-FR',{weekday:'long',day:'numeric',month:'long'})}</h2>
     <div class="fv-events">${rows.map(r=>event(r.time,r.label,r.sub,r.state,r.url)).join('')||'<div class="fv-note">Aucune activité planifiée.</div>'}</div>`;
     root.querySelectorAll('button').forEach(b=>{b.type='button';b.onclick=()=>{
       date=b.hasAttribute('data-day')?dates[+b.dataset.day]:+b.dataset.step?shift(date,+b.dataset.step):new Date();show();
     }});
   }
   return show;
 }
 document.addEventListener('DOMContentLoaded',()=>{
   if(document.documentElement.matches('.public-share-mode,.fiche-popup-mode'))return;
   const nav=document.querySelector('.ip-mobile');
   if(nav)[...nav.children].forEach((node,i)=>{
     const key=['home','fleet','qr','calendar','more'][i];
     if(i===2)node.insertAdjacentHTML('beforeend','<span>Scanner</span>');
     else node.insertAdjacentHTML('afterbegin',icon(key,22));
     if(node.pathname===location.pathname||(i===1&&el('detail')))node.setAttribute('aria-current','page');
   });
   const header=document.querySelector('.ip-bar-top');
   if(!header||!nav)return;
   if(new URLSearchParams(location.search).has('token'))return;
   const brand=document.createElement('div');brand.className='fv-brand';
   brand.innerHTML='<b>SB<i>I</i></b><small>GESTION<br>DU PARC</small>';
   header.querySelector('.menu-btn')?.after(brand);
   if(compact){
     document.querySelector('.ip-title h1').textContent='Aujourd’hui';
     document.querySelector('.db-caption h2').textContent='Programme';
     const deliveries=document.querySelector('.db-caption a');
     deliveries.href='planning-livraisons.html';
     deliveries.textContent='Livraisons ›';
     el('dashboardSearch').setAttribute('aria-label','Rechercher un chariot ou un client');
     return;
   }
   if(header.querySelector('.dashboard-search-shell,.sbi-global-search-wrap')||el('list')){
     const toggle=document.createElement('button');toggle.className='fv-search';toggle.type='button';toggle.innerHTML=icon('search');
     toggle.setAttribute('aria-label','Recherche');toggle.setAttribute('aria-expanded','false');
     brand.after(toggle);
     toggle.onclick=()=>{
       const open=header.classList.toggle('fv-searching');
       toggle.setAttribute('aria-expanded',String(open));if(open)header.querySelector('input')?.focus();
     };
   }
 });
 return {dashboard,parc,profile,week};
})();
