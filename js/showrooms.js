/* SBI — Independent showroom stock and controlled transfers. */
async function showroomsPage(){
  if(!await session())return;
  if(!isAdmin()){alert('Accès administrateur requis.');location.href='dashboard.html';return}
  await loadChariots();
  const $=id=>document.getElementById(id);
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const norm=v=>String(v??'').trim().toLocaleUpperCase('fr').replace(/\s+/g,' ');
  const userName=()=>typeof getUserDisplayName==='function'?getUserDisplayName():(currentUser?.email||'Utilisateur SBI');
  let showrooms=[],transfers=[],lines=[],inventory=[],selected=new Set();
  const isAvailable=c=>String(c?.status||'').trim().toLowerCase()==='en stock'&&['STOCK1','PREPARATION SORTIE','PRÉPARATION SORTIE'].includes(norm(c?.stock));
  function say(message,error=false){$('showroomMessage').textContent=message;$('showroomMessage').style.color=error?'#b42318':'#187345'}
  async function load(){
    const results=await Promise.all([
      supabaseClient.from('showrooms').select('*').order('name'),
      supabaseClient.from('showroom_transfers').select('*').order('dispatched_at',{ascending:false}),
      supabaseClient.from('showroom_transfer_lines').select('*').order('created_at'),
      supabaseClient.from('showroom_stock').select('*').order('received_at',{ascending:false})
    ]);
    for(const r of results)if(r.error)throw r.error;
    [showrooms,transfers,lines,inventory]=results.map(r=>r.data||[]);
    render();
  }
  function render(){
    const active=showrooms.filter(s=>s.active);
    $('showroomCount').textContent=String(active.length);
    $('showroomStockCount').textContent=String(inventory.length);
    $('showroomPendingCount').textContent=String(transfers.filter(t=>t.status==='En attente de réception').length);
    const old=$('transferShowroom').value;
    $('transferShowroom').innerHTML='<option value="">Choisir un showroom…</option>'+active.map(s=>'<option value="'+esc(s.id)+'">'+esc(s.name)+'</option>').join('');
    if(active.some(s=>s.id===old))$('transferShowroom').value=old;
    $('showroomList').innerHTML=showrooms.length?showrooms.map(s=>'<article class="showroom-item"><strong>'+esc(s.name)+' '+(s.active?'':'(Désactivé)')+'</strong><small>'+esc(s.address||'Adresse non renseignée')+'</small><small>'+esc(s.phone||'')+'</small><small>'+inventory.filter(x=>x.showroom_id===s.id).length+' chariot(s) en stock</small>'+(s.active?'<button class="btn light" type="button" data-disable-showroom="'+esc(s.id)+'">Désactiver</button>':'<button class="btn light" type="button" data-enable-showroom="'+esc(s.id)+'">Réactiver</button>')+'</article>').join(''):'<div class="showroom-empty">Aucun showroom créé.</div>';
    renderAvailable();
    const pending=transfers.filter(t=>t.status==='En attente de réception');
    $('pendingTransfers').innerHTML=pending.length?tableTransfers(pending,true):'<div class="showroom-empty">Aucun transfert en attente.</div>';
    const history=transfers.filter(t=>t.status!=='En attente de réception');
    $('showroomHistory').innerHTML=history.length?tableTransfers(history,false):'<div class="showroom-empty">Aucun historique.</div>';
    const showroomByQr=new Map(inventory.map(x=>[norm(x.qr_id),showrooms.find(s=>s.id===x.showroom_id)?.name||'Showroom non identifié']));
    const pendingByQr=new Map();
    lines.forEach(line=>{
      const transfer=transfers.find(t=>t.id===line.transfer_id&&t.status==='En attente de réception');
      if(transfer)pendingByQr.set(norm(line.qr_id),'En transfert vers '+(showrooms.find(s=>s.id===transfer.showroom_id)?.name||'Showroom'));
    });
    const allRows=[...(CHARIOTS||[])].sort((a,b)=>String(a.chassis||a.qr_id).localeCompare(String(b.chassis||b.qr_id),'fr',{numeric:true}));
    $('allShowroomMachines').innerHTML=allRows.length?'<table class="showroom-table"><thead><tr><th>N° CHÂSSIS</th><th>QR ID</th><th>MOTEUR</th><th>CAPACITÉ</th><th>STATUT</th><th>SHOWROOM / EMPLACEMENT</th></tr></thead><tbody>'+allRows.map(c=>{
      const qr=norm(c.qr_id);
      const location=showroomByQr.get(qr)||pendingByQr.get(qr)||(norm(c.stock)==='SHOWROOM'?'Showroom (nom non associé)':(c.stock||'Stock SBI'));
      return '<tr><td><b>'+esc(c.chassis||'—')+'</b></td><td>'+esc(c.qr_id||'—')+'</td><td>'+esc(c.engine||'—')+'</td><td>'+esc(c.capacity||'—')+'</td><td>'+esc(c.status||'—')+'</td><td><b>'+esc(location)+'</b></td></tr>';
    }).join('')+'</tbody></table>':'<div class="showroom-empty">Aucun chariot trouvé.</div>';
    $('showroomInventories').innerHTML=active.map(s=>{
      const rows=inventory.filter(x=>x.showroom_id===s.id);
      return '<section class="showroom-inventory"><h3>'+esc(s.name)+' — '+rows.length+' chariot(s)</h3>'+(rows.length?'<div class="showroom-table-wrap"><table class="showroom-table"><thead><tr><th>QR ID</th><th>N° CHÂSSIS</th><th>MOTEUR</th><th>CAPACITÉ</th><th>DATE RÉCEPTION</th></tr></thead><tbody>'+rows.map(x=>'<tr><td>'+esc(x.qr_id)+'</td><td><b>'+esc(x.chassis||'—')+'</b></td><td>'+esc(x.engine||'—')+'</td><td>'+esc(x.capacity||'—')+'</td><td>'+esc(new Date(x.received_at).toLocaleString('fr-FR'))+'</td></tr>').join('')+'</tbody></table></div>':'<div class="showroom-empty">Aucun chariot dans ce showroom.</div>')+'</section>';
    }).join('')||'<div class="showroom-empty">Créez un showroom pour afficher son stock.</div>';
  }
  function tableTransfers(rows,withAction){
    return '<table class="showroom-table"><thead><tr><th>N° TRANSFERT</th><th>SHOWROOM</th><th>DATE</th><th>CHÂSSIS</th><th>STATUT</th><th>ACTION</th></tr></thead><tbody>'+rows.map(t=>{
      const s=showrooms.find(x=>x.id===t.showroom_id),items=lines.filter(x=>x.transfer_id===t.id);
      return '<tr><td><b>'+esc(t.transfer_number)+'</b></td><td>'+esc(s?.name||'—')+'</td><td>'+esc(new Date(t.dispatched_at).toLocaleString('fr-FR'))+'</td><td>'+items.map(x=>esc(x.chassis||x.qr_id)).join('<br>')+'</td><td>'+esc(t.status)+'</td><td>'+(withAction?'<button class="btn primary" type="button" data-receive-transfer="'+esc(t.id)+'">Confirmer réception</button> <button class="btn light" type="button" data-cancel-transfer="'+esc(t.id)+'">Annuler</button>':esc(t.received_by||t.cancelled_by||'—'))+'</td></tr>';
    }).join('')+'</tbody></table>';
  }
  function renderAvailable(){
    const q=norm($('machineSearch').value);
    const rows=CHARIOTS.filter(isAvailable).filter(c=>!q||[c.chassis,c.qr_id,c.engine,c.capacity].some(v=>norm(v).includes(q)));
    $('availableCount').textContent=rows.length+' chariot(s) disponibles dans le stock SBI';
    $('availableMachines').innerHTML=rows.length?rows.map(c=>'<label class="showroom-machine"><input type="checkbox" data-machine-qr="'+esc(c.qr_id)+'" '+(selected.has(c.qr_id)?'checked':'')+'><span><strong>'+esc(c.chassis||c.qr_id)+'</strong><small>'+esc(c.engine||'Moteur non renseigné')+' · '+esc(c.capacity||'Capacité non renseignée')+' · '+esc(c.stock||'')+'</small></span></label>').join(''):'<div class="showroom-empty">Aucun chariot disponible pour ces critères.</div>';
    $('selectedCount').textContent=selected.size+' chariot(s) sélectionné(s)';
    $('createShowroomTransfer').disabled=!selected.size||!$('transferShowroom').value;
  }
  $('addShowroom').addEventListener('click',async()=>{
    const name=$('newShowroomName').value.trim();
    if(!name){say('Le nom du showroom est obligatoire.',true);$('newShowroomName').focus();return}
    $('addShowroom').disabled=true;
    try{
      const {error}=await supabaseClient.from('showrooms').insert({name,address:$('newShowroomAddress').value.trim()||null,phone:$('newShowroomPhone').value.trim()||null,created_by:currentUser.id});
      if(error)throw error;
      $('newShowroomName').value='';$('newShowroomAddress').value='';$('newShowroomPhone').value='';
      say('Showroom créé.');await load();
    }catch(e){say('Création impossible : '+(e.message||e),true)}
    finally{$('addShowroom').disabled=false}
  });
  $('showroomList').addEventListener('click',async e=>{
    const btn=e.target.closest('[data-disable-showroom],[data-enable-showroom]');if(!btn)return;
    const id=btn.dataset.disableShowroom||btn.dataset.enableShowroom;
    try{const {error}=await supabaseClient.from('showrooms').update({active:!!btn.dataset.enableShowroom}).eq('id',id);if(error)throw error;await load()}
    catch(err){say('Modification impossible : '+(err.message||err),true)}
  });
  $('machineSearch').addEventListener('input',renderAvailable);
  $('transferShowroom').addEventListener('change',renderAvailable);
  $('availableMachines').addEventListener('change',e=>{
    const box=e.target.closest('[data-machine-qr]');if(!box)return;
    if(box.checked)selected.add(box.dataset.machineQr);else selected.delete(box.dataset.machineQr);
    renderAvailable();
  });
  $('selectVisible').addEventListener('click',()=>{
    const q=norm($('machineSearch').value);
    CHARIOTS.filter(isAvailable).filter(c=>!q||[c.chassis,c.qr_id,c.engine,c.capacity].some(v=>norm(v).includes(q))).forEach(c=>selected.add(c.qr_id));
    renderAvailable();
  });
  $('createShowroomTransfer').addEventListener('click',async()=>{
    if(!selected.size||!$('transferShowroom').value)return;
    if(!confirm('Créer un transfert de '+selected.size+' chariot(s) vers '+$('transferShowroom').selectedOptions[0].text+' ?'))return;
    const btn=$('createShowroomTransfer');btn.disabled=true;
    try{
      const {data,error}=await supabaseClient.rpc('create_showroom_transfer',{p_showroom_id:$('transferShowroom').value,p_qr_ids:[...selected],p_created_by_name:userName(),p_notes:$('transferNotes').value.trim()||null});
      if(error)throw error;
      selected.clear();$('transferNotes').value='';
      say('Transfert créé : '+data+'. Confirmez la réception à l’arrivée au showroom.');
      await load();
    }catch(e){say('Transfert non créé : '+(e.message||e),true)}
    finally{btn.disabled=false;renderAvailable()}
  });
  $('pendingTransfers').addEventListener('click',async e=>{
    const receive=e.target.closest('[data-receive-transfer]'),cancel=e.target.closest('[data-cancel-transfer]');
    if(receive){
      const name=prompt('Nom du responsable qui réceptionne le transfert :');if(name===null||!name.trim())return;
      if(!confirm('Confirmer la réception ? Les chariots sortiront du stock SBI et entreront dans le stock de ce showroom.'))return;
      try{const {data,error}=await supabaseClient.rpc('receive_showroom_transfer',{p_transfer_id:receive.dataset.receiveTransfer,p_received_by:name.trim()});if(error)throw error;say(data+' chariot(s) ajouté(s) au stock du showroom.');await load();await loadChariots()}
      catch(e){say('Réception impossible : '+(e.message||e),true)}
    }
    if(cancel){
      const name=prompt('Nom de la personne qui annule le transfert :');if(name===null)return;
      if(!confirm('Annuler ce transfert ? Les chariots seront remis à leur emplacement SBI d’origine.'))return;
      try{const {error}=await supabaseClient.rpc('cancel_showroom_transfer',{p_transfer_id:cancel.dataset.cancelTransfer,p_cancelled_by:name});if(error)throw error;await load()}
      catch(e){say('Annulation impossible : '+(e.message||e),true)}
    }
  });
  $('refreshShowrooms').addEventListener('click',()=>load().catch(e=>say('Actualisation impossible : '+(e.message||e),true)));
  try{await load()}catch(e){say('Impossible de charger les showrooms : '+(e.message||e),true)}
}
