/* Pure stock and request calculations shared by the showroom interface and tests. */
const SBIShowroomState=(()=>{
 const norm=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toUpperCase().replace(/\s+/g,' ');
 const location=v=>norm(v).replace(/^STOCK\s+/,'').replace(/^(SHOWROOM\s+)+/,'');
 const fields=['engine','capacity','mast_type','lifting_height'];
 const configKey=c=>fields.map(k=>norm(c?.[k])).join('|');
 const completeConfig=c=>fields.every(k=>norm(c?.[k]));
 function inventory(stock,machines,showrooms){
  const byQr=new Map(machines.map(c=>[String(c.qr_id),c])), byShowroom=new Map(showrooms.map(s=>[s.id,s]));
  return stock.map(row=>{
   const machine=byQr.get(String(row.qr_id)),showroom=byShowroom.get(row.showroom_id);
   const valid=machine&&showroom&&/^STOCK SHOWROOM /.test(norm(machine.stock))&&location(machine.stock)===location(showroom.name);
   const status=machine?machine.status:'Fiche absente';
   const present=!!valid&&['EN STOCK','RESERVE','PREPARATION LIVRAISON','PRET A LIVRER'].includes(norm(status));
   const active=present&&norm(status)==='EN STOCK'&&(!norm(machine.client)||norm(machine.client)===norm(showroom.name));
   return {...row,chassis:machine?.chassis||row.chassis||row.qr_id,engine:machine?.engine||row.engine,capacity:machine?.capacity||row.capacity,status,present,active,issue:!machine?'Fiche absente':(!valid?(['SORTI DU SHOWROOM','EN TRANSIT','LIVRE'].includes(norm(row.status))?'':'Emplacement différent'):(!present&&norm(status)!=='LIVRE'?'Statut à vérifier':''))};
  });
 }
 function received(line,transfer){return !!line?.received_at||transfer?.status==='Réceptionné'}
 function requestProgress(request,requestLines,transfers,lines){
  const tmap=new Map(transfers.map(t=>[t.id,t])),lmap=new Map(lines.map(l=>[l.transfer_id+'|'+l.qr_id,l]));
  const assigned=requestLines.filter(l=>l.request_id===request.id&&l.transfer_id&&tmap.has(l.transfer_id)&&tmap.get(l.transfer_id).status!=='Annulé');
  const arrived=assigned.filter(l=>received(lmap.get(l.transfer_id+'|'+l.qr_id),tmap.get(l.transfer_id))).length;
  return {requested:Number(request.requested_quantity||0),sent:assigned.length,received:arrived,remaining:request.status==='Annulée'?0:Math.max(0,Number(request.requested_quantity||0)-assigned.length)};
 }
 function available(machines,rows,transfers,lines,plans,showroom){
  const target=norm(showroom);
  const matches=c=>{
   const client=norm(c.client),linked=planned.get(String(c.qr_id))||[];
   if(!client&&!linked.length)return true;
   if(!/^SHOWROOM .+/.test(target)||(client&&client!==target))return false;
   return linked.every(d=>d===target||(client===target&&(!d||d.replace(/^[0-9]+ *- */,'')===target.slice(9))));
  };
  const occupied=new Set(rows.filter(r=>r.present).map(r=>String(r.qr_id))),pending=new Set(transfers.filter(t=>t.status==='En attente de réception').map(t=>t.id)),inTransit=new Set(lines.filter(l=>pending.has(l.transfer_id)&&!l.received_at).map(l=>String(l.qr_id))),planned=new Map();
  for(const p of plans){
   const key=String(p.qr);
   if(!planned.has(key))planned.set(key,[]);
   planned.get(key).push(norm(p.destination));
  }
  return machines.filter(c=>(norm(c.status)==='EN STOCK'||(norm(c.status)==='RESERVE'&&!!target&&norm(c.client)===target))&&['STOCK1','STOCK2','PREPARATION SORTIE'].includes(norm(c.stock))&&!!String(c.chassis||'').trim()&&matches(c)&&!occupied.has(String(c.qr_id))&&!inTransit.has(String(c.qr_id)));
 }
 return {norm,location,configKey,completeConfig,inventory,received,requestProgress,available};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=SBIShowroomState;
