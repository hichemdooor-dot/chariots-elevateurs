const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const read = name => fs.readFileSync('www/'+name, 'utf8');
const site = 'https://hichemdooor-dot.github.io/chariots-elevateurs/';

test('all SBI screens and static references are packaged locally', () => {
  for (const file of fs.readdirSync('..').filter(f=>f.endsWith('.html') && f !== 'testxlsx.html')) {
    const src = read(file);
    assert.match(src, /<head><script src="js\/android.js">/, file);
    assert.doesNotMatch(src, /<script[^>]+src=["']https?:/i);
    for (const [,url] of src.matchAll(/(?:src|href)="([^"]+)"/g)) {
      if (/^[\w.-]+[\/\w.%-]*\.(js|css|html|svg|jpg|png|webp)(?:\?|$)/.test(url))
        assert.ok(fs.existsSync('www/'+decodeURIComponent(url.split('?')[0])), file+' -> '+url);
    }
    if (src.includes('emergency=')) assert.ok(src.includes(site+'maintenance-config.js?emergency='));
  }
  for (const name of ['supabase','tests','service-worker.js','.github']) assert.ok(!fs.existsSync('www/'+name));
  assert.doesNotMatch(read('js/app.js')+read('js/pwa.js'), /serviceWorker.register/);
});
test('public share links and printed QR codes never use the local app origin', () => {
  assert.equal(read('js/app.js').split(site+'chariot.html').length-1,2);
  assert.ok(read('fiche-livraison.html').includes(site+'digital-business-card/index.html'));
  assert.ok(read('js/app.js').includes(site+'maintenance-config.js'));
});
function phone() {
  const calls = [], listeners = {};
  const App = {addListener(k,f){ listeners[k]=f; }, minimizeApp(){calls.push('minimize')}};
  const BarcodeScanner = {isGoogleBarcodeScannerModuleAvailable:async()=>({available:true}),
    scan:async()=>({barcodes:[{rawValue:site+'chariot.html?id=CH-002'}]})};
  const context = { URL, Capacitor:{ isNativePlatform:()=>true, Plugins:{App,BarcodeScanner} },
    document:{addEventListener(k,f){ listeners[k]=f; },querySelector(){},body:{classList:{contains:()=>false}}},
    addEventListener(){}, history:{back(){calls.push('back')}},
    location:{pathname:'/chariots.html',href:'https://localhost/chariots.html',assign(path){calls.push(path)}}};
  context.window=context.top=context;
  vm.createContext(context);
  vm.runInContext(read('js/android.js'),context);
  vm.runInContext(read('js/industrial.js').split('return {open,reader,keyFor};')[0]+'return {open,reader,keyFor};})();',context);
  const scan = () => listeners.click({preventDefault(){},stopImmediatePropagation(){},
    target:{closest:()=>({onclick:()=>calls.push('fallback')})}});
  return {context, calls, listeners, scan, BarcodeScanner};
}
test('Back closes dialogs first, navigates, then minimizes at the dashboard', () => {
  const {listeners,context,calls}=phone();
  context.document.querySelector=()=>({close(){calls.push('close')}});
  listeners.backButton({canGoBack:true});
  context.document.querySelector=()=>null;
  listeners.backButton({canGoBack:true});
  context.location.pathname='/dashboard.html';
  listeners.backButton({canGoBack:true});
  assert.deepEqual(calls,['close','back','minimize']);
});
test('native QR scan passes only a validated machine ID to the existing detail page', async () => {
  const {scan,calls,BarcodeScanner}=phone();
  await Promise.all([scan(),scan()]);
  BarcodeScanner.scan=async()=>({barcodes:[{rawValue:'javascript:alert(1)'}]});
  await scan();
  BarcodeScanner.scan=async()=>{throw Error('scan canceled.')};
  await scan();
  BarcodeScanner.isGoogleBarcodeScannerModuleAvailable=async()=>({available:false});
  await scan();
  assert.deepEqual(calls,['chariot.html?id=CH-002','fallback','fallback']);
});
test('existing rules for inventory, Planning and Showrooms are retained', () => {
  for (const file of ['js/central-stock.js','js/showroom-state.js','js/industrial.js'])
    assert.equal(read(file),fs.readFileSync('../'+file,'utf8'));
  for (const file of ['agenda-planning.html','inventaire-stock.html'])
    assert.equal(read(file).split('<body').at(-1).replaceAll('js/vendor/sheet.js','https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js'),
      fs.readFileSync('../'+file,'utf8').split('<body').at(-1));
});
