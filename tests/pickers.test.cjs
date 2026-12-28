// Run from the repository root with node --test tests/pickers.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const read = file => fs.readFileSync(file,'utf8');
const src = read('js/pickers.js');

test('all packaged pages share the picker loader and both assets are available offline', () => {
  const pages = fs.readdirSync('.').filter(f => f.endsWith('.html') && f !== 'testxlsx.html');
  assert.ok(pages.length);
  for (const page of pages) assert.match(read(page), /src="js\/theme-init\.js\?v=1"/,page);
  const resources = [];
  const document = {
    currentScript:{src:'https://example.org/sbi/js/theme-init.js?v=1'},
    getElementById(){}, querySelector(){ return {}; }, createElement(){return {};},
    head:{appendChild(el){resources.push(el.href || el.src); el.onload?.();}}
  };
  vm.runInNewContext(read('js/theme-init.js'), {document,URL});
  assert.equal(resources.length,2);
  for (const url of resources) {
    const file = url.replace('https://example.org/sbi/','');
    assert.ok(fs.existsSync(file.split('?')[0]));
    assert.ok(read('service-worker.js').includes('"./'+file+'"'));
  }
});

test('capacity formatting and sorting do not mutate values or option order', () => {
  const choices = new Function(src.slice(src.indexOf('function choicesFor('),src.indexOf('function openPicker('))+'return choicesFor;')();
  const make = (label, group=null) => ({label,style:{},closest:()=>group});
  const options = ['Capacité : Toutes','10T','3.5T (TT)','2.5T','Autre'].map(label=>make(label));
  options.push({...make('hidden'),hidden:true},make('hidden',{hidden:true}));
  const rows = choices({options});
  assert.deepEqual(rows.map(r=>r.label),['Capacité : Toutes','2.5 T','3.5 T (TT)','10 T','Autre']);
  assert.equal(rows[3].option,options[1]);
  assert.equal(options[1].label,'10T');
  const group = {label:'Thermique',disabled:true,style:{}};
  const engine = choices({options:[make('ISUZU',group)]})[0];
  assert.equal(engine.group,group);
  assert.ok(engine.disabled);
});

test('Android Back closes the picker in the active frame before its parent dialog', () => {
  let back;
  const calls = [];
  const App = {addListener(event,fn){if(event==='backButton')back=fn}};
  const child = {querySelector(s){return s==='dialog.sbi-picker[open]' && {close(){calls.push('picker')}}}};
  const context = {
    document:{activeElement:{tagName:'IFRAME',contentDocument:child},addEventListener(){},
      querySelector(){return {close(){calls.push('parent')}}}},
    location:{pathname:'/chariots.html'},addEventListener(){},
    Capacitor:{isNativePlatform:()=>true,Plugins:{App}}
  };
  context.window=context.top=context;
  vm.runInNewContext(read('mobile/bridge.js'),context);
  back({canGoBack:true});
  assert.deepEqual(calls,['picker']);
});
