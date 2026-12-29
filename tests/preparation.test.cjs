const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const source=require('node:fs').readFileSync(__dirname+'/../js/preparation.js','utf8');
async function mount(status,plan,admin=true){
 const nodes={prepCount:{},prepContinue:{},prepRefresh:{},workflowAction:{textContent:'Confirmer',onclick(){},click(){this.called=true}}};
 const boxes=['identity','configuration','production','tests','forks','delivery'].map(value=>({value}));
 const note={},root={isConnected:true,setAttribute(){},querySelectorAll:()=>boxes,querySelector:()=>note,addEventListener(k,fn){this[k]=fn}};
 const rows=[];
 const db={from(table){
   assert.equal(table,'sbi_preparation_checks');
   return {select(){return {eq:()=>({data:rows.slice()})}},
    insert(row){const entry={...row,revision:1};rows.push(entry);return {select:()=>({data:[entry]})}},
    update({done}){const filters={};return {eq(k,v){filters[k]=v;return this},select(){
      const index=rows.findIndex(row=>Object.entries(filters).every(([k,v])=>row[k]===v));
      if(index<0)return {data:[]};
      const entry={...rows[index],done,revision:rows[index].revision+1};
      rows[index]=entry;return {data:[entry]};
    }}}
   }
 }};
 const context={window:{addEventListener(){}},current:{id:1,status,qr_id:'EXAMPLE'},currentUser:{id:'user'},location:{search:''},URLSearchParams,
  document:{getElementById:k=>nodes[k],querySelector:k=>k==='.fv-right'?{prepend(){}}:null,createElement:()=>root,addEventListener(){}},
  navigator:{onLine:true},setInterval(){},supabaseClient:db,requireAdmin:()=>admin,requireValidLicense:()=>true,
  isAdmin:()=>admin,isDelivered:c=>c.status==='livre',getDeliveryPlan:()=>plan,normalizeStatus:s=>s,esc:String};
 vm.runInNewContext(source,context);
 context.window.sbiPreparation(context.current);
 await new Promise(r=>setImmediate(r));
 return {root,nodes,boxes,rows,note};
}
test('Optional preparation never gates the delivery action',async()=>{
 const {root,nodes}=await mount('pret a livrer',true);
 assert.match(root.innerHTML,/Confirmer la livraison/);
 assert.match(nodes.prepCount.textContent,/0 \/ 6/);
 root.click({target:{closest:()=>({dataset:{go:'workflowAction'}})}});
 assert.ok(nodes.workflowAction.called);
 assert.match((await mount('pret a livrer',false)).root.innerHTML,/Planifier la livraison/);
});
test('Read-only and delivered fiches have disabled checks',async()=>{
 for(const state of [await mount('livre',true),await mount('preparation livraison',false,false)])
  assert.ok(state.boxes.every(b=>b.disabled));
});
test('Counts confirmed items, preserves other items and reloads stale revisions',async()=>{
 const {boxes,nodes,rows,note}=await mount('preparation livraison');
 for(const box of boxes.slice(0,4)){box.checked=true;await box.onchange()}
 assert.equal(nodes.prepCount.textContent,'4 / 6 · 67 %');
 boxes[0].checked=false;await boxes[0].onchange();
 assert.equal(nodes.prepCount.textContent,'3 / 6 · 50 %');
 rows[1]={...rows[1],revision:3};
 boxes[1].checked=false;await boxes[1].onchange();
 assert.equal(boxes[1].checked,true);
 assert.match(note.textContent,/simultanée/);
});
test('Preparation keys survive checkbox value changes across saves and refresh',async()=>{
 const {boxes,nodes,rows}=await mount('preparation livraison');
 const keys=['identity','configuration','production','tests','forks','delivery'];
 for(const box of boxes){
   box.value='on';
   box.checked=true;
   await box.onchange();
 }
 assert.deepEqual(rows.map(row=>row.item),keys);
 await nodes.prepRefresh.onclick();
 assert.equal(nodes.prepCount.textContent,'6 / 6 · 100 %');
 for(const box of boxes){
   box.checked=false;
   await box.onchange();
 }
 assert.equal(rows.length,6);
 assert.ok(rows.every(row=>!row.done&&row.revision===2));
 assert.equal(nodes.prepCount.textContent,'0 / 6 · 0 %');
});
test('Preparation leaves documents and history to tabs and the ready action to the dock',async()=>{
 const {root,nodes}=await mount('preparation livraison',true);
 assert.doesNotMatch(root.innerHTML,/prep-links|data-go="(docs|history|workflowAction)"/);
 assert.match(root.innerHTML,/Vérifier la préparation/);
 assert.equal(typeof nodes.workflowAction.onclick,'function');
 assert.match((await mount('pret a livrer',true)).root.innerHTML,/data-go="workflowAction"/);
});
