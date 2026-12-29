// Run from the repository root with node --test tests/phase1.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const read = path => require('node:fs').readFileSync(path, 'utf8');
const app = read('js/app.js');
const bulk = read('js/bulk-chariot-import.js');
const agenda = read('agenda-planning.html');
function block(src, first, next) {
  const start = src.indexOf(first);
  const end = src.indexOf(next, start + 1);
  assert.ok(start >= 0 && end > start, first);
  return src.slice(start, end);
}
const line = prefix => app.split('\n').find(s => s.startsWith(prefix));
const rules = new Function('CHARIOTS', [
  line('const norm='), block(app,'function isSbiHandlingEquipment','function chariotReference'),
  'function excel(matrix,inventory){',
  block(bulk,'const fields=', 'let ocrWorker'), block(bulk,'const norm=v', 'function mapRows'),
  block(bulk,'function mapRows','function selectOptions'), block(bulk,'function validate(', 'function render()'),
  'rows=mapRows(matrix);return {rows,errors:validate(inventory)};}',
  'return {excel, findSbiDuplicate, normalizeSbiChassis};'
].join('\n'));
const unit = {chassis:'G6038', engine:'ISUZU',capacity:'3T',color:'Orange',fork_dimension:'1,2 m',tire_type:'PNEUMATIQUE'};
const old = {...unit,qr_id:'CH-01'};
const manual = rules([old,{...old,capacity:'7T',qr_id:'CH-02',status:'Livré'}]);
test('single entry and historical edits',()=>{
  for(const raw of ['6038','G6038',' g6038 '])assert.equal(manual.normalizeSbiChassis(raw),'G6038');
  assert.equal(manual.findSbiDuplicate({...unit,capacity:'7T'}).qr_id,'CH-02');
  const mitsubishi={chassis:'G6021',engine:'MITSUBISHI',capacity:'3.8T',qr_id:'CH-0086'};
  const stock=rules([mitsubishi]);
  assert.ok(!stock.findSbiDuplicate({...mitsubishi,capacity:'5T'}));
  for(const capacity of ['3,8 T','3800 kg'])assert.equal(stock.findSbiDuplicate({...mitsubishi,capacity}),mitsubishi);
  assert.ok(!manual.findSbiDuplicate({...unit,engine:'XINCHAI'}));
  assert.ok(!manual.findSbiDuplicate({...old,color:'Gris'},old));
  assert.ok(manual.findSbiDuplicate(unit,{qr_id:'CH-03',chassis:'G6099',engine:'ISUZU'}));
});
test('Excel mapping and validation',()=>{
  const matrix = (...rows)=>[Object.keys(unit),...rows.map(row=>Object.values({...unit,...row}))];
  const same = manual.excel(matrix({chassis:'6038',capacity:'7T'}));
  assert.equal(same.rows[0].p.chassis,'G6038');
  assert.match(same.errors.join(),/doublon existant/);
  assert.deepEqual(manual.excel(matrix({engine:'ÉLECTRIQUE',capacity:'3.8T'})).errors,[]);
  assert.deepEqual(manual.excel(matrix({engine:'XINCHAI'})).errors,[]);
  assert.deepEqual(rules([]).excel(matrix({chassis:'6038'},{capacity:'7T'})).errors,[]);
  assert.match(rules([]).excel(matrix({chassis:'6038'},{capacity:'3T'})).errors.join(),/doublon dans le fichier/);
  const serial=[['serial_number','engine','capacity'],['S01','TRANSPALETTE','2T']];
  assert.deepEqual(manual.excel(serial).errors,[]);
  assert.match(rules([{serial_number:'S01',engine:'GERBEUR ÉLECTRIQUE'}]).excel(serial).errors.join(),/doublon/);
});
function fixture(n,cap=1000){
  const events=Array.from({length:n},(_,i)=>({type:'Planification livraison',travaux:JSON.stringify({id:'p'+i,qr:'CH-'+i,date:'2026-12-27'})}));
  const cache={value:[{id:'p0',qr:'CH-0',date:'2026-12-27'}],getItem(){return JSON.stringify(this.value)},setItem(k,v){this.value=JSON.parse(v)}};
  const db={from(){return this},select(){return this},in(){return this},order(){return this},
    range(start,end){return {count:events.length,data:events.slice(start,Math.min(end+1,start+cap))}}};
  const load=new Function('supabaseClient','localStorage','withTimeout',[
    'let DELIVERY_PLANS=[];',line('const DELIVERY_PLAN_KEY='),
    block(app,'function readCachedDeliveryPlans','function formatPlannedDate'),
    'return loadDeliveryPlans;'
  ].join('\n'))(db,cache,x=>x);
  return {load,events,cache,db};
}
test('stale cache never restores a cancellation, including event 1001',async()=>{
  for(const [n,cap] of [[1,1000],[1000,1000],[2010,125]]){
    const {load,events}=fixture(n,cap);
    events.push({...events[0],type:'Annulation planification livraison'});
    const plans=await load({migrateLocal:true});
    assert.equal(plans.length,n-1);
    assert.ok(!plans.some(p=>p.id==='p0'));
  }
});
test('failed second page keeps the old cache intact',async()=>{
  const {load,db,cache}=fixture(1002);
  const range=db.range;
  db.range=(start,end)=>start?{error:new Error('offline')}:range(start,end);
  await assert.rejects(load,/offline/);
  assert.equal(cache.value.length,1);
});
test('agenda writes only on explicit action and cancels removed units in the same batch',async()=>{
  const events=[];
  const machines=[{chassis:'G6038',qr_id:'CH-01'},{chassis:'G6042',qr_id:'CH-02'}];
  const item={id:'x',kind:'livraison',date:'2026-12-27',chassis:'G6038, G6042'};
  const plans=[];
  const db={from(){return this},insert(rows){events.push(rows);return {}}};
  const write=new Function('supabaseClient','loadDeliveryPlans','items','machines',
    'const queue=[];let plans;'+block(agenda,'const normKey=', 'function planningKey')+
    block(agenda,'async function writeAgendaEvent','async function loadShared')+';return writeAgendaEvent;'
  )(db,async()=>plans,[item],machines);
  await write(item,{});
  assert.equal(events[0].length,3);
  plans.push(...events[0].slice(1).map(e=>JSON.parse(e.travaux)));
  await write({...item,chassis:'G6038'},{});
  assert.equal(events[1][2].type,'Annulation planification livraison');
  for(const update of [{status:'Annulée'},{deleted:true}]){
    await write({...item,...update},{});
    assert.equal(events.at(-1).filter(e=>e.type==='Annulation planification livraison').length,2);
  }
  await assert.rejects(write({...item,chassis:'unknown'},{}),/indisponible/);
  assert.equal(events.length,4);
  assert.doesNotMatch(agenda,/syncExistingAgendaDeliveriesToPlanning/);
});
test('fresh inventory overrides the cached list before a write',()=>{
  const empty=rules([]);
  assert.ok(empty.findSbiDuplicate(unit,null,[old]));
  assert.match(empty.excel([Object.keys(unit),Object.values(unit)],[old]).errors.join(),/doublon/);
  assert.ok(!manual.findSbiDuplicate(unit,null,[]));
});
