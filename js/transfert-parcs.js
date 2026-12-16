/* SBI — transfers from Production to Preparation Sortie.
   New production chassis are registered in chariots only after physical receipt. */
async function transfertParcsPage(){
  const $=id=>document.getElementById(id);
  let transfers=[],lines=[],busy=false;
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const userName=()=>typeof getUserDisplayName==='function'?getUserDisplayName():(currentUser?.email||'Utilisateur SBI');
  const parseChassis=()=>String($('transferChassis').value||'').split(/[\r\n,;]+/).map(x=>x.trim()).filter(Boolean);
  const norm=s=>String(s||'').trim().toUpperCase().replace(/\s+/g,' ');
  const transferLines=id=>lines.filter(x=>x.transfer_id===id);
  const pending=()=>transfers.filter(x=>x.status==='En attente de réception');
  const received=()=>transfers.filter(x=>x.status==='Réceptionné');
  function renderEntry(){
    const values=parseChassis(),unique=new Set(values.map(norm));
    $('selectedCount').textContent=values.length;$('availableCount').textContent=values.length;
    $('createTransfer').disabled=busy||!values.length||unique.size!==values.length;
    if(!values.length){$('availableList').innerHTML='<div class="transfer-empty">Saisissez les numéros de châssis ci-dessus.</div>';return}
    $('availableList').innerHTML='<div class="transfer-preview"><b>Aperçu du transfert</b><ol>'+values.map(v=>'<li>'+esc(v)+'</li>').join('')+'</ol></div>';
  }
  async function load(){
    $('pendingList').innerHTML='<div class="transfer-empty">Chargement...</div>';$('historyList').innerHTML='<div class="transfer-empty">Chargement...</div>';
    const [t,l]=await Promise.all([
      supabaseClient.from('transferts_parcs').select('*').order('dispatched_at',{ascending:false}),
      supabaseClient.from('transferts_parcs_lignes').select('*').order('created_at',{ascending:true})
    ]);
    if(t.error)throw t.error;if(l.error)throw l.error;
    transfers=t.data||[];lines=l.data||[];render();
  }
  function render(){
    $('pendingCount').textContent=pending().length;$('receivedCount').textContent=received().length;
    const wait=pending(),done=received();
    $('pendingList').innerHTML=wait.length?'<table class="transfer-table"><thead><tr><th>N° TRANSFERT</th><th>DATE</th><th>CHÂSSIS</th><th>CRÉÉ PAR</th><th>ÉTAT</th><th>ACTION</th></tr></thead><tbody>'+wait.map(t=>{
      const rows=transferLines(t.id);
      return '<tr><td><b>'+esc(t.transfer_number)+'</b></td><td>'+esc(new Date(t.dispatched_at).toLocaleString('fr-FR'))+'</td><td>'+rows.length+' chariot(s)</td><td>'+esc(t.created_by_name)+'</td><td><span class="transfer-pill">En attente</span></td><td><div class="transfer-actions"><button class="btn light transfer-print" type="button" data-print="'+esc(t.id)+'">Imprimer</button><button class="btn light transfer-receive" type="button" data-receive="'+esc(t.id)+'">Confirmer réception</button></div></td></tr>';
    }).join('')+'</tbody></table>':'<div class="transfer-empty">Aucun transfert en attente de réception.</div>';
    $('historyList').innerHTML=done.length?'<table class="transfer-table"><thead><tr><th>N° TRANSFERT</th><th>DATE TRANSFERT</th><th>DATE RÉCEPTION</th><th>CHÂSSIS</th><th>RÉCEPTIONNÉ PAR</th><th>ACTION</th></tr></thead><tbody>'+done.map(t=>{
      const rows=transferLines(t.id);
      return '<tr><td><b>'+esc(t.transfer_number)+'</b></td><td>'+esc(new Date(t.dispatched_at).toLocaleString('fr-FR'))+'</td><td>'+esc(t.received_at?new Date(t.received_at).toLocaleString('fr-FR'):'—')+'</td><td>'+rows.length+' chariot(s)</td><td>'+esc(t.received_by||'—')+'</td><td><button class="btn light transfer-print" type="button" data-print="'+esc(t.id)+'">Réimprimer</button></td></tr>';
    }).join('')+'</tbody></table>':'<div class="transfer-empty">Aucun transfert réceptionné pour le moment.</div>';
    renderEntry();
  }
  function printSheet(t){
    const rows=transferLines(t.id);
    const tableRows=rows.map((x,i)=>'<tr><td>'+(i+1)+'</td><td>'+esc(x.chassis)+'</td><td>'+esc(x.qr_id||'Attribué à la réception')+'</td></tr>').join('');
    const w=window.open('','_blank','width=1100,height=800');if(!w){alert('Autorisez les fenêtres popup pour imprimer la fiche.');return}
    w.document.write('<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Transfert '+esc(t.transfer_number)+'</title><style>@page{size:A4 landscape;margin:12mm}*{box-sizing:border-box}body{font-family:Arial,sans-serif;color:#172b3d;margin:0}.brand{font-size:22px;font-weight:900;color:#15345b;border-bottom:3px solid #d71920;padding:0 0 9px}.tag{color:#65778a;font-size:11px;margin-top:4px}.title{text-align:center;font-size:21px;margin:17px 0 5px;color:#15345b}.route{text-align:center;font-weight:700;color:#b4232d;margin-bottom:15px}.meta{display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px;margin:12px 0 16px;font-size:12px}.meta div{border:1px solid #d6dee6;border-radius:5px;padding:9px}.meta b{display:block;color:#607286;font-size:10px;margin-bottom:5px}table{width:100%;border-collapse:collapse;font-size:11px}th{background:#edf2f7;color:#15345b;text-align:left}th,td{border:1px solid #b9c4cf;padding:9px 7px}td{height:30px}.total{font-weight:800;text-align:right;margin:10px 0 22px}.sign{display:grid;grid-template-columns:1fr 1fr;gap:28px;margin-top:20px}.sign div{border:1px solid #cbd5df;padding:12px;height:105px;font-size:12px}.sign b{display:block;color:#15345b;margin-bottom:13px}.sign small{display:block;margin-top:18px}.note{margin-top:15px;border:1px solid #cbd5df;padding:9px;font-size:11px;min-height:44px}.foot{font-size:9px;color:#64748b;text-align:center;margin-top:12px}</style></head><body><div class="brand">BENOUATAS INDUSTRIE · ALGÉRIE<div class="tag">DOCUMENT INTERNE DE CIRCULATION DES CHARIOTS</div></div><h1 class="title">FICHE DE TRANSFERT COLLECTIF</h1><div class="route">PARC PRODUCTION&nbsp;&nbsp; → &nbsp;&nbsp;PARC PRÉPARATION SORTIE</div><div class="meta"><div><b>N° DE TRANSFERT</b>'+esc(t.transfer_number)+'</div><div><b>DATE DU TRANSFERT</b>'+esc(new Date(t.dispatched_at).toLocaleDateString('fr-FR'))+'</div><div><b>HEURE</b>'+esc(new Date(t.dispatched_at).toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'}))+'</div></div><table><thead><tr><th>N°</th><th>N° CHÂSSIS</th><th>QR ID SBI</th></tr></thead><tbody>'+tableRows+'</tbody></table><div class="total">NOMBRE TOTAL DE CHARIOTS : '+rows.length+'</div><div class="sign"><div><b>RESPONSABLE PARC PRODUCTION</b>Nom :<small>Date et heure : ____________________</small><small>Signature :</small></div><div><b>RESPONSABLE PARC PRÉPARATION SORTIE</b>Nom :<small>Date et heure : ____________________</small><small>Signature :</small></div></div><div class="note"><b>RÉSERVES À LA RÉCEPTION :</b> '+esc(t.notes||'')+'</div><div class="foot">La signature du destinataire confirme la réception des chariots mentionnés, sous réserve des observations indiquées.</div><script>window.onload=()=>setTimeout(()=>window.print(),250)<\/script></body></html>');
    w.document.close();
  }
  $('transferChassis').addEventListener('input',renderEntry);
  $('refreshTransfer').addEventListener('click',()=>load().catch(e=>alert('Erreur de chargement : '+(e.message||e))));
  $('createTransfer').addEventListener('click',async()=>{
    if(busy)return;const chassis=parseChassis();if(!chassis.length)return;
    if(new Set(chassis.map(norm)).size!==chassis.length){alert('La liste contient des numéros de châssis en double.');return}
    if(!confirm('Créer un transfert de '+chassis.length+' chariot(s) du Parc Production vers Préparation Sortie ?'))return;
    busy=true;renderEntry();
    try{
      const {data,error}=await supabaseClient.rpc('create_parc_transfer',{p_chassis:chassis,p_created_by_name:userName(),p_notes:String($('transferNotes').value||'').trim()||null});
      if(error)throw error;
      $('transferChassis').value='';$('transferNotes').value='';await load();
      const transfer=transfers.find(x=>x.id===data);if(transfer)printSheet(transfer);
      alert('Transfert enregistré. Les chariots seront ajoutés au stock SBI après confirmation de leur réception.');
    }catch(e){alert('Le transfert n’a pas été enregistré : '+(e.message||e))}
    finally{busy=false;renderEntry()}
  });
  async function receiveTransfer(id){
    const t=transfers.find(x=>x.id===id);if(!t)return;
    const name=prompt('Nom du responsable qui réceptionne les chariots :');if(name===null||!name.trim())return;
    if(!confirm('Confirmer la réception de '+transferLines(id).length+' chariot(s) du transfert '+t.transfer_number+' ?\n\nChaque chariot sera automatiquement créé dans SBI avec :\nEmplacement : Préparation Sortie\nStatut : En stock'))return;
    try{
      const {data,error}=await supabaseClient.rpc('receive_parc_transfer',{p_transfer_id:id,p_received_by:name.trim()});
      if(error)throw error;await load();
      alert((Number(data)||0)+' chariot(s) enregistré(s) dans le stock SBI, emplacement « Préparation Sortie ».');
    }catch(e){alert('La réception n’a pas été enregistrée : '+(e.message||e))}
  }
  $('pendingList').addEventListener('click',e=>{
    const p=e.target.closest('[data-print]');if(p){const t=transfers.find(x=>x.id===p.dataset.print);if(t)printSheet(t);return}
    const b=e.target.closest('[data-receive]');if(b)receiveTransfer(b.dataset.receive);
  });
  $('historyList').addEventListener('click',e=>{
    const b=e.target.closest('[data-print]');if(!b)return;
    const t=transfers.find(x=>x.id===b.dataset.print);if(t)printSheet(t);
  });
  if(typeof isAdmin==='function'&&!isAdmin()){
    $('availableList').innerHTML='<div class="transfer-empty">Accès administrateur requis pour créer et réceptionner les transferts.</div>';
    $('createTransfer').disabled=true;return;
  }
  try{await load()}catch(e){console.error(e);$('availableList').innerHTML='<div class="transfer-empty">Impossible de charger les transferts. Vérifiez la connexion et les autorisations Supabase : '+esc(e.message||e)+'</div>'}
}