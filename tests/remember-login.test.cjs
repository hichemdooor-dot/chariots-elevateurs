const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const app=require('node:fs').readFileSync('js/app.js','utf8');
const block=(start,stop)=>{
  const a=app.indexOf(start), b=app.indexOf(stop,a+1);
  assert.ok(a>=0&&b>a,start);
  return app.slice(a,b);
};
const auth='sbi-supabase-auth';
const pref='sbi-remember-login-v2';
function storage(full=false){
  const items=new Map();
  return {
    getItem:k=>items.get(k)??null,removeItem:k=>items.delete(k),
    setItem(k,v){
      if(full&&k===auth)throw Object.assign(new Error('quota'),{name:'QuotaExceededError'});
      items.set(k,String(v));
    }
  };
}
function device(full=false){
  const localStorage=storage(full);
  let record=null;
  return function launch(sessionStorage=storage()){
    const ctx=vm.createContext({localStorage,sessionStorage,console,storageWait:async()=>{},fleetMigration:null,
      db:async value=>{if(value!==undefined)record=value;return record}});
    vm.runInContext([
      block('const SBI_AUTH_STORAGE_KEY','// Only server fleet'),
      block('function sbiUsesAuthDb','function sbiAuthDb('),
      'const sbiAuthDb=db;',
      block('async function sbiForgetAuthDb','if(!window.supabase?.createClient)'),
      block('async function setSbiRememberMode','function initLoginControls'),
      'this.storage=sbiAuthStorage'
    ].join('\n'),ctx);
    return ctx;
  };
}
for(const full of [false,true]){
  const scenario=full?'full localStorage':'normal storage';
  test(scenario+' preserves remembered sessions and rotations until logout',async()=>{
    const launch=device(full),first=launch();
    first.localStorage.setItem('sbi:draft:v1:work','keep');
    await first.setSbiRememberMode(true);
    await first.storage.setItem(auth,'first');
    const next=launch();
    assert.equal(await next.sbiReadAuthItem(auth),'first');
    assert.equal(next.storage.getItem(auth),'first');
    await next.storage.setItem(auth,'rotated');
    assert.equal(await first.sbiReadAuthItem(auth),'rotated');
    await next.storage.removeItem(auth);
    assert.equal(await launch().sbiReadAuthItem(auth),null);
    assert.equal(first.storage.getItem(auth),null);
    assert.equal(first.localStorage.getItem('sbi:draft:v1:work'),'keep');
  });
  test(scenario+' forgets the previous account when switching to tab-only',async()=>{
    const launch=device(full),page=launch();
    await page.setSbiRememberMode(true);
    await page.storage.setItem(auth,'old');
    await page.setSbiRememberMode(false);
    await page.storage.setItem(auth,'new');
    assert.equal(await launch(page.sessionStorage).sbiReadAuthItem(auth),'new');
    assert.equal(await launch().sbiReadAuthItem(auth),null);
    assert.equal(page.localStorage.getItem(pref),'false');
  });
}
test('a pending refresh is allowed to finish on the login screen',async()=>{
  let finish;
  const pending=new Promise(resolve=>{finish=resolve});
  const ctx=vm.createContext({currentUser:null,console,$:()=>({}),document:{querySelectorAll:()=>[]},
    setTimeout:(fn,ms)=>{if(ms!==3500)queueMicrotask(fn)},storageWait:async()=>{},preloadFleet:async()=>{},
    supabaseClient:{auth:{getSession:()=>pending},rpc:async()=>({data:{role:'user'}})}});
  vm.runInContext(block('async function getSession()','async function session()'),ctx);
  const restored=ctx.getSession();
  await new Promise(resolve=>setImmediate(resolve));
  finish({data:{session:{user:{id:'user'}}}});
  assert.equal(await restored,true);
  assert.equal(ctx.currentUser.id,'user');
});
