/* SBI — internal transfer tracking. Uses existing maintenance history; no schema changes. */
async function transfertParcsPage(){
  const $=id=>document.getElementById(id);
  const TYPE='Transfert entre parcs', QR='SYSTEM';
  let fleet=[],events=[],selected=new Set();
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const field=(o,...keys)=>{for(const k of keys){if(o?.[k]!==undefined&&o[k]!==null&&String(o[k]).trim()!=='')return o[k]}return '—'};
  const payload=row=>{try{return JSON.parse(row.travaux||'{}')}catch(_){return {}}};
  const isTransfer=row=>row.type===TYPE&&payload(row).kind==='batch';
  const batches=()=>events.filter(isTransfer).map(row=>({row,data:payload(row)})).sort((a,b)=>String(b.row.created_at||'').localeCompare(String(a.row.created_at||'')));
  const receivedIds=new Set(events.filter(r=>r.type===TYPE&&payload(r).kind==='receipt').map(r=>payload(r).batch_id));
  const pending=()=>batches().filter(x=>!receivedIds.has(x.data.batch_id));
  const received=()=>batches().filter(x=>receivedIds.has(x.data.batch_id));
  const movedToPreparation=new Set(batches().flatMap(b=>(b.data.items||[]).map(i=>String(i.qr_id))));\n  const available=()=>fleet.filter(c=>String(c.status||'').toLowerCase()==='en stock'&&!movedToPreparation.has(String(c.qr_id)));
  const userName=()=>typeof getUserDisplayName==='function'?getUserDisplayName():(currentUser?.email||'Utilisateur SBI');
  async function load(){
    $('availableList').innerHTML='<div class="transfer-empty">Chargement...</div>';
    const [f,h]=await Promise.all([
      supabaseClient.from('chariots').select('*').order('id',{ascending:false}),
      supabaseClient.from('maintenance').select('id,qr_id,date,technicien,type,travaux,created_at,created_by').eq('type',TYPE).order('created_at',{ascending:false}).limit(3000)
    ]);
    if(f.error)throw f.error;if(h.error)throw h.error;
    fleet=f.data||[];events=h.data||[];selected=new Set([...selected].filter(q=>available().some(c=>String(c.qr_id)===q)));
    render();
  }
  function render(){
    const free=available(),wait=pending(),done=received();
    $('availableCount').textContent=free.length;$('pendingCount').textContent=wait.length;$('receivedCount').textContent=done.length;
    $('selectedCount').textContent=selected.size;$('createTransfer').disabled=!selected.size;
    const q=$('transferSearch').value.trim().toLowerCase();
    const shown=free.filter(c=>[c.chassis,c.engine,c.capacity,c.model,c.qr_id,c.engine_number].some(v=>String(v||'').toLowerCase().includes(q)));
    $('availableList').innerHTML=shown.length?'<table class="transfer-table"><thead><tr><th></th><th>N° CHÂSSIS</th><th>CAPACITÉ</th><th>MOTEUR</th><th>N° MOTEUR</th><th>HAUTEUR</th><th>TYPE DE MÂT</th></tr></thead><tbody>'+shown.map(c=>'<tr><td><input type="checkbox" data-pick="'+esc(c.qr_id)+'" '+(selected.has(String(c.qr_id))?'checked':'')+' aria-label="Sélectionner '+esc(c.chassis)+'"></td><td><b>'+esc(field(c,'chassis','serial_number'))+'</b></td><td>'+esc(field(c,'capacity'))+'</td><td>'+esc(field(c,'engine'))+'</td><td>'+esc(field(c,'engine_number'))+'</td><td>'+esc(field(c,'lifting_height'))+'</td><td>'+esc(field(c,'mast_type'))+'</td></tr>').join('')+'</tbody></table>':'<div class="transfer-empty">Aucun chariot disponible correspondant à cette recherche.</div>';
    $('pendingList').innerHTML=wait.length?'<table class="transfer-table"><thead><tr><th>N° TRANSFERT</th><th>DATE</th><th>QUANTITÉ</th><th>ÉTABLI PAR</th><th>ÉTAT</th><th>ACTION</th></tr></thead><tbody>'+wait.map(x=>'<tr><td><b>'+esc(x.data.number)+'</b></td><td>'+esc(x.data.date||'—')+'</td><td>'+((x.data.items||[]).length)+' chariot(s)</td><td>'+esc(x.data.created_by_name||'—')+'</td><td><span class="transfer-pill">En attente</span></td><td><div class="transfer-actions"><button class="btn light transfer-print" data-print="'+esc(x.data.batch_id)+'">Imprimer</button><button class="btn light transfer-receive" data-receive="'+esc(x.data.batch_id)+'">Confirmer réception</button></div></td></tr>').join('')+'</tbody></table>':'<div class="transfer-empty">Aucun transfert en attente de réception.</div>';
    $('historyList').innerHTML=done.length?'<table class="transfer-table"><thead><tr><th>N° TRANSFERT</th><th>DATE TRANSFERT</th><th>DATE RÉCEPTION</th><th>QUANTITÉ</th><th>ÉTAT</th><th>ACTION</th></tr></thead><tbody>'+done.map(x=>{const r=events.find(e=>e.type===TYPE&&payload(e).kind==='receipt'&&payload(e).batch_id===x.data.batch_id);return '<tr><td><b>'+esc(x.data.number)+'</b></td><td>'+esc(x.data.date||'—')+'</td><td>'+esc(r?.date||'—')+'</td><td>'+((x.data.items||[]).length)+' chariot(s)</td><td><span class="transfer-pill done">Réceptionné</span></td><td><button class="btn light transfer-print" data-print="'+esc(x.data.batch_id)+'">Réimprimer</button></td></tr>'}).join('')+'</tbody></table>':'<div class="transfer-empty">Aucun transfert réceptionné pour le moment.</div>';
  }
  function printBlankSheet(){
    const now=new Date(),number='TR-VIERGE-'+now.getFullYear()+'-'+String(now.getTime()).slice(-5);
    const blankRows=Array.from({length:20},(_,i)=>'<tr><td>'+(i+1)+'</td><td>&nbsp;</td><td></td><td></td><td></td><td></td><td></td></tr>').join('');
    const w=window.open('','_blank','width=1100,height=800');if(!w){alert('Autorisez les fenêtres popup pour imprimer la fiche.');return}
    w.document.write('<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Fiche vierge de transfert</title><style>@page{size:A4 landscape;margin:12mm}*{box-sizing:border-box}body{font-family:Arial,sans-serif;color:#172b3d;margin:0}.brand{font-size:22px;font-weight:900;color:#15345b;border-bottom:3px solid #d71920;padding:0 0 9px}.tag{color:#65778a;font-size:11px;margin-top:4px}.title{text-align:center;font-size:21px;margin:17px 0 5px;color:#15345b}.route{text-align:center;font-weight:700;color:#b4232d;margin-bottom:15px}.meta{display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px;margin:12px 0 16px;font-size:12px}.meta div{border:1px solid #d6dee6;border-radius:5px;padding:9px;min-height:38px}.meta b{display:block;color:#607286;font-size:10px;margin-bottom:5px}table{width:100%;border-collapse:collapse;font-size:10px}th{background:#edf2f7;color:#15345b;text-align:left}th,td{border:1px solid #b9c4cf;padding:7px 6px}td{height:25px}.total{font-weight:800;text-align:right;margin:10px 0 18px}.sign{display:grid;grid-template-columns:1fr 1fr;gap:28px;margin-top:15px}.sign div{border:1px solid #cbd5df;padding:12px;height:90px;font-size:12px}.sign b{display:block;color:#15345b;margin-bottom:13px}.sign small{display:block;margin-top:14px}.note{margin-top:12px;border:1px solid #cbd5df;padding:9px;font-size:11px;min-height:38px}.foot{font-size:9px;color:#64748b;text-align:center;margin-top:10px}</style></head><body><div class="brand">BENOUATAS INDUSTRIE · ALGÉRIE<div class="tag">DOCUMENT INTERNE DE CIRCULATION DES CHARIOTS</div></div><h1 class="title">FICHE VIERGE DE TRANSFERT COLLECTIF</h1><div class="route">PARC PRODUCTION&nbsp;&nbsp; → &nbsp;&nbsp;PARC PRÉPARATION SORTIE</div><div class="meta"><div><b>N° DE TRANSFERT</b>'+number+'</div><div><b>DATE DU TRANSFERT</b>________________________</div><div><b>HEURE</b>________________________</div></div><table><thead><tr><th>N°</th><th>N° CHÂSSIS</th><th>CAPACITÉ</th><th>MOTEUR</th><th>N° MOTEUR</th><th>HAUTEUR</th><th>TYPE DE MÂT</th></tr></thead><tbody>'+blankRows+'</tbody></table><div class="total">NOMBRE TOTAL DE CHARIOTS : __________</div><div class="sign"><div><b>RESPONSABLE PARC PRODUCTION</b>Nom :<small>Date et heure : ____________________</small><small>Signature :</small></div><div><b>RESPONSABLE PARC PRÉPARATION SORTIE</b>Nom :<small>Date et heure : ____________________</small><small>Signature :</small></div></div><div class="note"><b>RÉSERVES À LA RÉCEPTION :</b></div><div class="foot">La signature du destinataire confirme la réception des chariots mentionnés, sous réserve des observations indiquées.</div><script>window.onload=()=>setTimeout(()=>window.print(),250)<\/script></body></html>');
    w.document.close();
  }
  function printSheet(batch){
    const items=batch.items||[],rows=items.map((c,i)=>'<tr><td>'+(i+1)+'</td><td>'+esc(field(c,'chassis'))+'</td><td>'+esc(field(c,'capacity'))+'</td><td>'+esc(field(c,'engine'))+'</td><td>'+esc(field(c,'engine_number'))+'</td><td>'+esc(field(c,'lifting_height'))+'</td><td>'+esc(field(c,'mast_type'))+'</td></tr>').join('');
    const w=window.open('','_blank','width=1100,height=800');if(!w){alert('Autorisez les fenêtres popup pour imprimer la fiche.');return}
    w.document.write('<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Transfert '+esc(batch.number)+'</title><style>@page{size:A4 landscape;margin:12mm}*{box-sizing:border-box}body{font-family:Arial,sans-serif;color:#172b3d;margin:0}.brand{font-size:22px;font-weight:900;color:#15345b;border-bottom:3px solid #d71920;padding:0 0 9px}.tag{color:#65778a;font-size:11px;margin-top:4px}.title{text-align:center;font-size:21px;margin:17px 0 5px;color:#15345b}.route{text-align:center;font-weight:700;color:#b4232d;margin-bottom:15px}.meta{display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px;margin:12px 0 16px;font-size:12px}.meta div{border:1px solid #d6dee6;border-radius:5px;padding:9px}.meta b{display:block;color:#607286;font-size:10px;margin-bottom:5px}table{width:100%;border-collapse:collapse;font-size:10px}th{background:#edf2f7;color:#15345b;text-align:left}th,td{border:1px solid #b9c4cf;padding:8px 6px}td{height:28px}.total{font-weight:800;text-align:right;margin:10px 0 22px}.sign{display:grid;grid-template-columns:1fr 1fr;gap:28px;margin-top:20px}.sign div{border:1px solid #cbd5df;padding:12px;height:105px;font-size:12px}.sign b{display:block;color:#15345b;margin-bottom:13px}.sign small{display:block;margin-top:18px}.note{margin-top:15px;border:1px solid #cbd5df;padding:9px;font-size:11px;min-height:44px}.foot{font-size:9px;color:#64748b;text-align:center;margin-top:12px}@media print{button{display:none}}</style></head><body><div class="brand">BENOUATAS INDUSTRIE · ALGÉRIE<div class="tag">DOCUMENT INTERNE DE CIRCULATION DES CHARIOTS</div></div><h1 class="title">FICHE DE TRANSFERT COLLECTIF</h1><div class="route">PARC PRODUCTION&nbsp;&nbsp; → &nbsp;&nbsp;PARC PRÉPARATION SORTIE</div><div class="meta"><div><b>N° DE TRANSFERT</b>'+esc(batch.number)+'</div><div><b>DATE DU TRANSFERT</b>'+esc(batch.date)+'</div><div><b>HEURE</b>'+esc(batch.time||'—')+'</div></div><table><thead><tr><th>N°</th><th>N° CHÂSSIS</th><th>CAPACITÉ</th><th>MOTEUR</th><th>N° MOTEUR</th><th>HAUTEUR</th><th>TYPE DE MÂT</th></tr></thead><tbody>'+rows+'</tbody></table><div class="total">NOMBRE TOTAL DE CHARIOTS : '+items.length+'</div><div class="sign"><div><b>RESPONSABLE PARC PRODUCTION</b>Nom :<small>Date et heure : ____________________</small><small>Signature :</small></div><div><b>RESPONSABLE PARC PRÉPARATION SORTIE</b>Nom :<small>Date et heure : ____________________</small><small>Signature :</small></div></div><div class="note"><b>RÉSERVES À LA RÉCEPTION :</b></div><div class="foot">La signature du destinataire confirme la réception des chariots mentionnés, sous réserve des observations indiquées.</div><script>window.onload=()=>setTimeout(()=>window.print(),250)<\/script></body></html>');
    w.document.close();
  }
  $('printBlankTransfer').addEventListener('click',printBlankSheet);
  $('createManualTransfer').addEventListener('click',async()=>{
    const raw=$('manualChassis').value.split(/[\n,;\t]+/).map(x=>x.trim()).filter(Boolean);
    const values=[...new Set(raw.map(x=>x.toLowerCase()))];
    if(!values.length){alert('Saisissez au moins un numéro de châssis.');return}
    const matches=[],missing=[];
    values.forEach(v=>{const c=fleet.find(x=>[x.chassis,x.serial_number].some(y=>String(y||'').trim().toLowerCase()===v));if(c)matches.push(c);else missing.push(v)});
    if(missing.length){alert('Ces numéros de châssis ne sont pas trouvés dans la base SBI :\\n'+missing.join('\n'));return}
    const eligibleIds=new Set(available().map(c=>String(c.qr_id)));\n    const unavailable=matches.filter(c=>!eligibleIds.has(String(c.qr_id)));\n    if(unavailable.length){alert('Ces chariots ne sont pas disponibles dans le Parc Production (statut différent de « En stock » ou déjà transférés) :
'+unavailable.map(c=>c.chassis||c.qr_id).join('
'));return}\n    const already=matches.filter(c=>movedToPreparation.has(String(c.qr_id)));
    if(already.length){alert('Déjà transféré ou en cours de transfert :\\n'+already.map(c=>c.chassis||c.qr_id).join('\n'));return}
    const items=matches.map(c=>({qr_id:c.qr_id,chassis:c.chassis||c.serial_number,capacity:c.capacity,engine:c.engine,engine_number:c.engine_number,lifting_height:c.lifting_height,mast_type:c.mast_type}));
    if(!confirm('Créer un transfert pour '+items.length+' chariot(s) saisi(s) ?'))return;
    const now=new Date(),stamp=now.toISOString(),batchId='TR-'+now.getTime(),number='TR-'+now.getFullYear()+'-'+String(now.getTime()).slice(-6);
    const data={kind:'batch',batch_id:batchId,number,date:now.toLocaleDateString('fr-FR'),time:now.toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'}),items,created_by_name:userName(),entry_mode:'manual'};
    const {error}=await supabaseClient.from('maintenance').insert({qr_id:QR,date:stamp.slice(0,10),technicien:userName(),type:TYPE,travaux:JSON.stringify(data),created_by:currentUser?.id||null});
    if(error){alert('Le transfert n’a pas été enregistré : '+(error.message||error));return}
    $('manualChassis').value='';await load();printSheet(data);
  });
  $('transferSearch').addEventListener('input',render);
  $('refreshTransfer').addEventListener('click',()=>load().catch(e=>alert('Erreur de chargement : '+(e.message||e))));
  $('selectVisible').addEventListener('click',()=>{const q=$('transferSearch').value.trim().toLowerCase();available().filter(c=>[c.chassis,c.engine,c.capacity,c.model,c.qr_id,c.engine_number].some(v=>String(v||'').toLowerCase().includes(q))).forEach(c=>selected.add(String(c.qr_id)));render()});
  $('clearSelection').addEventListener('click',()=>{selected.clear();render()});
  $('availableList').addEventListener('change',e=>{const cb=e.target.closest('[data-pick]');if(!cb)return;cb.checked?selected.add(cb.dataset.pick):selected.delete(cb.dataset.pick);render()});
  $('createTransfer').addEventListener('click',async()=>{
    const items=available().filter(c=>selected.has(String(c.qr_id))).map(c=>({qr_id:c.qr_id,chassis:c.chassis,capacity:c.capacity,engine:c.engine,engine_number:c.engine_number,lifting_height:c.lifting_height,mast_type:c.mast_type}));
    if(!items.length)return;
    if(!confirm('Confirmer le transfert de '+items.length+' chariot(s) vers le parc préparation sortie ?'))return;
    const now=new Date(),stamp=now.toISOString(),batchId='TR-'+now.getTime(),number='TR-'+now.getFullYear()+'-'+String(now.getTime()).slice(-6);
    const data={kind:'batch',batch_id:batchId,number,date:now.toLocaleDateString('fr-FR'),time:now.toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'}),items,created_by_name:userName()};
    const {error}=await supabaseClient.from('maintenance').insert({qr_id:QR,date:stamp.slice(0,10),technicien:userName(),type:TYPE,travaux:JSON.stringify(data),created_by:currentUser?.id||null});
    if(error){alert('Le transfert n’a pas été enregistré : '+(error.message||error));return}
    selected.clear();await load();printSheet(data);
  });
  $('pendingList').addEventListener('click',async e=>{
    const print=e.target.closest('[data-print]');if(print){const b=batches().find(x=>x.data.batch_id===print.dataset.print);if(b)printSheet(b.data);return}
    const btn=e.target.closest('[data-receive]');if(!btn)return;
    const b=batches().find(x=>x.data.batch_id===btn.dataset.receive);if(!b)return;
    const name=prompt('Nom du responsable qui réceptionne les chariots :');if(name===null||!name.trim())return;
    if(!confirm('Confirmer la réception des '+(b.data.items||[]).length+' chariot(s) du transfert '+b.data.number+' ?'))return;
    const now=new Date(),data={kind:'receipt',batch_id:b.data.batch_id,number:b.data.number,received_by:name.trim(),received_at:now.toISOString()};
    const {error}=await supabaseClient.from('maintenance').insert({qr_id:QR,date:now.toISOString().slice(0,10),technicien:name.trim(),type:TYPE,travaux:JSON.stringify(data),created_by:currentUser?.id||null});
    if(error){alert('La réception n’a pas été enregistrée : '+(error.message||error));return}
    await load();
  });
  $('historyList').addEventListener('click',e=>{const b=e.target.closest('[data-print]');if(!b)return;const batch=batches().find(x=>x.data.batch_id===b.dataset.print);if(batch)printSheet(batch.data)});
  try{await load()}catch(e){console.error(e);$('availableList').innerHTML='<div class="transfer-empty">Impossible de charger les données. Vérifiez la connexion et les autorisations Supabase : '+esc(e.message||e)+'</div>'}
}