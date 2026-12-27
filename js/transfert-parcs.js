/* SBI — Parc Production to Parc Préparation Sortie.
   Dedicated transfer tables; receipt creates fleet records transactionally in Supabase. */
async function transfertParcsPage(){
  const $=id=>document.getElementById(id);
  let transfers=[],linesByTransfer=new Map(),entryLines=[],busy=false,editingTransferId=null;
  const esc=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const userName=()=>typeof getUserDisplayName==='function'?getUserDisplayName():(currentUser?.email||'Utilisateur SBI');
  const normalize=s=>String(s||'').trim().toLocaleUpperCase('fr').replace(/\s+/g,' ');
  const transferLines=id=>linesByTransfer.get(id)||[];
  const pending=()=>transfers.filter(x=>x.status==='En attente de réception');
  const received=()=>transfers.filter(x=>x.status==='Réceptionné');
  if(typeof isAdmin==='function'&&!isAdmin()){
    $('parkWorkspace').hidden=true;
    $('refreshTransfer').disabled=true;
    $('printBlankTransfer').disabled=true;
    $('parkNotice').textContent='Accès administrateur requis pour créer et réceptionner les transferts.';
    return;
  }
  const tabs=[...document.querySelectorAll('#parkWorkspace .cs-nav button')];
  function showPanel(id){
    tabs.forEach(tab=>{
      const panel=$(tab.getAttribute('aria-controls'));
      panel.hidden=panel.id!==id;
      tab.setAttribute('aria-pressed',String(!panel.hidden));
    });
  }
  tabs.forEach(tab=>tab.addEventListener('click',()=>showPanel(tab.getAttribute('aria-controls'))));

  // The mobile labels and desktop headings share the same column definitions.
  function table(headings,rows,empty){
    if(!rows.length)return '<div class="transfer-empty">'+empty+'</div>';
    return '<table class="cs-table"><thead><tr>'+headings.map(h=>'<th scope="col">'+h+'</th>').join('')+
      '</tr></thead><tbody>'+rows.map(cells=>'<tr>'+cells.map((cell,i)=>
        '<td data-label="'+headings[i]+'">'+cell+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
  }
  function parseLines(){
    const items=entryLines.map((x,index)=>({...x,line:index+1}));
    const errors=[],seen=new Set();
    items.forEach((x,i)=>{
      if(!x.chassis)errors.push('Ligne '+(i+1)+' : numéro de châssis obligatoire.');
      const key=normalize(x.chassis)+'|'+normalize(x.engine);
      if(seen.has(key))errors.push('Même châssis et même moteur saisis deux fois : '+x.chassis+(x.engine?' / '+x.engine:''));
      seen.add(key);
    });
    return {items,errors};
  }
  function updatePreview(){
    const parsed=parseLines(),items=parsed.items;
    $('draftCount').textContent=items.length+' châssis';
    const rows=items.map((x,i)=>[
      i+1,'<b>'+esc(x.chassis)+'</b>',esc(x.engine||'—'),esc(x.capacity||'—'),
      `<div class="park-actions">
        <button class="btn light" type="button" data-line-print="${i}">Imprimer</button>
        <button class="btn light" type="button" data-line-edit="${i}">Modifier</button>
        <button class="btn light" type="button" data-line-remove="${i}">Supprimer</button>
      </div>`
    ]);
    $('manualPreview').innerHTML=(parsed.errors.length?'<p class="transfer-error" role="alert">'+parsed.errors.map(esc).join('<br>')+'</p>':'')+
      table(['N°','Châssis','Moteur','Capacité','Actions'],rows,'Aucun châssis ajouté.');
    $('createManualTransfer').disabled=busy||!items.length||parsed.errors.length>0;
  }
  function addOrUpdateLine(){
    const rawChassis=$('entryChassis').value.trim().toUpperCase();
    const chassis=rawChassis?(rawChassis.startsWith('G')?rawChassis:'G'+rawChassis):'';
    if(!chassis){alert('Saisissez le numéro de châssis.');$('entryChassis').focus();return}
    const index=Number($('addChassisLine').dataset.editIndex);
    const item={chassis,engine:$('entryEngine').value.trim(),capacity:$('entryCapacity').value.trim()};
    if(Number.isInteger(index)&&index>=0&&index<entryLines.length){entryLines[index]=item;$('addChassisLine').textContent='+ Ajouter';delete $('addChassisLine').dataset.editIndex}
    else entryLines.push(item);
    $('entryChassis').value='';$('entryEngine').value='';$('entryCapacity').value='';
    updatePreview();$('entryChassis').focus();
  }
  function editLine(index){
    const item=entryLines[index];if(!item)return;
    $('entryChassis').value=item.chassis;$('entryEngine').value=item.engine||'';$('entryCapacity').value=item.capacity||'';
    $('addChassisLine').textContent='Enregistrer';$('addChassisLine').dataset.editIndex=String(index);
    $('entryChassis').focus();
  }
  async function load(){
    $('refreshTransfer').disabled=true;
    $('parkNotice').textContent='';
    try{
      const [t,l]=await Promise.all([
        supabaseClient.from('transferts_parcs').select('*').order('dispatched_at',{ascending:false}),
        supabaseClient.from('transferts_parcs_lignes').select('*').order('created_at',{ascending:true})
      ]);
      if(t.error)throw t.error;if(l.error)throw l.error;
      transfers=t.data||[];
      linesByTransfer.clear();
      for(const line of l.data||[]){
        if(!linesByTransfer.has(line.transfer_id))linesByTransfer.set(line.transfer_id,[]);
        linesByTransfer.get(line.transfer_id).push(line);
      }
      render();
    }catch(e){
      $('parkNotice').textContent='Impossible de charger les transferts : '+(e.message||e);
      for(const id of ['pendingList','parkHistoryList'])$(id).textContent='Données indisponibles. Utilisez Actualiser pour réessayer.';
      for(const id of ['pendingCount','receivedCount','createdCount'])$(id).textContent='—';
    }finally{$('refreshTransfer').disabled=false}
  }
  function render(){
    const wait=pending(),done=received();
    $('pendingCount').textContent=wait.length;
    $('receivedCount').textContent=done.length;
    $('createdCount').textContent=done.reduce((n,t)=>n+transferLines(t.id).filter(x=>x.qr_id).length,0);
    renderList(false);renderList(true);
  }
  function renderList(history){
    const prefix=history?'parkHistory':'pending';
    const query=normalize($(prefix+'Search').value);
    if($('parkNotice').textContent)return;
    const date=value=>value?esc(new Date(value).toLocaleString('fr-FR',{dateStyle:'short',timeStyle:'short'})):'—';
    const headings=history?['Transfert','Dates','Châssis et QR ID','Réceptionné par','Action']:
      ['Transfert','Châssis et moteur','Établi par','Actions'];
    const rows=[];
    for(const t of history?received():pending()){
      const items=transferLines(t.id);
      if(query&&![t.transfer_number,t.created_by_name,t.received_by].some(v=>normalize(v).includes(query))&&
        !items.some(x=>[x.chassis,x.engine,x.qr_id].some(v=>normalize(v).includes(query))))continue;
      const ref='<strong>'+esc(t.transfer_number)+'</strong><small>'+items.length+' châssis</small>';
      const id=esc(t.id);
      if(history){
        const units=items.map(x=>`<div class="park-unit"><strong>${esc(x.chassis)}</strong>
          QR ID · ${esc(x.qr_id||'—')}<small>${esc(x.status||'—')}</small></div>`).join('');
        rows.push(['<div>'+ref+'</div>',`<div class="park-times"><div><small>Départ</small>${date(t.dispatched_at)}</div>
          <div><small>Réception</small>${date(t.received_at)}</div></div>`,
          '<div>'+units+'</div>',esc(t.received_by||'—'),
          `<div class="park-actions"><button class="btn light" type="button" data-history-print="${id}">Réimprimer</button></div>`]);
      }else{
        const units=items.map(x=>'<div class="park-unit"><b>'+esc(x.chassis)+'</b>'+esc(x.engine||'—')+'</div>').join('');
        rows.push([`<div>${ref}<small>${date(t.dispatched_at)}</small></div>`,
          '<div>'+units+'</div>',esc(t.created_by_name||'—'),
          `<div class="park-actions">
            <button class="btn light" type="button" data-edit="${id}">Modifier</button>
            <button class="btn light" type="button" data-cancel="${id}">Annuler</button>
            <button class="btn light" type="button" data-print="${id}">Imprimer</button>
            <button class="btn primary" type="button" data-receive="${id}">Confirmer la réception</button>
          </div>`]);
      }
    }
    $(prefix+'List').innerHTML=table(headings,rows,query?'Aucun transfert trouvé.':
      history?'Aucun transfert réceptionné pour le moment.':'Aucun transfert en attente de réception.');
  }
  $('pendingSearch').addEventListener('input',()=>renderList(false));
  $('parkHistorySearch').addEventListener('input',()=>renderList(true));
  function printSheet(transfer,blank=false,selectedLine=null){
    const sourceItems=blank?[{chassis:'',engine:'',capacity:'',_printNo:1}]:selectedLine?[selectedLine]:transferLines(transfer.id).map((x,i)=>({...x,_printNo:i+1}));
    // Each chassis gets two identical copies side by side on its own A4 landscape page.
    const items=sourceItems.flatMap(x=>[x,{...x}]);
    const now=new Date(),number=transfer?.transfer_number||('TR-VIERGE-'+now.getFullYear()+'-'+String(now.getTime()).slice(-5));
    // Date and heure are intentionally left blank for handwritten completion.
    const dateText='';
    const timeText='';
    const logoUrl=esc(new URL('assets/Bannière%20logos%20Hangcha%20et%20SBI.png',window.location.href).href);
    const cards=items.map((x,i)=>
      '<section class="half-card">'+
        '<div class="print-brand"><img src="'+logoUrl+'" alt="HANGCHA · SBI BENOUATAS INDUSTRIE"></div>'+
        '<div class="brand-caption">BENOUATAS INDUSTRIE · ALGÉRIE — DOCUMENT INTERNE DE TRANSFERT</div>'+
        '<h1>FICHE INDIVIDUELLE DE TRANSFERT</h1>'+
        '<div class="route">PARC PRODUCTION → PARC PRÉPARATION SORTIE</div>'+
        '<div class="meta"><div><b>N° DE TRANSFERT</b>'+esc(number)+'</div><div><b>DATE</b>'+esc(dateText)+'</div><div><b>HEURE</b>'+esc(timeText)+'</div></div>'+
        '<div class="unit-label">CHÂSSIS '+String(x._printNo||i+1).padStart(2,'0')+'</div>'+
        '<table><colgroup><col style="width:7%"><col style="width:24%"><col style="width:22%"><col style="width:13%"><col style="width:34%"></colgroup><thead><tr><th>N°</th><th>N° CHÂSSIS</th><th>TYPE DE MOTEUR</th><th>CAPACITÉ</th><th>TYPE DE MÂT</th></tr></thead><tbody><tr><td>'+String(x._printNo||i+1).padStart(2,'0')+'</td><td class="chassis">'+esc(x.chassis||'')+'</td><td>'+esc(x.engine||'')+'</td><td>'+esc(x.capacity||'')+'</td><td class="mast-checklist"><span>☐ DUPLEX 3M</span><span>☐ DUPLEX 4M</span>'+
        '<span>☐ DUPLEX 4.5M</span><span>☐ DUPLEX 6M</span><span>☐ TRIPLEX 4.3M</span><span>☐ TRIPLEX 4.5M</span><span>☐ TRIPLEX 6M</span></td></tr></tbody></table>'+
        '<div class="sign"><div><b>RESPONSABLE PARC PRODUCTION</b><span>Nom : __________________________</span><span>Signature :</span></div><div><b>RESPONSABLE PARC PRÉPARATION SORTIE</b><span>Nom : __________________________</span><span>Signature :</span></div></div>'+
        '<div class="note"><b>RÉSERVES À LA RÉCEPTION :</b></div>'+
        '<div class="foot">La signature confirme la réception de ce châssis, sous réserve des observations indiquées.</div>'+
      '</section>'
    );
    const pages=Array.from({length:Math.ceil(cards.length/2)},(_,p)=>
      '<div class="print-page">'+cards.slice(p*2,p*2+2).join('')+'</div>'
    ).join('');
    const w=window.open('','_blank','width=1100,height=800');
    if(!w){alert('Autorisez les fenêtres popup pour imprimer la fiche.');return}
    w.document.write('<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Fiches individuelles de transfert '+esc(number)+'</title><style>'+
      '@page{size:A4 portrait;margin:5mm}*{box-sizing:border-box}html,body{margin:0;padding:0}body{font-family:Arial,sans-serif;color:#172b3d;font-size:9px}'+
      '.print-page{width:100%;height:287mm;display:flex;flex-direction:column;break-after:page;page-break-after:always}.print-page:last-child{break-after:auto;page-break-after:auto}'+
      '.half-card{width:100%;height:143.5mm;min-height:143.5mm;flex:0 0 143.5mm;padding:2mm 3mm;display:flex;flex-direction:column;overflow:hidden;break-inside:avoid;page-break-inside:avoid;border-bottom:1px dashed #9aa9b8}'+
      '.half-card:last-child{border-bottom:0}.print-brand{height:24mm;flex:0 0 24mm;width:calc(100% + 6mm);margin-left:-3mm;margin-right:-3mm;padding:0 3mm 1mm;background:#fff;border-bottom:1mm solid #d71920;display:flex;align-items:center;justify-content:center;overflow:hidden}.print-brand img{display:block;width:100%;height:100%;max-width:100%;max-height:23mm;object-fit:contain;object-position:center}'+
      '.brand-caption{text-align:center;margin-top:3mm;color:#52677d;font-size:7px;font-weight:800;letter-spacing:.08em}'+
      'h1{text-align:center;color:#15345b;font-size:15px;line-height:1.1;margin:3mm 0 2mm}.route{text-align:center;color:#b4232d;font-weight:800;font-size:9px;margin-bottom:4mm}.meta{display:grid;grid-template-columns:1.2fr 1fr 1fr;gap:2mm;margin:2mm 0 4mm}.meta div{border:1px solid #cbd5df;padding:3mm 2mm;min-height:17mm;font-size:9px}.meta b{display:block;color:#607286;font-size:7px;margin-bottom:2mm}.unit-label{font-weight:800;color:#52677d;font-size:8px;margin:0 0 2mm}'+
      'table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:10px}th{background:#edf2f7;color:#15345b;text-align:left;font-weight:800;font-size:8px}th,td{border:1px solid #aebdca;padding:2mm 1.5mm;vertical-align:middle}td{height:24mm;font-size:9px}.chassis{font-weight:900;color:#15345b;font-size:11px}.mast-checklist{font-size:7px;line-height:1.45;font-weight:700}.mast-checklist span{display:block;white-space:nowrap}'+
      '.sign{display:grid;grid-template-columns:1fr 1fr;gap:2mm;margin-top:4mm;break-inside:avoid;page-break-inside:avoid}.sign div{border:1px solid #cbd5df;padding:3mm 2mm;height:38mm;font-size:8px;line-height:1.3}.sign b{display:block;color:#15345b;font-size:8px;margin-bottom:4mm}.sign span{display:block;margin-top:4mm}.note{margin-top:4mm;border:1px solid #cbd5df;padding:3mm 2mm;min-height:25mm;font-size:8px}'+
      '@media screen{body{background:#e8edf2}.print-page{width:210mm;height:287mm;margin:10px auto;background:#fff;box-shadow:0 1px 8px #0002}}'+
      '</style></head><body>'+pages+'</body></html>');
    w.document.close();
    setTimeout(()=>{
      try{w.focus();w.print()}
      catch(error){console.error('Erreur impression transfert:',error);w.print()}
    },600);
  }

  function resetEditor(){
    editingTransferId=null;entryLines=[];$('entryChassis').value='';$('entryEngine').value='';$('entryCapacity').value='';
    $('addChassisLine').textContent='+ Ajouter';delete $('addChassisLine').dataset.editIndex;
    $('createManualTransfer').textContent='Enregistrer et imprimer';
    $('prepareTitle').textContent='Préparer un transfert';
    $('exitEdit').hidden=true;
    updatePreview();
  }
  function editTransfer(id){
    const t=transfers.find(x=>x.id===id);
    if(!t||t.status!=='En attente de réception'){alert('Ce transfert ne peut plus être modifié.');return}
    if(busy)return;
    if(editingTransferId===id){showPanel('parkPrepare');$('exitEdit').focus();return}
    if((editingTransferId||entryLines.length||$('entryChassis').value.trim())&&
      !confirm('Remplacer la saisie en cours par le transfert '+t.transfer_number+' ?'))return;
    resetEditor();
    editingTransferId=id;
    showPanel('parkPrepare');
    $('prepareTitle').textContent='Modifier le transfert '+t.transfer_number;
    $('exitEdit').hidden=false;
    entryLines=transferLines(id).map(x=>({chassis:x.chassis,engine:x.engine||'',capacity:x.capacity||''}));
    $('createManualTransfer').textContent='Enregistrer les modifications';
    updatePreview();
    $('exitEdit').focus();
  }
  $('exitEdit').addEventListener('click',()=>{
    if(busy||!confirm('Quitter sans enregistrer les modifications ?'))return;
    resetEditor();showPanel('parkReceive');$('pendingSearch').focus();
  });
  async function createOrUpdateTransfer(){
    if(busy)return;
    const parsed=parseLines();
    if(parsed.errors.length){alert(parsed.errors.join('\n'));return}
    if(!parsed.items.length){alert('Saisissez au moins un numéro de châssis.');return}
    const existing=editingTransferId?transfers.find(x=>x.id===editingTransferId):null;
    if(editingTransferId&&(!existing||existing.status!=='En attente de réception')){alert('Ce transfert ne peut plus être modifié.');resetEditor();return}
    if(!confirm((existing?'Enregistrer les modifications du transfert ':'Enregistrer le transfert de ')+parsed.items.length+' châssis vers le Parc Préparation Sortie ?'))return;
    busy=true;updatePreview();
    try{
      const payload=parsed.items.map(x=>({chassis:x.chassis,engine:x.engine||null,capacity:x.capacity||null}));
      let result;
      if(existing)result=await supabaseClient.rpc('update_parc_transfer',{p_transfer_id:existing.id,p_items:payload});
      else result=await supabaseClient.rpc('create_parc_transfer',{p_items:payload,p_created_by_name:userName(),p_notes:null});
      if(result.error)throw result.error;
      resetEditor();$('pendingSearch').value='';showPanel('parkReceive');
      tabs.find(tab=>tab.getAttribute('aria-controls')==='parkReceive').focus();
      await load();
      if($('parkNotice').textContent){alert('Transfert enregistré. Actualisez les transferts pour retrouver sa fiche.');return}
      if(!existing){const latest=transfers[0];if(latest)printSheet(latest)}
    }catch(e){alert('Le transfert n’a pas été enregistré : '+(e.message||e))}
    finally{busy=false;updatePreview()}
  }
  async function cancelTransfer(id){
    if(busy)return;
    const t=transfers.find(x=>x.id===id);
    if(!t||t.status!=='En attente de réception'){alert('Ce transfert ne peut plus être annulé.');return}
    if(!confirm('Annuler définitivement le transfert '+t.transfer_number+' ? Aucun chariot ne sera ajouté au stock.'))return;
    busy=true;
    try{
      const {error}=await supabaseClient.rpc('cancel_parc_transfer',{p_transfer_id:id,p_cancelled_by:userName()});
      if(error)throw error;
      if(editingTransferId===id)resetEditor();
      await load();
    }catch(e){alert('Impossible d’annuler le transfert : '+(e.message||e))}
    finally{busy=false}
  }
  async function confirmReceipt(id){
    if(busy)return;
    const t=transfers.find(x=>x.id===id);
    if(!t||t.status!=='En attente de réception'){alert('Ce transfert est introuvable ou déjà réceptionné. Actualisez la page.');return}
    const receiver=prompt('Nom du responsable qui réceptionne les chariots :');
    if(receiver===null||!receiver.trim())return;
    if(!confirm('Confirmer la réception de '+transferLines(id).length+' chariot(s) du transfert '+t.transfer_number+' ?\n\nLes chariots seront automatiquement enregistrés avec :\nEmplacement : Préparation Sortie\nStatut : En stock\nQR ID : généré automatiquement'))return;
    busy=true;
    try{
      const {data,error}=await supabaseClient.rpc('receive_parc_transfer',{p_transfer_id:id,p_received_by:receiver.trim()});
      if(error)throw error;
      if(editingTransferId===id)resetEditor();
      await load();
      if($('parkNotice').textContent){alert('Réception enregistrée. Actualisez les transferts pour voir le détail.');return}
      const receivedLines=transferLines(id);
      const skipped=receivedLines.filter(x=>x.status==='Ignoré - Déjà présent dans SBI').length;
      alert(Number(data)+' chariot(s) enregistré(s) dans SBI, emplacement « Préparation Sortie ».\n'+skipped+' châssis ignoré(s) car déjà présent(s) dans SBI.');
    }catch(e){alert('La réception n’a pas été enregistrée : '+(e.message||e))}
    finally{busy=false}
  }
  async function addDirectChariot(){
    const button=$('addDirectChariot');
    if(busy||!button)return;
    let chassis=$('directChassis').value.trim().toUpperCase();
    if(chassis&&!chassis.startsWith('G'))chassis='G'+chassis;
    if(!chassis){alert('Saisissez le numéro de châssis.');$('directChassis').focus();return}
    const engine=$('directEngine').value||null;
    const capacity=$('directCapacity').value||null;
    const height=$('directHeight').value||null;
    const mast=$('directMast').value||null;
    busy=true;button.disabled=true;
    $('directChassisResult').textContent='Vérification du châssis dans SBI…';
    try{
      const {data:matches,error:checkError}=await supabaseClient
        .from('chariots')
        .select('qr_id,chassis,engine,stock,status')
        .ilike('chassis',chassis);
      if(checkError)throw checkError;
      const norm=value=>String(value||'').trim().toLocaleUpperCase('fr').replace(/\\s+/g,' ');
      const duplicate=(matches||[]).find(row=>norm(row.engine)===norm(engine));
      if(duplicate){
        $('directChassisResult').innerHTML='<span class="transfer-error">Châssis déjà présent dans SBI : '+esc(duplicate.chassis)+' · '+esc(duplicate.engine||'Moteur non renseigné')+' · QR ID '+esc(duplicate.qr_id||'—')+' · '+esc(duplicate.stock||'Emplacement inconnu')+'. Aucun ajout effectué.</span>';
        alert('Ce châssis avec ce moteur existe déjà dans SBI. Aucun ajout effectué.');
        return;
      }
      $('directChassisResult').textContent='Châssis non trouvé. Ajout automatique au stock…';
      const {data,error}=await supabaseClient.rpc('add_preparation_chariot',{
        p_chassis:chassis,
        p_engine:engine,
        p_capacity:capacity,
        p_lifting_height:height,
        p_mast_type:mast
      });
      if(error)throw error;
      const automaticColor=engine==='XINCHAI'&&capacity==='3T'?'Jaune':(engine==='XINCHAI'&&capacity==='3.8T'?'Orange':null);
      if(automaticColor){
        const {error:colorError}=await supabaseClient.from('chariots').update({color:automaticColor}).eq('qr_id',data);
        if(colorError)throw new Error('Chariot créé (QR ID '+data+'), mais la couleur '+automaticColor+' n’a pas pu être enregistrée : '+(colorError.message||colorError));
      }
      $('directChassis').value='';$('directEngine').value='';$('directCapacity').value='';$('directHeight').value='';$('directMast').value='';
      $('directChassisResult').innerHTML='<b class="transfer-pill done">Ajouté</b> '+esc(chassis)+' enregistré dans Préparation Sortie. QR ID : <b>'+esc(data)+'</b>.'+(automaticColor?' Couleur automatique : <b>'+esc(automaticColor)+'</b>.':'');
      alert('Chariot ajouté avec succès. QR ID : '+data+(automaticColor?'\nCouleur automatique : '+automaticColor:''));
    }catch(e){
      $('directChassisResult').innerHTML='<span class="transfer-error">'+esc(e.message||e)+'</span>';
      alert('Impossible d’ajouter le chariot : '+(e.message||e));
    }finally{busy=false;button.disabled=false}
  }
  $('addDirectChariot').addEventListener('click',addDirectChariot);
  $('directChassis').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();addDirectChariot()}});
  $('directHeight').addEventListener('change',()=>{const h=$('directHeight').value;const suggestion=(h==='3M'||h==='4M')?'DUPLEX':(['4.3M','4.5M','6M'].includes(h)?'TRIPLEX':'');if(suggestion&&!$('directMast').value)$('directMast').value=suggestion;});
  $('addChassisLine').addEventListener('click',addOrUpdateLine);
  // A newly focused chassis field always starts a clean record.
  // Keep the dropdown values only while the user is editing an existing row.
  $('entryChassis').addEventListener('focus',()=>{
    if($('addChassisLine').dataset.editIndex===undefined){
      $('entryEngine').value='';
      $('entryCapacity').value='';
    }
  });
  $('entryChassis').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();addOrUpdateLine()}});
  $('entryEngine').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();$('entryCapacity').focus()}});
  $('entryCapacity').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();addOrUpdateLine()}});
  $('manualPreview').addEventListener('click',e=>{
    const print=e.target.closest('[data-line-print]');if(print){const index=Number(print.dataset.linePrint);const item=entryLines[index];if(item)printSheet(null,false,{...item,_printNo:index+1});return}
    const edit=e.target.closest('[data-line-edit]');if(edit){editLine(Number(edit.dataset.lineEdit));return}
    const remove=e.target.closest('[data-line-remove]');if(remove){
      const index=Number(remove.dataset.lineRemove),button=$('addChassisLine'),editing=Number(button.dataset.editIndex);
      entryLines.splice(index,1);
      if(editing===index){
        delete button.dataset.editIndex;button.textContent='+ Ajouter';
        $('entryChassis').value='';$('entryEngine').value='';$('entryCapacity').value='';
      }else if(editing>index)button.dataset.editIndex=String(editing-1);
      updatePreview();
    }
  });
  $('printBlankTransfer').addEventListener('click',()=>printSheet(null,true));
  $('createManualTransfer').addEventListener('click',createOrUpdateTransfer);
  $('refreshTransfer').addEventListener('click',()=>{if(!busy)load()});
  $('pendingList').addEventListener('click',e=>{
    const edit=e.target.closest('[data-edit]');if(edit){editTransfer(edit.dataset.edit);return}
    const cancel=e.target.closest('[data-cancel]');if(cancel){cancelTransfer(cancel.dataset.cancel);return}
    const print=e.target.closest('[data-print]');if(print){const t=transfers.find(x=>x.id===print.dataset.print);if(t)printSheet(t);return}
    const receive=e.target.closest('[data-receive]');if(receive)confirmReceipt(receive.dataset.receive);
  });
  $('parkHistoryList').addEventListener('click',e=>{const print=e.target.closest('[data-history-print]');if(!print)return;const t=transfers.find(x=>x.id===print.dataset.historyPrint);if(t)printSheet(t)});
  updatePreview();
  await load();
}
