async function centralStockPage(){
 if(!await session())return;
 if(!isAdmin()){alert('Accès administrateur requis.');location.href='dashboard.html';return}
 await loadChariots();
 const $=id=>document.getElementById(id);
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const norm=v=>String(v??'').trim().toUpperCase();
 const today=()=>new Date().toLocaleDateString('en-CA');
 let showrooms=[],showroomStock=[],transfers=[],transferLines=[],selected=new Set(),modelQuantities=new Map(),editingShowroom=null;
 const LOCAL_MODELS_KEY='sbi_showroom_custom_models_v2';
 const MODEL_ENGINES=['XINCHAI','ISUZU','MITSUBISHI','ÉLECTRIQUE','YANMAR','CUMMINS','GPL','GERBEUR','TRANSPALETTE'];
 const MODEL_CAPACITIES=['1.8T','2.5T','3T','3.5T','3.8T','5T','7T','10T','12T'];
 const MODEL_MASTS=['DUPLEX','TRIPLEX'];
 const MODEL_HEIGHTS=['3M','3.5M','4M','4.3M','4.5M','6M','18M'];
 const modelEngine=v=>{const x=norm(v);return ['GERBEUR ÉLECTRIQUE','GERBEUR ELECTRIQUE','GERBEUR MAIN CENTRE'].includes(x)?'GERBEUR':x};
 const modelCapacity=v=>{const x=norm(v).replace(/\s/g,'').replace(',','.');return x?(x.endsWith('T')?x:x+'T'):''};
 const modelHeight=v=>{const x=norm(v).replace(/\s/g,'').replace(/M$/,'');return x?x+'M':''};
 const modelMast=v=>norm(v).replace(/TIPLEX/g,'TRIPLEX');
 const modelAllowed=c=>MODEL_ENGINES.includes(modelEngine(c.engine))&&MODEL_CAPACITIES.includes(modelCapacity(c.capacity))&&(!modelMast(c.mast_type)||MODEL_MASTS.includes(modelMast(c.mast_type)))&&(!modelHeight(c.lifting_height)||MODEL_HEIGHTS.includes(modelHeight(c.lifting_height)));
 let customModels=[];
 try{customModels=JSON.parse(localStorage.getItem(LOCAL_MODELS_KEY)||'[]');if(!Array.isArray(customModels))customModels=[]}catch(_){customModels=[]}
 customModels=customModels.filter(c=>c&&MODEL_ENGINES.includes(modelEngine(c.engine))&&MODEL_CAPACITIES.includes(modelCapacity(c.capacity))&&MODEL_MASTS.includes(modelMast(c.mast_type))&&MODEL_HEIGHTS.includes(modelHeight(c.lifting_height)));
 function saveCustomModels(){try{localStorage.setItem(LOCAL_MODELS_KEY,JSON.stringify(customModels));return true}catch(e){msg('Enregistrement local impossible : '+e.message,true);return false}}
 function configModelKey(c){return [modelEngine(c.engine),modelCapacity(c.capacity),modelMast(c.mast_type),modelHeight(c.lifting_height)].join(' | ')}

 const central=c=>String(c.status||'').toLowerCase()==='en stock'&&['STOCK1','STOCK2','FABRICATION','PRÉPARATION SORTIE','PREPARATION SORTIE'].includes(norm(c.stock))&&!String(c.client||'').trim();
 const dispatchEligible=c=>central(c);
 const userLabel=()=>typeof getUserDisplayName==='function'?getUserDisplayName():(currentUser?.email||'SBI');
 const msg=(value,error=false)=>{$('msg').textContent=value;$('msg').style.color=error?'#b42318':'#187345'};
 async function load(){
  const [s,ss,t,l]=await Promise.all([
   supabaseClient.from('showrooms').select('*').order('name'),
   supabaseClient.from('showroom_stock').select('*'),
   supabaseClient.from('showroom_transfers').select('*').order('dispatched_at',{ascending:false}),
   supabaseClient.from('showroom_transfer_lines').select('*')
  ]);
  for(const x of [s,ss,t,l])if(x.error)throw x.error;
  showrooms=s.data||[];showroomStock=ss.data||[];transfers=t.data||[];transferLines=l.data||[];
  render();
 }
 function pendingQrIds(){
  const pendingIds=new Set(transfers.filter(t=>t.status==='En attente de réception').map(t=>t.id));
  return new Set(transferLines.filter(l=>pendingIds.has(l.transfer_id)).map(l=>String(l.qr_id)));
 }
 function availableMachines(){
  const inShowroom=new Set(showroomStock.map(x=>String(x.qr_id)));
  const pending=pendingQrIds();
  return CHARIOTS.filter(c=>dispatchEligible(c)&&!inShowroom.has(String(c.qr_id))&&!pending.has(String(c.qr_id)));
 }
 function render(){
  const stock=CHARIOTS.filter(central), showroomRows=showroomStock.filter(x=>norm(x.status)==='EN STOCK'),transit=CHARIOTS.filter(c=>norm(c.stock)==='TRANSFERT SHOWROOM');
  $('centralCount').textContent=stock.length;$('showroomCount').textContent=showroomRows.length;$('transitCount').textContent=transit.length;
  const day=today();
  $('todayCount').textContent=transfers.filter(t=>t.status!=='Annulé'&&String(t.dispatched_at||t.created_at||'').slice(0,10)===day).reduce((n,t)=>n+transferLines.filter(l=>l.transfer_id===t.id).length,0);
  $('stockByLocation').innerHTML=[
   {name:'PRODUCTION / SBI',count:CHARIOTS.filter(c=>central(c)&&norm(c.stock)==='FABRICATION').length},
   {name:'STOCK SBI 1',count:CHARIOTS.filter(c=>norm(c.stock)==='STOCK1').length},
   {name:'STOCK SBI 2',count:CHARIOTS.filter(c=>norm(c.stock)==='STOCK2').length},
   ...showrooms.map(s=>({name:s.name,count:showroomRows.filter(x=>x.showroom_id===s.id).length,id:s.id}))
  ].map(x=>{
   const icon=x.id
    ?'<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 21s7-6.1 7-12a7 7 0 1 0-14 0c0 5.9 7 12 7 12Z"/><circle cx="12" cy="9" r="2.5"/></svg>'
    :norm(x.name)==='PRODUCTION / SBI'
     ?'<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3 21V9l6 3V9l6 3V5h6v16H3Z"/><path d="M7 16h2m3 0h2m3 0h2M16 8h2"/></svg>'
     :'<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3 21V5h18v16M3 9h18M8 5v16m8-16v16"/><path d="M1 21h22"/></svg>';
   const content='<span class="cs-location-icon">'+icon+'</span><span class="cs-location-copy"><strong>'+esc(x.name)+'</strong><span class="cs-location-count">'+x.count+' chariot(s)</span>'+(x.id?'<span class="cs-location-action">Consulter le stock <span aria-hidden="true">→</span></span>':'')+'</span>';
   return x.id?'<button type="button" class="cs-stock-item cs-stock-showroom" data-open-showroom-stock="'+esc(x.id)+'">'+content+'</button>':'<div class="cs-stock-item cs-stock-central">'+content+'</div>';
  }).join('');
  $('sendShowroom').innerHTML=showrooms.filter(s=>s.active!==false).map(s=>'<option value="'+esc(s.id)+'">'+esc(s.name)+'</option>').join('');
  renderShowrooms();renderDispatchList();renderTransfers();daily();
 }
 function modelKey(c){return [modelEngine(c.engine)||'MOTEUR NON RENSEIGNÉ',modelCapacity(c.capacity)||'CAPACITÉ NON RENSEIGNÉE',modelMast(c.mast_type),modelHeight(c.lifting_height)].join(' | ')}
 function modelLabel(c){return [modelEngine(c.engine),modelCapacity(c.capacity),modelMast(c.mast_type),modelHeight(c.lifting_height)].filter(Boolean).join(' ').replace(/\s+/g,' ').toUpperCase()}
 function renderDispatchList(){
  const all=availableMachines(),groups=new Map();
  // Show every real configuration found in the database, including models with zero available stock.
  CHARIOTS.forEach(c=>{if(!modelAllowed(c))return;const key=modelKey(c);if(!groups.has(key))groups.set(key,{key,label:modelLabel(c),config:c,rows:[]});if(all.some(a=>String(a.qr_id)===String(c.qr_id)))groups.get(key).rows.push(c)});
  const configured=new Set(customModels.map(configModelKey));
  const search=norm($('modelSearch')?.value);
  const models=[...groups.values()].filter(m=>(!configured.size||configured.has(m.key))&&(!search||[m.label,m.config.engine,m.config.capacity,m.config.mast_type,m.config.lifting_height].some(v=>norm(v).includes(search)))).sort((a,b)=>a.label.localeCompare(b.label,'fr'));
  const keys=new Set(models.map(m=>m.key));modelQuantities=new Map([...modelQuantities].filter(([k])=>keys.has(k)));
  selected=new Set([...selected].filter(q=>all.some(c=>String(c.qr_id)===String(q))));
  const target=[...modelQuantities.values()].reduce((n,v)=>n+v,0),picked=all.filter(c=>selected.has(String(c.qr_id)));
  const modelHtml=models.map(m=>{const qty=Number(modelQuantities.get(m.key)||0);return '<div class="cs-model-row"><span><strong>'+esc(m.label)+'</strong><small>'+m.rows.length+' chariot(s) réellement disponibles</small></span><label>Quantité <input type="number" min="0" max="999" step="1" value="'+qty+'" data-model-qty="'+encodeURIComponent(m.key)+'"></label></div>'}).join('');
  const step2=target?'<div class="cs-pick-step"><h3>2. Identification physique des châssis</h3><p>Après impression et pose de la fiche sur chaque chariot, scannez le QR ID ou saisissez son numéro de châssis.</p><div class="cs-scan-row"><input id="dispatchChassisInput" type="search" autocomplete="off" placeholder="Scanner le QR ID ou saisir le N° de châssis"><button type="button" class="btn primary" id="addDispatchChassis">Ajouter</button></div><p class="cs-pick-progress">'+picked.length+' / '+target+' chariot(s) identifié(s)</p><div class="cs-picked-list">'+(picked.length?picked.map(c=>'<div class="cs-picked-row"><span><strong>'+esc(c.chassis||c.qr_id)+'</strong><small>'+esc(modelLabel(c))+' · QR: '+esc(c.qr_id)+'</small></span><button type="button" class="btn light" data-remove-dispatch="'+esc(c.qr_id)+'">Retirer</button></div>').join(''):'<div class="cs-empty-stock">Aucun châssis identifié pour le moment.</div>')+'</div></div>':'<div class="cs-pick-placeholder">Créez une configuration pour afficher les modèles présents dans le stock SBI.</div>';
  $('availableCount').textContent='Configurations disponibles — '+models.length;
  $('dispatchSelected').textContent=picked.length+' / '+target+' chariot(s) identifié(s)';
  $('dispatch').disabled=!target||picked.length!==target||!$('sendShowroom').value;
  $('printDispatchSlip').disabled=!target||!$('sendShowroom').value;
  const options=items=>items.map(v=>'<option value="'+esc(v)+'">'+esc(v)+'</option>').join('');
  $('dispatchMachines').innerHTML='<div class="cs-model-step"><h3>1. Créer les configurations à préparer</h3><p>Choisissez uniquement des caractéristiques autorisées. Une configuration est ajoutée seulement si elle existe réellement dans le stock SBI.</p><div class="cs-custom-tools"><button type="button" class="btn light" id="toggleCustomModel">＋ Créer une configuration</button></div><div id="customModelForm" class="cs-custom-form" hidden><label>Moteur / catégorie<select id="customEngine"><option value="">Choisir…</option>'+options(MODEL_ENGINES)+'</select></label><label>Capacité<select id="customCapacity"><option value="">Choisir…</option>'+options(MODEL_CAPACITIES)+'</select></label><label>Type de mât<select id="customMast"><option value="">Choisir…</option>'+options(MODEL_MASTS)+'</select></label><label>Hauteur<select id="customHeight"><option value="">Choisir…</option>'+options(MODEL_HEIGHTS)+'</select></label><div class="cs-custom-actions"><button type="button" class="btn primary" id="saveCustomModel">Ajouter cette configuration</button><button type="button" class="btn light" id="cancelCustomModel">Annuler</button></div></div><div class="cs-model-list">'+(modelHtml||'<div class="cs-empty-stock">Aucune configuration sélectionnée avec du stock disponible.</div>')+'</div><div class="cs-model-total">Total de fiches à imprimer : <strong>'+target+'</strong></div></div>'+step2;
  // Bind the dynamically recreated scan button directly after each render.
  const addButton=$('addDispatchChassis');if(addButton)addButton.addEventListener('click',addPhysicalChassis);
 }
 function showroomDetailRows(showroomId){
  return showroomStock.filter(x=>x.showroom_id===showroomId&&norm(x.status)==='EN STOCK').map(row=>{
   const c=CHARIOTS.find(v=>String(v.qr_id)===String(row.qr_id))||{};
   return {qr_id:row.qr_id,chassis:row.chassis||c.chassis||row.qr_id,engine:row.engine||c.engine||'—',capacity:row.capacity||c.capacity||'—',status:row.status||'En stock'};
  });
 }
 function renderShowroomDetail(){
  const modal=$('showroomStockModal'),id=modal.dataset.showroomId,showroom=showrooms.find(x=>x.id===id);if(!showroom)return;
  const all=showroomDetailRows(id),q=norm($('showroomStockSearch').value),engine=$('showroomStockEngine').value,capacity=$('showroomStockCapacity').value;
  const rows=all.filter(x=>(!q||[x.chassis,x.qr_id,x.engine,x.capacity].some(v=>norm(v).includes(q)))&&(!engine||x.engine===engine)&&(!capacity||x.capacity===capacity));
  $('showroomStockModalTitle').textContent=showroom.name+' — '+all.length+' chariot(s) en stock';
  $('showroomStockCount').textContent=rows.length+' / '+all.length+' chariot(s)';
  $('showroomStockEngine').innerHTML='<option value="">Tous les moteurs</option>'+[...new Set(all.map(x=>x.engine).filter(x=>x&&x!=='—'))].sort().map(x=>'<option value="'+esc(x)+'" '+(engine===x?'selected':'')+'>'+esc(x)+'</option>').join('');
  $('showroomStockCapacity').innerHTML='<option value="">Toutes les capacités</option>'+[...new Set(all.map(x=>x.capacity).filter(x=>x&&x!=='—'))].sort().map(x=>'<option value="'+esc(x)+'" '+(capacity===x?'selected':'')+'>'+esc(x)+'</option>').join('');
  $('showroomStockRows').innerHTML=rows.length?'<div class="cs-table-wrap"><table class="cs-table"><thead><tr><th>N° châssis</th><th>Moteur</th><th>Capacité</th><th>Statut</th><th>Fiche</th></tr></thead><tbody>'+rows.map(x=>'<tr><td><b>'+esc(x.chassis)+'</b></td><td>'+esc(x.engine)+'</td><td>'+esc(x.capacity)+'</td><td>'+esc(x.status)+'</td><td><a class="btn light" href="chariot.html?id='+encodeURIComponent(x.qr_id)+'">Voir la fiche</a></td></tr>').join('')+'</tbody></table></div>':'<div class="cs-empty-stock">Aucun chariot ne correspond à ces filtres.</div>';
 }
 function renderShowrooms(){
  $('showroomList').innerHTML=showrooms.length?'<table class="cs-table"><thead><tr><th>Showroom</th><th>Adresse</th><th>Téléphone</th><th>Stock</th><th>Statut</th><th>Actions</th></tr></thead><tbody>'+showrooms.map(s=>'<tr><td><b>'+esc(s.name)+'</b></td><td>'+esc(s.address||'—')+'</td><td>'+esc(s.phone||'—')+'</td><td>'+showroomStock.filter(x=>x.showroom_id===s.id&&norm(x.status)==='EN STOCK').length+'</td><td>'+(s.active===false?'Inactif':'Actif')+'</td><td><div class="cs-actions"><button class="btn light" data-edit="'+esc(s.id)+'">Modifier</button><button class="btn light" data-toggle="'+esc(s.id)+'">'+(s.active===false?'Réactiver':'Désactiver')+'</button></div></td></tr>').join('')+'</tbody></table>':'Aucun showroom. Ajoutez le premier.';
 }
 function renderTransfers(){
  $('transfers').innerHTML=transfers.length?'<table class="cs-table"><thead><tr><th>Référence</th><th>Destination</th><th>Date</th><th>Chariots</th><th>Statut</th><th>Actions</th></tr></thead><tbody>'+transfers.map(t=>'<tr><td>'+esc(t.transfer_number)+'</td><td>'+esc(showrooms.find(s=>s.id===t.showroom_id)?.name||'—')+'</td><td>'+esc(String(t.dispatched_at||t.created_at||'').slice(0,10))+'</td><td>'+transferLines.filter(l=>l.transfer_id===t.id).length+'</td><td>'+esc(t.status)+'</td><td>'+(t.status==='En attente de réception'?'<div class="cs-actions"><button class="btn primary" data-receive="'+esc(t.id)+'">Réceptionner</button><button class="btn light" data-cancel-transfer="'+esc(t.id)+'">Annuler</button></div>':'—')+'</td></tr>').join('')+'</tbody></table>':'Aucun transfert.';
 }
 function daily(){
  const d=$('reportDate').value,ts=transfers.filter(t=>t.status!=='Annulé'&&String(t.dispatched_at||t.created_at||'').slice(0,10)===d);
  const total=ts.reduce((n,t)=>n+transferLines.filter(l=>l.transfer_id===t.id).length,0);
  $('dailyReport').innerHTML=ts.length?'<table class="cs-table"><thead><tr><th>Référence</th><th>Showroom</th><th>Date</th><th>Chariots</th></tr></thead><tbody>'+ts.map(t=>'<tr><td>'+esc(t.transfer_number)+'</td><td>'+esc(showrooms.find(s=>s.id===t.showroom_id)?.name||'—')+'</td><td>'+esc(String(t.dispatched_at||t.created_at||'').slice(0,10))+'</td><td>'+transferLines.filter(l=>l.transfer_id===t.id).length+'</td></tr>').join('')+'</tbody></table><p><b>Total : '+total+' chariot(s)</b></p>':'Aucune expédition à cette date.';
 }
 $('createShowroomChariot').addEventListener('click',()=>{
  const showroom=showrooms.find(x=>String(x.id)===$('sendShowroom').value&&x.active!==false);
  if(!showroom){msg('Sélectionnez un showroom actif.',true);return}
  location.href='nouveau-chariot.html?showroom='+encodeURIComponent(showroom.id);
 });
 $('sendShowroom').addEventListener('change',renderDispatchList);
 $('modelSearch').addEventListener('input',renderDispatchList);
 $('printDispatchSlip').addEventListener('click',printShowroomDeliverySlip);
 $('dispatchMachines').addEventListener('click',e=>{
  if(e.target.closest('#toggleCustomModel')){$('customModelForm').hidden=!$('customModelForm').hidden;return}
  if(e.target.closest('#cancelCustomModel')){$('customModelForm').hidden=true;return}
  if(e.target.closest('#saveCustomModel')){
   const config={engine:$('customEngine').value,capacity:$('customCapacity').value,mast_type:$('customMast').value,lifting_height:$('customHeight').value};
   if(!config.engine||!config.capacity||!config.mast_type||!config.lifting_height){msg('Sélectionnez le moteur, la capacité, le type de mât et la hauteur.',true);return}
   const key=configModelKey(config);
   const matching=CHARIOTS.filter(c=>modelAllowed(c)&&modelKey(c)===key);
   if(!matching.length){msg('Cette configuration ne correspond à aucun modèle enregistré dans la base SBI.',true);return}
   if(customModels.some(c=>configModelKey(c)===key)){msg('Cette configuration est déjà ajoutée.',true);return}
   customModels.push(config);if(!saveCustomModels())return;
   $('customEngine').value='';$('customCapacity').value='';$('customMast').value='';$('customHeight').value='';$('customModelForm').hidden=true;
   const availableCount=matching.filter(c=>availableMachines().some(a=>String(a.qr_id)===String(c.qr_id))).length;msg('Configuration ajoutée : '+availableCount+' chariot(s) disponibles.');renderDispatchList();return;
  }
 });
 $('dispatchMachines').addEventListener('change',e=>{const input=e.target.closest('[data-model-qty]');if(!input)return;const key=decodeURIComponent(input.dataset.modelQty);let qty=Math.max(0,Math.min(999,Math.floor(Number(input.value)||0)));const rows=availableMachines().filter(c=>modelKey(c)===key),kept=rows.filter(c=>selected.has(String(c.qr_id)));if(qty<kept.length){qty=kept.length;msg('La quantité ne peut pas être inférieure au nombre de châssis déjà identifiés.',true)}if(qty)modelQuantities.set(key,qty);else modelQuantities.delete(key);renderDispatchList()});
 let scannerTimer=null;
  const addPhysicalChassis=()=>{
   if(scannerTimer){clearTimeout(scannerTimer);scannerTimer=null}
   const field=$('dispatchChassisInput');if(!field)return;
   const raw=String(field.value||'').trim();if(!raw){msg('Scannez un QR ID ou saisissez un numéro de châssis avant de cliquer sur Ajouter.',true);field.focus();return;}
   let candidates=[raw];
   try{const u=new URL(raw,location.href);for(const k of ['id','qr_id','qr','code','chassis']){const v=u.searchParams.get(k);if(v)candidates.unshift(v)}if(u.hash){const h=u.hash.replace(/^#/,'');const p=new URLSearchParams(h.includes('=')?h:'id='+h);for(const k of ['id','qr_id','qr','code','chassis']){const v=p.get(k);if(v)candidates.unshift(v)}}}catch(_){}
   const clean=v=>norm(String(v||'').replace(/\\+/g,' ')).replace(/[^A-Z0-9]/g,'');
   const keys=new Set(candidates.map(clean).filter(Boolean)),all=availableMachines();
   const c=all.find(x=>keys.has(clean(x.qr_id))||keys.has(clean(x.chassis)));
   if(!c){msg('Code lu, mais aucun chariot correspondant n’est disponible dans le stock central. Vérifiez le QR ID ou le N° de châssis.',true);field.select();field.focus();return}
   const key=modelKey(c),required=Number(modelQuantities.get(key)||0);
   if(!required){msg('Ce modèle n’a pas été demandé à l’étape 1.',true);field.select();return}
   if(selected.has(String(c.qr_id))){msg('Ce chariot est déjà sélectionné.',true);field.select();return}
   const count=all.filter(x=>modelKey(x)===key&&selected.has(String(x.qr_id))).length;
   if(count>=required){msg('La quantité prévue pour ce modèle est déjà atteinte.',true);field.select();return}
   selected.add(String(c.qr_id));msg('Chariot identifié : '+(c.chassis||c.qr_id)+'.');renderDispatchList();$('dispatchChassisInput')?.focus();
  }
 $('dispatchMachines').addEventListener('click',e=>{const remove=e.target.closest('[data-remove-dispatch]');if(remove){selected.delete(String(remove.dataset.removeDispatch));renderDispatchList()}});
 $('dispatchMachines').addEventListener('input',e=>{
   if(e.target.id!=='dispatchChassisInput')return;
   if(scannerTimer)clearTimeout(scannerTimer);
   const value=String(e.target.value||'').trim();
   // Most USB/Bluetooth barcode scanners type into the field without sending Enter.
   if(value.length>=5)scannerTimer=setTimeout(addPhysicalChassis,500);
  });
  $('dispatchMachines').addEventListener('keydown',e=>{if(e.target.id==='dispatchChassisInput'&&e.key==='Enter'){e.preventDefault();addPhysicalChassis()}});
 function printShowroomDeliverySlip(){
  const showroom=showrooms.find(s=>String(s.id)===String($('sendShowroom').value));
  const target=[...modelQuantities.values()].reduce((n,v)=>n+Number(v||0),0);
  const machines=availableMachines().filter(c=>selected.has(String(c.qr_id)));
  if(!showroom||!target||machines.length!==target){msg('Identifiez les chariots demandés avant d’imprimer leurs fiches.',true);return}
  const url='fiche-livraison.html?v=20261224-showroom-chariot-data-v1&showroom_batch='+encodeURIComponent(JSON.stringify({showroom:showroom.name,address:showroom.address||'',phone:showroom.phone||'',qr_ids:machines.map(c=>String(c.qr_id))}));
  const popup=window.open(url,'_blank');
  if(!popup)msg('Autorisez les fenêtres pop-up pour ouvrir les fiches de livraison.',true);
 }
 $('dispatch').addEventListener('click',async()=>{
  const target=[...modelQuantities.values()].reduce((n,v)=>n+v,0);
  if(!target||selected.size!==target||!$('sendShowroom').value){msg('Identifiez exactement le nombre de chariots demandé avant de créer le transfert.',true);return}
  const showroom=showrooms.find(s=>s.id===$('sendShowroom').value);if(!showroom)return;
  if(!confirm('Envoyer '+selected.size+' chariot(s) vers '+showroom.name+' ?'))return;
  const button=$('dispatch');button.disabled=true;button.textContent='Création du transfert…';
  try{
   const {error}=await supabaseClient.rpc('create_showroom_transfer',{p_showroom_id:showroom.id,p_qr_ids:[...selected],p_created_by_name:userLabel(),p_notes:$('dispatchNotes').value.trim()||null});
   if(error)throw error;
   selected.clear();modelQuantities.clear();$('dispatchNotes').value='';
   msg('Transfert créé. Les chariots sont maintenant en transit vers '+showroom.name+'.');
   await loadChariots();await load();
  }catch(e){msg('Échec du transfert : '+e.message,true)}
  finally{button.textContent='Créer le transfert';renderDispatchList()}
 });
 $('stockByLocation').addEventListener('click',e=>{
  const card=e.target.closest('[data-open-showroom-stock]');if(!card)return;
  $('showroomStockModal').dataset.showroomId=card.dataset.openShowroomStock;
  $('showroomStockSearch').value='';$('showroomStockEngine').value='';$('showroomStockCapacity').value='';
  renderShowroomDetail();$('showroomStockModal').hidden=false;
  document.documentElement.classList.add('cs-modal-open');document.body.classList.add('cs-modal-open');
 });
 const closeShowroomStock=()=>{$('showroomStockModal').hidden=true;document.documentElement.classList.remove('cs-modal-open');document.body.classList.remove('cs-modal-open')};
 $('showroomStockClose').addEventListener('click',closeShowroomStock);
 $('showroomStockModal').addEventListener('click',e=>{if(e.target===$('showroomStockModal'))closeShowroomStock()});
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('showroomStockModal').hidden)closeShowroomStock()});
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
  const id=receive?receive.dataset.receive:cancel.dataset.cancelTransfer,action=receive?'réceptionner':'annuler';
  if(!confirm('Confirmer : '+action+' ce transfert ?'))return;
  const rpc=receive?'receive_showroom_transfer':'cancel_showroom_transfer';
  const args=receive?{p_transfer_id:id,p_received_by:userLabel()}:{p_transfer_id:id,p_cancelled_by:userLabel()};
  const {error}=await supabaseClient.rpc(rpc,args);
  if(error){msg('Erreur transfert : '+error.message,true);return}
  msg(receive?'Réception confirmée.':'Transfert annulé.');
  await loadChariots();await load();
 });
 $('refresh').addEventListener('click',()=>Promise.all([loadChariots(),load()]).catch(e=>msg(e.message,true)));
 $('reportDate').value=today();$('reportDate').addEventListener('change',daily);
 try{await load()}catch(e){msg('Chargement impossible : '+e.message,true)}
}