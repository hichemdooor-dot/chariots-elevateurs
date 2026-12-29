// Fleet page only. Use the shared session, data, permission and row-action helpers.
// Only the PDF action needs these two libraries on the fleet page.
let fleetPdfLibraries;
function loadFleetPdfLibraries(){
  function load(src){
    return new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.onload=resolve;
      script.onerror=reject;
      script.src=src;
      document.head.appendChild(script);
    });
  }
  if(!fleetPdfLibraries){
    fleetPdfLibraries=load('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js')
      .then(()=>load('https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js'))
      .catch(()=>{fleetPdfLibraries=null});
  }
  return fleetPdfLibraries;
}

// Build the fleet controls before the session request. Only the authenticated
// page task below can read records or enable global search and exports.
function prepareChariotsPage(){
  const initialSearch=new URLSearchParams(window.location.search).get('search')||'';
  const searchEl=$('#search');
  if(searchEl)searchEl.value='';
  setupSbiFleetDirectoryToolbar(searchEl);
  // Keep the dashboard-style global search in the top toolbar and add a
  // separate local search dedicated to filtering rows in this table.
  const tableSearch=document.createElement('input');
  tableSearch.type='search';
  tableSearch.id='tableSearch';
  tableSearch.className='search sbi-fleet-secondary-search';
  tableSearch.placeholder='Rechercher dans le tableau : châssis, moteur, client...';
  tableSearch.autocomplete='off';
  tableSearch.value=initialSearch;
  const tableSearchWrap=document.createElement('div');
  tableSearchWrap.className='sbi-fleet-table-search-wrap';
  tableSearchWrap.style.cssText='width:100%;margin:12px 0 10px;';
  tableSearchWrap.appendChild(tableSearch);
  const countRow=$('#count')?.parentElement;
  if(countRow)countRow.parentElement.insertBefore(tableSearchWrap,countRow);
  addSbiExtraOptionsFilter('.sbi-filter-content .filter-grid','extraOptionsFilter');
  sbiFleetQuickFilters();
  window.SbiFirst?.parc([]);
  searchEl.closest('.dashboard-search-shell').inert=true;
  $('#sbiFleetExportBtn').disabled=true;
  const pdfButton=$('[data-sbi-fleet-export="pdf"]');
  pdfButton.addEventListener('click',async event=>{
    if(window.jspdf?.jsPDF)return;
    event.stopPropagation();
    pdfButton.disabled=true;
    try{
      await loadFleetPdfLibraries();
      $('#sbiFleetExportMenu').hidden=true;
      $('#sbiFleetExportBtn').setAttribute('aria-expanded','false');
      await exportChariotsPDF();
    }finally{pdfButton.disabled=false}
  });
}

function startFleetDirectory(){
  const tableSearch=$('#tableSearch'),list=$('#list');
  const fields=[
    ['engineFilter','engine','Moteur : Tous'],
    ['capacityFilter','capacity','Capacité : Toutes'],
    ['mastFilter','mast_type','Mât : Tous'],
    ['heightFilter','lifting_height','Hauteur : Toutes']
  ];
  const stockFilter=$('#stockFilter');
  let fleetReady=hydrateCachedChariots()&&CHARIOTS.length>0;
  DELIVERY_PLANS=readCachedDeliveryPlans();
  let plansReady=DELIVERY_PLANS.length>0;
  const pageSize=10;
  let currentPage=1;
  function showFleet(){
    fleetReady=true;
    $('#search').closest('.dashboard-search-shell').inert=false;
    $('#sbiFleetExportBtn').disabled=false;
    fields.forEach(([id,k,label])=>{
      const e=$('#'+id);
      if(!e)return;
      const old=e.value;
      let vals;
      if(id==='capacityFilter')vals=['2.5T','3T','3.8T','3.5T (TT)','5T','7T','10T','12T'];
      else vals=[...new Set(CHARIOTS.map(c=>String(c[k]||'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
      e.innerHTML=`<option value="">${label}</option>`+vals.map(v=>`<option value="${esc(v)}">${esc(v)}</option>`).join('');
      if(vals.includes(old))e.value=old;
    });
    render();
  }
  function stockKey(value){return normalizeStatus(value).replace(/[\s_-]/g,'')}
  function updateActiveFilterCount(){
    const active=[tableSearch.value.trim(),$('#statusFilter')?.value,stockFilter?.value,$('#engineFilter')?.value,$('#capacityFilter')?.value,$('#mastFilter')?.value,$('#heightFilter')?.value,$('#extraOptionsFilter')?.value].filter(Boolean).length;
    const badge=$('#sbiActiveFilterCount');
    if(badge)badge.textContent=active+' filtre actif'+(active===1?'':'s');
    const toolbarCount=$('#sbiFleetFilterCount');if(toolbarCount)toolbarCount.textContent=String(active);
  }
  function render(){
    if(!fleetReady)return;
    let rows=CHARIOTS;
    const sf=$('#statusFilter')?.value||'';
    if(sf==='planned'&&!plansReady){
      $('#count').textContent='';
      list.setAttribute('aria-busy','true');
      list.innerHTML='<div class="sub">Mise à jour du planning…</div>';
      return;
    }
    list.setAttribute('aria-busy','false');
    const stock=stockFilter?.value||'';
    if(sf==='stock')rows=rows.filter(isStock);
    if(sf==='planned'){
      const today=localISODateGlobal();
      const bookings=new Set(DELIVERY_PLANS.filter(p=>p.date>=today).map(p=>String(p.qr)));
      rows=rows.filter(c=>!isDelivered(c)&&bookings.has(String(c.qr_id)));
    }
    if(sf==='showroom')rows=rows.filter(c=>!isDelivered(c)&&/^(stock )?showroom( |$)/.test(normalizeStatus(c.stock)));
    if(sf==='incomplete')rows=rows.filter(sbiIncompleteRecord);
    if(sf==='issues')rows=rows.filter(c=>sbiOpenIssues(c).length);
    if(sf==='month')rows=rows.filter(c=>isDelivered(c)&&String(c.delivery_date||'').startsWith(localISODateGlobal().slice(0,7)));
    if(sf==='delivered')rows=rows.filter(isDelivered);
    if(sf==='reserved')rows=rows.filter(c=>normalizeStatus(c.status)==='reserve');
    if(sf==='modification')rows=rows.filter(c=>normalizeStatus(c.status)==='modification production');
    if(sf==='preparation')rows=rows.filter(c=>normalizeStatus(c.status)==='preparation livraison');
    if(sf==='ready')rows=rows.filter(c=>normalizeStatus(c.status)==='pret a livrer');
    if(stock)rows=rows.filter(c=>stockKey(c.stock)===stockKey(stock));
    const q=tableSearch.value.trim().toLowerCase();
    const values=fields.map(([id,key])=>[key,norm($('#'+id).value)]).filter(([,value])=>value);
    const option=$('#extraOptionsFilter').value;
    rows=rows.filter(c=>{
      if(!values.every(([key,value])=>norm(c[key])===value))return false;
      if(option&&!getSbiExtraOptions(c.qr_id).includes(option))return false;
      if(!q)return true;
      return [c.qr_id,c.chassis,c.serial_number,c.engine,c.client,c.capacity,c.color,...getSbiExtraOptions(c.qr_id)]
        .some(v=>String(v??'').toLowerCase().includes(q));
    });
    const [key,order]=$('#sortFilter').value.split('_');
    const collator=new Intl.Collator('fr',{numeric:true,sensitivity:'base'});
    const sortValue=c=>{
      if(key==='updated')return Date.parse(c.updated_at||c.created_at)||0;
      if(key==='created')return Date.parse(c.created_at)||0;
      if(key==='chassis')return chariotReference(c);
      return c[key]??'';
    };
    const direction=order==='desc'?-1:1;
    rows.sort((a,b)=>{
      const left=sortValue(a),right=sortValue(b);
      return direction*(key==='created'||key==='updated'?left-right:collator.compare(left,right));
    });
    $('#count').textContent=rows.length+' chariot'+(rows.length!==1?'s':'');
    updateActiveFilterCount();
    const totalPages=Math.max(1,Math.ceil(rows.length/pageSize));
    currentPage=Math.min(Math.max(1,currentPage),totalPages);
    const start=(currentPage-1)*pageSize;
    const pageRows=rows.slice(start,start+pageSize);
    const rangeText=rows.length?'Affichage '+(start+1)+'–'+Math.min(start+pageSize,rows.length)+' sur '+rows.length+' chariots':'';
    const pagination=rows.length>pageSize ? '<nav class="chariot-pagination" aria-label="Pagination des chariots"><span class="chariot-pagination-range">'+rangeText+'</span><div class="chariot-pagination-controls"><button type="button" class="btn light chariot-page-btn" data-page="'+(currentPage-1)+'" '+(currentPage===1?'disabled':'')+'>‹ Précédent</button><span class="chariot-page-number">Page '+currentPage+' / '+totalPages+'</span><button type="button" class="btn light chariot-page-btn" data-page="'+(currentPage+1)+'" '+(currentPage===totalPages?'disabled':'')+'>Suivant ›</button></div></nav>' : '';
    const left=list.querySelector('.sbi-fleet-table-wrap')?.scrollLeft;
    $('#list').innerHTML=(pageRows.length?renderChariotTable(pageRows,'',pageSize):'<div class="empty">Aucun résultat.</div>')+pagination;
    applySbiFleetColumnVisibility($('#list'));
    window.SbiFirst?.parc(pageRows);
    if(left&&pageRows.length&&matchMedia('(max-width: 800px)').matches){
      list.querySelector('.sbi-fleet-table-wrap').scrollLeft=left;
    }
    list.querySelectorAll('[data-page]').forEach(button=>{
      button.onclick=()=>{
        const next=Number(button.dataset.page);
        if(!Number.isFinite(next)||next<1||next>totalPages||next===currentPage)return;
        currentPage=next;
        render();
        const headerHeight=document.querySelector('.ip-bar-top')?.offsetHeight||0;
        list.style.scrollMarginTop=(headerHeight+12)+'px';
        list.scrollIntoView({block:'start',behavior:'instant'});
      };
    });
  }
  const filters=document.querySelectorAll('.sbi-filter-content select');
  function filterChanged(){
    currentPage=1;
    render();
  }
  for(const field of filters)field.addEventListener('change',filterChanged);
  $('#sortFilter').addEventListener('change',filterChanged);
  tableSearch.addEventListener('input',filterChanged);
  $('#clearFilters').onclick=()=>{
    for(const field of filters)field.value='';
    tableSearch.value='';
    $('#statusFilter').dispatchEvent(new Event('change'));
  };
  // Cached cards are usable immediately. A slow schedule must not delay the fleet.
  if(fleetReady)showFleet();
  async function refreshPlans(){
    try{await loadDeliveryPlans()}catch{DELIVERY_PLANS=readCachedDeliveryPlans()}
    plansReady=true;
  }
  async function refresh(){
    await Promise.all([loadChariots(),refreshPlans()]);
    showFleet();
  }
  // Shared edit dialogs and row actions use these entry points after a save.
  // Refresh in place so the user's filters, scroll position and listeners survive.
  window.__SBI_CHARIOT_LIST_REFRESH=refresh;
  window.chariotsPage=async()=>{if(await session())await refresh()};
  loadChariots().then(showFleet,error=>{
    console.warn('Actualisation du parc impossible',error);
    if(fleetReady)return;
    list.setAttribute('aria-busy','false');
    list.innerHTML='<div class="fleet-load-error" role="alert">Parc indisponible. Vérifiez votre connexion. <button type="button" class="btn light">Réessayer</button></div>';
    list.querySelector('button').onclick=()=>location.reload();
  });
  Promise.all([refreshPlans(),loadSbiExtraOptions()]).then(()=>{
    if(fleetReady)render();
  });
  function highlightCard(qr,message=''){
    const el=document.querySelector(`[data-card-id="${CSS.escape(String(qr))}"]`);
    if(!el)return;
    el.classList.add('sbi-live-highlight');
    setTimeout(()=>el.classList.remove('sbi-live-highlight'),3000);
    if(message)toastCardUpdate(qr,message);
  }
  startSbiRealtime(async evt=>{
    if(document.visibilityState==='hidden')return;
    const before=new Map(CHARIOTS.map(c=>[String(c.qr_id),String(c.updated_at||'')]));
    try{
      await refresh();
      const qr=evt?.payload?.new?.qr_id||evt?.payload?.old?.qr_id||'';
      const changed=qr?String(before.get(String(qr))||'')!==String(CHARIOTS.find(c=>String(c.qr_id)===String(qr))?.updated_at||''):true;
      if(evt?.table==='chariots')highlightCard(qr,changed?'Mise à jour':'');
    }catch(e){console.warn('Actualisation temps réel chariots/planning',e)}
  },['chariots','maintenance']);
  window.__SBI_CHARIOTS_LIVE_TIMER=window.__SBI_CHARIOTS_LIVE_TIMER||setInterval(async()=>{
    if(document.visibilityState==='hidden')return;
    try{await refresh()}catch(e){console.warn('Actualisation du parc différée',e)}
  },30000);
}
