const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const source=fs.readFileSync(__dirname+'/../js/drafts.js','utf8');
function setup(){
 const events={},records=new Map(),posts=[];
 let uid='alice',blocked=false;
 const storage={getItem(k){return k==='sbi-supabase-auth'?JSON.stringify({user:{id:uid}}):this[k]||null},
   setItem(k,v){if(blocked)throw Error('full');this[k]=v}, removeItem(k){delete this[k]}};
 const context={location:{pathname:'/chariot.html',search:'?id=CH-003&token=private'},URLSearchParams,crypto:require('node:crypto').webcrypto,
   document:{readyState:'loading',documentElement:{hasAttribute:()=>false},addEventListener(k,f){events[k]=f}},
   localStorage:storage,sessionStorage:storage,navigator:{onLine:false},addEventListener(k,f){events[k]=f},
   setInterval(){},setTimeout(){},clearTimeout(){},supabaseClient:{auth:{getSession:async()=>({data:{session:{user:{id:uid}}}})},
     from(name){assert.equal(name,'sbi_form_drafts');return {async upsert(row){posts.push(row);return {error:context.fail}}}}}};
 context.window=context;
 vm.runInNewContext(source.replace('async function transact(mode,fn) {',`async function transact(mode,fn) {
   if(window.noDb)throw Error('unavailable');
   const q=fn(window.store);q.onsuccess?.();return q.result;
 } async function unused(mode,fn) {`),context);
 context.store={get:id=>({result:records.get(id)}),put:r=>records.set(r.draft_id,r),index:()=>({getAll:id=>({result:[...records.values()].filter(r=>r.user_id===id)})})};
 const edit=(value,type='text',id='client')=>events.input({target:{id,value,type,attributes:[],matches:()=>true,closest:()=>null,getAttribute:()=>null}});
 return {context,edit,records,posts,storage,events,login:v=>uid=v,quota:()=>blocked=true};
}
test('offline, failure, account switch, retry and late acknowledgement',async()=>{
 const a=setup();
 a.edit('A');a.edit('B');
 await a.events.online();
 assert.equal(a.posts.length,0);
 a.context.navigator.onLine=true;
 a.login('bob');await a.events.online();assert.equal(a.posts.length,0);
 a.login('alice');a.context.fail=true;await a.events.online();
 assert.equal(a.posts[0].fields[0].value,'B');
 assert.equal(a.posts[0].page,'chariot.html?id=CH-003');
 const entry=()=>[...a.records.values()][0];
 assert(entry().pending);
 a.context.fail=false;a.edit('new session');
 const from=a.context.supabaseClient.from;
 a.context.supabaseClient.from=()=>({async upsert(){a.edit('C');return {}}});
 await a.events.online(); assert([...a.records.values()].at(-1).pending);
 a.context.supabaseClient.from=from;
 await a.events.online();assert([...a.records.values()].every(r=>!r.pending));
 assert.equal(a.posts.at(-1).fields[0].value,'C');
 await a.events.online();assert.equal(a.posts.length,2);
});
test('exclude credentials, files and search, retain local journal if IndexedDB fails',async()=>{
 const a=setup();
 for(const type of ['password','hidden','file','search'])a.edit('secret',type);
 a.edit('secret','text','passwordConfirm');
 assert.equal(a.records.size,0);
 a.context.noDb=true;a.edit('recover');
 await a.events.online();
 assert(Object.keys(a.storage).some(k=>k.startsWith('sbi:draft:')));
 a.context.noDb=false;a.context.navigator.onLine=true;
 await a.events.online();assert.equal(a.posts[0].fields[0].value,'recover');
});
test('full localStorage falls back to database and tabs keep distinct IDs',()=>{
 const a=setup(), b=setup();a.quota();a.edit('one');b.edit('two');
 assert.equal(a.records.size,1);
 assert.notEqual([...a.records.keys()][0],[...b.records.keys()][0]);
});
test('archive only the acknowledged draft revision and retain its contents',async()=>{
 const a=setup();
 a.edit('first');
 const old=a.context.sbiDraftCheckpoint('chariot.html');
 a.edit('new');
 a.context.sbiDraftComplete(old);
 assert.equal([...a.records.values()][0].archived_at,undefined);
 a.context.sbiDraftComplete(a.context.sbiDraftCheckpoint('chariot.html'));
 const r=[...a.records.values()][0];assert.ok(r.archived_at);assert.equal(r.fields[0].value,'new');assert.ok(r.pending);
 a.context.navigator.onLine=true;await a.events.online();assert.ok(a.posts.at(-1).archived_at);
});
