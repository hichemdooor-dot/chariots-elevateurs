const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const source=require('node:fs').readFileSync(__dirname+'/../js/preparation.js','utf8');
async function mount(status='preparation livraison',plan=true,admin=true){
 const nodes={prepCount:{},prepContinue:{},prepRefresh:{},prepSave:{},prepPrint:{},workflowAction:{textContent:'Confirmer',onclick(){},click(){this.called=true}}};
 const fields={},note={setAttribute(){}},root={isConnected:true,setAttribute(){},querySelectorAll(selector){
   if(selector!=='[data-field]')return [];
   for(const [,tag,key] of this.innerHTML.matchAll(/(<(?:input|textarea) [^>]*data-field="([^"]+)"[^>]*>)/g)){
     fields[key]={dataset:{field:key},type:tag.includes('type="checkbox"')?'checkbox':'text'};
   }
   return Object.values(fields);
 },querySelector:()=>note,addEventListener(k,fn){this[k]=fn}};
 const rows=[];
 const db={from(table){
   assert.equal(table,'sbi_delivery_inspections');
   return {select(){return {eq:(k,v)=>({data:rows.filter(row=>row[k]===v)})}},
    insert(row){const entry={...row,revision:1};rows.push(entry);return {select:()=>({data:[entry]})}},
    update({form}){const filters={};return {eq(k,v){filters[k]=v;return this},select(){
      const index=rows.findIndex(row=>Object.entries(filters).every(([k,v])=>row[k]===v));
      if(index<0)return {data:[]};
      const entry={...rows[index],form,revision:rows[index].revision+1};
      rows[index]=entry;return {data:[entry]};
    }}}
   }
 }};
 const context={window:{addEventListener(){}},current:{id:1,status,qr_id:'EXAMPLE',client:'Client A',chassis:'G1234',serial_number:'XYZG1234',capacity:3,engine:'XINCHAI',color:'BLEU'},currentUser:{id:'user'},location:{search:''},URLSearchParams,
  document:{getElementById:k=>nodes[k],querySelector:k=>k==='.fv-right'?{prepend(){}}:null,querySelectorAll:()=>[],createElement:()=>root,addEventListener(){}},
  navigator:{onLine:true},setInterval(){},setTimeout,clearTimeout,supabaseClient:db,requireAdmin:()=>admin,requireValidLicense:()=>true,
  isSbiHandlingEquipment:()=>false,fmtCapacity:v=>v+' T',isAdmin:()=>admin,isDelivered:c=>c.status==='livre',getDeliveryPlan:()=>plan,normalizeStatus:s=>s,esc:String};
 vm.runInNewContext(source,context);
 context.window.sbiPreparation(context.current);
 await new Promise(r=>setImmediate(r));
 return {root,nodes,fields,rows,note,context};
}
test('All five sections use machine data and leave unknown options unconfirmed',async()=>{
 const {root,nodes,fields:f}=await mount();
 for(const name of ['Parties inspectée','Options',"Pièces d'accompagnement commandées",'Essais de fonctionnement','Autres remarques'])
   assert.ok(root.innerHTML.includes(name));
 assert.equal(f.chassis.value,'XYZG1234');
 assert.equal(f.client.value,'Client A');
 assert.equal(f.color.value,'BLEU');
 assert.equal(f.engine.value,'XINCHAI');
 assert.equal(f.shift.value,'');
 assert.equal(f.model.value,'');
 assert.equal(nodes.prepCount.textContent,'0 / 19');
 assert.equal(Object.keys(f).filter(k=>k.startsWith('ok_')).length,19);
});
test('Inspection does not gate delivery or replace the workflow dock',async()=>{
 const {root,nodes}=await mount('pret a livrer');
 assert.match(root.innerHTML,/Confirmer la livraison/);
 root.click({target:{closest:selector=>selector==='[data-go]'?{dataset:{go:'workflowAction'}}:null}});
 assert.ok(nodes.workflowAction.called);
 assert.match((await mount('pret a livrer',false)).root.innerHTML,/Planifier la livraison/);
 assert.doesNotMatch((await mount()).root.innerHTML,/data-go="(docs|history|workflowAction)"/);
});
test('Read-only and delivered fiches disable every inspection field',async()=>{
 for(const state of [await mount('livre'),await mount('preparation livraison',false,false)]){
   assert.ok(Object.values(state.fields).every(b=>b.disabled));
   assert.equal(state.nodes.prepPrint.disabled,false);
 }
});
test('Keeps stable check keys, observations and representatives through save and refresh',async()=>{
 const {nodes,fields:f,rows}=await mount();
 f.ok_forks.value='on';
 f.ok_forks.checked=true;await f.ok_forks.onchange();
 f.obs_forks.value='À contrôler';f.obs_forks.oninput();
 f.sbi.value='A';f.sbi.oninput();await f.sbi.onchange();
 assert.equal(nodes.prepCount.textContent,'1 / 19');
 assert.equal(rows[0].machine_id,'1');
 assert.equal(rows[0].form.ok_forks,true);
 assert.equal(rows[0].form.obs_forks,'À contrôler');
 assert.equal(rows[0].revision,2);
 f.sbi.value='';await nodes.prepRefresh.onclick();
 assert.equal(f.sbi.value,'A');
 f.ok_forks.checked=false;await f.ok_forks.onchange();
 assert.equal(nodes.prepCount.textContent,'0 / 19');
 assert.equal(rows[0].form.obs_forks,'À contrôler');
});
test('Conflicting revision keeps local notes visible and never overwrites another inspection',async()=>{
 const {fields:f,rows,note,nodes}=await mount();
 f.ok_paint.checked=true;await f.ok_paint.onchange();
 rows[0]={...rows[0],revision:3};
 f.obs_paint.value='Local';f.obs_paint.oninput();await f.obs_paint.onchange();
 assert.equal(rows[0].form.obs_paint,'');
 assert.equal(f.obs_paint.value,'Local');
 assert.match(note.textContent,/simultanée/);
 assert.ok(nodes.prepPrint.disabled);
});
test('Rapid checks during the insert are saved against the returned revision',async()=>{
 const {fields:f,rows,nodes}=await mount();
 f.ok_tools.checked=true;
 const first=f.ok_tools.onchange();
 f.ok_beacon.checked=true;
 await f.ok_beacon.onchange();
 await first;
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(rows.length,1);
 assert.equal(rows[0].revision,2);
 assert.equal(rows[0].form.ok_tools,true);
 assert.equal(rows[0].form.ok_beacon,true);
 assert.equal(nodes.prepCount.textContent,'2 / 19');
});
