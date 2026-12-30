async function centralStockPage(){
 if(!await session())return;
 if(!isAdmin()){alert('Accès administrateur requis.');location.href='dashboard.html';return}
 // Load fresh authoritative fleet rows together with showroom records.

 const $=id=>document.getElementById(id);
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const norm=v=>String(v??'').trim().toUpperCase();
 const today=()=>new Date().toLocaleDateString('en-CA');
 const state=SBIShowroomState;
 let requestLines=[],plans=[],inventory=[],busy=false,loading=false,quantityDraft=1,showrooms=[],showroomStock=[],transfers=[],transferLines=[],requests=[],savedConfigurations=[],configCart=[],configDraft={engine:'',capacity:'',mast_type:'',lifting_height:''},editingShowroom=null;
 const cleanConfigValue=v=>String(v??'').trim().replace(/\s+/g,' ');
 const configKey=state.configKey;
 const userLabel=()=>typeof getUserDisplayName==='function'?getUserDisplayName():(currentUser?.email||'SBI');
 let loadFailed=false;
 const tabs=[...document.querySelectorAll('.cs-nav button')];
 function showPanel(id){
  document.querySelectorAll('.cs [data-panel]').forEach(panel=>panel.hidden=panel.id!==id);
  tabs.forEach(tab=>tab.setAttribute('aria-pressed',tab.getAttribute('aria-controls')===(id==='prepare'?'requests':id)));
  $('newRequest').hidden=id==='prepare';
  if(!loadFailed)$('msg').textContent='';
 }
 tabs.forEach(tab=>tab.addEventListener('click',()=>showPanel(tab.getAttribute('aria-controls'))));
 $('newRequest').addEventListener('click',()=>{showPanel('prepare');$('sendShowroom').focus()});
 $('viewRequests').addEventListener('click',()=>{showPanel('requests');tabs[1].focus()});
 $('reportToggle').addEventListener('click',()=>{
  const open=$('report').hidden;
  $('report').hidden=!open;
  $('reportToggle').setAttribute('aria-expanded',open);
 });
 const msg=(value,error=false)=>{
  const target=$('pickModal').hidden?$('msg'):$('pickError');
  target.textContent=value;
  target.classList.toggle('cs-error',error);
 };
 // Reuse the column headings as visible labels when rows stack on narrow screens.
 function labelRows(container){
  const table=$(container).querySelector('table');
  if(!table)return;
  const headings=Array.from(table.tHead.rows[0].cells,th=>th.textContent);
  for(const row of table.tBodies[0].rows)Array.from(row.cells).forEach((cell,i)=>cell.dataset.label=headings[i]);
 }
 function filterLocations(){
  const query=state.norm($('locationSearch').value);
  const locations=[...$('showroomLocations').children];
  locations.forEach(item=>item.hidden=!state.norm(item.querySelector('strong').textContent).includes(query));
  $('noLocations').hidden=locations.some(item=>!item.hidden);
 }
 $('locationSearch').addEventListener('input',filterLocations);
 async function load(){
  if(loading)return;
  loading=true;$('refresh').disabled=true;
  try{
   const rows=(table,filter=q=>q)=>readSbiPages(first=>filter(supabaseClient.from(table).select('*',first?{count:'exact'}:{})).order('id',{ascending:true}));
   const [fleet,ss,st,tr,tl,cfg,rq,rl,dp]=await Promise.all([
    rows('chariots'),rows('showrooms'),rows('showroom_stock'),rows('showroom_transfers'),rows('showroom_transfer_lines'),rows('showroom_model_configurations',q=>q.eq('active',true)),rows('showroom_requests'),rows('showroom_request_lines'),loadDeliveryPlans()
   ]);
   CHARIOTS=fleet;showrooms=ss.sort((a,b)=>a.name.localeCompare(b.name,'fr'));showroomStock=st;transfers=tr.sort((a,b)=>String(b.dispatched_at).localeCompare(String(a.dispatched_at)));transferLines=tl;savedConfigurations=cfg;requests=rq.sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at)));requestLines=rl;plans=dp;
   inventory=state.inventory(showroomStock,CHARIOTS,showrooms);render();
   loadFailed=false;
  }catch(error){loadFailed=true;throw error}
  finally{loading=false;$('refresh').disabled=false}
 }
 function availableMachines(id){return state.available(CHARIOTS,inventory,transfers,transferLines,plans,showrooms.find(s=>s.id===id&&s.active)?.name)}
 function progress(r){return state.requestProgress(r,requestLines,transfers,transferLines)}
 async function runAction(button,action){
  if(busy||loading)return;
  busy=true;button.disabled=true;
  try{await action()}catch(error){msg('Opération impossible : '+(error.message||error),true)}
  finally{busy=false;button.disabled=button.id==='pickConfirm'?!picked().length:false}
 }
 function render(){
  const stock=availableMachines(), showroomRows=inventory.filter(x=>x.present),transit=CHARIOTS.filter(c=>norm(c.stock)==='TRANSFERT SHOWROOM');
  $('centralCount').textContent=stock.length;$('showroomCount').textContent=showroomRows.length;$('transitCount').textContent=transit.length;
  const day=today();
  $('todayCount').textContent=transfers.filter(t=>t.status!=='Annulé'&&String(t.dispatched_at||t.created_at||'').slice(0,10)===day).reduce((n,t)=>n+transferLines.filter(l=>l.transfer_id===t.id).length,0);
  $('centralLocations').innerHTML=[
   {name:'Production / SBI',count:CHARIOTS.filter(c=>norm(c.stock)==='FABRICATION'&&norm(c.status)!=='LIVRÉ').length},
   {name:'Stock SBI 1',count:stock.filter(c=>norm(c.stock)==='STOCK1').length},
   {name:'Stock SBI 2',count:stock.filter(c=>norm(c.stock)==='STOCK2').length},
   {name:'Préparation sortie',count:stock.filter(c=>state.norm(c.stock)==='PREPARATION SORTIE').length}
  ].map(x=>'<div class="cs-site"><span>'+x.name+'</span><b>'+x.count+'</b></div>').join('');
  $('showroomLocations').innerHTML=showrooms.map(s=>{
   const rows=showroomRows.filter(x=>x.showroom_id===s.id);
   const available=rows.filter(x=>x.active).length;
   const reserved=rows.filter(x=>state.norm(x.status)==='RESERVE').length;
   const ready=rows.filter(x=>state.norm(x.status)==='PRET A LIVRER').length;
   return `<button type="button" class="cs-stock-showroom" data-open-showroom-stock="${esc(s.id)}">
    <span class="cs-location-title"><strong>${esc(s.name)}</strong><b>${rows.length}</b></span>
    <span class="cs-stats"><span>Disponibles <b>${available}</b></span><span>Réservés <b>${reserved}</b></span><span>Prêts <b>${ready}</b></span></span>
    <span class="cs-location-action">Consulter le stock <span aria-hidden="true">→</span></span>
   </button>`;
  }).join('');
  filterLocations();
  const destination=$('sendShowroom').value;
  $('sendShowroom').innerHTML='<option value="">Choisir un showroom…</option>'+showrooms.filter(s=>s.active!==false).map(s=>'<option value="'+esc(s.id)+'">'+esc(s.name)+'</option>').join('');
  $('sendShowroom').value=showrooms.some(s=>s.id===destination&&s.active!==false)?destination:'';
  const delivered=inventory.filter(r=>state.norm(r.status)==='LIVRE').length,issues=inventory.filter(r=>r.issue&&state.norm(r.status)!=='LIVRE');
  $('reconciliation').innerHTML='<strong>Contrôle du stock</strong> · '+delivered+' livré(s) hors stock · '+issues.length+' écart(s) à vérifier'+(issues.length?'<details><summary>Voir les écarts</summary>'+issues.map(r=>'<div>'+esc(r.chassis)+' · '+esc(showrooms.find(x=>x.id===r.showroom_id)?.name||'—')+' · '+esc(r.issue)+'</div>').join('')+'</details>':'');
  renderShowrooms();renderConfigurationForm();renderRequests();renderTransfers();daily();
 }
 function databaseOptions(field){
  const order=['engine','capacity','mast_type','lifting_height'],fieldIndex=order.indexOf(field);
  const rows=[...CHARIOTS,...savedConfigurations].filter(c=>order.slice(0,fieldIndex).every(k=>!configDraft[k]||norm(cleanConfigValue(c[k]))===norm(cleanConfigValue(configDraft[k]))));
  const seen=new Map();rows.forEach(c=>{const value=cleanConfigValue(c[field]);if(value&&!seen.has(norm(value)))seen.set(norm(value),value)});
  return [...seen.values()].sort((a,b)=>a.localeCompare(b,'fr',{numeric:true,sensitivity:'base'}));
 }
 function matchingCentralCount(config){return availableMachines($('sendShowroom').value).filter(c=>['engine','capacity','mast_type','lifting_height'].every(k=>norm(cleanConfigValue(c[k]))===norm(cleanConfigValue(config[k])))).length}
 function renderConfigurationForm(){
  const fields=[['engine','Moteur'],['capacity','Capacité'],['mast_type','Type de mât'],['lifting_height','Hauteur']];
  const selectHtml=fields.map(([field,label])=>'<label>'+label+'<select id="config_'+field+'" data-config-field="'+field+'" required><option value="">Choisir…</option>'+databaseOptions(field).map(v=>'<option value="'+esc(v)+'" '+(norm(v)===norm(configDraft[field])?'selected':'')+'>'+esc(v)+'</option>').join('')+'</select></label>').join('');
  const cartHtml=configCart.length?'<div class="cs-config-cart">'+configCart.map((c,i)=>'<div class="cs-config-cart-row"><div><strong>'+esc([c.engine,c.capacity,c.mast_type,c.lifting_height].join(' · '))+'</strong><small>Quantité demandée : '+c.quantity+' · Disponible au stock central : '+matchingCentralCount(c)+'</small></div><button type="button" class="btn light" data-remove-config="'+i+'">Retirer</button></div>').join('')+'</div>':'<div class="cs-pick-placeholder">Aucune configuration ajoutée. Choisissez les quatre caractéristiques et la quantité.</div>';
  $('dispatchMachines').innerHTML='<h3>Configuration <small>· '+databaseOptions('engine').length+' moteur(s)</small></h3><div class="cs-config-fields">'+selectHtml+'<label>Quantité<input id="config_quantity" type="number" min="1" max="999" step="1" value="'+quantityDraft+'" required></label><button type="button" class="btn light" id="addConfig">Ajouter</button></div><h3>Configurations demandées</h3>'+cartHtml;
  const total=configCart.reduce((n,c)=>n+Number(c.quantity||0),0);
  $('dispatchSelected').textContent=configCart.length+' configuration(s) · '+total+' chariot(s) demandé(s)';
  $('dispatch').disabled=!configCart.length||!$('sendShowroom').value;
 }
 function requestActive(status){return ['Nouvelle','En préparation'].includes(status)}
 function requestConfig(r){try{return JSON.parse(r.requested_specifications||'{}')||{}}catch(_){return {}}}
 function pendingShipments(r){
  if(r.status==='Annulée')return [];
  const ids=new Set(requestLines.filter(l=>l.request_id===r.id&&l.transfer_id).map(l=>l.transfer_id));
  return transfers.filter(t=>ids.has(t.id)&&t.showroom_id===r.showroom_id&&t.status==='En attente de réception'&&!t.received_at)
   .map(t=>({transfer:t,lines:transferLines.filter(l=>l.transfer_id===t.id)}))
   .filter(({transfer:t,lines})=>lines.length&&lines.every(l=>!state.received(l,t)&&requestLines.some(a=>a.transfer_id===t.id&&a.qr_id===l.qr_id&&a.request_id===r.id)));
 }
 function shipmentActions(r){
  return pendingShipments(r).map(({transfer:t,lines})=>{
   const label=esc(t.transfer_number)+' · '+lines.map(l=>esc(l.chassis||l.qr_id)).join(', ');
   return '<div class="cs-request-actions" data-shipment-request="'+esc(r.id)+'"><small style="flex-basis:100%;grid-column:1/-1;overflow-wrap:anywhere">'+label+'</small>'+
    '<button type="button" class="btn light" data-edit-shipment="'+esc(t.id)+'">Modifier l’expédition</button>'+
    '<button type="button" class="btn light" data-cancel-shipment="'+esc(t.id)+'">Annuler l’expédition</button></div>';
  }).join('');
 }
 function showRequest(id){
  const link=$('showroomRequests').querySelector('[data-print-request-line="'+CSS.escape(id)+'"]');
  link?.focus({preventScroll:true});
  link?.closest('.cs-request-card')?.scrollIntoView({block:'center'});
 }
 async function cancelTransfer(button,id,request){
  const t=transfers.find(x=>x.id===id),lines=transferLines.filter(l=>l.transfer_id===id);
  if(t?.status!=='En attente de réception'||t.received_at||!lines.length||lines.some(l=>state.received(l,t)))return;
  const name=showrooms.find(x=>x.id===t.showroom_id)?.name||'';
  await runAction(button,async()=>{
   if(!confirm('Annuler l’expédition '+t.transfer_number+' vers '+name+' ?\nChâssis : '+lines.map(l=>l.chassis||l.qr_id).join(', ')+'\nRetour au stock d’origine. Les nouvelles réservations et l’historique seront conservés.'+(request?' La demande restera ouverte.':'')))return;
   const {error}=await supabaseClient.rpc('cancel_showroom_transfer',{p_transfer_id:id,p_cancelled_by:userLabel()});
   if(error)throw error;
   msg('Expédition annulée.');await load();
   if(request)showRequest(request.id);
  });
 }
 function renderRequests(){
  const groups=new Map();requests.forEach(r=>{const key=r.request_source||r.id;if(!groups.has(key))groups.set(key,{rows:[],created_at:r.created_at,showroom_id:r.showroom_id,status:r.status});groups.get(key).rows.push(r)});
  $('showroomRequests').innerHTML=groups.size?[...groups.entries()].map(([key,g])=>{
   const showroom=showrooms.find(s=>s.id===g.showroom_id),active=g.rows.some(r=>requestActive(r.status))&&!g.rows.some(r=>progress(r).sent);
   const rows=g.rows.map((r,index)=>{
    const c=requestConfig(r),p=progress(r),editable=requestActive(r.status)&&!p.sent,canSend=r.status!=='Annulée'&&p.remaining>0&&state.completeConfig(c)&&showrooms.some(sh=>sh.id===r.showroom_id&&sh.active!==false);
    const specs=['engine','capacity','mast_type','lifting_height'].map(k=>esc(c[k]||'')).join(' · ');
    return '<div class="cs-request-line"><div><b>'+(state.completeConfig(c)?specs:esc(r.requested_specifications||'Configuration non détaillée'))+'</b> — <b>'+Number(r.requested_quantity||0)+'</b> chariot(s) <span class="cs-request-muted">('+esc(r.status||'Nouvelle')+')</span><small style="display:block">Expédiés '+p.sent+' · Reçus '+p.received+' · Restants '+p.remaining+'</small></div><div class="cs-request-actions">'+(canSend?'<button class="btn primary" type="button" data-pick-request="'+esc(r.id)+'">Choisir les châssis</button>':'')+'<button type="button" class="btn light" data-print-request-line="'+esc(r.id)+'">Imprimer la fiche de livraison</button>'+(editable?'<button type="button" class="btn light" data-edit-request-line="'+esc(r.id)+'">Modifier la ligne</button><button type="button" class="btn light" data-cancel-request-line="'+esc(r.id)+'">Annuler la ligne</button>':'')+'</div>'+(p.sent?shipmentActions(r):'')+(editable?'<form class="cs-request-edit" data-request-form="'+esc(r.id)+'" hidden><label>Moteur<input name="engine" value="'+esc(c.engine||'')+'" required></label><label>Capacité<input name="capacity" value="'+esc(c.capacity||'')+'" required></label><label>Type de mât<input name="mast_type" value="'+esc(c.mast_type||'')+'" required></label><label>Hauteur<input name="lifting_height" value="'+esc(c.lifting_height||'')+'" required></label><label>Quantité<input name="quantity" type="number" min="1" max="999" value="'+Number(r.requested_quantity||1)+'" required></label><div class="cs-request-edit-actions"><button class="btn primary" type="submit">Enregistrer</button><button class="btn light" type="button" data-close-request-form="'+esc(r.id)+'">Fermer</button></div></form>':'')+'</div>';
   }).join('');
   const total=g.rows.filter(r=>r.status!=='Annulée').reduce((n,r)=>n+Number(r.requested_quantity||0),0);
   return '<article class="cs-request-card" data-request-group="'+esc(key)+'"><strong>'+esc(showroom?.name||'Showroom')+'</strong><small>Demande du '+esc(String(g.created_at||'').slice(0,10))+' · '+esc([...new Set(g.rows.map(r=>r.status))].join(' / '))+'</small>'+rows+'<div class="cs-request-actions" data-request-bulk-actions="'+esc(key)+'" hidden><button type="button" class="btn primary" data-save-request-all="'+esc(key)+'">Enregistrer toutes les modifications</button></div><p><b>Total : '+total+' chariot(s)</b></p>'+(active?'<div class="cs-request-actions"><button type="button" class="btn light" data-edit-request-all="'+esc(key)+'">Modifier la demande</button><button type="button" class="btn light" data-cancel-request-all="'+esc(key)+'">Annuler la demande</button></div>':'<span class="cs-request-muted">Historique conservé.</span>')+'</article>';
  }).join(''):'<div class="cs-empty-stock">Aucune demande de préparation enregistrée ou table showroom_requests non accessible.</div>';
 }
 $('showroomRequests').addEventListener('click',async e=>{
  const action=e.target.closest('[data-edit-shipment],[data-cancel-shipment]');
  if(action){
   if(busy||loading)return;
   const id=action.dataset.editShipment||action.dataset.cancelShipment;
   const requestId=action.closest('[data-shipment-request]').dataset.shipmentRequest;
   const r=requests.find(x=>x.id===requestId);
   const shipment=r&&pendingShipments(r).find(x=>x.transfer.id===id);
   if(!shipment){msg('Expédition indisponible. Actualisez la page.',true);return}
   if(action.dataset.cancelShipment)return cancelTransfer(action,id,r);
   const original=new Set(shipment.lines.map(l=>l.qr_id));
   const current=shipment.lines.map(l=>CHARIOTS.find(c=>c.qr_id===l.qr_id)||l);
   const options=availableMachines(r.showroom_id).filter(c=>!original.has(c.qr_id)&&configKey(c)===configKey(requestConfig(r)));
   openPicker('edit',id,current.concat(options),original.size+progress(r).remaining,{original,requestId,reference:shipment.transfer.transfer_number});
   return;
  }
  const pick=e.target.closest('[data-pick-request]');
  if(pick){const request=requests.find(r=>r.id===pick.dataset.pickRequest);if(!request)return;openPicker('dispatch',request.id,availableMachines(request.showroom_id).filter(c=>configKey(c)===configKey(requestConfig(request))),progress(request).remaining);return}
  const printRequest=e.target.closest('[data-print-request-line]');
  if(printRequest){
   const request=requests.find(r=>String(r.id)===String(printRequest.dataset.printRequestLine));
   if(!request){msg('Demande introuvable. Actualisez la page puis réessayez.',true);return}
   if(request.status==='Annulée'){msg('Cette demande est annulée.',true);return}
   const config=requestConfig(request),quantity=Math.max(1,Math.min(999,Math.floor(Number(request.requested_quantity)||1)));
   if(['engine','capacity','mast_type','lifting_height'].some(k=>!String(config[k]||'').trim())){msg('Cette demande ne contient pas une configuration complète. Modifiez-la avant impression.',true);return}
   const showroom=showrooms.find(s=>s.id===request.showroom_id);
   const entry={engine:String(config.engine),capacity:String(config.capacity),mast_type:String(config.mast_type),lifting_height:String(config.lifting_height)};
   const batch={showroom:showroom?.name||'SHOWROOM',address:showroom?.address||showroom?.name||'SHOWROOM',entries:Array.from({length:quantity},()=>({...entry}))};
   const url='fiche-livraison.html?v=20261224-demande-fiche-livraison-v1&showroom_batch='+encodeURIComponent(JSON.stringify(batch));
   const popup=window.open(url,'_blank');
   if(!popup)msg('Autorisez les fenêtres pop-up pour ouvrir les fiches de livraison.',true);
   return;
  }
  const edit=e.target.closest('[data-edit-request-line]'),editAll=e.target.closest('[data-edit-request-all]'),close=e.target.closest('[data-close-request-form]'),cancel=e.target.closest('[data-cancel-request-line]'),cancelAll=e.target.closest('[data-cancel-request-all]'),saveAll=e.target.closest('[data-save-request-all]');
  if(saveAll){
   const key=saveAll.dataset.saveRequestAll,article=$('showroomRequests').querySelector('[data-request-group="'+CSS.escape(key)+'"]');
   const group=requests.filter(r=>(r.request_source||r.id)===key),forms=article?[...article.querySelectorAll('form[data-request-form]')].filter(f=>!f.hidden):[];
   if(!forms.length){msg('Aucune configuration à enregistrer.',true);return}
   const updates=forms.map(form=>{const fd=new FormData(form);return {id:form.dataset.requestForm,quantity:Number(fd.get('quantity')),specifications:{engine:String(fd.get('engine')||'').trim(),capacity:String(fd.get('capacity')||'').trim(),mast_type:String(fd.get('mast_type')||'').trim(),lifting_height:String(fd.get('lifting_height')||'').trim()}}});
   if(updates.some(x=>!x.id||!Number.isInteger(x.quantity)||x.quantity<1||Object.values(x.specifications).some(v=>!v))){msg('Vérifiez les caractéristiques et quantités de chaque configuration.',true);return}
   const first=group[0];if(!first)return;
   saveAll.disabled=true;saveAll.textContent='Enregistrement…';
   const {data,error}=await supabaseClient.rpc('update_showroom_request_group',{p_request_source:first.request_source||null,p_request_id:first.id,p_updates:updates,p_actor:userLabel()});
   if(error){msg('Modification de la demande impossible : '+error.message,true);saveAll.disabled=false;saveAll.textContent='Enregistrer toutes les modifications';return}
   msg('Demande modifiée : '+Number(data||0)+' configuration(s) enregistrée(s) en une seule opération.');await load();return;
  }
  if(close){const f=$('showroomRequests').querySelector('[data-request-form="'+CSS.escape(close.dataset.closeRequestForm)+'"]');if(f)f.hidden=true;return}
  if(edit||editAll){
   const group=editAll?requests.filter(r=>(r.request_source||r.id)===editAll.dataset.editRequestAll):[requests.find(r=>String(r.id)===edit.dataset.editRequestLine)].filter(Boolean);
   group.forEach(r=>{const f=$('showroomRequests').querySelector('[data-request-form="'+CSS.escape(String(r.id))+'"]');if(f)f.hidden=false});
   if(editAll){const bulk=$('showroomRequests').querySelector('[data-request-bulk-actions="'+CSS.escape(editAll.dataset.editRequestAll)+'"]');if(bulk)bulk.hidden=false}
   return;
  }
  if(cancel||cancelAll){
   const selected=cancel?requests.filter(r=>String(r.id)===cancel.dataset.cancelRequestLine):requests.filter(r=>(r.request_source||r.id)===cancelAll.dataset.cancelRequestAll);
   const targets=selected.filter(r=>requestActive(r.status)&&!progress(r).sent);if(!targets.length)return;
   const label=cancel?'cette configuration':'toute cette demande';
   if(!confirm('Annuler '+label+' ? Elle restera visible dans l’historique.'))return;
   const first=targets[0];
   const {data,error}=await supabaseClient.rpc('cancel_showroom_request_group',{p_request_source:cancel?null:(first.request_source||null),p_request_id:first.id,p_actor:userLabel()});
   if(error){msg('Annulation impossible : '+error.message,true);return}
   msg(cancel?'Configuration annulée.':'Demande entièrement annulée ('+Number(data||0)+' configuration(s)).');await load();
  }
 });
 $('showroomRequests').addEventListener('submit',async e=>{
  const form=e.target.closest('form[data-request-form]');if(!form)return;e.preventDefault();
  const r=requests.find(x=>String(x.id)===form.dataset.requestForm);if(!r||!requestActive(r.status)||progress(r).sent){msg('Cette demande n’est plus modifiable.',true);await load();return}
  const fd=new FormData(form),config={engine:String(fd.get('engine')||'').trim(),capacity:String(fd.get('capacity')||'').trim(),mast_type:String(fd.get('mast_type')||'').trim(),lifting_height:String(fd.get('lifting_height')||'').trim()},quantity=Math.max(1,Math.min(999,Math.floor(Number(fd.get('quantity'))||0)));
  if(Object.values(config).some(v=>!v)){msg('Tous les champs de configuration sont obligatoires.',true);return}
  const {error}=await supabaseClient.rpc('update_showroom_request',{p_request_id:r.id,p_quantity:quantity,p_specifications:config,p_actor:userLabel()});
  if(error){msg('Modification impossible : '+error.message,true);return}
  msg('Configuration modifiée. La modification est conservée dans l’historique.');await load();
 });
 function showroomDetailRows(showroomId){return inventory.filter(x=>x.showroom_id===showroomId&&x.present)}
 function renderShowroomDetail(){
  const modal=$('showroomStockModal'),id=modal.dataset.showroomId,showroom=showrooms.find(x=>x.id===id);if(!showroom)return;
  const all=showroomDetailRows(id),q=norm($('showroomStockSearch').value),engine=$('showroomStockEngine').value,capacity=$('showroomStockCapacity').value;
  const rows=all.filter(x=>(!q||[x.chassis,x.qr_id,x.engine,x.capacity].some(v=>norm(v).includes(q)))&&(!engine||x.engine===engine)&&(!capacity||x.capacity===capacity));
  $('showroomStockModalTitle').textContent=showroom.name+' — '+all.length+' présent(s), '+all.filter(r=>r.active).length+' disponible(s)';
  $('showroomStockCount').textContent=rows.length+' / '+all.length+' chariot(s)';
  $('showroomStockEngine').innerHTML='<option value="">Moteur</option>'+[...new Set(all.map(x=>x.engine).filter(x=>x&&x!=='—'))].sort().map(x=>'<option value="'+esc(x)+'" '+(engine===x?'selected':'')+'>'+esc(x)+'</option>').join('');
  $('showroomStockCapacity').innerHTML='<option value="">Capacité</option>'+[...new Set(all.map(x=>x.capacity).filter(x=>x&&x!=='—'))].sort().map(x=>'<option value="'+esc(x)+'" '+(capacity===x?'selected':'')+'>'+esc(x)+'</option>').join('');
  $('showroomStockRows').innerHTML=rows.length?'<div class="cs-table-wrap"><table class="cs-table"><thead><tr><th>N° châssis</th><th>Moteur</th><th>Capacité</th><th>Statut</th><th>Fiche</th></tr></thead><tbody>'+rows.map(x=>'<tr><td><b>'+esc(x.chassis)+'</b></td><td>'+esc(x.engine)+'</td><td>'+esc(x.capacity)+'</td><td>'+esc(x.status)+'</td><td><a class="btn light" href="chariot.html?id='+encodeURIComponent(x.qr_id)+'">Voir la fiche</a></td></tr>').join('')+'</tbody></table></div>':'<div class="cs-empty-stock">Aucun chariot ne correspond à ces filtres.</div>';
  labelRows('showroomStockRows');
 }
 function renderShowrooms(){
  $('showroomList').innerHTML=showrooms.length?'<table class="cs-table"><thead><tr><th>Showroom</th><th>Adresse</th><th>Téléphone</th><th>Stock</th><th>Statut</th><th>Actions</th></tr></thead><tbody>'+showrooms.map(s=>'<tr><td><b>'+esc(s.name)+'</b></td><td>'+esc(s.address||'—')+'</td><td>'+esc(s.phone||'—')+'</td><td>'+inventory.filter(x=>x.showroom_id===s.id&&x.present).length+'</td><td>'+(s.active===false?'Inactif':'Actif')+'</td><td><div class="cs-actions"><button class="btn light" data-edit="'+esc(s.id)+'">Modifier</button><button class="btn light" data-toggle="'+esc(s.id)+'">'+(s.active===false?'Réactiver':'Désactiver')+'</button></div></td></tr>').join('')+'</tbody></table>':'Aucun showroom. Ajoutez le premier.';
  labelRows('showroomList');
 }
 function renderTransfers(){
  $('transfers').innerHTML=transfers.length?'<table class="cs-table"><thead><tr><th>Référence</th><th>Destination</th><th>Date</th><th>Reçus / expédiés</th><th>Statut</th><th>Actions</th></tr></thead><tbody>'+transfers.map(t=>{
   const lines=transferLines.filter(l=>l.transfer_id===t.id),received=lines.filter(l=>state.received(l,t)).length;
   return '<tr><td>'+esc(t.transfer_number)+'</td><td>'+esc(showrooms.find(s=>s.id===t.showroom_id)?.name||'—')+'</td><td>'+esc(String(t.dispatched_at||'').slice(0,10))+'</td><td>'+received+' / '+lines.length+'</td><td>'+esc(t.status==='En attente de réception'&&received?'Réception partielle':t.status)+'</td><td>'+(t.status==='En attente de réception'?'<div class="cs-actions"><button class="btn primary" data-receive="'+esc(t.id)+'">Réceptionner</button>'+(!received?'<button class="btn light" data-cancel-transfer="'+esc(t.id)+'">Annuler</button>':'')+'</div>':'—')+'</td></tr>';
  }).join('')+'</tbody></table>':'Aucun transfert.';
  labelRows('transfers');
 }
 let selection=null;
 function openPicker(mode,id,items,max,extra={}){
  selection={mode,id,max,items,opener:document.activeElement,...extra};
  $('pickConfirm').textContent=mode==='edit'?'Enregistrer les modifications':'Confirmer la sélection';
  $('pickTitle').textContent=mode==='edit'?'Modifier l’expédition '+extra.reference:mode==='dispatch'?'Sélection des châssis à expédier':'Châssis physiquement reçus';
  $('pickSummary').textContent=items.length+' chariot(s) éligible(s) · maximum '+max;
  $('pickRows').innerHTML=items.length?items.map(c=>'<label class="cs-dispatch-row"><span class="cs-dispatch-pick"><input type="checkbox" value="'+esc(c.qr_id)+'"'+(extra.original?.has(c.qr_id)?' checked':'')+'><span><strong>'+esc(c.chassis||c.qr_id)+(extra.original?.has(c.qr_id)?' · Actuel':'')+'</strong><small style="display:block">'+esc([c.engine,c.capacity,c.mast_type,c.lifting_height,c.qr_id].filter(Boolean).join(' · '))+'</small></span></span></label>').join(''):'Aucun châssis éligible.';
  $('pickError').textContent='';$('pickConfirm').disabled=true;$('pickPrint').hidden=mode!=='dispatch';$('pickPrint').disabled=true;$('pickModal').hidden=false;
  if(mode==='edit')updateEditSelection();
  $('pickClose').focus();
 }
 const picked=()=>[...$('pickRows').querySelectorAll('input:checked')].map(x=>x.value);
 function updateEditSelection(){
  const ids=picked(),changed=ids.length!==selection.original.size||ids.some(id=>!selection.original.has(id));
  $('pickSummary').textContent=ids.length+' / '+selection.max+' sélectionné(s) · Décochez un châssis pour le remplacer. La quantité demandée reste inchangée.';
  $('pickConfirm').disabled=!ids.length||!changed;
 }
 $('pickRows').addEventListener('change',e=>{if(!selection)return;if(busy){e.target.checked=!e.target.checked;return}msg('');const ids=picked();if(ids.length>selection.max){e.target.checked=false;msg('Quantité maximale atteinte.',true)}if(selection.mode==='edit')return updateEditSelection();$('pickConfirm').disabled=!picked().length;$('pickPrint').disabled=!picked().length});
 $('pickClose').addEventListener('click',()=>{if(!busy){$('pickModal').hidden=true;selection?.opener?.focus();selection=null}});
 $('pickPrint').addEventListener('click',()=>{
  if(!selection||selection.mode!=='dispatch'||busy)return;
  const ids=new Set(picked()),rows=selection.items.filter(c=>ids.has(c.qr_id));if(!rows.length)return;
  const req=requests.find(r=>r.id===selection.id),dest=showrooms.find(sh=>sh.id===req?.showroom_id);
  const popup=window.open('','_blank');
  if(!popup){msg('Autorisez les fenêtres pop-up pour imprimer.',true);return}
  popup.document.write('<!doctype html><html lang="fr"><meta charset="utf-8"><title>Liste des châssis à expédier</title><style>@page{size:A4 landscape;margin:12mm}body{font:14px Arial;color:#111}table{width:100%;border-collapse:collapse}td,th{border:1px solid #444;padding:8px;text-align:left}</style><h1>SBI – Liste des châssis à expédier</h1><p>'+esc(dest?.name||'')+' · '+rows.length+' chariot(s)</p><table><thead><tr><th>Châssis</th><th>Moteur</th><th>Capacité</th><th>Mât</th><th>Hauteur</th><th>QR ID</th></tr></thead><tbody>'+rows.map(c=>'<tr>'+['chassis','engine','capacity','mast_type','lifting_height','qr_id'].map(k=>'<td>'+esc(c[k])+'</td>').join('')+'</tr>').join('')+'</tbody></table><p>Cette liste ne confirme pas une expédition.</p></html>');popup.document.close();popup.focus();popup.print();
 });
 $('pickConfirm').addEventListener('click',()=>runAction($('pickConfirm'),async()=>{
  const chosen=selection,ids=picked();if(!chosen||!ids.length||ids.length>chosen.max)return;
  if(chosen.mode==='edit'){
   if(ids.length===chosen.original.size&&ids.every(id=>chosen.original.has(id)))return;
   const names=chosen.items.filter(c=>ids.includes(c.qr_id)).map(c=>c.chassis||c.qr_id);
   if(!confirm('Remplacer l’expédition '+chosen.reference+' ?\nChâssis retenus : '+names.join(', ')+'\nLes châssis retirés reviendront au stock d’origine. L’ancienne référence restera dans l’historique.'))return;
   const {error}=await supabaseClient.rpc('edit_showroom_shipment',{p_transfer_id:chosen.id,p_request_id:chosen.requestId,p_qr_ids:ids,p_actor:userLabel()});
   if(error)throw error;
   selection=null;$('pickModal').hidden=true;msg('Expédition modifiée.');await load();showRequest(chosen.requestId);return;
  }
  if(!confirm('Confirmer '+ids.length+' châssis '+(chosen.mode==='dispatch'?'à expédier':'physiquement reçus')+' ?'))return;
  const dispatch=chosen.mode==='dispatch';
  const {error}=await supabaseClient.rpc(dispatch?'dispatch_showroom_request':'receive_showroom_transfer_partial',dispatch?{p_request_id:chosen.id,p_qr_ids:ids,p_created_by_name:userLabel()}:{p_transfer_id:chosen.id,p_qr_ids:ids,p_received_by:userLabel()});
  if(error)throw error;
  selection=null;$('pickModal').hidden=true;msg(dispatch?'Expédition enregistrée.':'Réception enregistrée.');await load();
 }));
 function daily(){
  const d=$('reportDate').value,ts=transfers.filter(t=>t.status!=='Annulé'&&String(t.dispatched_at||t.created_at||'').slice(0,10)===d);
  const total=ts.reduce((n,t)=>n+transferLines.filter(l=>l.transfer_id===t.id).length,0);
  $('dailyReport').innerHTML=ts.length?'<table class="cs-table"><thead><tr><th>Référence</th><th>Showroom</th><th>Date</th><th>Chariots</th></tr></thead><tbody>'+ts.map(t=>'<tr><td>'+esc(t.transfer_number)+'</td><td>'+esc(showrooms.find(s=>s.id===t.showroom_id)?.name||'—')+'</td><td>'+esc(String(t.dispatched_at||t.created_at||'').slice(0,10))+'</td><td>'+transferLines.filter(l=>l.transfer_id===t.id).length+'</td></tr>').join('')+'</tbody></table><p><b>Total : '+total+' chariot(s)</b></p>':'Aucune expédition à cette date.';
  labelRows('dailyReport');
 }
 $('createShowroomChariot').addEventListener('click',()=>{
  const showroom=showrooms.find(x=>String(x.id)===$('sendShowroom').value&&x.active!==false);
  if(!showroom){msg('Sélectionnez un showroom actif.',true);return}
  location.href='nouveau-chariot.html?showroom='+encodeURIComponent(showroom.id);
 });
 $('sendShowroom').addEventListener('change',renderConfigurationForm);
 $('dispatchMachines').addEventListener('input',e=>{if(e.target.id==='config_quantity')quantityDraft=Number(e.target.value)||1});
 $('dispatchMachines').addEventListener('change',e=>{
  const field=e.target.dataset.configField;if(!field)return;
  const order=['engine','capacity','mast_type','lifting_height'],index=order.indexOf(field);
  configDraft[field]=e.target.value;
  order.slice(index+1).forEach(k=>configDraft[k]='');
  renderConfigurationForm();
  $('config_'+field).focus({preventScroll:true});
 });
 $('dispatchMachines').addEventListener('click',async e=>{
  if(busy||loading)return;
  const remove=e.target.closest('[data-remove-config]');
  if(remove){configCart.splice(Number(remove.dataset.removeConfig),1);renderConfigurationForm();return}
  if(e.target.closest('#addConfig')){
   const config={...configDraft};
   const quantity=Number($('config_quantity').value);if(!Number.isInteger(quantity)||quantity<1||quantity>999){msg('Quantité invalide.',true);return}
   if(Object.values(config).some(v=>!v)){msg('Choisissez le moteur, la capacité, le type de mât et la hauteur.',true);return}
   const {error:saveError}=await supabaseClient.from('showroom_model_configurations').upsert({engine:config.engine,capacity:config.capacity,mast_type:config.mast_type,lifting_height:config.lifting_height,active:true,created_by:currentUser.id,created_by_name:userLabel(),updated_at:new Date().toISOString()},{onConflict:'engine,capacity,mast_type,lifting_height',ignoreDuplicates:true});
   if(saveError){msg('Impossible d’enregistrer la configuration dans Supabase : '+saveError.message,true);return}
   if(!savedConfigurations.some(c=>configKey(c)===configKey(config)))savedConfigurations.push({...config,active:true});
   const existing=configCart.find(c=>configKey(c)===configKey(config));
   if(existing)existing.quantity=Math.min(999,existing.quantity+quantity);else configCart.push({...config,quantity});
   configDraft={engine:'',capacity:'',mast_type:'',lifting_height:''};quantityDraft=1;
   renderConfigurationForm();msg('Configuration ajoutée. Vous pouvez en ajouter une autre.',false);
  }
 });
 $('dispatch').addEventListener('click',async()=>{
  if(busy||loading)return;
  const showroom=showrooms.find(s=>String(s.id)===$('sendShowroom').value&&s.active!==false);
  if(!showroom||!configCart.length){msg('Choisissez un showroom actif et au moins une configuration.',true);return}
  const total=configCart.reduce((n,c)=>n+Number(c.quantity||0),0);
  if(!confirm('Enregistrer une demande de préparation de '+total+' chariot(s) pour '+showroom.name+' ? Aucun châssis ne sera réservé ni déplacé à cette étape.'))return;
  const button=$('dispatch');busy=true;button.disabled=true;button.textContent='Enregistrement…';
  const batch='CONFIG-'+Date.now().toString(36).toUpperCase()+'-'+Math.random().toString(36).slice(2,7).toUpperCase();
  try{
   const payload=configCart.map(c=>({showroom_id:showroom.id,requested_quantity:c.quantity,requested_specifications:JSON.stringify({engine:c.engine,capacity:c.capacity,mast_type:c.mast_type,lifting_height:c.lifting_height}),notes:$('dispatchNotes').value.trim()||null,status:'Nouvelle',created_by:currentUser.id,created_by_name:userLabel(),request_source:batch}));
   const {error}=await supabaseClient.from('showroom_requests').insert(payload);if(error)throw error;
   configCart=[];$('dispatchNotes').value='';showPanel('requests');tabs[1].focus();msg('Demande de préparation enregistrée. Aucun chariot individuel n’a été sélectionné ou déplacé.',false);await load();
  }catch(e){msg('Enregistrement impossible : '+(e.message||e),true)}
  finally{busy=false;button.textContent='Enregistrer la demande';renderConfigurationForm()}
 });
 $('stockByLocation').addEventListener('click',e=>{
  const card=e.target.closest('[data-open-showroom-stock]');if(!card)return;
  $('showroomStockModal').dataset.showroomId=card.dataset.openShowroomStock;
  $('showroomStockSearch').value='';$('showroomStockEngine').value='';$('showroomStockCapacity').value='';
  renderShowroomDetail();$('showroomStockModal').hidden=false;$('showroomStockClose').focus();
  document.documentElement.classList.add('cs-modal-open');document.body.classList.add('cs-modal-open');
 });
 const closeShowroomStock=()=>{$('showroomStockModal').hidden=true;document.documentElement.classList.remove('cs-modal-open');document.body.classList.remove('cs-modal-open');$('showroomLocations').querySelector('[data-open-showroom-stock="'+CSS.escape($('showroomStockModal').dataset.showroomId)+'"]')?.focus()};
 $('showroomStockClose').addEventListener('click',closeShowroomStock);
 $('showroomStockModal').addEventListener('click',e=>{if(e.target===$('showroomStockModal'))closeShowroomStock()});
 document.addEventListener('keydown',e=>{
  const modal=document.querySelector('.cs-modal:not([hidden])');
  if(!modal)return;
  if(e.key==='Escape'){
   if(modal.id==='pickModal')$('pickClose').click();
   else closeShowroomStock();
  }
  if(e.key!=='Tab')return;
  const controls=[...modal.querySelectorAll('button:enabled,input:enabled,select:enabled,a[href]')].filter(el=>el.getClientRects().length);
  const first=controls[0],last=controls.at(-1);
  if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus()}
  if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}
 });
 ['showroomStockSearch','showroomStockEngine','showroomStockCapacity'].forEach(id=>$(id).addEventListener(id==='showroomStockSearch'?'input':'change',renderShowroomDetail));
 $('addShowroom').addEventListener('click',()=>{editingShowroom=null;$('showroomForm').hidden=false;$('shName').value='';$('shAddress').value='';$('shPhone').value='';$('shName').focus()});
 $('cancelShowroom').addEventListener('click',()=>{$('showroomForm').hidden=true;editingShowroom=null});
 $('showroomList').addEventListener('click',async e=>{
  const b=e.target.closest('[data-edit],[data-toggle]');if(!b)return;
  const showroom=showrooms.find(x=>x.id===(b.dataset.edit||b.dataset.toggle));if(!showroom)return;
  if(b.dataset.edit){editingShowroom=showroom;$('shName').value=showroom.name||'';$('shAddress').value=showroom.address||'';$('shPhone').value=showroom.phone||'';$('showroomForm').hidden=false;$('shName').focus();return}
  const next=!showroom.active;if(!confirm((next?'Réactiver':'Désactiver')+' '+showroom.name+' ?'))return;
  const {error}=await supabaseClient.from('showrooms').update({active:next}).eq('id',showroom.id);
  if(error){$('showroomMsg').textContent=error.message;return}await load();
 });
 $('saveShowroom').addEventListener('click',async()=>{
  const name=$('shName').value.trim();if(!name)return $('showroomMsg').textContent='Le nom du showroom est obligatoire.';
  if(showrooms.some(s=>norm(s.name)===norm(name)&&s.id!==editingShowroom?.id))return $('showroomMsg').textContent='Un showroom avec ce nom existe déjà.';
  const payload={name:name.toUpperCase(),address:$('shAddress').value.trim()||null,phone:$('shPhone').value.trim()||null};
  const query=editingShowroom?supabaseClient.from('showrooms').update(payload).eq('id',editingShowroom.id):supabaseClient.from('showrooms').insert({...payload,active:true,created_by:currentUser.id});
  const {error}=await query;if(error){$('showroomMsg').textContent=error.message;return}
  $('showroomForm').hidden=true;editingShowroom=null;$('showroomMsg').textContent='Showroom enregistré.';await load();
 });
 $('transfers').addEventListener('click',async e=>{
  const receive=e.target.closest('[data-receive]'),cancel=e.target.closest('[data-cancel-transfer]');if(!receive&&!cancel)return;
  if(receive){const transfer=transfers.find(t=>t.id===receive.dataset.receive);if(!transfer)return;const rows=transferLines.filter(l=>l.transfer_id===transfer.id&&!state.received(l,transfer));openPicker('receive',transfer.id,rows,rows.length);return}
  await cancelTransfer(cancel,cancel.dataset.cancelTransfer);
 });
 $('refresh').addEventListener('click',()=>{msg('');return load().catch(e=>msg(e.message,true))});
 $('reportDate').value=today();$('reportDate').addEventListener('change',daily);
 try{await load()}catch(e){msg('Chargement impossible : '+e.message,true)}
}