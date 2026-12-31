const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const source=require('node:fs').readFileSync(__dirname+'/../js/preparation.js','utf8');
const app=require('node:fs').readFileSync(__dirname+'/../js/app.js','utf8');
const keys=app.match(/^const norm=.*$/m)[0]+'\n'+app.match(/function sbiCapacityKey\(value\)\{[^]*?\n\}/)[0];
async function mount(status='preparation livraison',plan=true,admin=true,options={}){
 const nodes={prepPart0:{},prepPart1:{},prepCount:{},prepContinue:{},prepRefresh:{},prepSave:{},prepPrint:{},workflowAction:{textContent:'Confirmer',onclick(){},click(){this.called=true}}};
 const rowsUI=[],bar={},percent={};
 if(options.dock)nodes.machineActions={firstElementChild:{id:options.dock}};
 if(options.summary)nodes.inspectionOverview={
   contains:node=>node===nodes.machineActions,
   insertBefore(editor,before){this.editor=editor;this.before=before},
   querySelector:selector=>({
   progress:bar,strong:percent,'.inspection-links':{append:row=>rowsUI.push(row)}
 })[selector]};
 function shortcut(){
   const count={};
   return {type:'',setAttribute(k,v){this[k]=v},querySelector:()=>count,count,classList:{toggle(key,value){this[key]=value}}};
 }
 const fields={},note={setAttribute(){}},root={isConnected:true,setAttribute(){},querySelectorAll(selector){
   if(selector!=='[data-field]')return [];
   for(const [,id] of this.innerHTML.matchAll(/id="((?:template|tpl-)[^"]+)"/g))nodes[id]={value:''};
   for(const [,tag,key] of this.innerHTML.matchAll(/(<(?:input|textarea) [^>]*data-field="([^"]+)"[^>]*>)/g)){
     fields[key]={closest:()=>null,dataset:{field:key},type:tag.includes('type="checkbox"')?'checkbox':'text'};
   }
   return Object.values(fields);
 },querySelector:selector=>selector==='[role=status]'&&nodes.templateState?nodes.templateState:note,addEventListener(k,fn){this[k]=fn}};
 const rows=options.rows||[],templates=options.templates||[];
 const db={from(table){
   assert.ok(['sbi_inspection_templates','sbi_delivery_inspections'].includes(table));
   const store=table==='sbi_inspection_templates'?templates:rows;
   const filters={};
   const matches=row=>Object.entries(filters).every(([k,v])=>row[k]===v);
   return {
     eq(k,v){filters[k]=v;return this},
     select(){return this},
     then(resolve){
       if(options.error&&store===templates)return resolve({error:{code:'503'}});
       resolve({data:store.filter(matches)});
     },
     insert(row){
       if(store===templates&&store.some(t=>t.engine_key===row.engine_key&&t.capacity_key===row.capacity_key))
         return {select:()=>({error:{code:'23505'}})};
       const entry={...row,revision:1};store.push(entry);return {select:()=>({data:[entry]})}
     },
     update(changes){return {eq(k,v){filters[k]=v;return this},select(){
       const index=store.findIndex(matches);
       if(index<0)return {data:[]};
       const entry={...store[index],...changes,revision:store[index].revision+1};
       store[index]=entry;return {data:[entry]};
     }}}
   }
 }};
 const context={window:{addEventListener(){}},current:{id:1,status,qr_id:'EXAMPLE',client:'Client A',chassis:'G1234',serial_number:'XYZG1234',capacity:3,engine:'XINCHAI',color:'BLEU',...options.machine},currentUser:{id:'user'},location:{search:''},URLSearchParams,
  document:{getElementById:k=>nodes[k],querySelector:k=>k==='.fv-right'?{prepend(){}}:null,querySelectorAll:()=> (options.extras||[]).map(textContent=>({textContent})),createElement:tag=>tag==='button'?shortcut():root,addEventListener(){}},
  navigator:{onLine:true},setInterval(){},confirm:()=>true,setTimeout,clearTimeout,supabaseClient:db,requireAdmin:()=>admin,requireValidLicense:()=>true,
  isSbiHandlingEquipment:()=>false,fmtCapacity:v=>v+' T',isAdmin:()=>admin,isDelivered:c=>c.status==='livre',getDeliveryPlan:()=>plan,normalizeStatus:s=>s,esc:String};
 vm.runInNewContext(keys+'\n'+source,context);
 context.window.sbiPreparation(context.current);
 await new Promise(r=>setImmediate(r));
 return {root,nodes,fields,rows,note,context,templates,rowsUI,bar,percent};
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
 assert.equal(nodes.templateState.textContent,'Définir les valeurs par défaut');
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
 assert.equal(nodes.prepPart0.textContent,'0 / 2');
 assert.equal(nodes.prepPart1.textContent,'1 / 17');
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
const openInspection=opts=>mount('preparation livraison',true,true,opts);
const profile=()=>({engine_key:'XINCHAI',capacity_key:'3000KG',revision:1,
  equipment:{model:'A',color:'JAUNE',shift:'CASCADE',beacon:'NON',cab:'NON',other:'Laser'}});
test('Match normalized engine and capacity only. Recorded equipment always wins',async()=>{
 const templates=[profile()];
 for(const capacity of ['3 T','3T','3000 KG','3,0T']){
   const {fields:f}=await openInspection({templates,machine:{engine:' xinchai ',capacity},extras:['Cabine AC','Gyrophare','Pare-brise']});
   assert.equal(f.shift.value,'CASCADE');
   assert.equal(f.color.value,'BLEU');
   assert.equal(f.cab.value,'Cabine AC');
   assert.equal(f.beacon.value,'OUI');
   assert.equal(f.other.value,'Pare-brise');
   assert.equal(f.ok_beacon.checked,false);
 }
 for(const machine of [{capacity:'3.8T'},{engine:'ISUZU'},{capacity:''},{engine:null}]){
   const {fields:f}=await openInspection({templates,machine});
   assert.equal(f.shift.value,'');
 }
});
test('Only an explicit template save shares technical values, never inspection results',async()=>{
 const {fields:f,nodes,templates,rows}=await openInspection();
 f.shift.value='CASCADE';f.sbi.value='A';f.obs_paint.value='Local';f.ok_paint.checked=true;
 await f.ok_paint.onchange();
 assert.equal(templates.length,0);
 nodes.templateCopy.onclick();
 nodes['tpl-color'].value='';
 await nodes.templateSave.onclick();
 assert.deepEqual({...templates[0].equipment},{shift:'CASCADE'});
 assert.equal(rows.length,1);
 const next=await openInspection({templates,machine:{id:2,client:'B',chassis:'G1'}});
 assert.equal(next.fields.client.value,'B');
 assert.equal(next.fields.chassis.value,'G1');
 assert.equal(next.fields.shift.value,'CASCADE');
 assert.equal(next.fields.sbi.value,'');
 assert.equal(next.fields.obs_paint.value,'');
 assert.equal(next.fields.ok_paint.checked,false);
 next.fields.shift.value='LOCAL';next.fields.shift.oninput();await next.fields.shift.onchange();
 assert.equal(templates[0].equipment.shift,'CASCADE');
});
test('Saved inspections, even deliberately blank fields, survive template updates',async()=>{
 const templates=[profile()],rows=[{machine_id:'1',revision:2,form:{model:'B',shift:'',ok_paint:true}}];
 const {fields:f,nodes}=await openInspection({templates,rows});
 nodes['tpl-shift'].value='Autre';
 await nodes.templateSave.onclick();
 assert.equal(templates[0].revision,2);
 await nodes.prepRefresh.onclick();
 assert.equal(f.model.value,'B');
 assert.equal(f.shift.value,'');
 assert.equal(f.ok_paint.checked,true);
 assert.equal(rows[0].revision,2);
 assert.equal((await openInspection({templates})).fields.shift.value,'Autre');
});
test('No editor for readers or delivered machines. Template outage does not block inspections',async()=>{
 const templates=[profile()];
 for(const [status,admin] of [['livre',true],['preparation livraison',false]]){
   const {fields,nodes}=await mount(status,true,admin,{templates});
   assert.equal(nodes.templateSave,undefined);
   assert.equal(fields.shift.value,admin?'':'CASCADE');
 }
 const {fields,nodes}=await openInspection({error:true});
 assert.equal(fields.ok_paint.disabled,false);
 assert.equal(nodes.templateReload.hidden,false);
 assert.match(nodes.templateState.textContent,/indisponible/);
});
test('Concurrent template edits require reload and never overwrite shared values',async()=>{
 const templates=[profile()];
 const {nodes}=await openInspection({templates});
 templates[0].revision++;
 nodes['tpl-shift'].value='B';
 await nodes.templateSave.onclick();
 assert.equal(templates[0].equipment.shift,'CASCADE');
 assert.equal(nodes.templateSave.disabled,true);
 await nodes.templateReload.onclick();
 assert.equal(nodes.templateSave.disabled,false);
 assert.equal(nodes['tpl-shift'].value,'CASCADE');
});

test('Optional overview reflects the same 19 inspection fields and adds no writes on open',async()=>{
 const saved={machine_id:'1',form:{ok_paint:true,ok_exterior:true},revision:4};
 const {rowsUI,bar,percent,fields,rows}=await mount('preparation livraison',true,true,{summary:true,rows:[saved]});
 assert.equal(rows[0].revision,4);
 assert.equal(bar.max,19);
 assert.equal(bar.value,2);
 assert.equal(percent.textContent,'11 %');
 assert.deepEqual(rowsUI.map(r=>r.count.textContent),['2 / 3','0 / 5','0 / 6','0 / 5']);
 assert.equal(rowsUI[0].classList.complete,false);
 fields.ok_color.checked=true;
 await fields.ok_color.onchange();
 assert.equal(rowsUI[0].classList.complete,true);
 assert.equal(percent.textContent,'16 %');
 assert.equal(rows[0].revision,5);
 assert.equal(rows[0].form.ok_color,true);
});

test('Inspection and shortcuts share one card and keep the original action available',async()=>{
 for(const [status,plan,dock] of [['reserve',true,'workflowAction'],['pret a livrer',false,'planDeliveryAction']]){
   const {root,nodes,rowsUI,fields,rows}=await mount(status,plan,true,{summary:true,dock});
   assert.equal(nodes.inspectionOverview.editor,root);
   assert.match(root.innerHTML,/id="inspectionForm"/);
   assert.ok(rowsUI.every(row=>row['aria-controls']==='inspectionForm'));
   assert.equal(nodes.inspectionOverview.before,nodes.machineActions);
   assert.doesNotMatch(root.innerHTML,/<progress|data-go=/);
   assert.match(root.innerHTML,/prep-hint/);
   const editor={},group={},row={focus(){this.focused=true},scrollIntoView(){}};
   root.querySelector=selector=>selector==='details'?editor:null;
   fields.ok_engine.closest=selector=>selector==='details'?group:row;
   rowsUI[1].onclick();
   assert.ok(editor.open&&group.open&&row.focused);
   assert.equal(rows.length,0);
 }
 const popup=await mount('reserve',true,true,{summary:true});
 assert.match(popup.root.innerHTML,/data-go="workflowAction"/);
 assert.equal(popup.nodes.inspectionOverview.before,null);
 const blocked=await mount('bloque / non conforme',true,true,{summary:true,dock:'workflowAction'});
 assert.match(blocked.root.innerHTML,/data-go="history"/);
 assert.match((await mount()).root.innerHTML,/<progress/);
});
