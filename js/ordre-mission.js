'use strict';
initPage(function missionPage(){
  const byId=id=>document.getElementById(id);
  const form=byId('omForm'), historyBox=byId('omHistory'), list=byId('omHistoryList');
  const sheet=byId('omPreview').firstElementChild, picture=sheet.querySelector('img');
  const orders=()=>supabaseClient.from('sbi_mission_orders');
  const uid=currentUser.id;
  const read=()=>Object.fromEntries([...new FormData(form)].map(([k,v])=>[k,v.trim()]));
  const stamp=()=>JSON.stringify(read());
  const dateFR=value=>value.split('-').reverse().join('/');
  let editing=null, baseline='', saving=false, paperTask, page=0, sequence=0;
  function status(message='',error=false){
    byId('omStatus').textContent=message;
    byId('omStatus').classList.toggle('error',error);
  }
  function render(){
    const data=read();
    for(const field of sheet.querySelectorAll('[data-out]')){
      const key=field.dataset.out, value=data[key];
      field.textContent=!value?'…………':(['departure','issued'].includes(key)?dateFR(value):value);
    }
    fit();
  }
  function fit(){
    if(!sheet.clientWidth)return;
    const body=sheet.querySelector('.om-body');
    let size=100;
    body.style.fontSize='100%';
    while(body.offsetHeight>sheet.clientHeight*.73 && size>55){
      size-=3;
      body.style.fontSize=size+'%';
    }
  }
  let referenceRequest=0;
  async function suggestReference(ticket,year){
    const field=form.elements.reference;
    const current=()=>ticket===referenceRequest&&!editing&&!saving&&!field.value;
    try{
      let highest=0;
      for(let offset=0;current();offset+=500){
        const {data,error}=await orders().select('reference').eq('user_id',uid)
          .like('reference','%/'+year).order('reference').range(offset,offset+499);
        if(error)throw error;
        if(!current())return;
        for(const {reference} of data){
          const match=reference.match(/^(\d+)\s*\/\d{4}$/);
          if(match&&Number.isSafeInteger(Number(match[1])))highest=Math.max(highest,Number(match[1]));
        }
        if(data.length<500)break;
      }
      if(!current())return;
      field.value=String(highest+1).padStart(3,'0')+' /'+year;
      baseline=JSON.stringify({...JSON.parse(baseline),reference:field.value});
      render();
    }catch{
      if(current())status('Numérotation indisponible. Saisissez la référence manuellement.',true);
    }
  }
  function fill(values={},row=null){
    window.sbiDraftBoundary?.();
    const date=new Date(), today=new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,10);
    const defaults={structure:'Service Commercial',returnText:'Fin de la Mission',place:'BBA',issued:today,departure:today};
    for(const input of form.querySelectorAll('input,textarea')){
      input.value=values[input.name]??defaults[input.name]??'';
      input.setCustomValidity('');
    }
    editing=row;
    byId('omMode').textContent=row?'Modification · '+row.reference:'Nouvel ordre';
    byId('omSave').textContent=row?'Enregistrer les modifications':'Enregistrer';
    status();
    render();
    baseline=stamp();
    ++referenceRequest;
    if(!row&&!form.elements.reference.value)suggestReference(referenceRequest,Math.max(2027,date.getFullYear()));
  }
  function changeAllowed(){
    return !saving && (stamp()===baseline||confirm('Quitter cet ordre sans enregistrer les modifications ?'));
  }
  function browse(open){
    historyBox.hidden=!open;
    byId('omBrowse').setAttribute('aria-expanded',String(open));
    if(open){byId('omSearch').value='';loadHistory()}
  }
  function openRow(row,copy){
    if(!changeAllowed())return;
    fill({...row.details,reference:copy?'':row.reference},copy?null:row);
    browse(false);
    form.elements.reference.focus();
  }
  function addRow(row){
    const item=document.createElement('div'), text=document.createElement('div'), info=document.createElement('small');
    item.className='om-row';
    const d=row.details;
    text.textContent=[row.reference,d.surname,d.given].filter(Boolean).join(' · ');
    info.textContent=[d.destination,dateFR(String(d.departure||''))].filter(Boolean).join(' · ');
    text.append(info);
    item.append(text);
    for(const copy of [false,true]){
      const button=document.createElement('button');
      button.textContent=copy?'Dupliquer':'Modifier';
      button.onclick=()=>openRow(row,copy);
      item.append(button);
    }
    list.append(item);
  }
  async function loadHistory(append=false){
    const ticket=++sequence;
    const start=append?page:0;
    byId('omMore').hidden=true;
    if(!append)list.textContent='Chargement…';
    try{
      const term=byId('omSearch').value.trim().replace(/[^\p{L}\p{N} /-]/gu,'').slice(0,70);
      let query=orders().select('id,reference,details,revision').eq('user_id',uid);
      if(term)query=query.or(['reference','details->>surname','details->>given','details->>destination'].map(k=>k+'.ilike.*'+term+'*').join(','));
      const {data,error}=await query.order('edited_at',{ascending:false}).order('id').range(start,start+20);
      if(ticket!==sequence)return;
      if(error)throw error;
      if(!append)list.replaceChildren();
      data.slice(0,20).forEach(addRow);
      if(!list.childElementCount)list.textContent='Aucun ordre trouvé.';
      page=start+20;
      byId('omMore').hidden=data.length<=20;
    }catch{
      if(ticket===sequence)list.textContent='Impossible de charger les ordres. Vérifiez votre connexion puis rouvrez « Mes ordres ».';
    }
  }
  function valid(){
    for(const input of form.querySelectorAll('[required]')){
      input.setCustomValidity(input.value.trim()?'':'Veuillez remplir ce champ.');
    }
    return form.reportValidity();
  }
  form.oninput=e=>{if(e.target===form.elements.reference)++referenceRequest;e.target.setCustomValidity('');render();status()};
  form.onchange=render;
  form.onsubmit=async event=>{
    event.preventDefault();
    if(saving||!valid())return;
    const {reference,...details}=read(), sent=stamp();
    const receipt=window.sbiDraftCheckpoint?.(form.id);
    saving=byId('omSave').disabled=true;
    status('Enregistrement…');
    try{
      const write=editing
        ?orders().update({reference,details,revision:editing.revision+1,edited_at:new Date().toISOString()})
          .eq('id',editing.id).eq('user_id',uid).eq('revision',editing.revision)
        :orders().insert({reference,details});
      const {data,error}=await write.select('id,reference,revision').maybeSingle();
      if(error)throw error;
      if(!data){
        editing=null;
        byId('omMode').textContent='Copie non enregistrée';
        byId('omSave').textContent='Enregistrer une copie';
        return status('Cet ordre a été modifié ailleurs. Rouvrez-le dans « Mes ordres » ou utilisez une nouvelle référence pour une copie.',true);
      }
      editing=data;
      baseline=sent;
      byId('omMode').textContent='Modification · '+reference;
      byId('omSave').textContent='Enregistrer les modifications';
      if(stamp()===sent)window.sbiDraftComplete?.(receipt);
      status(stamp()===sent?'Ordre '+reference+' enregistré.':'Ordre enregistré. Les dernières modifications restent à enregistrer.');
      if(!historyBox.hidden)loadHistory();
    }catch(error){
      status(error.code==='23505'?'Cette référence existe déjà. Ouvrez-la dans « Mes ordres » ou choisissez une autre référence.':'Enregistrement non confirmé. Vérifiez « Mes ordres » et votre connexion avant de réessayer.',true);
    }finally{saving=byId('omSave').disabled=false}
  };
  function paper(){
    if(paperTask)return paperTask;
    byId('omPaper').textContent='Chargement de l’en-tête…';
    paperTask=(async()=>{
      const {data,error}=await supabaseClient.from('sbi_mission_stationery').select('jpeg_base64').eq('id',1).single();
      if(error||!data?.jpeg_base64)throw Error();
      picture.src='data:image/jpeg;base64,'+data.jpeg_base64;
      await picture.decode();
      byId('omPaper').textContent='Deux exemplaires sont préparés. Laissez « Copies » sur 1.';
      return true;
    })().catch(()=>{
      byId('omPaper').textContent='En-tête indisponible. Vérifiez la connexion et réessayez avec « Imprimer ».';
      paperTask=null;
      return false;
    });
    return paperTask;
  }
  function copies(){
    if(!picture.naturalWidth)return;
    render();
    byId('omPrint').replaceChildren(sheet.cloneNode(true),sheet.cloneNode(true));
  }
  window.addEventListener('beforeprint',copies);
  byId('omPrintBtn').onclick=async()=>{
    if(!valid())return;
    byId('omPrintBtn').disabled=true;
    try{
      if(!await paper())throw Error();
      copies();
      await Promise.all([...byId('omPrint').querySelectorAll('img')].map(img=>img.decode()));
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      const cap=window.Capacitor;
      if(cap?.isNativePlatform?.()&&cap.Plugins?.SbiDocuments)await cap.Plugins.SbiDocuments.print();
      else window.print();
    }catch{status('Impression impossible. Vérifiez l’en-tête et réessayez.',true)}
    finally{byId('omPrintBtn').disabled=false}
  };
  byId('omBrowse').onclick=()=>browse(historyBox.hidden);
  byId('omMore').onclick=()=>loadHistory(true);
  byId('omNew').onclick=()=>{if(changeAllowed()){fill();browse(false);form.elements.reference.focus()}};
  let timer;
  byId('omSearch').oninput=()=>{++sequence;clearTimeout(timer);timer=setTimeout(()=>loadHistory(),250)};
  // A restored draft must never silently replace the order open behind the dialog.
  let beforeDraft;
  document.addEventListener('click',e=>{
    if(e.target.closest('#sbiDraftButton'))beforeDraft=stamp();
  },true);
  document.addEventListener('close',e=>{
    if(e.target.matches('dialog.sbi-draft-ui')&&beforeDraft!==undefined&&stamp()!==beforeDraft){
      ++referenceRequest;
      editing=null;byId('omMode').textContent='Brouillon';
      byId('omSave').textContent='Enregistrer';
      render();
    }
  },true);
  let values={};
  if(new URLSearchParams(location.search).get('source')==='planning'){
    try{
      const key='sbi:mission:'+uid;
      values=JSON.parse(sessionStorage.getItem(key)||'{}');
      sessionStorage.removeItem(key);
    }catch{values={}}
  }
  byId('om').hidden=false;
  fill(values);
  paper();
  new ResizeObserver(fit).observe(sheet);
});
