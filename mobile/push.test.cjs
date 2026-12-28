const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
function setup(fail) {
  let button;
  const values = new Map(), bindings=[], calls=[];
  const context = {
    window:{Capacitor:{Plugins:{SbiPush:{
      async subscribe(){if(fail)throw Error('permission');return {token:'test'}},
      async bind({uid}){bindings.push(uid)}
    }}}},
    crypto:require('node:crypto'),setTimeout:fn=>fn(),
    localStorage:{getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)},
    document:{createElement:()=>({remove(){}}),querySelector:()=>({prepend:b=>{button=b}})}
  };
  vm.runInNewContext(require('node:fs').readFileSync('push.js','utf8'),context);
  return {calls,bindings,start:()=>context.window.sbiPushStart('u',{rpc:async(n,p)=>{calls.push(p);return {}}}),
    click:()=>button.onclick(),stop:context.window.sbiPushStop};
}
test('explicit subscription and logout remove the same device',async()=>{
  const s=setup(false); await s.start(); assert.equal(s.calls.length,0);
  await s.click();assert.equal(s.bindings.at(-1),'u');await s.stop();
  assert.equal(s.bindings.at(-1),'');assert.equal(s.calls[1].registration,null);
  assert.equal(s.calls[0].device,s.calls[1].device);
});
test('permission denial never subscribes',async()=>{
  const s=setup(true);await s.start();await s.click();
  assert.equal(s.calls.length,0);assert.deepEqual(s.bindings,['']);
});
