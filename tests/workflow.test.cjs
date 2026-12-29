const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync('js/app.js','utf8');
function part(a,b){
 const i=src.indexOf(a),j=src.indexOf(b,i+1);
 assert.ok(i>=0&&j>i,a);
 return src.slice(i,j);
}
const line=prefix=>src.split('\n').find(s=>s.startsWith(prefix));
const rules=[line('function normalizeStatus'),line('function isDelivered'),part('const sbiBusyMachines','async function sbiSingleStep'),part('function sbiAvailableDrivers','function sbiViewMemory')].join('\n');
function setup(){
 const CHARIOTS=['Prêt à livrer','Bloqué / Non conforme','Prêt à livrer','Livré'].map((status,i)=>({qr_id:'q'+i,chassis:'G'+i,updated_at:'v1',status}));
 const plans=CHARIOTS.map((c,i)=>({qr:c.qr_id,id:'p'+i,eventId:10+i,date:'2026-11-12',time:'10:00',driver:'Bilal'}));
 const writes=[],alerts=[],button={style:{}},fields={};
 const ctx={CHARIOTS,plans,DELIVERY_PLANS:plans,button,alerts,writes,requireAdmin:()=>true,requireValidLicense:()=>true,requireAdminForDelivery:()=>true,
  getUserDisplayName:()=>'',getSbiCommercialName:()=>'',alert:s=>alerts.push(s),confirm:()=>true,sbiCheckDelivery:async c=>c,cacheDeliveryPlans(){},
  syncPlans(){},renderWeek(){},renderList(){},toastPlanning(){},localDateISO:()=> '2026-12-29',formatLong:String,formatPlannedDate:String,
  document:{getElementById:()=>button,querySelector(){return null}},els:{planSearch:{value:''},list:{
    querySelectorAll(selector){return selector==='[data-select-plan]'?Object.values(fields):[]},
    set innerHTML(s){this.rows=s;for(const k in fields)delete fields[k];for(const [,id] of s.matchAll(/data-select-plan="([^"]+)"/g))fields[id]={dataset:{selectPlan:id},checked:false}}
  }},fields,getMachine:qr=>CHARIOTS.find(c=>c.qr_id===qr),isAdmin:()=>true,renderStats(){},view:{write(){}},viewMode:'late',selectedDate:'2026-11-12',esc:String,fmtCapacity:String,
  supabaseClient:{rpc:async(name,args)=>{writes.push([name,args]);return {data:args.p_items.map(i=>({machine:{qr_id:i.qr,status:'Livré'}}))}}}};
 vm.createContext(ctx);
 vm.runInContext([rules,line('const norm='),line('  function searchTokens'),part('  const selection=new Map();','  let agendaSlots=null;'),part('  function renderList(){\n    view.write','  function setViewMode(mode)'), 'renderList()'].join('\n'),ctx);
 return ctx;
}
test('filtered batch contains only explicitly selected visible ready machines',async()=>{
 const x=setup();
 assert.deepEqual(Object.keys(x.fields),['p0','p2']);
 assert.ok(x.button.disabled);
 for(const field of Object.values(x.fields)){field.checked=true;field.onchange()}
 x.els.planSearch.value='G2';x.renderList();
 await x.button.onclick();
 assert.equal(x.writes.length,1);
 assert.equal(x.writes[0][0],'sbi_dispatch_v1');
 const items=x.writes[0][1].p_items;
 assert.equal(items.length,1);assert.equal(items[0].qr,'q2');assert.equal(items[0].event,12);
 assert.equal(x.CHARIOTS[0].status,'Prêt à livrer');
});
test('blocked, changed and cancelled deliveries cannot be confirmed',async()=>{
 const x=setup();
 x.fields.p0.checked=true;x.fields.p0.onchange();
 x.plans[0].eventId++;x.renderList();await x.button.onclick();
 assert.equal(x.writes.length,0);assert.ok(x.button.disabled);
 assert.equal(await x.sbiCommitSteps('deliver',[{c:x.CHARIOTS[1],details:{}}]),false);
 x.sbiCheckDelivery=async()=>null;
 assert.equal(await x.sbiCommitSteps('deliver',[{c:x.CHARIOTS[0],details:{}}]),false);
 assert.equal(x.writes.length,0);
});
test('readiness without existing plan sends new details and RPC failure keeps local status',async()=>{
 const x=setup(),c={...x.CHARIOTS[0],status:'Préparation livraison'};
 x.supabaseClient.rpc=async(name,{p_mode,p_items})=>{
   assert.equal(p_mode,'ready');assert.equal(p_items[0].event,null);assert.equal(p_items[0].details.driver,'A');return {error:Error('offline')};
 };
 await assert.rejects(x.sbiCommitSteps('ready',[{c,details:{save:true,date:'2026-12-29',driver:'A'}}]),/offline/);
 assert.equal(c.status,'Préparation livraison');
});
test('driver availability handles aliases, active jobs, cancellations, and the end of a slot',()=>{
 const x=setup(),all=['BILLAL','A','B'];
 const agenda=[{id:'1',driver:'A',time:'09:00',endTime:'11:00',date:'2026-11-12'},{id:'2',driver:'B',status:'Annulée',date:'2026-11-12'}];
 const check=time=>x.sbiAvailableDrivers(all,'2026-11-12',time,x.plans,agenda);
 assert.deepEqual(check('10:00'),['B']);assert.deepEqual(check('11:00'),all);
});
test('APK refresh ignores searches and protects unsaved fields until acknowledgement',()=>{
 const events={},prompts=[],reloads=[];
 const x={document:{addEventListener:(k,f)=>events[k]=f,createElement:()=>({style:{},remove(){}}),body:{appendChild(){}}},navigator:{onLine:true},innerWidth:390,
 addEventListener:(k,f)=>events[k]=f,scrollY:0,confirm:m=>{prompts.push(m);return false},location:{reload:()=>reloads.push(true)}};
 x.window=x.self=x.top=x;
 vm.runInNewContext(fs.readFileSync('mobile/refresh.js','utf8'),x);
 const pull=()=>{events.touchstart({touches:[{clientX:110,clientY:0}],composedPath:()=>[]});events.touchmove({touches:[{clientX:110,clientY:120}],cancelable:true,preventDefault(){}});events.touchend({touches:[]})};
 events.input({target:{type:'search'}});pull();assert.equal(reloads.length,1);
 events.input({target:{type:'text',form:{id:'deliveryForm'}}});pull();assert.equal(prompts.length,1);
 events['sbi-saved']({detail:'deliveryForm'});pull();assert.equal(reloads.length,2);
});
