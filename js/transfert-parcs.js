/* SBI — Parc Production to Parc Préparation Sortie. Existing maintenance history only; no schema change. */
async function transfertParcsPage(){
  const $=id=>document.getElementById(id);
  const TYPE='Transfert entre parcs', SYSTEM_QR='SYSTEM';
  let events=[],busy=false,editingBatchId=null;
  const esc=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const read=row=>{try{return JSON.parse(row.travaux||'{}')}catch(_){return {}}};
  const batches=()=>events.filter(r=>r.type===TYPE&&read(r).kind==='batch').map(row=>({row,data:read(row)})).sort((a,b)=>String(b.row.created_at||'').localeCompare(String(a.row.created_at||'')));
  const receipts=()=>events.filter(r=>r.type===TYPE&&read(r).kind==='receipt');
  const cancellations=()=>events.filter(r=>r.type===TYPE&&read(r).kind==='cancel');
  const isCancelled=id=>cancellations().some(r=>String(read(r).batch_id)===String(id));
  const receiptFor=id=>receipts().find(r=>String(read(r).batch_id)===String(id));
  const pending=()=>batches().filter(b=>!receiptFor(b.data.batch_id)&&!isCancelled(b.data.batch_id));
  const received=()=>batches().filter(b=>receiptFor(b.data.batch_id));
  const userName=()=>typeof getUserDisplayName==='function'?getUserDisplayName():(currentUser?.email||'Utilisateur SBI');
  const localDate=d=>{const x=d||new Date();return [x.getFullYear(),String(x.getMonth()+1).padStart(2,'0'),String(x.getDate()).padStart(2,'0')].join('-')};
  const normalize=s=>String(s||'').trim().toLocaleUpperCase('fr').replace(/\s+/g,' ');
  function parseLines(){
    const raw=$('manualChassis').value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
    const items=raw.map((line,index)=>{
      const parts=line.split(/[;|]/).map(x=>x.trim());
      return {line:index+1,chassis:parts[0]||'',engine:parts[1]||'',capacity:parts[2]||''};
    });
    const errors=[];
    items.forEach((x,i)=>{if(!x.chassis)errors.push('Ligne '+(i+1)+' : numéro de châssis obligatoire.');});
    const seen=new Set();
    items.forEach(x=>{const key=normalize(x.chassis);if(key&&seen.has(key))errors.push('Châssis saisi deux fois : '+x.chassis);seen.add(key)});
    return {items,errors};
  }
  function updatePreview(){
    const {items,errors}=parseLines();
    $('manualPreview').innerHTML=errors.length?'<span class="transfer-error">'+errors.map(esc).join('<br>')+'</span>':items.length?'<b>'+items.length+' châssis prêt(s) à être transféré(s).</b> Les moteurs et capacités non renseignés resteront vides jusqu’à leur mise à jour.':'Aucun châssis saisi.';
  }
  async function load(){
    $('pendingList').innerHTML='<div class="transfer-empty">Chargement...</div>';
    const {data,error}=await supabaseClient.from('maintenance').select('id,qr_id,date,technicien,type,travaux,created_at,created_by').eq('type',TYPE).order('created_at',{ascending:false}).limit(3000);
    if(error)throw error;
    events=data||[];
    render();
  }
  function render(){
    const wait=pending(),done=received();
    $('pendingCount').textContent=wait.length;
    $('receivedCount').textContent=done.length;
    $('createdCount').textContent=done.reduce((n,b)=>n+(read(receiptFor(b.data.batch_id)).created_count||0),0);
    $('pendingList').innerHTML=wait.length?'<table class="transfer-table"><thead><tr><th>N° TRANSFERT</th><th>DATE</th><th>CHÂSSIS</th><th>QUANTITÉ</th><th>ÉTABLI PAR</th><th>ACTION</th></tr></thead><tbody>'+wait.map(b=>'<tr><td><b>'+esc(b.data.number)+'</b></td><td>'+esc(b.data.date||'—')+'</td><td>'+esc((b.data.items||[]).map(x=>x.chassis).join(', '))+'</td><td>'+(b.data.items||[]).length+'</td><td>'+esc(b.data.created_by_name||'—')+'</td><td><div class="transfer-actions"><button class="btn light transfer-edit" data-edit="'+esc(b.data.batch_id)+'">Modifier</button><button class="btn light transfer-cancel" data-cancel="'+esc(b.data.batch_id)+'">Annuler</button><button class="btn light transfer-print" data-print="'+esc(b.data.batch_id)+'">Imprimer</button><button class="btn transfer-receive" data-receive="'+esc(b.data.batch_id)+'">Confirmer réception</button></div></td></tr>').join('')+'</tbody></table>':'<div class="transfer-empty">Aucun transfert en attente de réception.</div>';
    $('historyList').innerHTML=done.length?'<table class="transfer-table"><thead><tr><th>N° TRANSFERT</th><th>DATE TRANSFERT</th><th>DATE RÉCEPTION</th><th>CHÂSSIS</th><th>QUANTITÉ CRÉÉE</th><th>ACTION</th></tr></thead><tbody>'+done.map(b=>{const r=read(receiptFor(b.data.batch_id));return '<tr><td><b>'+esc(b.data.number)+'</b></td><td>'+esc(b.data.date||'—')+'</td><td>'+esc(r.date||'—')+'</td><td>'+esc((b.data.items||[]).map(x=>x.chassis).join(', '))+'</td><td>'+Number(r.created_count||0)+'</td><td><button class="btn light transfer-print" data-history-print="'+esc(b.data.batch_id)+'">Réimprimer</button></td></tr>'}).join('')+'</tbody></table>':'<div class="transfer-empty">Aucun transfert réceptionné pour le moment.</div>';
  }
  function printSheet(batch,blank=false){
    const items=blank?Array.from({length:20},()=>({chassis:'',engine:'',capacity:''})):(batch.items||[]);
    const rows=items.map((x,i)=>'<tr><td>'+(i+1)+'</td><td>'+esc(x.chassis||'')+'</td><td>'+esc(x.engine||'')+'</td><td>'+esc(x.capacity||'')+'</td></tr>').join('');
    const now=new Date(),number=batch?.number||( 'TR-VIERGE-'+now.getFullYear()+'-'+String(now.getTime()).slice(-5));
    const w=window.open('','_blank','width=1100,height=800');
    if(!w){alert('Autorisez les fenêtres popup pour imprimer la fiche.');return}
    w.document.write('<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Fiche transfert '+esc(number)+'</title><style>@page{size:A4 portrait;margin:12mm}*{box-sizing:border-box}body{font-family:Arial,sans-serif;color:#172b3d;margin:0}.brand{font-size:22px;font-weight:900;color:#15345b;border-bottom:3px solid #d71920;padding-bottom:9px}.tag{font-size:11px;color:#65778a;margin-top:4px}.title{text-align:center;font-size:21px;margin:17px 0 5px;color:#15345b}.route{text-align:center;font-weight:700;color:#b4232d;margin-bottom:14px}.meta{display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;margin:12px 0;font-size:11px}.meta div{border:1px solid #d6dee6;padding:8px;min-height:35px}.meta b{display:block;color:#607286;font-size:9px;margin-bottom:4px}table{width:100%;border-collapse:collapse;font-size:10px}th{background:#edf2f7;color:#15345b;text-align:left}th,td{border:1px solid #b9c4cf;padding:7px 6px}td{height:27px}.total{text-align:right;font-weight:800;margin:10px 0 16px}.sign{display:grid;grid-template-columns:1fr 1fr;gap:18px;margin-top:16px}.sign div{border:1px solid #cbd5df;padding:10px;height:88px;font-size:11px}.sign b{display:block;color:#15345b;margin-bottom:12px}.sign small{display:block;margin-top:13px}.note{margin-top:12px;border:1px solid #cbd5df;padding:8px;min-height:38px;font-size:10px}.foot{text-align:center;font-size:9px;color:#64748b;margin-top:10px}</style></head><body><div class="brand">BENOUATAS INDUSTRIE · ALGÉRIE<div class="tag">DOCUMENT INTERNE DE CIRCULATION DES CHARIOTS</div></div><h1 class="title">'+(blank?'FICHE VIERGE DE TRANSFERT':'FICHE DE TRANSFERT COLLECTIF')+'</h1><div class="route">PARC PRODUCTION → PARC PRÉPARATION SORTIE</div><div class="meta"><div><b>N° DE TRANSFERT</b>'+esc(number)+'</div><div><b>DATE</b>'+esc(batch?.date||'________________')+'</div><div><b>HEURE</b>'+esc(batch?.time||'________________')+'</div></div><table><thead><tr><th>N°</th><th>N° CHÂSSIS</th><th>TYPE DE MOTEUR</th><th>CAPACITÉ</th></tr></thead><tbody>'+rows+'</tbody></table><div class="total">NOMBRE TOTAL : '+(blank?'________':items.length)+'</div><div class="sign"><div><b>RESPONSABLE PARC PRODUCTION</b>Nom :<small>Date / heure : __________________</small><small>Signature :</small></div><div><b>RESPONSABLE PARC PRÉPARATION SORTIE</b>Nom :<small>Date / heure : __________________</small><small>Signature :</small></div></div><div class="note"><b>RÉSERVES À LA RÉCEPTION :</b></div><div class="foot">La signature du destinataire confirme la réception des châssis mentionnés, sous réserve des observations indiquées.</div><script>window.onload=()=>setTimeout(()=>window.print(),250)<\/script></body></html>');
    w.document.close();
  }
  async function createTransfer(){
    if(busy)return;
    const {items,errors}=parseLines();
    if(errors.length){alert(errors.join('\n'));return}
    if(!items.length){alert('Saisissez au moins un numéro de châssis.');return}
    const now=new Date();
    const original=editingBatchId?batches().find(x=>String(x.data.batch_id)===String(editingBatchId)):null;
    if(editingBatchId&&(!original||receiptFor(editingBatchId)||isCancelled(editingBatchId))){alert('Ce transfert ne peut plus être modifié.');resetEditor();return}
    const data=original?{...original.data,items:items.map(({chassis,engine,capacity})=>({chassis,engine,capacity})),updated_at:now.toISOString(),updated_by:userName()}:{kind:'batch',batch_id:'TR-'+now.getTime(),number:'TR-'+now.getFullYear()+'-'+String(now.getTime()).slice(-6),date:now.toLocaleDateString('fr-FR'),time:now.toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'}),items:items.map(({chassis,engine,capacity})=>({chassis,engine,capacity})),created_by_name:userName(),entry_mode:'manual'};
    if(!confirm((original?'Enregistrer les modifications du transfert ':'Enregistrer le transfert de ')+items.length+' châssis vers le Parc Préparation Sortie ?'))return;
    busy=true;$('createManualTransfer').disabled=true;
    try{
      const query=original?supabaseClient.from('maintenance').update({travaux:JSON.stringify(data),technicien:userName()}).eq('id',original.row.id):supabaseClient.from('maintenance').insert({qr_id:SYSTEM_QR,date:localDate(now),technicien:userName(),type:TYPE,travaux:JSON.stringify(data),created_by:currentUser?.id||null});
      const {error}=await query;if(error)throw error;
      resetEditor();await load();if(!original)printSheet(data);
    }catch(e){alert('Le transfert n’a pas été enregistré : '+(e.message||e))}
    finally{busy=false;$('createManualTransfer').disabled=false}
  }
  function resetEditor(){editingBatchId=null;$('manualChassis').value='';$('createManualTransfer').textContent='Enregistrer le transfert & imprimer';updatePreview()}
  function editTransfer(batchId){
    const b=batches().find(x=>String(x.data.batch_id)===String(batchId));
    if(!b||receiptFor(batchId)||isCancelled(batchId)){alert('Ce transfert ne peut plus être modifié.');return}
    editingBatchId=String(batchId);
    $('manualChassis').value=(b.data.items||[]).map(x=>[x.chassis,x.engine,x.capacity].filter(v=>v!==null&&v!==undefined&&String(v).trim()!=='').join(' ; ')).join('\n');
    $('createManualTransfer').textContent='Enregistrer les modifications';
    $('manualChassis').scrollIntoView({behavior:'smooth',block:'center'});updatePreview();
  }
  async function cancelTransfer(batchId){
    if(busy)return;
    const b=batches().find(x=>String(x.data.batch_id)===String(batchId));
    if(!b||receiptFor(batchId)||isCancelled(batchId)){alert('Ce transfert ne peut plus être annulé. Actualisez la page.');return}
    if(!confirm('Annuler le transfert '+b.data.number+' ? Aucun chariot ne sera créé à la réception. Cette action est définitive.'))return;
    busy=true;
    try{
      const now=new Date();
      const {error}=await supabaseClient.from('maintenance').insert({qr_id:SYSTEM_QR,date:localDate(now),technicien:userName(),type:TYPE,travaux:JSON.stringify({kind:'cancel',batch_id:batchId,number:b.data.number,cancelled_at:now.toISOString(),cancelled_by:userName()}),created_by:currentUser?.id||null});
      if(error)throw error;
      if(String(editingBatchId)===String(batchId))resetEditor();
      await load();
    }catch(e){alert('Impossible d’annuler le transfert : '+(e.message||e))}
    finally{busy=false}
  }
  async function confirmReceipt(batchId){
    if(busy)return;
    const batch=batches().find(x=>String(x.data.batch_id)===String(batchId));
    if(!batch||receiptFor(batchId)||isCancelled(batchId)){alert('Ce transfert est introuvable, annulé ou déjà réceptionné. Actualisez la page.');return}
    const receiver=prompt('Nom du responsable qui réceptionne les châssis :');
    if(receiver===null||!receiver.trim())return;
    const items=batch.data.items||[];
    if(!items.length){alert('Aucun châssis dans ce transfert.');return}
    const {data:existing,error:readError}=await supabaseClient.from('chariots').select('qr_id,chassis,engine').limit(5000);
    if(readError){alert('Impossible de vérifier les doublons : '+readError.message);return}
    const fleet=existing||[];
    const conflicts=[];
    for(const item of items){
      const sameChassis=fleet.filter(c=>normalize(c.chassis)===normalize(item.chassis));
      const exact=sameChassis.find(c=>normalize(c.engine)===normalize(item.engine));
      if(exact)conflicts.push(item.chassis+' (châssis + moteur déjà existants)');
      else if(sameChassis.length&&!item.engine)conflicts.push(item.chassis+' (un moteur doit être précisé pour distinguer ce châssis déjà présent)');
    }
    if(conflicts.length){alert('Réception impossible :\n'+conflicts.join('\n')+'\nCorrigez les données ou vérifiez les châssis avant de recommencer.');return}
    if(!confirm('Créer '+items.length+' nouveau(x) chariot(s) dans SBI avec le statut « Préparation livraison » et l’emplacement STOCK1 ?'))return;
    busy=true;
    try{
      const max=Math.max(0,...fleet.map(c=>Number(String(c.qr_id||'').match(/^CH-(\d+)$/i)?.[1]||0)));
      const stamp=new Date().toISOString();
      const inserts=items.map((item,index)=>({qr_id:'CH-'+String(max+index+1).padStart(4,'0'),chassis:item.chassis,engine:item.engine||null,capacity:item.capacity||null,status:'Préparation livraison',stock:'STOCK1',client:null,delivery_date:null,created_at:stamp,updated_at:stamp}));
      const {data:created,error:insertError}=await supabaseClient.from('chariots').insert(inserts).select('qr_id,chassis');
      if(insertError)throw insertError;
      const receipt={kind:'receipt',batch_id:batchId,number:batch.data.number,received_by:receiver.trim(),date:new Date().toLocaleDateString('fr-FR'),received_at:stamp,created_count:(created||[]).length,created_qrs:(created||[]).map(x=>x.qr_id)};
      const {error:receiptError}=await supabaseClient.from('maintenance').insert({qr_id:SYSTEM_QR,date:localDate(new Date()),technicien:receiver.trim(),type:TYPE,travaux:JSON.stringify(receipt),created_by:currentUser?.id||null});
      if(receiptError)throw new Error('Les chariots ont été créés ('+(created||[]).length+'), mais la confirmation de réception n’a pas été enregistrée : '+receiptError.message+'. Ne relancez pas avant vérification.');
      await load();
      alert((created||[]).length+' nouveau(x) chariot(s) créé(s) dans SBI et ajouté(s) au stock de préparation.');
    }catch(e){alert('Erreur lors de la réception : '+(e.message||e))}
    finally{busy=false}
  }
  $('manualChassis').addEventListener('input',updatePreview);
  $('printBlankTransfer').addEventListener('click',()=>printSheet(null,true));
  $('createManualTransfer').addEventListener('click',createTransfer);
  $('pendingList').addEventListener('click',e=>{const edit=e.target.closest('[data-edit]');if(edit){editTransfer(edit.dataset.edit);return}const cancel=e.target.closest('[data-cancel]');if(cancel)cancelTransfer(cancel.dataset.cancel)});
  $('refreshTransfer').addEventListener('click',()=>load().catch(e=>alert('Erreur de chargement : '+(e.message||e))));
  $('pendingList').addEventListener('click',e=>{
    const p=e.target.closest('[data-print]');if(p){const b=batches().find(x=>String(x.data.batch_id)===p.dataset.print);if(b)printSheet(b.data);return}
    const r=e.target.closest('[data-receive]');if(r)confirmReceipt(r.dataset.receive);
  });
  $('historyList').addEventListener('click',e=>{const p=e.target.closest('[data-history-print]');if(!p)return;const b=batches().find(x=>String(x.data.batch_id)===p.dataset.historyPrint);if(b)printSheet(b.data)});
  updatePreview();
  try{await load()}catch(e){console.error(e);$('pendingList').innerHTML='<div class="transfer-empty">Impossible de charger les transferts : '+esc(e.message||e)+'</div>'}
}