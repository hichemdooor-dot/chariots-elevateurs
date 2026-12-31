// Internal inspection only. Never changes a machine, delivery or production record.
(()=>{
 const by=id=>document.getElementById(id);
 const items=[
   ['exterior','Aspect extérieur'],['paint','Peinture'],
   ['color','Couleur'],['engine','Moteur'],['mast','Mat'],['shift','Translation latérale'],
   ['tires','Pneus'],['forks','Fourches'],['cab','Cabine'],['workLights','Feu de travail'],
   ['indicators','Feu clignotant avant'],['rearLights','Feu combinés arrière'],
   ['exhaust','Echappement'],['beacon','Gyrophare'],['cutoff','Coupe courant'],
   ['tools','Caisse a outils'],['catalogue','Catalogue'],
   ['mirrors','Rétroviseur latéraux (2) , Rétroviseur centralpanoramique (1)'],['other','Autre']
 ];
 const sections=['1 - Parties inspectée','2 - Options'];
 const notes=[['parts',"3 - Pièces d'accompagnement commandées"],['tests','4 - Essais de fonctionnement'],['remarks','5 - Autres remarques']];
 const header=[['client','Client'],['equipment','Matériel'],['model','Modèle'],['chassis','N° de châssis'],
   ['place','Lieu'],['date','Date'],['sbi','Représentant SBI'],['customer','Représentant Client']];
 // Match the fleet's canonical keys, never the editable inspection text.
 const shared=[['model','Modèle'],...items.slice(2).filter(([key])=>key!=='engine')];
 function templateFor(c){
   const engine_key=norm(c.engine),capacity_key=sbiCapacityKey(c.capacity);
   if(!engine_key||!capacity_key||isDelivered(c))return null;
   return {engine_key,capacity_key};
 }
 function withTemplate(initial,equipment){
   const result={...initial};
   for(const [key] of shared){
     if(!String(result[key]??'').trim()&&typeof equipment[key]==='string')result[key]=equipment[key];
   }
   return result;
 }
 function templatePanel(c,admin){
   const label=esc(c.engine)+' · '+esc(c.capacity);
   return `<details class="prep-template">
     <summary>Modèle d’inspection · ${label}<span id="templateState" role="status">Lecture…</span></summary>
     <small>Les valeurs du chariot sont prioritaires. Les fiches déjà enregistrées restent inchangées.</small>
     <button id="templateReload" type="button" hidden>Recharger le modèle</button>
     ${admin?`<div id="templateEditor" hidden>
       <small>Renseignez uniquement les valeurs communes à tous les chariots ${label}. Laissez les autres champs vides.</small>
       <button id="templateCopy" type="button">Reprendre les options de cette fiche</button>
       <div class="prep-grid">${shared.map(([key,name])=>`<label>${esc(name)}<input type="text" autocomplete="off" maxlength="140" id="tpl-${key}"></label>`).join('')}</div>
       <button id="templateSave" type="button">Enregistrer le modèle</button>
       <small id="templateFeedback" role="status"></small>
     </div>`:''}
   </details>`;
 }
 function defaults(c){
   const special=isSbiHandlingEquipment(c.engine);
   const serial=String(c.serial_number||'').trim(),chassis=String(c.chassis||'').trim();
   const extras=[...document.querySelectorAll('#detail .detail-kv-extra-option strong')].map(el=>el.textContent.trim());
   const recorded={},other=[];
   for(const extra of extras){
     const key=norm(extra);
     const match=shared.find(([k,label])=>!['model','other','color','mast','tires','forks'].includes(k)&&norm(label)===key);
     if(/^CABINE\b/.test(key))recorded.cab=extra;
     else if(match)recorded[match[0]]='OUI';
     else other.push(extra);
   }
   return {
     client:c.client, equipment:[special?c.engine:'CHARIOT ELEVATEUR',c.capacity&&fmtCapacity(c.capacity)].filter(Boolean).join(' '),
     model:c.model||(special?c.engine:''), chassis:chassis&&serial.toUpperCase().endsWith(chassis.toUpperCase())?serial:chassis,
     place:c.stock,date:new Date().toLocaleDateString('sv-SE',{timeZone:'Africa/Algiers'}),
     color:c.color,engine:special?'':c.engine,mast:c.mast_type,tires:c.tire_type,forks:c.fork_dimension,...recorded,
     other:other.join(', ')
   };
 }
 function field(key,name,area=false){
   const attrs=`disabled autocomplete="off" data-field="${key}" aria-label="${esc(name)}"`;
   return area?`<textarea ${attrs} placeholder="${key.startsWith('obs_')?'Observation':'Détails'}" rows="2" maxlength="500"></textarea>`:
     `<input ${attrs} type="${key==='date'?'date':'text'}" maxlength="140">`;
 }
 function row([key,name],i){
   return `<div class="inspection-row"><div class="prep-line">
     <label><input disabled type="checkbox" data-field="ok_${key}" autocomplete="off">${esc(name)}</label>
     ${i>=2?field(key,name):''}
     <button type="button" data-note="${key}" aria-expanded="false" aria-controls="prep-${key}" aria-label="Observation · ${esc(name)}">+ Obs.</button>
     </div><div id="prep-${key}" hidden>${field('obs_'+key,'Observation · '+name,true)}</div></div>`;
 }
 function sheet(f){
   const value=k=>esc(f[k]||'');
   const group=i=>`<tr><th>${sections[i]}</th><th></th><th>${i?'':'Observation'}</th></tr>`;
   return `<div class="inspection-brand"><img src="${new URL('assets/sbi-benouatas-logo.webp',location.href).href}" alt="SBI">
     <div><b>SARL BENOUATAS INDUSTRIE</b>Concessionnaire et constructeur de chariots élévateurs Marque HANGCHA<br>
     Route nationale N°05 Lachbour W de Bordj Bou Arreridj-Algérie</div></div>
     <div class="inspection-title">FICHE D'INSPECTION AVANT LIVRAISON</div>
     <div style="font-size:13pt">Client: &nbsp;${value('client')}</div>
     <div class="inspection-meta"><span>${value('equipment')}</span><span>Modèle: &nbsp;${value('model')}</span><span>N° DE CHASSIS: &nbsp;${value('chassis')}</span></div>
     <div class="inspection-meta"><span>Lieu: &nbsp;${value('place')}</span><span>Date: &nbsp;${value('date').split('-').reverse().join('/')}</span></div>
     <div class="inspection-meta"><span>Représentant SBI: ${value('sbi')}</span><span>Représentant Client: ${value('customer')}</span></div>
     <table><colgroup><col style="width:54%"><col style="width:5%"><col></colgroup><tbody>
     ${items.map(([key,name],i)=>`${i===0?group(0):i===2?group(1):''}
       <tr><td>${esc(name)}${f[key]?' : &nbsp;'+value(key):''}</td><td>${f['ok_'+key]?'✓':''}</td><td>${value('obs_'+key)}</td></tr>`).join('')}
     ${notes.map(([key,name])=>`<tr class="inspection-notes"><td><b>${esc(name)}:</b><br>${value(key)}</td><td></td><td>${value('obs_'+key)}</td></tr>`).join('')}
     </tbody></table><div class="inspection-sign"><span>SBI :</span><span>Le client :</span></div>`;
 }
 async function printInspection(form){
   // Android prints the top WebView even when the profile is inside a popup.
   const host=window.frameElement&&window.top.Capacitor?.isNativePlatform?.()?window.top:window;
   const doc=host.document;
   doc.getElementById('inspectionPrint')?.remove();
   const page=doc.createElement('div');
   page.id='inspectionPrint';
   page.hidden=true;
   page.innerHTML=sheet(form);
   const style=doc.createElement('style');
   style.media='print';
   // Keep the inset inside the white sheet so Android cannot paint WebView margins navy.
   style.textContent=`@page{size:A4 portrait;margin:0;background:white}
     html:has(#inspectionPrint),body:has(#inspectionPrint){display:block!important;background:white!important;color-scheme:only light!important;-webkit-print-color-adjust:exact;print-color-adjust:exact;margin:0!important;padding:0!important;overflow:visible!important;height:auto!important;min-height:0!important;width:auto!important;transform:none!important}
     body:has(#inspectionPrint)>:not(#inspectionPrint),body:has(#inspectionPrint)::before,body:has(#inspectionPrint)::after{display:none!important}
     #inspectionPrint,#inspectionPrint *{all:revert;color:black!important;-webkit-text-fill-color:black!important;overflow-wrap:anywhere;box-sizing:border-box}
     #inspectionPrint{display:block!important;background:white!important;padding:10mm;box-decoration-break:clone;-webkit-box-decoration-break:clone;font:10.5pt/1.2 "Times New Roman",serif!important}
     #inspectionPrint .inspection-brand{display:flex;align-items:center;gap:5mm;border-bottom:1px solid;padding-bottom:3mm;font:9pt/1.25 Arial}
     #inspectionPrint img{width:34mm;height:auto}
     #inspectionPrint .inspection-brand b{display:block;font:bold 18pt Arial;border-bottom:2px solid #b51d24;margin-bottom:1mm}
     #inspectionPrint .inspection-title{text-align:center;font-size:14pt;margin:2mm 0}
     #inspectionPrint .inspection-meta,#inspectionPrint .inspection-sign{display:flex;justify-content:space-between;gap:4mm;margin:1.4mm 0}
     #inspectionPrint table{width:99.8%;table-layout:fixed;border-collapse:collapse;font:10.5pt/1.15 "Times New Roman",serif}
     #inspectionPrint tr,#inspectionPrint .inspection-sign{break-inside:avoid}
     #inspectionPrint :is(th,td){border:1px solid black;padding:.65mm 1.5mm;height:6.25mm;white-space:pre-wrap}
     #inspectionPrint th:first-child{text-align:left}
     #inspectionPrint td:nth-child(2){text-align:center;font-family:sans-serif}
     #inspectionPrint .inspection-notes td{height:19mm;vertical-align:top}
     #inspectionPrint .inspection-sign{justify-content:space-around;height:18mm}`;
   page.append(style);
   doc.body.append(page);
   const clear=()=>{
     page.remove();
     host.clearTimeout(timeout);
     host.removeEventListener('afterprint',clear);
     window.removeEventListener('pagehide',clear);
   };
   const timeout=host.setTimeout(clear,300000);
   host.addEventListener('afterprint',clear);
   window.addEventListener('pagehide',clear);
   await page.querySelector('img').decode().catch(()=>{});
   if(page.isConnected)host.print();
 }
 function nextAction(c){
   const status=normalizeStatus(c.status);
   if(status==='livre')return ['Consulter le dossier','Retrouvez les documents et les impressions.','Documents','docs'];
   if(status==='bloque / non conforme')return ['Vérifier la non-conformité','Consultez les interventions avant toute reprise.','Historique','history'];
   if(!isAdmin())return ['Consulter la fiche','Accès en lecture seule.','Voir les documents','docs'];
   if(status==='pret a livrer'&&!getDeliveryPlan(c.qr_id)){
     return ['Planifier la livraison','Choisissez une date et un chauffeur.','Ouvrir le planning','planDeliveryAction'];
   }
   const advice={
     'en fabrication':['Terminer la production','Vérifiez la machine avant son entrée en stock.'],
     'en stock':[c.client?.trim()?'Réserver le chariot':'Affecter un client','Ouvrez la fiche pour vérifier le client.'],
     reserve:['Préparer la livraison','Si une modification est nécessaire, utilisez « Modifier en production ».'],
     'modification production':['Terminer la modification','Confirmez la fin des travaux avant la préparation.'],
     'preparation livraison':['Inspection avant livraison','Complétez la fiche avec le client. Cette étape est facultative.'],
     'pret a livrer':['Confirmer la livraison','Vérifiez le chauffeur et la destination avant de livrer.']
   }[status];
   const button=by('workflowAction');
   if(!advice||!button?.onclick)return ['Consulter le dossier','Vérifiez le statut du chariot.','Historique','history'];
   // The ready action already lives in the persistent action bar.
   if(status==='preparation livraison')return advice;
   return [...advice,button.textContent,'workflowAction'];
 }
 function mobileDock(root){
   const dock=document.querySelector('.fv-profile>.fv-operate');
   if(!dock||!window.IntersectionObserver)return;
   const inspection=root.querySelector('details');
   const phone=window.matchMedia('(max-width: 759px)');
   const menu=document.createElement('button');
   menu.id='prepActions';menu.type='button';menu.hidden=true;
   menu.innerHTML='<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg><span>Actions</span>';
   dock.append(menu);
   function expand(open){
     menu.setAttribute('aria-expanded',String(open));
     menu.setAttribute('aria-label',open?'Fermer les actions':'Toutes les actions du chariot');
     dock.classList.toggle('prep-expanded',open);
   }
   let visible=false;
   function sync(){
     const active=phone.matches&&visible&&inspection.open;
     const add=by('sbiQuickAdd');
     if(active===dock.classList.contains('prep-compact')){
       if(active&&add&&add.parentElement!==dock)dock.append(add);
       return;
     }
     expand(false);
     menu.hidden=!active;
     const primary=by('workflowAction');
     dock.classList.toggle('prep-primary',active&&!!primary?.getClientRects().length);
     dock.classList.toggle('prep-compact',active);
     if(active&&add)dock.append(add);
     else if(add&&dock.contains(add))document.body.append(add);
   }
   menu.onclick=()=>expand(!dock.classList.contains('prep-expanded'));
   document.addEventListener('click',e=>{
     if(dock.classList.contains('prep-expanded')&&!menu.contains(e.target))expand(false);
   });
   document.addEventListener('keydown',e=>{
     if(e.key==='Escape'&&dock.classList.contains('prep-expanded')){expand(false);menu.focus()}
   });
   new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;sync()}).observe(inspection);
   new MutationObserver(sync).observe(document.body,{childList:true});
   inspection.addEventListener('toggle',sync);
   phone.addEventListener('change',sync);
 }
 window.sbiPreparation=c=>{
   const right=document.querySelector('.fv-right');
   if(!right||by('prep')||!currentUser||new URLSearchParams(location.search).has('token'))return;
   const machine=String(c.id),user=currentUser.id;
   const admin=isAdmin()&&!isDelivered(c);
   const profile=templateFor(c);
   const photo=document.querySelector('#fvProfile .fv-art img');
   if(photo){photo.src='assets/chariot-editor.webp';photo.style.objectFit='contain'}
   const identity=document.querySelector('#fvProfile .fv-body>b');
   if(identity){
     const client=document.createElement('small');
     client.textContent='Client · '+(displayChariotClient(c)||'Non renseigné');
     identity.after(client);
   }
   const [title,hint,label,target]=nextAction(c);
   const root=document.createElement('section');
   root.id='prep';root.setAttribute('data-no-draft','');
   root.innerHTML=`
     <div class="prep-next"><div><small>PROCHAINE ACTION</small><strong>${esc(title)}</strong>
     <span>${esc(hint)}</span></div>${target?`<button type="button" data-go="${target}">${esc(label)} →</button>`:''}</div>
     <details ${normalizeStatus(c.status)==='preparation livraison'?'open':''}>
       <summary><span>Fiche d’inspection avant livraison</span><b id="prepCount">…</b></summary>
       <div class="prep-inner">
         <progress aria-label="Points inspectés" max="${items.length}"></progress>
         <small>${admin?'Facultatif · Cochez chaque point vérifié. Enregistrement automatique.':'Lecture seule'}</small>
         <div class="prep-toolbar"><button type="button" id="prepPrint" aria-label="Imprimer / PDF" disabled><span class="prep-wide">Imprimer / </span>PDF</button>
         <button type="button" id="prepContinue" hidden>Point suivant ↓</button></div>
         ${profile?templatePanel(c,admin):''}
         <details class="prep-group"><summary><span class="prep-wide">Informations et représentants</span><span class="prep-phone"><i aria-hidden="true"><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="8" r="4"/><path d="M4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2"/></svg></i>Infos et représentants</span></summary>
           <div class="prep-grid">${header.map(([k,n])=>`<label>${n}${field(k,n)}</label>`).join('')}</div>
         </details>
         ${sections.map((name,i)=>`<details class="prep-group" ${i?'':'open'}><summary><span class="prep-wide">${name}</span><span class="prep-phone"><i>${i+1}</i>${i?'Options':'Parties inspectées'}<em id="prepPart${i}"></em></span></summary>
           ${items.map((item,j)=>(j<2)===(i===0)?row(item,j):'').join('')}</details>`).join('')}
         ${notes.map(([k,n],i)=>`<details class="prep-group"><summary><span class="prep-wide">${esc(n)}</span><span class="prep-phone"><i>${i+3}</i>${esc(n.slice(4))}</span></summary>
           ${field(k,n,true)}<label>Observation${field('obs_'+k,'Observation · '+n,true)}</label></details>`).join('')}
       </div>
     </details>
     <div class="prep-sync"><small role="status"></small><button type="button" id="prepSave" hidden>Enregistrer</button>
     <button type="button" id="prepRefresh">Actualiser</button></div>`;
   right.prepend(root);
   mobileDock(root);
   const fields=[...root.querySelectorAll('[data-field]')],boxes=fields.filter(el=>el.type==='checkbox');
   const progress=root.querySelector('progress'),note=root.querySelector('.prep-sync [role=status]');
   const more=by('prepContinue'),refresh=by('prepRefresh'),print=by('prepPrint'),retry=by('prepSave');
   const initial=defaults(c);
   const table=()=>supabaseClient.from('sbi_delivery_inspections');
   let edits=0,revision=null,loaded=false,saving=false,reading=false,dirty=false,conflict=false,warning='',timer;
   // Keep edits made while a request is in flight. Only replace them on a confirmed reload.
   function valid(){return currentUser?.id===user&&String(current?.id)===machine&&root.isConnected}
   function snapshot(){
     return Object.fromEntries(fields.map(el=>[el.dataset.field,el.type==='checkbox'?el.checked:el.value]));
   }
   // Template changes are explicit and never carry over checks, identities or notes.
   const templates=()=>supabaseClient.from('sbi_inspection_templates');
   const matching=query=>query.eq('engine_key',profile.engine_key).eq('capacity_key',profile.capacity_key);
   let equipment={},templateRevision=null,templateBusy=false,templateReady=false;
   function showTemplateState(){
     if(!profile||!templateReady)return;
     by('templateState').textContent=revision!==null?'Fiche enregistrée · valeurs conservées':
       Object.keys(equipment).length?'Appliqué aux champs manquants':admin?'Définir les valeurs par défaut':'Aucune valeur par défaut';
   }
   function putDefaults(values){
     for(const [key] of shared)by('tpl-'+key).value=values[key]??'';
   }
   function updateNewForm(){
     if(loaded&&revision===null&&!dirty&&!saving&&!conflict)fill(withTemplate(initial,equipment));
     showTemplateState();
   }
   async function loadTemplate(){
     if(!profile||templateBusy||!valid())return;
     templateBusy=true;
     by('templateReload').hidden=true;
     by('templateState').textContent='Lecture du modèle…';
     try{
       const {data,error}=await matching(templates().select('equipment,revision'));
       if(error||!data)throw error;
       if(!valid())return;
       equipment=data[0]?.equipment||{};
       templateRevision=data[0]?.revision??null;
       templateReady=true;
       if(admin){
         putDefaults(equipment);
         by('templateSave').disabled=by('templateCopy').disabled=!loaded||!navigator.onLine;
         by('templateFeedback').textContent='';
         by('templateEditor').hidden=false;
       }
       updateNewForm();
     }catch{
       templateReady=false;
       by('templateState').textContent='Modèle indisponible · vérifier les options';
       by('templateReload').hidden=false;
     }finally{templateBusy=false}
   }
   async function saveTemplate(){
     if(!valid()||!templateReady||templateBusy||!admin||!navigator.onLine||isDelivered(current)||!requireValidLicense()||!requireAdmin())return;
     const values={};
     for(const [key] of shared){
       const value=by('tpl-'+key).value.trim();
       if(value)values[key]=value;
     }
     if(!Object.keys(values).length&&templateRevision===null){
       by('templateFeedback').textContent='Renseignez au moins une valeur commune.';
       return;
     }
     const action=Object.keys(values).length?'Enregistrer ces valeurs pour les nouvelles inspections':'Effacer les valeurs par défaut';
     if(!confirm(`${action} · ${c.engine} · ${c.capacity} ?`))return;
     templateBusy=true;
     by('templateSave').disabled=by('templateCopy').disabled=true;
     for(const [key] of shared)by('tpl-'+key).disabled=true;
     by('templateFeedback').textContent='Enregistrement…';
     try{
       const query=templateRevision===null?templates().insert({...profile,equipment:values}):
         matching(templates().update({equipment:values})).eq('revision',templateRevision);
       const {data,error}=await query.select('revision');
       if(!valid())return;
       if(error?.code==='23505'||(!error&&!data?.length)){
         templateReady=false;
         by('templateState').textContent='Modèle modifié ailleurs';
         by('templateFeedback').textContent='Copiez vos modifications avant de recharger le modèle.';
         by('templateReload').hidden=false;
         return;
       }
       if(error||data?.length!==1)throw error;
       equipment=values;
       templateRevision=data[0].revision;
       updateNewForm();
       by('templateFeedback').textContent='Modèle enregistré pour les nouvelles inspections.';
     }catch{
       by('templateFeedback').textContent='Enregistrement impossible · réessayez.';
     }finally{
       templateBusy=false;
       if(valid()){
         by('templateSave').disabled=by('templateCopy').disabled=!templateReady;
         for(const [key] of shared)by('tpl-'+key).disabled=false;
       }
     }
   }
   if(profile){
     by('templateReload').onclick=loadTemplate;
     if(admin){
       by('templateCopy').onclick=()=>{
         if(!loaded||!valid()||!templateReady)return;
         putDefaults(snapshot());
         by('templateFeedback').textContent='Vérifiez les valeurs puis enregistrez le modèle.';
       };
       by('templateSave').onclick=saveTemplate;
     }
   }
   function paint(){
     if(profile&&admin){
       by('templateCopy').disabled=!loaded||!templateReady||templateBusy||!navigator.onLine;
       by('templateSave').disabled=!loaded||!templateReady||templateBusy||!navigator.onLine;
     }
     showTemplateState();
     const count=boxes.filter(box=>box.checked).length;
     const writable=loaded&&admin&&navigator.onLine&&!conflict;
     fields.forEach(el=>{el.disabled=!writable});
     if(loaded)progress.value=count;
     by('prepCount').textContent=(loaded?count:'—')+' / '+items.length;
     [boxes.slice(0,2),boxes.slice(2)].forEach((group,i)=>{
       by('prepPart'+i).textContent=(loaded?group.filter(box=>box.checked).length:'—')+' / '+group.length;
     });
     more.hidden=!writable||count===items.length;
     print.disabled=!loaded||saving||dirty||conflict;
     if(warning)note.setAttribute('role','alert');
     else note.setAttribute('role','status');
     refresh.disabled=saving||reading;
     retry.hidden=!dirty||!writable||saving;
     note.textContent=warning||(saving?'Enregistrement…':dirty?'Modifications en attente':!navigator.onLine?'Hors ligne · lecture seule':loaded?'Synchronisé':'Lecture…');
   }
   function fill(data){
     fields.forEach(el=>{
       const key=el.dataset.field,v=data[key];
       if(el.type==='checkbox')el.checked=v===true;
       else el.value=String(v??'');
     });
     root.querySelectorAll('[data-note]').forEach(btn=>{
       const key=btn.dataset.note;
       const open=!!data['obs_'+key]||btn.getAttribute('aria-expanded')==='true';
       by('prep-'+key).hidden=!open;
       btn.setAttribute('aria-expanded',String(open));
       btn.classList.toggle('has-note',!!data['obs_'+key]?.trim?.());
       btn.textContent=open?'− Obs.':'+ Obs.';
     });
   }
   async function read(manual=false){
     if(!valid()||saving||reading||!navigator.onLine||(!manual&&(dirty||conflict)))return;
     if(dirty&&!confirm('Abandonner les modifications non enregistrées et recharger la fiche ?'))return;
     clearTimeout(timer);
     const before=revision,version=edits;
     reading=true;paint();
     try{
       const [{data,error}]=await Promise.all([
         table().select('form,revision').eq('machine_id',machine),
         !loaded&&profile&&!templateReady?loadTemplate():null
       ]);
       if(error||!data)throw error;
       if(!valid()||saving||before!==revision||version!==edits||(!manual&&dirty))return;
       if(manual||!loaded||revision!==(data[0]?.revision??null)){
         fill(data[0]?.form||withTemplate(initial,equipment));
         revision=data[0]?.revision??null;
       }
       loaded=true;dirty=false;conflict=false;warning='';
     }catch{if(!dirty)warning='Lecture impossible · actualisez la fiche.'}
     finally{reading=false;if(valid())paint()}
   }
   async function save(){
     clearTimeout(timer);
     if(!dirty||!valid()||saving||conflict||!navigator.onLine||!admin||isDelivered(current)||!requireValidLicense()||!requireAdmin()){paint();return}
     const form=snapshot();
     saving=true;dirty=false;warning='';paint();
     try{
       const query=revision===null?table().insert({machine_id:machine,form}):
         table().update({form}).eq('machine_id',machine).eq('revision',revision);
       const {data,error}=await query.select('revision');
       if(error||data?.length!==1){
         conflict=error?.code==='23505'||(!error&&!data?.length);
         throw error;
       }
       revision=data[0].revision;
     }catch{
       dirty=true;
       warning=conflict?'Modification simultanée · copiez vos modifications avant d’actualiser.':'Enregistrement non confirmé · réessayez.';
     }finally{
       saving=false;
       if(valid()){paint();if(dirty&&!warning)save()}
     }
   }
   for(const el of fields){
     const changed=()=>{
       if(!loaded||el.disabled)return;
       if(el.dataset.field.startsWith('obs_')){
         const button=el.closest('.inspection-row')?.querySelector('[data-note]');
         button?.classList.toggle('has-note',!!el.value.trim());
       }
       edits++;dirty=true;warning='';clearTimeout(timer);paint();
       if(el.type==='checkbox')return save();
       timer=setTimeout(save,550);
     };
     if(el.type==='checkbox')el.onchange=changed;
     else {el.oninput=changed;el.onchange=()=>{if(dirty)return save()}}
   }
   retry.onclick=save;
   refresh.onclick=()=>read(true);
   print.onclick=()=>{if(valid()&&!print.disabled)return printInspection(snapshot())};
   more.onclick=()=>{
     const next=boxes.find(b=>!b.checked);
     if(!next)return;
     next.closest('details').open=true;
     next.focus();next.scrollIntoView({block:'center'});
   };
   root.addEventListener('click',event=>{
     if(!valid())return;
     const btn=event.target.closest('[data-note]');
     if(btn){
       const panel=by('prep-'+btn.dataset.note);
       panel.hidden=!panel.hidden;
       btn.setAttribute('aria-expanded',String(!panel.hidden));
       btn.textContent=panel.hidden?'+ Obs.':'− Obs.';
       if(!panel.hidden)panel.querySelector('textarea').focus();
       return;
     }
     const go=event.target.closest('[data-go]')?.dataset.go;
     if(!go)return;
     const index={docs:2,history:3}[go];
     if(index!==undefined){
       const tabs=right.querySelector('.fv-tabs');
       tabs.children[index].click();tabs.scrollIntoView({block:'start'});
     }else by(go)?.click();
   });
   window.addEventListener('online',()=>{paint();dirty?save():read()});
   window.addEventListener('offline',paint);
   window.addEventListener('pageshow',()=>read());
   document.addEventListener('visibilitychange',()=>{if(document.hidden){if(dirty)save()}else read()});
   setInterval(()=>{if(!document.hidden&&navigator.onLine)read()},20000);
   paint();read();
 };
})();
