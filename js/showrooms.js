/* SBI — Independent showroom stock and controlled transfers. */
async function showroomsPage(){
  if(!await session())return;
  if(!isAdmin()){alert('Accès administrateur requis.');location.href='dashboard.html';return}
  await loadChariots();
  const $=id=>document.getElementById(id);
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const norm=v=>String(v??'').trim().toLocaleUpperCase('fr').replace(/\s+/g,' ');
  const userName=()=>typeof getUserDisplayName==='function'?getUserDisplayName():(currentUser?.email||'Utilisateur SBI');
  let showrooms=[],transfers=[],lines=[],inventory=[],selected=new Set(),destinations=new Map();
  const isAvailable=c=>String(c?.status||'').trim().toLowerCase()==='en stock'&&['STOCK1','PREPARATION SORTIE','PRÉPARATION SORTIE'].includes(norm(c?.stock));
  const availableRows=()=>CHARIOTS.filter(c=>norm(c.client).startsWith('SHOWROOM')).map(c=>({...c,source_name:String(c.client||'Showroom')}));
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
    const activeOptions=active.map(s=>'<option value="'+esc(s.id)+'">'+esc(s.name)+'</option>').join('');
    $('showroomList').innerHTML=showrooms.length?showrooms.map(s=>'<article class="showroom-item"><strong>'+esc(s.name)+' '+(s.active?'':'(Désactivé)')+'</strong><small>'+esc(s.address||'Adresse non renseignée')+'</small><small>'+esc(s.phone||'')+'</small><small>'+inventory.filter(x=>x.showroom_id===s.id).length+' chariot(s) en stock</small>'+'<div class="showroom-item-actions"><button class="btn light" type="button" data-edit-showroom="'+esc(s.id)+'">Modifier</button>'+(s.active?'<button class="btn light" type="button" data-disable-showroom="'+esc(s.id)+'">Désactiver</button>':'<button class="btn light" type="button" data-enable-showroom="'+esc(s.id)+'">Réactiver</button>')+'<button class="btn light" type="button" data-delete-showroom="'+esc(s.id)+'" style="color:#b42318">Supprimer</button></div></article>').join(''):'<div class="showroom-empty">Aucun showroom créé.</div>';
    renderAvailable();
    const pending=transfers.filter(t=>t.status==='En attente de réception');
    $('pendingTransfers').innerHTML=pending.length?tableTransfers(pending,true):'<div class="showroom-empty">Aucun transfert en attente.</div>';
    const history=transfers.filter(t=>t.status!=='En attente de réception');
    $('showroomHistory').innerHTML=history.length?tableTransfers(history,false):'<div class="showroom-empty">Aucun historique.</div>';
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
    const rows=availableRows().filter(c=>!q||[c.chassis,c.qr_id,c.engine,c.capacity,c.source_name].some(v=>norm(v).includes(q)));
    $('availableCount').textContent=rows.length+' chariot(s) dont le client commence par « Showroom »';
    const active=showrooms.filter(s=>s.active);
    const grouped=new Map();
    rows.forEach(c=>{
      const city=String(c.client||'SHOWROOM').trim().replace(/^showroom\s*/i,'').trim()||'AUTRES';
      const key=norm(city);
      if(!grouped.has(key))grouped.set(key,{city,rows:[]});
      grouped.get(key).rows.push(c);
    });
    const groupsHtml=[...grouped.values()].sort((a,b)=>a.city.localeCompare(b.city,'fr')).map(group=>{
      const title='STOCK SHOWROOM '+group.city.toLocaleUpperCase('fr');
      const items=group.rows.map(c=>'<div class="showroom-machine"><input type="checkbox" data-machine-qr="'+esc(c.qr_id)+'" '+(selected.has(c.qr_id)?'checked':'')+'><span style="flex:1;min-width:0"><strong>'+esc(c.chassis||c.qr_id)+'</strong><small>'+esc(c.engine||'Moteur non renseigné')+' · '+esc(c.capacity||'Capacité non renseignée')+' · Client actuel : '+esc(c.client)+'</small><select data-destination-qr="'+esc(c.qr_id)+'" style="margin-top:7px;width:100%;padding:8px;border:1px solid #cbd8e5;border-radius:7px"><option value="">Choisir le showroom destinataire…</option>'+active.filter(s=>norm(c.client)!==norm(s.name)&&norm(c.client)!==norm('Showroom '+s.name)).map(s=>'<option value="'+esc(s.id)+'" '+(destinations.get(c.qr_id)===s.id?'selected':'')+'>'+esc(s.name)+'</option>').join('')+'</select></span></div>').join('');
      const destinationOptions=active.filter(s=>!group.rows.every(c=>norm(c.client)===norm(s.name)||norm(c.client)===norm('Showroom '+s.name))).map(s=>'<option value="'+esc(s.id)+'">'+esc(s.name)+'</option>').join('');
      return '<details class="showroom-source-group" open><summary><span>'+esc(title)+'</span><small>'+group.rows.length+' chariot(s)</small></summary><div class="showroom-group-actions"><div class="showroom-group-buttons"><button type="button" class="btn light" data-group-select="all">Tout sélectionner</button><button type="button" class="btn light" data-group-select="none">Tout désélectionner</button></div><label class="showroom-group-destination">Destination des chariots sélectionnés<select data-group-destination><option value="">Choisir le showroom destinataire…</option>'+destinationOptions+'</select></label></div><div class="showroom-machines">'+items+'</div></details>';
    }).join('');
    $('availableMachines').innerHTML=rows.length?groupsHtml:'<div class="showroom-empty">Aucun chariot dont le nom client commence par Showroom.</div>';
    $('selectedCount').textContent=selected.size+' chariot(s) sélectionné(s)';
    $('createShowroomTransfer').disabled=!selected.size;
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
  let editingShowroomId=null;
  const closeEditShowroom=()=>{$('editShowroomModal').hidden=true;editingShowroomId=null};
  $('showroomList').addEventListener('click',async e=>{
    const edit=e.target.closest('[data-edit-showroom]');
    if(edit){
      const showroom=showrooms.find(s=>s.id===edit.dataset.editShowroom);if(!showroom)return;
      editingShowroomId=showroom.id;
      $('editShowroomName').value=showroom.name||'';
      $('editShowroomAddress').value=showroom.address||'';
      $('editShowroomPhone').value=showroom.phone||'';
      $('editShowroomModal').hidden=false;
      $('editShowroomName').focus();
      return;
    }
    const del=e.target.closest('[data-delete-showroom]');
    if(del){
      const showroom=showrooms.find(s=>s.id===del.dataset.deleteShowroom);if(!showroom)return;
      const hasInventory=inventory.some(x=>x.showroom_id===showroom.id);
      const hasTransfers=transfers.some(t=>t.showroom_id===showroom.id)||lines.some(l=>l.source_showroom_id===showroom.id);
      const hasClientMachines=CHARIOTS.some(c=>norm(c.client)===norm(showroom.name)||norm(c.client)===norm('Showroom '+showroom.name));
      if(hasInventory||hasTransfers||hasClientMachines){
        say('Suppression impossible : ce showroom possède du stock, des transferts ou des chariots affectés. Désactivez-le plutôt pour conserver l’historique.',true);
        return;
      }
      if(!confirm('Supprimer définitivement le showroom « '+showroom.name+' » ? Cette action est irréversible.'))return;
      del.disabled=true;
      try{const {error}=await supabaseClient.from('showrooms').delete().eq('id',showroom.id);if(error)throw error;say('Showroom supprimé.');await load()}
      catch(err){say('Suppression impossible : '+(err.message||err),true)}
      finally{del.disabled=false}
      return;
    }
    const btn=e.target.closest('[data-disable-showroom],[data-enable-showroom]');if(!btn)return;
    const id=btn.dataset.disableShowroom||btn.dataset.enableShowroom;
    try{const {error}=await supabaseClient.from('showrooms').update({active:!!btn.dataset.enableShowroom}).eq('id',id);if(error)throw error;await load()}
    catch(err){say('Modification impossible : '+(err.message||err),true)}
  });
  $('cancelEditShowroom').addEventListener('click',closeEditShowroom);
  $('editShowroomModal').addEventListener('click',e=>{if(e.target===$('editShowroomModal'))closeEditShowroom()});
  $('editShowroomForm').addEventListener('submit',async e=>{
    e.preventDefault();
    if(!editingShowroomId)return;
    const name=$('editShowroomName').value.trim();
    if(!name){$('editShowroomName').focus();return}
    const btn=$('saveEditShowroom');btn.disabled=true;
    try{
      const {error}=await supabaseClient.from('showrooms').update({
        name,address:$('editShowroomAddress').value.trim()||null,
        phone:$('editShowroomPhone').value.trim()||null
      }).eq('id',editingShowroomId);
      if(error)throw error;
      closeEditShowroom();say('Showroom modifié avec succès.');await load();
    }catch(err){say('Modification impossible : '+(err.message||err),true)}
    finally{btn.disabled=false}
  });
  $('machineSearch').addEventListener('input',renderAvailable);
    $('availableMachines').addEventListener('click',e=>{
    const action=e.target.closest('[data-group-select]');
    if(!action)return;
    e.preventDefault();
    e.stopPropagation();
    const group=action.closest('.showroom-source-group');
    if(!group)return;
    const check=action.dataset.groupSelect==='all';
    group.querySelectorAll('[data-machine-qr]').forEach(box=>{
      box.checked=check;
      if(check)selected.add(box.dataset.machineQr);else selected.delete(box.dataset.machineQr);
    });
    $('selectedCount').textContent=selected.size+' chariot(s) sélectionné(s)';
    $('createShowroomTransfer').disabled=!selected.size;
  });
  $('availableMachines').addEventListener('change',e=>{
    const groupDestination=e.target.closest('[data-group-destination]');
    if(groupDestination){
      const group=groupDestination.closest('.showroom-source-group');
      if(!group)return;
      const boxes=[...group.querySelectorAll('[data-machine-qr]:checked')];
      if(!boxes.length){say('Sélectionnez d’abord les chariots de ce showroom.',true);groupDestination.value='';return;}
      boxes.forEach(box=>{
        const qr=box.dataset.machineQr;
        if(groupDestination.value)destinations.set(qr,groupDestination.value);else destinations.delete(qr);
        const individual=group.querySelector('[data-destination-qr="'+CSS.escape(qr)+'"]');
        if(individual)individual.value=groupDestination.value;
      });
      return;
    }
    const destination=e.target.closest('[data-destination-qr]');
    if(destination){destinations.set(destination.dataset.destinationQr,destination.value);return;}
    const box=e.target.closest('[data-machine-qr]');if(!box)return;
    if(box.checked)selected.add(box.dataset.machineQr);else selected.delete(box.dataset.machineQr);
    $('selectedCount').textContent=selected.size+' chariot(s) sélectionné(s)';
    $('createShowroomTransfer').disabled=!selected.size;
  });
  $('selectVisible').addEventListener('click',()=>{
    const q=norm($('machineSearch').value);
    availableRows().filter(c=>!q||[c.chassis,c.qr_id,c.engine,c.capacity,c.source_name].some(v=>norm(v).includes(q))).forEach(c=>selected.add(c.qr_id));
    renderAvailable();
  });
  $('createShowroomTransfer').addEventListener('click',async()=>{
    if(!selected.size)return;
    const chosen=availableRows().filter(c=>selected.has(c.qr_id)).map(c=>({...c,destination:destinations.get(c.qr_id)||''}));
    const missing=chosen.filter(c=>!c.destination);
    if(missing.length){say('Choisissez un showroom destinataire pour chaque chariot sélectionné.',true);return;}
    const groups=new Map();
    chosen.forEach(c=>{if(!groups.has(c.destination))groups.set(c.destination,[]);groups.get(c.destination).push(c.qr_id)});
    if(!confirm('Créer '+groups.size+' transfert(s) pour '+chosen.length+' chariot(s) vers les showrooms sélectionnés ?'))return;
    const btn=$('createShowroomTransfer');btn.disabled=true;
    try{
      let done=0;
      for(const [destination,qrIds] of groups.entries()){
        const {data,error}=await supabaseClient.rpc('create_showroom_transfer_by_client',{p_showroom_id:destination,p_qr_ids:qrIds,p_created_by_name:userName(),p_notes:$('transferNotes').value.trim()||null});
        if(error)throw error;
        done++;
      }
      selected.clear();destinations.clear();$('transferNotes').value='';
      say(done+' transfert(s) créé(s). Confirmez la réception à l’arrivée dans chaque showroom.');
      await load();await loadChariots();
    }catch(e){say('Transfert non créé ou partiellement créé : '+(e.message||e)+'. Vérifiez les transferts en attente avant de recommencer.',true);await load()}
    finally{btn.disabled=false;renderAvailable()}
  });
  $('pendingTransfers').addEventListener('click',async e=>{
    const receive=e.target.closest('[data-receive-transfer]'),cancel=e.target.closest('[data-cancel-transfer]');
    if(receive){
      const name=prompt('Nom du responsable qui réceptionne le transfert :');if(name===null||!name.trim())return;
      if(!confirm('Confirmer la réception ? Le nom client des chariots sera remplacé par le nom de ce showroom.'))return;
      try{const {data,error}=await supabaseClient.rpc('receive_showroom_transfer',{p_transfer_id:receive.dataset.receiveTransfer,p_received_by:name.trim()});if(error)throw error;say(data+' chariot(s) ajouté(s) au stock du showroom.');await load();await loadChariots()}
      catch(e){say('Réception impossible : '+(e.message||e),true)}
    }
    if(cancel){
      const name=prompt('Nom de la personne qui annule le transfert :');if(name===null)return;
      if(!confirm('Annuler ce transfert ? Les chariots seront remis à leur emplacement SBI d’origine.'))return;
      try{const {error}=await supabaseClient.rpc('cancel_showroom_transfer',{p_transfer_id:cancel.dataset.cancelTransfer,p_cancelled_by:name});if(error)throw error;await load();await loadChariots()}
      catch(e){say('Annulation impossible : '+(e.message||e),true)}
    }
  });
  $('refreshShowrooms').addEventListener('click',()=>load().catch(e=>say('Actualisation impossible : '+(e.message||e),true)));
  try{await load()}catch(e){say('Impossible de charger les showrooms : '+(e.message||e),true)}
}
