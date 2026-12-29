
async function prepareStockAssignment(){
 const el=id=>document.getElementById(id);
 const id=new URLSearchParams(location.search).get("id");
 const target=CHARIOTS.find(c=>c.assigned_from===id&&id);
 if(target){location.replace("chariot.html?id="+encodeURIComponent(target.qr_id));return}
 const form=el("chariotForm");
 const sale=CHARIOTS.find(c=>c.qr_id===id);
 if(!id||!sale||el("assignStockBtn"))return;
 if(sale.assigned_from){
  if(form)return;
  const history=document.createElement("details");
  history.style.cssText="margin:14px 0;padding:15px;overflow-wrap:anywhere";history.className="card";history.id="stockHistory";
  history.innerHTML='<summary>Historique commercial · '+esc(sale.assigned_from)+'</summary><div></div>';
  document.querySelector(".detail-history-card").before(history);
  history.ontoggle=async()=>{
   if(!history.open)return;
   const body=history.querySelector("div");
   body.textContent="Chargement…";
   const {data,error}=await supabaseClient.from("maintenance").select("date,type,travaux,technicien").eq("qr_id",sale.assigned_from).order("created_at",{ascending:false});
   if(error){body.textContent=error.message;return}
   body.innerHTML=data.map(r=>'<div class="log"><b>'+esc(r.date)+' · '+esc(r.type)+'</b><p>'+esc(r.travaux||"")+'</p><small>'+esc(r.technicien||"")+'</small></div>').join("");
  };
  return;
 }
 if(!isAdmin()||!["Réservé","Préparation livraison","Modification production","Prêt à livrer","En fabrication","En stock"].includes(sale.status))return;
 const open=document.createElement("button");
 open.className="btn";open.textContent="Affecter depuis le stock";open.type="button";
 open.id="assignStockBtn";
 const bar=document.createElement("div");
 bar.style.cssText="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:12px 0";
 bar.append(open);
 if(form)form.prepend(bar);else el("detail").before(bar);
 if(!sale.client?.trim()){
  open.disabled=true;
  const hint=document.createElement("small");
  hint.textContent="Renseignez et enregistrez le client avant l’affectation.";
  bar.append(hint);return;
 }
 const snapshot=skipChassis=>form?JSON.stringify([...new FormData(form)].filter(([name])=>!skipChassis||name!=='chassis')):null;
 const initial=snapshot(false),beforeChassis=snapshot(true);
 document.body.insertAdjacentHTML("beforeend","<style>\n#stockMatch{width:min(690px,94vw);max-height:90vh;padding:22px;box-sizing:border-box;border:1px solid #8494a766;border-radius:16px;background:var(--card,Canvas);color:var(--text,CanvasText);overflow:auto}\n#stockMatch::backdrop{background:#091d35aa}\n#stockMatch h2{margin:0 0 14px;font-size:21px}\n#stockMatch input{width:100%;box-sizing:border-box;padding:12px;border:1px solid #899caf88;border-radius:8px;font:inherit}\n#stockResults{max-height:180px;overflow:auto;margin:10px 0}\n#stockResults button{background:transparent;color:inherit;border:0;border-bottom:1px solid #99aabb55;width:100%;padding:12px;text-align:left;cursor:pointer;font:inherit}\n#stockResults button:hover,#stockResults button[aria-pressed=true]{background:#248cd528}\n#stockMatch table{width:100%;table-layout:fixed;font-size:14px;border-collapse:collapse}\n#stockMatch :is(td,th){padding:7px;border-bottom:1px solid #8899aa44;text-align:left;overflow-wrap:anywhere}\n#stockMatch .diff{background:#dc960b22}\n#stockMatch .stock-actions{display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap;position:static;margin:14px 0 0;padding:0;background:none}\n#stockMatch button:disabled{opacity:.5}\n#stockHistory{margin:14px 0;padding:15px;overflow-wrap:anywhere}\n#stockHistory summary{cursor:pointer;font-weight:650}\n</style>\n<dialog id=\"stockMatch\" aria-labelledby=\"stockHeading\">\n<h2 id=\"stockHeading\">Affecter depuis le stock</h2>\n<label for=\"stockSearch\">Châssis ou QR ID</label>\n<input type=\"search\" id=\"stockSearch\" autocomplete=\"off\" placeholder=\"Rechercher ou scanner avec un lecteur QR\" autofocus>\n<div id=\"stockResults\"></div>\n<div id=\"stockCompare\"></div>\n<p id=\"stockFeedback\" role=\"status\"></p>\n<div class=\"stock-actions\"><button id=\"stockClose\" class=\"btn light\">Annuler</button><button class=\"btn\" id=\"stockConfirm\" disabled>Confirmer l’affectation</button></div>\n</dialog>\n");
 const modal=el("stockMatch"),search=el("stockSearch"),results=el("stockResults"),compare=el("stockCompare"),feedback=el("stockFeedback"),confirm=el("stockConfirm"),close=el("stockClose");
 const norm=s=>String(s||"").trim().toLowerCase();
 const fields=[["qr_id","QR ID"],["chassis","Châssis"],["stock","Parc"],["client","Client"],["engine","Moteur"],["capacity","Capacité"],["lifting_height","Levage"],["mast_type","Mât"],["equipment_type","Équipement"],["fork_dimension","Fourches"],["tire_type","Pneus"],["color","Couleur"],["serial_number","N° de série"]];
 const criteria=["equipment_type","engine","capacity","lifting_height","mast_type"];
 function spec(v){
  const s=norm(v).normalize("NFD").replace(/[\u0300-\u036f\s]/g,"").replace(",",".");
  if(["-","—","n/a","nonrenseigne"].includes(s))return "";
  const m=s.match(/^(\d+(?:\.\d+)?)(kg|t|mm|cm|m)$/);
  if(!m)return s;
  return Math.round(Number(m[1])*({kg:1,t:1000,mm:1,cm:10,m:1000}[m[2]]))+(["kg","t"].includes(m[2])?"kg":"mm");
 }
 const summary=document.createElement("p"),toggle=document.createElement("button");
 toggle.type="button";toggle.className="btn light";
 results.before(summary,toggle);
 let all=false;
 toggle.onclick=()=>{if(!waiting){all=!all;draw()}};
 let available=[],chosen=null,waiting=false,source;
 function draw(){
  chosen=null;confirm.disabled=true;compare.replaceChildren();results.replaceChildren();
  let q=search.value.trim();
  try{q=new URL(q).searchParams.get("id")||q}catch{}
  const filtered=available.filter(c=>[c.chassis,c.qr_id,c.serial_number].some(v=>norm(v).includes(norm(q))));
  const keys=criteria.filter(k=>spec(source[k]));
  const exact=c=>keys.every(k=>spec(c[k])===spec(source[k]));
  const matching=filtered.filter(exact);
  const matches=all?matching.concat(filtered.filter(c=>!exact(c))):matching;
  summary.textContent=keys.length?"Configuration demandée · "+keys.map(k=>source[k]).join(" · ")+" — "+matching.length+" correspondance(s)":"Configuration non renseignée · Stock disponible";
  toggle.hidden=!keys.length||filtered.length===matching.length;
  toggle.textContent=all?"Voir uniquement les correspondances":"Voir aussi les autres configurations";
  feedback.textContent=!matches.length&&filtered.length?"Aucune correspondance exacte. Vérifiez les caractéristiques du stock.":matches.length?"Choisissez le chariot physique à comparer.":"Aucun chariot disponible pour cette recherche.";
  for(const c of matches){
   const b=document.createElement("button");b.type="button";
   b.textContent=[!exact(c)?"⚠ Configuration différente ou incomplète":"",c.chassis,c.qr_id,c.stock,c.equipment_type,c.engine,c.capacity,c.lifting_height,c.mast_type].filter(Boolean).join(" · ");
   b.onclick=()=>{
    if(waiting)return;
    chosen=c;confirm.disabled=false;
    for(const entry of results.children)entry.setAttribute("aria-pressed",String(entry===b));
    compare.innerHTML="<table><thead><tr><th>Fiche</th><th>Commerciale</th><th>Stock physique</th></tr></thead><tbody>"+fields.map(([k,label])=>{
     const diff=spec(source[k])&&spec(source[k])!==spec(c[k])&&!["qr_id","stock"].includes(k);
     return '<tr class="'+(diff?"diff":"")+'"><th>'+label+'</th><td>'+esc(source[k]||"—")+'</td><td>'+esc(c[k]||"—")+'</td></tr>';
    }).join("")+"</tbody></table>";
    feedback.textContent="Vérifiez les caractéristiques. "+c.qr_id+" sera réservé à "+source.client+". La fiche "+source.qr_id+" sera archivée avec son historique.";
   };
   results.append(b);
  }
 }
 open.onclick=()=>review(null);
 open.reviewStockMatch=review;
 let request=0;
 async function review(match){
  if(modal.open)return;
  const ticket=++request;
  const entered=snapshot(false);
  if(match && beforeChassis!==snapshot(true)){
   alert("D’autres champs ont changé. Enregistrez-les sans modifier le châssis avant l’affectation.");return;
  }
  if(!match && initial!==snapshot(false)){alert("Enregistrez vos modifications avant d’affecter le chariot.");return}
  open.disabled=true;
  try{
   const query=supabaseClient.from("chariots").select("*");
   const {data,error}=await (match?query.in("qr_id",[id,match.qr_id]):query.or('status.eq."En stock",id.eq.'+Number(sale.id)));
   if(ticket!==request || entered!==snapshot(false))return;
   if(error)throw error;
   source=data.find(c=>c.qr_id===id);
   if(!source||source.client!==sale.client||source.status!==sale.status)throw Error("Actualisez la fiche commerciale.");
   available=data.filter(c=>c.qr_id!==id&&!c.assigned_from&&c.status==="En stock"&&!norm(c.client)&&norm(c.chassis)&&(!norm(source.chassis)||norm(c.chassis)===norm(source.chassis)));
   if(match){
    const target=available.find(c=>c.qr_id===match.qr_id && norm(c.engine)===norm(match.engine) && spec(c.capacity)===spec(match.capacity) &&
      norm(c.chassis)===norm(match.chassis) && norm(c.stock)===norm(match.stock));
    if(!target)throw Error("Disponibilité modifiée. Actualisez la fiche.");
    available=[target];
   }
   all=!!match;search.value="";search.hidden=!!match;draw();modal.showModal();
   if(match)results.firstElementChild?.click();
  }catch(e){if(ticket===request)alert(e.message)}finally{if(ticket===request)open.disabled=false}
 };
 search.oninput=draw;
 search.onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();if(results.children.length===1)results.firstElementChild.click()}};
 close.onclick=()=>modal.close();
 modal.oncancel=e=>{if(waiting)e.preventDefault()};
 confirm.onclick=async()=>{
  if(!chosen||waiting)return;
  waiting=confirm.disabled=close.disabled=search.disabled=true;
  feedback.textContent="Affectation en cours…";
  try{
   const {data,error}=await supabaseClient.rpc("sbi_assign_stock",{sale_qr:id,stock_qr:chosen.qr_id,sale_snapshot:source,stock_snapshot:chosen});
   if(error)throw error;
   if(form&&window.parent!==window&&new URLSearchParams(location.search).has("popup")){
    window.parent.postMessage({type:"sbi-chariot-editor-saved",qr_id:data,qrId:data},location.origin);
   }else location.replace("chariot.html?id="+encodeURIComponent(data));
  }catch(e){feedback.textContent=e.message;waiting=confirm.disabled=close.disabled=search.disabled=false}
 };
}
