// Internal fiche only. No checklist writes to the machine or its workflow.
(()=>{
 const items=[
   ['identity','Châssis et série','general'],
   ['configuration','Configuration conforme','tech'],
   ['production','Fiche de production','production'],
   ['tests','Tests et essais','tests'],
   ['forks','Fourches et accessoires','tech'],
   ['delivery','Documents de livraison','delivery']
 ];
 const by=id=>document.getElementById(id);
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
     'preparation livraison':['Vérifier la préparation','Les contrôles ci-dessous sont facultatifs.'],
     'pret a livrer':['Confirmer la livraison','Vérifiez le chauffeur et la destination avant de livrer.']
   }[status];
   const button=by('workflowAction');
   if(!advice||!button?.onclick)return ['Consulter le dossier','Vérifiez le statut du chariot.','Historique','history'];
   return [...advice,button.textContent,'workflowAction'];
 }
 window.sbiPreparation=c=>{
   const right=document.querySelector('.fv-right');
   if(!right||by('prep')||!currentUser||new URLSearchParams(location.search).has('token'))return;
   const machine=String(c.id),user=currentUser.id;
   const admin=isAdmin()&&!isDelivered(c);
   const qr=encodeURIComponent(c.qr_id);
   const destinations={
     production:'documents-production.html?type=production&qr='+qr,
     tests:'documents-production.html?type=tests&qr='+qr,
     delivery:'fiche-livraison.html?qr='+qr
   };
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
     <span>${esc(hint)}</span></div><button type="button" data-go="${target}">${esc(label)} →</button></div>
     <details ${normalizeStatus(c.status)==='preparation livraison'?'open':''}>
       <summary><span>Contrôles de préparation</span><b id="prepCount">…</b></summary>
       <div class="prep-inner"><progress aria-label="Contrôles réalisés" max="6"></progress>
       <small>Facultatif · ${admin?'Ces contrôles ne bloquent pas la livraison.':'Lecture seule'}</small>
       ${items.map(([,name,go])=>`<div class="prep-line">
         <label><input disabled type="checkbox" autocomplete="off">${name}</label>
         <button type="button" data-go="${go}" aria-label="Ouvrir · ${name}" title="Ouvrir · ${name}"><svg width="19" height="19" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" fill="none" aria-hidden="true"><path d="M5 2h9l5 5v15H5zM14 2v6h5M8 12h8M8 16h8"/></svg></button></div>`).join('')}
       <button type="button" id="prepContinue" hidden>Continuer les contrôles →</button></div>
     </details>
     <div class="prep-sync"><small role="status"></small><button type="button" id="prepRefresh">Actualiser</button></div>
     <div class="prep-links"><button type="button" data-go="docs">Documents</button><button type="button" data-go="history">Historique</button></div>`;
   right.prepend(root);
   const inputs=[...root.querySelectorAll('.prep-line input[type=checkbox]')],note=root.querySelector('[role=status]');
   // Bind each generated control once. Form helpers can rewrite input.value.
   const keyFor=new Map(inputs.map((box,index)=>[box,items[index][0]]));
   const progress=root.querySelector('progress'),more=by('prepContinue'),refresh=by('prepRefresh');
   const table=()=>supabaseClient.from('sbi_preparation_checks');
   let records=new Map(),loaded=false,saving=false,reading=false,sequence=0,warning='';
   function valid(){return currentUser?.id===user&&String(current?.id)===machine&&root.isConnected}
   function paint(){
     const count=inputs.filter(box=>records.get(keyFor.get(box))?.done).length;
     const writable=loaded&&admin&&navigator.onLine&&!saving;
     inputs.forEach(box=>{
       box.checked=!!records.get(keyFor.get(box))?.done;
       box.disabled=!writable;
     });
     if(loaded)progress.value=count;
     by('prepCount').textContent=loaded?count+' / 6 · '+Math.round(count/6*100)+' %':'— / 6';
     more.hidden=!writable||count===6;
     refresh.disabled=saving||reading;
     note.textContent=saving?'Enregistrement…':!navigator.onLine?'Hors ligne · contrôles en lecture seule':warning||(loaded?'Synchronisé':'Lecture…');
   }
   async function read(manual=false){
     if(!valid()||saving||reading)return;
     if(!navigator.onLine){paint();return}
     if(manual)warning='';
     const seq=++sequence;
     reading=true;paint();
     try{
       const {data,error}=await table().select('item,done,revision').eq('machine_id',machine);
       if(error||!data)throw error;
       if(seq!==sequence||!valid())return;
       records=new Map(data.map(r=>[r.item,r]));loaded=true;
       if(warning.startsWith('Lecture impossible'))warning='';
     }catch{
       if(seq===sequence)warning='Lecture impossible · actualisez les contrôles.';
     }finally{reading=false;if(valid())paint()}
   }
   async function save(box){
     const item=keyFor.get(box),done=box.checked,prior=records.get(item);
     if(!valid()||!loaded||saving||!navigator.onLine||!admin||!requireValidLicense()||!requireAdmin()){paint();return}
     saving=true;sequence++;warning='';paint();
     let reload=false;
     try{
       const query=prior?table().update({done}).eq('machine_id',machine).eq('item',item).eq('revision',prior.revision):
         table().insert({machine_id:machine,item,done});
       const {data,error}=await query.select('item,done,revision');
       if(error||data?.length!==1){
         reload=true;
         warning=error&&error.code!=='23505'?'Enregistrement non confirmé · vérifiez la case.':'Modification simultanée · vérifiez la case.';
       }else records.set(item,data[0]);
     }catch{reload=true;warning='Enregistrement non confirmé · vérifiez la case.'}
     finally{saving=false;if(valid()){paint();if(reload)read()}}
   }
   for(const box of inputs)box.onchange=()=>save(box);
   refresh.onclick=()=>read(true);
   more.onclick=()=>{
     const next=inputs.find(b=>!b.checked);
     next?.focus();next?.scrollIntoView({block:'center'});
   };
   root.addEventListener('click',event=>{
     const go=event.target.closest('[data-go]')?.dataset.go;
     if(!go||!valid())return;
     if(destinations[go]){location.assign(destinations[go]);return}
     const index={general:0,tech:1,docs:2,history:3}[go];
     if(index!==undefined){
       const tabs=right.querySelector('.fv-tabs');
       tabs.children[index].click();tabs.scrollIntoView({block:'start'});
     }else by(go)?.click();
   });
   window.addEventListener('online',()=>read());
   window.addEventListener('offline',paint);
   window.addEventListener('pageshow',()=>read());
   document.addEventListener('visibilitychange',()=>{if(!document.hidden)read()});
   setInterval(()=>{if(!document.hidden&&navigator.onLine)read()},20000);
   read();
 };
})();
