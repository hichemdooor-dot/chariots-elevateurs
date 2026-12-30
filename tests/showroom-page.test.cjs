const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const state=require('../js/showroom-state.js');
const source=fs.readFileSync(path.join(__dirname,'../js/central-stock.js'),'utf8');
test('showroom page keeps actual stock separate and sends only explicitly selected chassis',async()=>{
 const methods={},nodes={},rpc=[],checkboxes=[],chosen=[],config={engine:'ISUZU',capacity:'3T',mast_type:'DUPLEX',lifting_height:'3M'};
 function node(id){return nodes[id]??={id,children:[],querySelector(){return null},classList:{toggle(){},add(){},remove(){}},style:{},textContent:'',hidden:id.endsWith('Modal'),disabled:false,value:'',focus(){},addEventListener(type,fn){methods[id+'_'+type]=fn},querySelectorAll(sel){return sel==='input:checked'?chosen.map(value=>({value})):[]},set innerHTML(html){this.html=html;if(id==='sendShowroom')this.value='';if(id==='pickRows')chosen.length=0},get innerHTML(){return this.html||''}}}
 const doc={getElementById:node,querySelectorAll(){return []},addEventListener(){},body:{classList:{add(){},remove(){}}},documentElement:{classList:{add(){},remove(){}}}};
 const stock=[{qr_id:'sold',showroom_id:'a',status:'En stock'},{qr_id:'gone',showroom_id:'a',status:'En stock'},{qr_id:'ready',showroom_id:'a',status:'En stock'}];
 const fleet=[{qr_id:'sold',status:'Livré',stock:'STOCK SHOWROOM ORAN'},{qr_id:'ready',status:'Prêt à livrer',stock:'STOCK SHOWROOM ORAN'},...['ok','planned'].map(qr_id=>({qr_id,chassis:'G-'+qr_id,status:'En stock',stock:'STOCK1',...config}))];
 const db={chariots:fleet,showrooms:[{id:'a',name:'SHOWROOM ORAN',active:true}],showroom_stock:stock,showroom_transfers:[],showroom_transfer_lines:[],showroom_model_configurations:[{...config,active:true}],showroom_requests:[{id:'r',showroom_id:'a',requested_quantity:2,requested_specifications:JSON.stringify(config),status:'Nouvelle'},{id:'c',showroom_id:'a',requested_quantity:3,requested_specifications:JSON.stringify(config),status:'Annulée',request_source:'r'}],showroom_request_lines:[]};
 const client={from(table){return {table,select(){return this},order(){return this},eq(){return this}}},async rpc(name,args){rpc.push({name,args});return {data:'t'}}};
 let approve=true;
 const main=new Function('document','SBIShowroomState','supabaseClient','readSbiPages','loadDeliveryPlans','session','isAdmin','currentUser','confirm','window','CSS', 'let CHARIOTS=[];'+source+';return centralStockPage();');
 await main(doc,state,client,async fn=>db[fn(true).table],async()=>[{qr:'planned'}],async()=>true,()=>true,{id:'test'},()=>approve,{}, {escape:v=>v});
 assert.equal(node('showroomCount').textContent,1);assert.equal(node('centralCount').textContent,1);assert.match(node('reconciliation').html,/1 livré\(s\) hors stock · 1 écart/);
 assert.equal(node('sendShowroom').value,'');assert.match(node('showroomRequests').html,/Total : 2 chariot/);
 node('sendShowroom').value='a';await methods.refresh_click();assert.equal(node('sendShowroom').value,'a');
 const pick={target:{closest:s=>s==='[data-pick-request]'?{dataset:{pickRequest:'r'}}:null}};
 await methods.showroomRequests_click(pick);
 assert.match(node('pickRows').html,/G-ok/);assert.doesNotMatch(node('pickRows').html,/planned/);assert.ok(node('pickConfirm').disabled);assert.equal(rpc.length,0);
 chosen.push('ok');methods.pickRows_change({target:{checked:true}});assert.equal(node('pickConfirm').disabled,false);
 await methods.pickConfirm_click();assert.equal(rpc.length,1);assert.equal(rpc[0].name,'dispatch_showroom_request');assert.deepEqual(rpc[0].args.p_qr_ids,['ok']);

 // Each transfer on the same configuration has independent actions.
 db.showroom_requests[0].status='Expédiée';
 for(const id of ['t1','t2']){
  db.showroom_transfers.push({id,transfer_number:'REF-'+id,showroom_id:'a',status:'En attente de réception'});
  db.showroom_transfer_lines.push({transfer_id:id,qr_id:id,chassis:'G-'+id});
  db.showroom_request_lines.push({transfer_id:id,request_id:'r',qr_id:id});
 }
 const action=(attr,id)=>({target:{closest:s=>s==='[data-edit-shipment],[data-cancel-shipment]'?{dataset:{[attr]:id},closest:()=>({dataset:{shipmentRequest:'r'}})}:null}});
 await methods.refresh_click();
 assert.match(node('showroomRequests').html,/REF-t1 · G-t1/);
 assert.match(node('showroomRequests').html,/data-edit-shipment="t2"/);
 await methods.showroomRequests_click(action('editShipment','t1'));
 assert.match(node('pickRows').html,/value="t1" checked/);
 assert.doesNotMatch(node('pickRows').html,/G-t2|planned/);
 chosen.push('t1');methods.pickRows_change({target:{checked:true}});
 assert.ok(node('pickConfirm').disabled);
 chosen[0]='ok';methods.pickRows_change({target:{checked:true}});
 assert.equal(node('pickConfirm').disabled,false);
 approve=false;await methods.pickConfirm_click();assert.equal(rpc.length,1);
 approve=true;await methods.pickConfirm_click();
 assert.deepEqual(rpc[1],{name:'edit_showroom_shipment',args:{p_transfer_id:'t1',p_request_id:'r',p_qr_ids:['ok'],p_actor:'SBI'}});
 approve=false;await methods.showroomRequests_click(action('cancelShipment','t2'));assert.equal(rpc.length,2);
 approve=true;await methods.showroomRequests_click(action('cancelShipment','t2'));
 assert.deepEqual(rpc[2],{name:'cancel_showroom_transfer',args:{p_transfer_id:'t2',p_cancelled_by:'SBI'}});
 db.showroom_transfer_lines[0].received_at='2026-12-29';
 db.showroom_transfers[1].status='Annulé';
 await methods.refresh_click();
 assert.doesNotMatch(node('showroomRequests').html,/data-(edit|cancel)-shipment/);
 await methods.showroomRequests_click(action('cancelShipment','t1'));
 assert.equal(rpc.length,3);
});
