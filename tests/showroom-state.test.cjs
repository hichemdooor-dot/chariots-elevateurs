const test=require('node:test'),assert=require('node:assert/strict'),state=require('../js/showroom-state.js');
const sh=[{id:'a',name:'SHOWROOM ALGER'},{id:'b',name:'SHOWROOM BÉJAÏA'},{id:'o',name:'SHOWROOM ORAN'}];
const specs={engine:'ISUZU',capacity:'3T',mast_type:'DUPLEX',lifting_height:'3M'};
const entry=(qr,status,stock='STOCK1',client='')=>({qr_id:qr,chassis:'G'+qr,status,stock,client,...specs});
test('live fleet statuses distinguish receipt, sold history and missing records',()=>{
 const codes=[['a','ALGER',13,0,1],['b','BEJAIA',11,1,0],['o','ORAN',22,6,4]],stock=[],fleet=[];
 for(const [id,city,delivered,reserved,ready] of codes){
  for(const [status,n] of [['Livré',delivered],['Réservé',reserved],['Prêt à livrer',ready]]){
   for(let i=0;i<n;i++){const qr=id+status+i;fleet.push(entry(qr,status,'STOCK SHOWROOM '+city));stock.push({qr_id:qr,showroom_id:id,status:'En stock'});}
  }
 }
 stock.push({qr_id:'deleted',showroom_id:'b',status:'En stock'});
 const rows=state.inventory(stock,fleet,sh);
 assert.equal(rows.length,59);
 assert.equal(rows.filter(x=>x.present).length,12);
 assert.equal(rows.filter(x=>x.active).length,0);
 assert.equal(rows.filter(x=>x.issue).length,1);
 assert.deepEqual(sh.map(s=>rows.filter(x=>x.showroom_id===s.id&&x.present).length),[1,1,10]);
});
test('reserved and ready units remain physically present; wrong location is flagged',()=>{
 const fleet=[entry('1','En stock','STOCK SHOWROOM SHOWROOM BEJAIA'),entry('2','Prêt à livrer','STOCK SHOWROOM BEJAIA'),entry('3','En stock','STOCK1')];
 const rows=state.inventory(fleet.map(c=>({...c,showroom_id:'b'})),fleet,sh);
 assert.equal(rows.filter(r=>r.present).length,2);assert.equal(rows.filter(r=>r.active).length,1);assert.equal(rows[2].issue,'Emplacement différent');
});
test('dispatch excludes delivered, reserved, no chassis, in transit, planned and physically held inventory',()=>{
 const machines=[entry('free','En stock'),entry('res','Réservé'),entry('sold','Livré'),entry('in','En stock'),entry('plan','En stock'),entry('hold','En stock'),entry('client','En stock','STOCK1','ABC'),{...entry('missing','En stock'),chassis:''}];
 const t=[{id:'t',status:'En attente de réception'}],lines=[{transfer_id:'t',qr_id:'in'}],plans=[{qr:'plan'}],rows=[{qr_id:'hold',present:true}];
 assert.deepEqual(state.available(machines,rows,t,lines,plans).map(c=>c.qr_id),['free']);
});
test('partial receipt changes received count only for selected machines',()=>{
 const request={id:'r',status:'Partiellement expédiée',requested_quantity:3},transfers=[{id:'t',status:'En attente de réception'}],links=['a','b'].map(qr_id=>({request_id:'r',transfer_id:'t',qr_id})),lines=links.map(l=>({...l}));
 assert.deepEqual(state.requestProgress(request,links,transfers,lines),{requested:3,sent:2,received:0,remaining:1});
 lines[0].received_at='2026-12-26T12:00:00Z';
 assert.deepEqual(state.requestProgress(request,links,transfers,lines),{requested:3,sent:2,received:1,remaining:1});
 transfers[0].status='Réceptionné';
 assert.equal(state.requestProgress(request,links,transfers,lines).received,2);
 transfers[0].status='Annulé';
 assert.equal(state.requestProgress(request,links,transfers,lines).sent,0);
 assert.equal(state.requestProgress({...request,status:'Annulée'},links,transfers,lines).remaining,0);
});
test('configuration matching requires four real fields',()=>{
 assert.ok(state.completeConfig(specs));assert.ok(!state.completeConfig({...specs,mast_type:''}));
 assert.equal(state.configKey(specs),state.configKey({...specs,lifting_height:'3m '}));
 assert.notEqual(state.configKey(specs),state.configKey({...specs,capacity:'7T'}));
});

test('dispatch respects every active plan and explicit showroom client',()=>{
 const eligible=(client,dests,target='SHOWROOM ORAN')=>state.available([{qr_id:'q',chassis:'G',status:'En stock',stock:'STOCK1',client}],[],[],[],dests.map(destination=>({qr:'q',destination})),target).length;
 assert.equal(eligible('', ['Showroom Oran']),1);
 assert.equal(eligible('SHOWROOM ORAN',['31 - ORAN']),1);
 assert.equal(eligible('SHOWROOM ORAN',[]),1);
 assert.equal(eligible('SHOWROOM BEJAIA',['06 - Béjaïa'],'SHOWROOM BÉJAÏA'),1);
 assert.equal(eligible('', ['31 - ORAN']),0);
 assert.equal(eligible('Customer',['SHOWROOM ORAN']),0);
 assert.equal(eligible('SHOWROOM ALGER',['SHOWROOM ORAN']),0);
 assert.equal(eligible('SHOWROOM ORAN',['SHOWROOM ORAN','16 - ALGER']),0);
 assert.equal(eligible('SHOWROOM ORAN',[],''),0);
});

test('reservation follows only its named showroom',()=>{
 const fleet=[{qr_id:'q',chassis:'G6331',status:'Réservé',stock:'STOCK1',client:'SHOWROOM ORAN'}];
 const count=name=>state.available(fleet,[],[],[],[{qr:'q',destination:'31 - ORAN'}],name).length;
 assert.equal(count('SHOWROOM ORAN'),1);
 assert.equal(count('SHOWROOM ALGER'),0);
 assert.equal(count(),0);
});
