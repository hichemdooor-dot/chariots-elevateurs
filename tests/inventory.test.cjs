const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const html=fs.readFileSync(__dirname+'/../inventaire-stock.html','utf8');
const source=html.slice(html.indexOf('async function stockInventoryPage'),html.indexOf('initPage(stockInventoryPage)'));
const normalizeStatus=fs.readFileSync(__dirname+'/../js/app.js','utf8').match(/^function normalizeStatus.*$/m)[0];

async function mount(client){
 const nodes={};
 for(const [,id] of html.matchAll(/\bid="([\w-]+)"/g)){
  nodes[id]={value:'',style:{},pause(){},querySelectorAll:()=>[],addEventListener(){},setAttribute(){}};
 }
 const document={getElementById:id=>nodes[id],querySelector:()=>({setAttribute(){}})};
 const currentUser={id:'owner'};
 const CHARIOTS=[
  {client:'Société A',qr_id:'A',stock:'Central'},
  {client:'B',qr_id:'B',stock:'Oran'},
  {client:' ',qr_id:'C'},
  {client:'D',status:'Livré',qr_id:'D'}
 ];
 // Expose page helpers without running the initial network requests.
 const body=source.slice(0,source.lastIndexOf(' refreshStock().catch('));
 const api=await vm.runInNewContext(normalizeStatus+'\n'+body+
  ' return {openInventory,loadHistory,items:()=>snapshot,stockRows,allStockRows,counts,filteredIndices,renderHistory,setItems(xs){snapshot=xs},setHistory(xs){history=xs}};\n} stockInventoryPage()',
  {CHARIOTS,document,currentUser,session:async()=>true,supabaseClient:client,loadChariots:async()=>{},sbiSnapshot:{live:1},
   setTimeout:()=>{},clearTimeout(){},getUserDisplayName:()=>'Agent',window:{addEventListener(){},scrollTo(){}}});
 return {api,nodes};
}

test('initial set requires a client, manual additions still exclude delivered machines',async()=>{
 const {api}=await mount();
 assert.deepEqual(Array.from(api.stockRows(),x=>x.qr_id),['A','B']);
 assert.deepEqual(Array.from(api.allStockRows(),x=>x.qr_id),['A','B','C']);
});

test('search and stock filters preserve original indices and full totals',async()=>{
 const {api,nodes}=await mount();
 const items=api.stockRows();items[1].check_status='present';api.setItems(items);
 nodes.inventorySearch.value='societe';
 assert.deepEqual([...api.filteredIndices()],[0]);
 nodes.inventoryStock.value='Oran';
 assert.equal(api.filteredIndices().length,0);
 nodes.inventorySearch.value='';
 assert.deepEqual([...api.filteredIndices()],[1]);
 assert.deepEqual({...api.counts()},{present:1,absent:0,review:1});
});

test('fully checked drafts and partial reports are resumable only by their owner',async()=>{
 const {api,nodes}=await mount();
 const draft={created_by:'owner',status:'draft',total_count:2,present_count:2,absent_count:0};
 api.setHistory([{...draft,id:'mine'},{...draft,id:'other',created_by:'other'},
  {...draft,id:'partial',status:'completed',present_count:1},{...draft,id:'final',status:'completed'}]);
 api.renderHistory();
 const ids=Array.from(nodes.inventoryHistory.innerHTML.matchAll(/data-resume-draft="(\w+)"/g),m=>m[1]);
 assert.deepEqual(ids,['mine','partial']);
});

test('new inventories stay separate, including drafts outside the history window',async()=>{
 const rows=Array.from({length:51},(_,i)=>({id:'other'+i,created_by:'other',status:'draft'}));
 const client={from(){
  let matches=rows,limit=Infinity;
  return {
   select(){return this},order(){return this},limit(n){limit=n;return this},
   eq(key,value){matches=matches.filter(row=>row[key]===value);return this},
   range(a,b){return {data:matches.slice(a,b+1)}},
   then(resolve){resolve({data:matches.slice(0,limit)})},
   maybeSingle(){return {data:structuredClone(matches[0])}},
   insert(payload){const row={id:'id'+rows.length,...structuredClone(payload)};rows.push(row);matches=[row];return this},
   update(payload){this.payload=payload;return this},
   single(){assert.equal(matches.length,1);Object.assign(matches[0],structuredClone(this.payload));return {data:matches[0]}}
  };
 }};
 const {api,nodes}=await mount(client);
 for(const status of ['present','absent']){
  await nodes.startInventory.onclick();
  assert.equal(api.items()[0].check_status,'review');
  api.items()[0].check_status=status;
  await nodes.saveInventoryDraft.onclick();
 }
 await api.loadHistory();
 assert.ok(!nodes.startInventory.hidden);
 assert.match(nodes.myDraft.innerHTML,/Mes brouillons \(2\)/);
 assert.doesNotMatch(nodes.myDraft.innerHTML,/other/);
 await api.openInventory('other0');
 assert.match(nodes.inventoryNotice.textContent,/indisponible/);
 await api.openInventory('id51');
 assert.equal(api.items()[0].check_status,'present');
 api.items()[1].check_status='present';
 nodes.signatureName.value='Agent';
 await nodes.finishInventory.onclick();
 assert.equal(rows[51].status,'completed');
 assert.equal(rows[52].status,'draft');
 await api.openInventory('id52');
 assert.equal(api.items()[0].check_status,'absent');
 assert.equal(api.items()[1].check_status,'review');
 await nodes.saveInventoryDraft.onclick();
 assert.equal(rows.length,53);
});
