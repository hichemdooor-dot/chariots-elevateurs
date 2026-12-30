// node --test tests/chariot-share.test.cjs (Node 24)
const test = require('node:test');
const assert = require('node:assert/strict');
const {stripTypeScriptTypes} = require('node:module');
const fs = require('node:fs');
const path = require('node:path');
const read = p=>fs.readFileSync(path.resolve(__dirname,'..',p),'utf8');

function fixture() {
  const db = {
    sbi_chariot_shares:[],maintenance:[],
    chariots:[{id:1,qr_id:'SAMPLE',chassis:'X1',serial_number:'ABC',client:'Private name',status:'Stock',
      stock:'Depot',observations:'Open issue',delivery_date:'2026-12-01',
      observation_items:[{kind:'missing',text:'Fork',createdBy:'Staff member'},{kind:'check',text:'Closed',resolvedAt:'2026'}]}]
  };
  const client = {
    auth:{getUser:async id=>({data:{user:{id,user_metadata:{sbi_role:'admin'}}}})},
    from(table) {
      let rows=db[table], patch;
      const q={
        select(){return q}, order(){return q}, limit(){return q}, in(){return q},
        eq(k,v){rows=rows.filter(x=>x[k]===v);return q},
        neq(k,v){rows=rows.filter(x=>x[k]!==v);return q},
        is(k,v){rows=rows.filter(x=>(x[k]??null)===v);return q},
        gt(k,v){rows=rows.filter(x=>x[k]>v);return q},
        insert(obj){const row={id:crypto.randomUUID(),...obj};db[table].push(row);rows=[row];return q},
        update(obj){patch=obj;return q},
        then(resolve){resolve({data:rows})},
        maybeSingle(){if(patch)rows.forEach(x=>Object.assign(x,patch));return {data:rows[0]}},
        single(){return q.maybeSingle()}
      };
      return q;
    }
  };
  const key='test-only'.repeat(5);
  const src=stripTypeScriptTypes(read('supabase/functions/sbi-share-chariot/index.ts').replace(/^import .*;/,''));
  let serve;
  new Function('Deno','createClient',src)({serve:f=>serve=f,env:{get:()=>key}},(_,k,opts)=>{
    const user=opts.global?.headers.Authorization.split(' ')[1];
    return {...client,rpc:async()=>({data:{user_id:user,role:user==='forged'?'user':'admin',disabled:user==='disabled'}})};
  });
  const run=async(action,body={},user='admin')=>{
    const res=await serve(new Request('https://example.invalid',{method:'POST',headers:user?{Authorization:'Bearer '+user}:{},
      body:JSON.stringify({action,qr_id:'SAMPLE',...body})}));
    return {status:res.status,...await res.json()};
  };
  const view=token=>run('view',{token,audience:'production'},null);
  return {db,run,view,key};
}

test('creation and management reject absent, disabled and forged admins',async()=>{
  const {run}=fixture();
  for (const action of ['create','preview','list','expire','revoke','revoke_legacy']) {
    assert.equal((await run(action,{},null)).status,401);
    for(const who of ['disabled','forged'])assert.equal((await run(action,{},who)).status,403);
  }
  assert.equal((await run('create',{audience:'full'})).status,400);
  assert.equal((await run('create',{audience:'client',days:365})).status,400);
});

test('preview matches public response and filters fields on the server',async()=>{
  const {run,view,db}=fixture();
  const preview=await run('preview',{audience:'client'});
  assert.equal(db.sbi_chariot_shares.length,0);
  const {token}=await run('create',{audience:'client',days:1});
  assert.deepEqual(await view(token),preview);
  assert.equal(preview.chariot.chassis,'X1');
  assert.equal(Object.hasOwn(preview.chariot,'client'),false);
  assert.doesNotMatch(JSON.stringify(preview),/Private|Depot|issue|Fork|observations|stock|status":"Stock/);
  const prod=await run('create',{audience:'production'});
  const visible=await view(prod.token);
  assert.deepEqual(visible,await run('preview',{audience:'production'}));
  assert.match(visible.chariot.observations,/Fork/);
  assert.match(visible.chariot.observations,/Open issue/);
  assert.equal(visible.chariot.client,'Private name');
  assert.doesNotMatch(JSON.stringify(visible),/Closed|Staff member|createdBy/);
  assert.equal((await view('invalid')).status,401);
  db.chariots[0].id=2;
  assert.equal((await view(token)).status,401);
});

test('only active links can change or open and revocation is per link',async()=>{
  const {run,view,db}=fixture();
  const a=await run('create',{audience:'production'});
  const b=await run('create',{audience:'client'});
  const {links}=await run('list');
  assert.equal(links.length,2);
  const id=links.find(l=>l.token===a.token).id;
  assert.equal((await run('expire',{id,days:30})).ok,true);
  assert.ok(Date.parse(db.sbi_chariot_shares[0].expires_at)>Date.now()+29*86400000);
  assert.equal((await run('revoke',{id})).ok,true);
  assert.equal((await view(a.token)).status,401);
  assert.equal((await run('expire',{id,days:1})).status,401);
  assert.equal((await view(b.token)).status,200);
  db.sbi_chariot_shares[1].expires_at='2020';
  assert.equal((await view(b.token)).status,401);
  assert.equal((await run('list')).links.length,0);
});

test('old links can be blocked separately and old builds still work',async()=>{
  const {run,view,key}=fixture();
  const payload=Buffer.from(JSON.stringify({qr_id:'SAMPLE',exp:Math.floor(Date.now()/1000)+600})).toString('base64url');
  const legacy=payload+'.'+require('node:crypto').createHmac('sha256',key).update(payload).digest('base64url');
  assert.equal((await view(legacy)).chariot.client,'Private name');
  const oldBuild=await run('create');
  assert.equal((await run('revoke_legacy')).ok,true);
  assert.equal((await view(legacy)).status,401);
  assert.equal((await view(oldBuild.token)).status,200);
  assert.equal((await run('list')).legacyBlocked,true);
});
