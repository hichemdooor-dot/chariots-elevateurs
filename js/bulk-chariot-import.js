/* SBI mobile bulk import — isolated from the standard single-chariot form. */
(()=> {
  const $=s=>document.querySelector(s);
  const fields=['stock','client','chassis','serial_number','capacity','color','engine','engine_number','lifting_height','fork_dimension','mast_type','tire_type','delivery_date','observations'];
  const labels={stock:'Stock',client:'Client',chassis:'N° châssis',serial_number:'N° de série',color:'Couleur',engine:'Type moteur',engine_number:'N° moteur',capacity:'Capacité',lifting_height:'Hauteur',fork_dimension:'Fourche',mast_type:'Type de mât',tire_type:'Type de pneu',delivery_date:'Date livraison',observations:'Observations'};
  const required=['chassis','color','engine','capacity'];
  const choices={stock:['STOCK1','STOCK2','SHOWROOM','FABRICATION'],color:['Jaune','Orange','Rouge','Vert','Gris'],engine:['ISUZU','MITSUBISHI','XINCHAI','YANMAR','CUMMINS','GPL','ÉLECTRIQUE','GERBEUR ÉLECTRIQUE','GERBEUR MAIN CENTRE','TRANSPALETTE'],capacity:['1.5T','2T','1.8T','2.5T','3T','3.8T','4T','3.5T (TT)','5T','7T','10T','12T'],lifting_height:['3M','3.5M','4M','4.3M','4.5M','6M','18M'],fork_dimension:['0,92 m','1,07 m','1,2 m','1,5 m','2 m','2.5 m','Autre'],mast_type:['DUPLEX','TRIPLEX'],tire_type:['PNEUMATIQUE','PNEU PLEIN']};
  const capacityEngineChoices=SBI_STANDARD_ENGINE_CAPACITY_CHOICES;
  const isHandlingEquipment=isSbiHandlingEquipment;
  let importing=false;
  let ocrWorker=null,ocrCandidate=null;
  const ocrFields=['chassis','engine','engine_number','capacity','color','lifting_height','fork_dimension','mast_type','tire_type'];
  const ocrLabels={chassis:'N° châssis',engine:'Type moteur',engine_number:'N° moteur',capacity:'Capacité',color:'Couleur',lifting_height:'Hauteur',fork_dimension:'Fourche',mast_type:'Type de mât',tire_type:'Type de pneu'};
  const ocrStatus=$('#sbiOcrStatus'),ocrBox=$('#sbiOcrFields'),ocrAdd=$('#sbiOcrAdd');
  const setOcrStatus=(s,error=false)=>{if(ocrStatus){ocrStatus.textContent=s;ocrStatus.classList.toggle('error',error)}};
  function loadTesseract(){return new Promise((resolve,reject)=>{if(window.Tesseract)return resolve(window.Tesseract);const s=document.createElement('script');s.src='https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';s.onload=()=>resolve(window.Tesseract);s.onerror=()=>reject(new Error('Impossible de charger Tesseract.js. Vérifiez votre connexion Internet.'));document.head.appendChild(s)})}
  function preprocessImage(file){
    return new Promise((resolve,reject)=>{
      const image=new Image(),url=URL.createObjectURL(file);
      image.onload=()=>{
        try{
          const scale=Math.min(2.5,2400/Math.max(image.naturalWidth,image.naturalHeight));
          const canvas=document.createElement('canvas');
          canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));
          canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
          const ctx=canvas.getContext('2d',{willReadFrequently:true});
          ctx.drawImage(image,0,0,canvas.width,canvas.height);
          const frame=ctx.getImageData(0,0,canvas.width,canvas.height),d=frame.data;
          let sum=0;for(let i=0;i<d.length;i+=4){const y=.299*d[i]+.587*d[i+1]+.114*d[i+2];sum+=y}
          const mean=sum/(d.length/4),threshold=Math.max(105,Math.min(205,mean*.88));
          for(let i=0;i<d.length;i+=4){
            const y=.299*d[i]+.587*d[i+1]+.114*d[i+2];
            const v=y>threshold?255:0;
            d[i]=d[i+1]=d[i+2]=v;
          }
          ctx.putImageData(frame,0,0);
          URL.revokeObjectURL(url);
          resolve(canvas);
        }catch(e){URL.revokeObjectURL(url);reject(e)}
      };
      image.onerror=()=>{URL.revokeObjectURL(url);reject(new Error('Image illisible.'))};
      image.src=url;
    });
  }
  function guessOcrFields(text,codeText){
    const result={},lines=(text+'\n'+codeText).split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
    const patterns={
      chassis:/(?:chassis|ch[aâ]ssis|ch[aâ]ss|frame)\s*[:#-]?\s*([A-Z0-9-]{5,})/i,
      engine_number:/(?:n[°o]?\s*moteur|engine\s*(?:no|number)|motor\s*(?:no|number))\s*[:#-]?\s*([A-Z0-9-]{3,})/i,
      capacity:/(?:capacit[eé]|capacity)\s*[:#-]?\s*(2\.5|3\.5|3\.8|4|3|5|7|10|12)\s*T?/i,
      lifting_height:/(?:hauteur|height)\s*[:#-]?\s*(18|3\.5|4\.3|4\.5|3|4|6)\s*M?/i
    };
    Object.entries(patterns).forEach(([k,re])=>{for(const line of lines){const m=line.match(re);if(m){result[k]=m[1].toUpperCase();break}}});
    if(result.capacity)result.capacity+='T';
    if(result.lifting_height)result.lifting_height+='M';
    const codeLines=codeText.split(/\r?\n/).map(x=>x.trim()).filter(x=>/[A-Z0-9]{5,}/i.test(x));
    if(!result.chassis&&codeLines.length)result.chassis=codeLines[0].replace(/[^A-Z0-9-]/gi,'').toUpperCase();
    if(!result.engine_number&&codeLines.length>1)result.engine_number=codeLines[1].replace(/[^A-Z0-9-]/gi,'').toUpperCase();
    for(const line of lines){
      const u=line.toUpperCase();
      if(!result.engine){const e=['GERBEUR MAIN CENTRE','GERBEUR ELECTRIQUE','GERBEUR ÉLECTRIQUE','TRANSPALETTE','ISUZU','MITSUBISHI','XINCHAI','YANMAR','CUMMINS'].find(x=>u.includes(x));if(e)result.engine=e}
      if(!result.color){const c=['JAUNE','ORANGE','ROUGE','VERT','GRIS'].find(x=>u.includes(x));if(c)result.color=c[0]+c.slice(1).toLowerCase()}
      if(!result.tire_type){if(u.includes('PNEUMATIQUE'))result.tire_type='PNEUMATIQUE';else if(u.includes('PNEU PLEIN'))result.tire_type='PNEU PLEIN'}
      if(!result.mast_type){if(u.includes('TRIPLEX'))result.mast_type='TRIPLEX';else if(u.includes('DUPLEX'))result.mast_type='DUPLEX'}
    }
    return result;
  }
  function renderOcrFields(values){
    ocrCandidate={...values};ocrBox.hidden=false;ocrAdd.hidden=false;
    ocrBox.innerHTML=ocrFields.map(k=>{
      const value=String(values[k]||'').replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;');
      return '<label>'+ocrLabels[k]+'<input data-ocr-key="'+k+'" value="'+value+'" placeholder="À compléter"></label>';
    }).join('');
    ocrBox.querySelectorAll('[data-ocr-key]').forEach(el=>el.addEventListener('input',()=>{ocrCandidate[el.dataset.ocrKey]=el.value;ocrAdd.disabled=false}));
    ocrAdd.disabled=false;
  }
  async function runOcr(file){
    const raw=$('#sbiOcrText');
    raw.hidden=true;raw.open=false;
    ocrCandidate=null;ocrAdd.hidden=true;ocrAdd.disabled=true;ocrBox.hidden=true;
    try{
      setOcrStatus('Préparation de la photo…');
      const T=await loadTesseract();
      if(!ocrWorker)ocrWorker=await T.createWorker('eng');
      const processed=await preprocessImage(file);
      await ocrWorker.setParameters({tessedit_pageseg_mode:T.PSM.AUTO});
      setOcrStatus('Lecture du texte et des repères…');
      const full=await ocrWorker.recognize(processed);
      await ocrWorker.setParameters({tessedit_char_whitelist:'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-./',tessedit_pageseg_mode:T.PSM.SPARSE_TEXT});
      const codes=await ocrWorker.recognize(processed);
      await ocrWorker.setParameters({tessedit_char_whitelist:'',tessedit_pageseg_mode:T.PSM.AUTO});
      const text=full.data.text||'',codeText=codes.data.text||'';
      if(!text.trim()&&!codeText.trim())throw new Error('Aucun texte détecté. Essayez une photo plus nette, cadrée et bien éclairée.');
      const confidence=Math.round(Number(full.data.confidence||0));
      renderOcrFields(guessOcrFields(text,codeText));
      raw.querySelector('div').textContent=text||codeText;
      raw.hidden=false;
      setOcrStatus('Confiance globale : '+confidence+' %. Vérifiez surtout les chiffres et les lettres manuscrites.');
    }catch(e){ocrCandidate=null;setOcrStatus(e.message||String(e),true)}
  }
  const norm=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
  const aliases={chassis:['chassis','numerochassis','nchassis'],serial_number:['numeroserie','nserie','serialnumber'],color:['couleur','color'],engine:['typemoteur','moteur','engine'],engine_number:['numeromoteur','nmoteur','enginenumber'],capacity:['capacite','capacity'],lifting_height:['hauteurdelevage','hauteur','liftingheight'],fork_dimension:['fourche','dimensionfourche','forkdimension'],mast_type:['typ demat','typem at','typem at','typemat','masttype'],tire_type:['typedepneu','pneu','tiretype'],client:['client'],stock:['stock'],delivery_date:['datedelivraison','deliverydate'],observations:['observations','remarques'],qr_id:['qrid']};
  function mapRows(matrix){
    if(!matrix.length)return [];
    const header=matrix[0].map(norm);
    const map={};
    Object.entries(aliases).forEach(([key,names])=>{const i=header.findIndex(h=>[norm(key),...names.map(norm)].includes(h));if(i>=0)map[key]=i});
    if((map.chassis===undefined&&map.serial_number===undefined)||map.engine===undefined)throw new Error('Colonnes obligatoires introuvables. Le fichier doit contenir au minimum un châssis ou un numéro de série et le type moteur.');
    return matrix.slice(1).filter(r=>r.some(v=>String(v??'').trim())).map((r,i)=>{
      const p={};fields.forEach(k=>{const v=map[k]===undefined?'':r[map[k]];p[k]=v==null?'':String(v).trim();if(k==='delivery_date'&&!p[k])p[k]=null});
      p.chassis=normalizeSbiChassis(p.chassis);p.engine=p.engine.toUpperCase();p.client=p.client.toUpperCase();const oldForkParts=String(p.fork_dimension||'').match(/^(.*?)\s*\(longueur\)\s*·\s*(.*?)\s*\(écartement\)$/i);p.fork_dimension=oldForkParts?oldForkParts[1].trim():String(p.fork_dimension||'').replace(/\s*\((?:longueur|écartement)\)\s*$/i,'').trim();
      p.status=p.client?'Réservé':'En stock';p.stock=p.stock||'STOCK1';
      if(['GERBEUR ÉLECTRIQUE','GERBEUR MAIN CENTRE','TRANSPALETTE'].includes(p.engine)){p.engine_number='';p.fork_dimension='';p.mast_type='';p.tire_type='';if(p.engine==='TRANSPALETTE')p.lifting_height='';}
      return {sourceRow:i+2,p};
    });
  }
  function selectOptions(row,key){
    const restricted=key==='engine'&&!isHandlingEquipment(row.p.engine)?capacityEngineChoices[row.p.capacity]:null,options=restricted||choices[key],val=row.p[key]||'';
    return '<option value="">— Choisir —</option>'+options.map(v=>'<option '+(v===val?'selected':'')+' value="'+v+'">'+v+'</option>').join('');
  }
  function cellEditor(row,key){
    const val=row.p[key]||'';
    if(choices[key])return '<select data-row="'+row.sourceRow+'" data-key="'+key+'">'+selectOptions(row,key)+'</select>';
    return '<input data-row="'+row.sourceRow+'" data-key="'+key+'" value="'+String(val).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;')+'" inputmode="text">';
  }
  async function readFile(file){
    if(!window.XLSX)throw new Error('Le lecteur Excel n’est pas chargé. Actualisez la page et réessayez.');
    const data=await file.arrayBuffer(),workbook=XLSX.read(data,{type:'array',cellDates:false});
    const sheet=workbook.Sheets[workbook.SheetNames[0]];
    return XLSX.utils.sheet_to_json(sheet,{header:1,defval:'',raw:false});
  }

  // Each source owns its rows, validation messages and confirmation controls.
  function initImport(panel){
    const file=panel.querySelector('input[type=file]');
    const scanning=file.id==='sbiOcrCamera';
    const review=$('#sbiImportReview').content.cloneNode(true);
    const status=review.querySelector('.sbi-bulk-status'),preview=review.querySelector('.sbi-bulk-preview');
    const actions=review.querySelector('.sbi-bulk-actions');
    const confirmBtn=review.querySelector('[data-confirm]'),cancelBtn=review.querySelector('[data-cancel]');
    const pick=panel.querySelector('.ce-pick'),filename=panel.querySelector('.ce-filename');
    panel.append(review);
    const setStatus=(msg,error=false)=>{status.textContent=msg;status.classList.toggle('error',error)};
    let rows=[];

    function validate(inventory=CHARIOTS){
      const seen=new Map(),existingKeys=new Set((inventory||[]).map(sbiMachineKey).filter(Boolean));
      const nextErrors=[];
      rows.forEach(row=>{
        const p=row.p,special=['GERBEUR ÉLECTRIQUE','GERBEUR MAIN CENTRE','TRANSPALETTE'].includes(String(p.engine||'').trim().toLocaleUpperCase('fr')),trans=String(p.engine||'').trim().toLocaleUpperCase('fr')==='TRANSPALETTE',mainCentre=String(p.engine||'').trim().toLocaleUpperCase('fr')==='GERBEUR MAIN CENTRE';
        const requiredFields=[...(special?['serial_number','engine','capacity']:required),...(!special?['fork_dimension','tire_type']:[]),...(special&&!trans?['lifting_height']:[])];const missing=requiredFields.filter(k=>!String(p[k]||'').trim());
        if(missing.length)nextErrors.push('Ligne '+row.sourceRow+' : '+missing.map(k=>labels[k]).join(', ')+' obligatoire(s).');
        const reference=special?p.serial_number:p.chassis,key=sbiMachineKey(p);
        const existingMatch=key&&(special?findSbiDuplicate(p,null,inventory):existingKeys.has(key));
        if(reference&&p.engine&&existingMatch)nextErrors.push('Ligne '+row.sourceRow+' : doublon existant ('+reference+' + '+p.engine+').');
        if(reference&&p.engine&&seen.has(key))nextErrors.push('Lignes '+seen.get(key)+' et '+row.sourceRow+' : doublon dans le fichier ('+reference+' + '+p.engine+').');
        if(reference&&p.engine)seen.set(key,row.sourceRow);

        const allowedEngines=capacityEngineChoices[p.capacity];if(!special&&allowedEngines&&p.engine&&!allowedEngines.includes(p.engine))nextErrors.push('Ligne '+row.sourceRow+' : pour '+p.capacity+', le type moteur doit être '+allowedEngines.join(', ')+'.');
        if(special){if(mainCentre&&(p.capacity!=='1.5T'||p.lifting_height!=='3.5M'))nextErrors.push('Ligne '+row.sourceRow+' : Main Centre exige 1.5T et 3.5M.');if(!trans&&!mainCentre){const allowed=p.capacity==='2T'?['3.5M','4M']:p.capacity==='1.5T'?['3M','3.5M']:[];if(!allowed.includes(p.lifting_height))nextErrors.push('Ligne '+row.sourceRow+' : hauteur incompatible avec la capacité du gerbeur.');}if(trans&&p.lifting_height)nextErrors.push('Ligne '+row.sourceRow+' : un transpalette ne doit pas avoir de hauteur de levage.');}
        if(!special&&['1.5T','2T'].includes(p.capacity))nextErrors.push('Ligne '+row.sourceRow+' : 1.5T et 2T sont réservés aux gerbeurs et transpalettes.');
        Object.keys(choices).forEach(k=>{if(p[k]&&!choices[k].includes(p[k]))nextErrors.push('Ligne '+row.sourceRow+' : valeur non reconnue pour '+labels[k]+'.')});
      });
      return nextErrors;
    }
    function render(){
      preview.hidden=false;actions.hidden=false;
      preview.innerHTML='<div class="sbi-bulk-summary">'+rows.length+' ligne(s) à vérifier.</div><div class="sbi-bulk-table-wrap"><table class="sbi-bulk-table"><thead><tr><th>Ligne</th>'+fields.filter(k=>!['observations','delivery_date','engine_number','client','stock'].includes(k)).map(k=>'<th>'+labels[k]+'</th>').join('')+'<th>Validation</th></tr></thead><tbody>'+rows.map(row=>'<tr><td>'+row.sourceRow+'</td>'+fields.filter(k=>!['observations','delivery_date','engine_number','client','stock'].includes(k)).map(k=>'<td>'+cellEditor(row,k)+'</td>').join('')+'<td data-validation="'+row.sourceRow+'"></td></tr>').join('')+'</tbody></table></div><details class="sbi-bulk-extra"><summary>Afficher les autres champs (client, moteur, stock, date, observations)</summary>'+rows.map(row=>'<div class="sbi-bulk-extra-row"><strong>'+String(row.p.chassis).replace(/&/g,'&amp;').replace(/</g,'&lt;')+'</strong>'+['client','engine_number','stock','delivery_date','observations'].map(k=>'<label>'+labels[k]+cellEditor(row,k)+'</label>').join('')+'</div>').join('')+'</details>';
      preview.querySelectorAll('[data-row][data-key]').forEach(el=>el.addEventListener('change',()=>{const row=rows.find(r=>r.sourceRow===Number(el.dataset.row));if(!row)return;const key=el.dataset.key;row.p[key]=el.value;if(key==='chassis'){row.p.chassis=normalizeSbiChassis(row.p.chassis);el.value=row.p.chassis;}if(key==='capacity'&&!isHandlingEquipment(row.p.engine)){const allowed=capacityEngineChoices[row.p.capacity];if(allowed&&!allowed.includes(row.p.engine))row.p.engine='';const engineEditor=preview.querySelector('[data-row="'+row.sourceRow+'"][data-key="engine"]');if(engineEditor){engineEditor.innerHTML=selectOptions(row,'engine');engineEditor.value=row.p.engine;}}updateValidation()}));
      if(!pick.disabled)updateValidation();
    }
    function updateValidation(){
      const errors=validate();
      preview.querySelectorAll('[data-validation]').forEach(el=>{const line=Number(el.dataset.validation),messages=errors.filter(e=>e.includes('Ligne '+line+' :')||e.includes('Lignes '+line+' et '));el.textContent=messages.length?'À corriger':'OK';el.className=messages.length?'invalid':'valid'});
      confirmBtn.disabled=errors.length>0||!rows.length||pick.disabled;
      setStatus(errors.length?errors.join('\n'):'Toutes les lignes sont valides. Vérifiez l’aperçu puis confirmez.');
    }
    async function startImport(){
      if(!requireValidLicense()||!requireAdmin())return;
      const errors=validate();if(errors.length){setStatus(errors.join('\n'),true);return}
      if(!confirm('Importer '+rows.length+' chariot(s) dans Supabase ? Cette action créera de nouvelles fiches et leurs historiques.'))return;
      const confirmed=rows.map(row=>({...row,p:{...row.p}}));
      confirmBtn.disabled=true;cancelBtn.disabled=true;setStatus('Importation en cours…');
      let existing;
      try{
        existing=await readSbiMachineIdentities();
        if(JSON.stringify(confirmed)!==JSON.stringify(rows))throw new Error('Aperçu modifié. Veuillez confirmer à nouveau.');
        const conflicts=validate(existing);
        if(conflicts.length)throw new Error(conflicts.join('\n'));
      }catch(error){
        setStatus('Import interrompu avant enregistrement. '+error.message,true);
        confirmBtn.disabled=false;cancelBtn.disabled=false;
        return;
      }
      let max=existing.reduce((n,c)=>Math.max(n,Number(String(c.qr_id||'').match(/^CH-(\d+)$/i)?.[1]||0),0),0);
      const inserted=[],failed=[];
      for(const row of confirmed){
        const p={...row.p};
        const special=isHandlingEquipment(p.engine);p.chassis=special?'':normalizeSbiChassis(p.chassis);
        max+=1;p.qr_id='CH-'+String(max).padStart(4,'0');
        p.client=String(p.client||'').trim().toUpperCase();
        p.status=special?'Prêt à livrer':p.client?'Réservé':'En stock';p.stock=special?'STOCK1':p.stock||'STOCK1';
        if(!String(p.mast_type||'').trim())p.mast_type=['3M','4M'].includes(p.lifting_height)?'DUPLEX':(['4.3M','4.5M','6M'].includes(p.lifting_height)?'TRIPLEX':'');
        p.updated_at=new Date().toISOString();
        const {error}=await supabaseClient.from('chariots').insert(p);
        if(error){failed.push(row.sourceRow+' ('+p.chassis+') : '+(error.message||'Erreur Supabase'));continue}
        inserted.push(p);
        const log={qr_id:p.qr_id,date:new Date().toISOString().slice(0,10),technicien:getUserDisplayName?.()||'Import groupé',type:'Création chariot',travaux:'Chariot créé par import groupé • Châssis : '+p.chassis+' • Moteur : '+p.engine+' • Statut initial : '+p.status,created_by:currentUser?.id||null};
        const audit=await supabaseClient.from('maintenance').insert(log);
        if(audit.error)failed.push(row.sourceRow+' ('+p.chassis+') : chariot créé, historique non enregistré.');
      }
      setStatus('Import terminé : '+inserted.length+' chariot(s) créé(s), '+failed.length+' anomalie(s).'+(failed.length?'\n'+failed.join('\n'):''),failed.length>0);
      preview.inert=true;confirmBtn.hidden=true;cancelBtn.disabled=false;cancelBtn.textContent='Fermer';cancelBtn.hidden=false;
    }
    function reset(){
      rows=[];file.value='';panel.removeAttribute('data-started');
      if(filename)filename.textContent='';
      preview.replaceChildren();preview.hidden=true;preview.inert=false;
      confirmBtn.disabled=true;confirmBtn.hidden=false;
      cancelBtn.textContent='Annuler';actions.hidden=true;
      setStatus('');
      if(scanning){
        ocrCandidate=null;ocrBox.hidden=true;ocrBox.replaceChildren();
        ocrAdd.hidden=true;ocrAdd.disabled=true;setOcrStatus('');
        $('#sbiOcrText').hidden=true;
      }
    }

    file.addEventListener('change',async()=>{
      const selected=file.files[0];
      if(!selected)return;
      if(confirmBtn.hidden)reset();
      panel.setAttribute('data-started','');
      file.value=''; // Allow retrying the same photo or workbook.
      pick.disabled=true;confirmBtn.disabled=true;cancelBtn.disabled=true;
      try{
        if(scanning){
          await runOcr(selected);
        }else{
          filename.textContent=selected.name;
          rows=[];preview.hidden=true;actions.hidden=true;
          setStatus('Lecture du fichier…');
          rows=mapRows(await readFile(selected));
          if(!rows.length)throw new Error('Aucune ligne de données trouvée.');
          render();
        }
      }catch(e){
        setStatus(e.message||String(e),true);
      }finally{
        cancelBtn.disabled=false;pick.disabled=false;
        if(rows.length)updateValidation();
      }
    });
    if(scanning)ocrAdd.addEventListener('click',()=>{
      if(!ocrCandidate)return;
      const p={};fields.forEach(k=>p[k]='');
      Object.assign(p,ocrCandidate);p.chassis=normalizeSbiChassis(p.chassis);p.stock='STOCK1';p.status='En stock';
      const sourceRow=rows.length?Math.max(...rows.map(r=>r.sourceRow))+1:2;
      rows.push({sourceRow,p});render();
      ocrAdd.disabled=true;ocrAdd.hidden=true;ocrCandidate=null;file.value='';
      ocrBox.hidden=true;$('#sbiOcrText').hidden=true;setOcrStatus('');
    });
    confirmBtn.addEventListener('click',async()=>{
      if(pick.disabled)return;
      if(importing){
        setStatus('Une importation est en cours. Attendez la fin puis confirmez à nouveau.');
        return;
      }
      importing=true;panel.inert=true;
      try{
        await startImport();
      }catch(error){
        setStatus('Import interrompu. Vérifiez le parc avant de réessayer. '+error.message,true);
        confirmBtn.hidden=true;preview.inert=true;cancelBtn.disabled=false;cancelBtn.textContent='Fermer';
      }finally{
        importing=false;panel.inert=false;
      }
    });
    cancelBtn.addEventListener('click',()=>{
      const finished=confirmBtn.hidden;
      reset();
      if(finished)$('#sbiBulkImportCard .ce-close').click();
    });
  }
  document.querySelectorAll('#sbiBulkImportCard > section').forEach(initImport);
})();
