const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const html=fs.readFileSync(__dirname+'/../inventaire-stock.html','utf8');
const source=html.slice(html.indexOf('async function stockInventoryPage'),html.indexOf('initPage(stockInventoryPage)'));
const normalizeStatus=fs.readFileSync(__dirname+'/../js/app.js','utf8').match(/^function normalizeStatus.*$/m)[0];

async function mount(){
 const nodes={};
 for(const [,id] of html.matchAll(/\bid="([\w-]+)"/g)){
  nodes[id]={value:'',querySelectorAll:()=>[],addEventListener(){},setAttribute(){}};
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
  ' return {stockRows,allStockRows,counts,filteredIndices,renderHistory,setItems(xs){snapshot=xs},setHistory(xs){history=xs}};\n} stockInventoryPage()',
  {CHARIOTS,document,currentUser,session:async()=>true,window:{addEventListener(){}}});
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
