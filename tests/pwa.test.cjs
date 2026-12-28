// Run from the repository root with node --test tests/pwa.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const source = require('node:fs').readFileSync('js/pwa.js', 'utf8');
const base = 'https://example.org/sbi/';
const revision = n => (1800000000 + n) + '-' + String(n).repeat(40).slice(0,40);
const worker = n => ({scriptURL: base + 'service-worker.js?v=' + revision(n)});
const pagesRun = n => ({workflow_id:352413335, head_sha:revision(n).split('-')[1], run_number:2207+n, conclusion:'success'});

function app(version, {storage = new Map(), online = true, runs = () => [pagesRun(version ?? 2)]} = {}) {
  let now = 0, release = revision(2), reloads = 0, interval, retry;
  const calls = [], requests = [], versionRequests = [];
  const buttons = Array.from({length:2}, () => {
    const label = {}, version = {}, status = {dataset:{}};
    return {
      label, version, nextElementSibling:status,
      setAttribute(name, value) { this[name] = value; },
      querySelector(selector) { return selector === 'small' ? version : label; }
    };
  });
  const listen = target => Object.assign(target, {
    events: {},
    addEventListener(name, callback) { (this.events[name] ||= []).push(callback); },
    emit(name, event = {}) { return Promise.all(this.events[name].map(fn => fn(event))); }
  });
  const serviceWorker = listen({
    controller: version && worker(version),
    register(url, options) { calls.push({url:url.href, options}); }
  });
  const navigator = {serviceWorker, onLine:online};
  const window = listen({isSecureContext:true, navigator, matchMedia:()=>({matches:true})});
  window.top = window.self = window;
  const document = listen({
    head:{}, readyState:'complete', baseURI:base + 'dashboard.html', hidden:false,
    querySelector(selector) { return /^(link|meta)/.test(selector) || this.busy; },
    querySelectorAll(selector) { return selector === '.sm-update' ? buttons : []; }
  });
  vm.runInNewContext(source, {
    window, document, navigator, URL, screen:{}, Date:{now:()=>now}, console,
    location:{reload(){ reloads++; }},
    localStorage:{getItem:key=>storage.get(key) ?? null, setItem:(key,value)=>storage.set(key,value)},
    fetch:async (url, options) => {
      if (url.origin === 'https://api.github.com') {
        versionRequests.push(url);
        return {ok:true, json:async()=>({workflow_runs:await runs()})};
      }
      requests.push(url);
      assert.equal(url.origin + url.pathname, base + 'sbi-release.txt');
      assert.equal(options.cache, 'no-store');
      return {ok:true, text:async()=>release};
    },
    setTimeout(fn){ retry = fn; }, clearTimeout(){ retry = null; },
    setInterval(fn, ms){ assert.equal(ms, 300000); interval = fn; }
  });
  return {
    calls, document, window, navigator, buttons, requests, versionRequests, reloads:()=>reloads,
    check:window.SbiUpdates.check,
    setRelease(value){ release = value; },
    publish(n){ release = revision(n); return interval(); },
    activate(n){ serviceWorker.controller = worker(n); return serviceWorker.emit('controllerchange'); },
    idle(){ now += 16000; retry?.(); }
  };
}
const flush = () => new Promise(resolve=>setImmediate(resolve));

test('first install claims the app without a reload and ignores stale release metadata', async () => {
  const a = app();
  await flush();
  assert.equal(a.calls[0].url, worker(2).scriptURL);
  assert.equal(a.calls[0].options.updateViaCache, 'none');
  await a.activate(2);
  a.idle();
  await a.publish(1);
  await a.publish(2);
  assert.equal(a.calls.length, 1);
  assert.equal(a.reloads(), 0);
  assert.equal(a.buttons[0].version.textContent, 'Version 4.3.2');
});

test('versions follow Pages releases across refreshes, offline use and skipped releases', async () => {
  const storage = new Map();
  for (const n of [1, 2, 12]) {
    const a = app(n, {storage});
    await flush();
    await a.check();
    assert.equal(a.versionRequests.length, 1);
    assert.equal(a.versionRequests[0].searchParams.get('head_sha'), pagesRun(n).head_sha);
    const offline = app(n, {storage, online:false});
    const fresh = app(n);
    await flush();
    assert.equal(offline.versionRequests.length, 0);
    for (const b of [...a.buttons, ...offline.buttons, ...fresh.buttons]) {
      assert.equal(b.version.textContent, 'Version 4.3.' + n);
      assert.ok(b.title.includes(b.version.textContent));
      assert.ok(!b.title.includes(pagesRun(n).head_sha.slice(0,7)));
    }
  }
});

test('unavailable or unrelated run metadata never leaks a hash or breaks update checks', async () => {
  let attempts = 0;
  const a = app(2, {runs:()=>{
    if (++attempts === 1) throw new Error('network unavailable');
    if (attempts === 2) return [
      pagesRun(1), {...pagesRun(2), workflow_id:1}, {...pagesRun(2), conclusion:'failure'}
    ];
    return [pagesRun(2)];
  }});
  await flush();
  await a.check();
  await flush();
  const b = a.buttons[0];
  assert.equal(b.version.textContent, 'Version 4.3');
  assert.ok(!b.title.includes('2222222'));
  assert.equal(b.nextElementSibling.textContent, 'SBI est à jour.');
  await a.window.emit('online');
  await flush();
  assert.equal(b.version.textContent, 'Version 4.3.2');
  assert.equal(b.nextElementSibling.textContent, 'SBI est à jour.');
});

test('a delayed version lookup stays on the open release until reload', async () => {
  let finish;
  const a = app(1, {runs:()=>new Promise(resolve=>{finish=resolve;})});
  await flush();
  await a.check();
  await a.activate(2);
  finish([pagesRun(1)]);
  await flush();
  assert.equal(a.versionRequests.length, 1);
  for (const b of a.buttons) {
    assert.equal(b.version.textContent, 'Version 4.3.1');
    assert.equal(b.nextElementSibling.textContent, 'Mise à jour prête.');
  }
});

test('background and offline checks wait for resume, then reload once when idle', async () => {
  const a = app(2);
  await flush();
  a.document.hidden = true;
  await a.publish(3);
  a.navigator.onLine = false;
  a.document.hidden = false;
  await a.document.emit('visibilitychange');
  await flush();
  assert.equal(a.calls.length, 0);
  a.navigator.onLine = true;
  await a.window.emit('online');
  await flush();
  assert.equal(a.calls[0].url, worker(3).scriptURL);
  a.document.busy = true;
  await a.activate(3);
  a.idle();
  assert.equal(a.reloads(), 0);
  a.document.busy = false;
  a.idle();
  await a.window.emit('pageshow', {persisted:true});
  assert.equal(a.reloads(), 1);
});

test('an edit made while a reload is pending stays protected after blur', async () => {
  const a = app(1);
  await flush();
  await a.activate(2);
  await a.document.emit('input', {target:{closest:()=>null}});
  a.idle();
  await a.window.emit('online');
  a.idle();
  assert.equal(a.reloads(), 0);
});

test('both menus check the server once, show the current build and avoid a needless refresh', async () => {
  const a = app(2);
  await flush();
  const check = a.check();
  assert.ok(a.buttons.every(b => b.disabled && b['aria-busy'] === 'true'));
  await a.check();
  await check;
  assert.equal(a.requests.length, 2); // One automatic request, one manual request.
  assert.ok(a.requests[1].searchParams.has('check'));
  for (const b of a.buttons) {
    assert.equal(b.disabled, false);
    assert.equal(b['aria-label'], 'Vérifier les mises à jour');
    assert.equal(b.version.textContent, 'Version 4.3.2');
    assert.equal(b.nextElementSibling.textContent, 'SBI est à jour.');
  }
  assert.equal(a.calls.length, 0);
  assert.equal(a.reloads(), 0);
});

test('manual update keeps the running build visible and offers a safe reload after activation', async () => {
  const a = app(2);
  await flush();
  a.setRelease(revision(3));
  a.navigator.serviceWorker.register = async url => {
    assert.equal(url.href, worker(3).scriptURL);
    await a.activate(3);
    return {};
  };
  await a.check();
  const b = a.buttons[0];
  assert.equal(b.version.textContent, 'Version 4.3.2');
  assert.equal(b['aria-label'], 'Actualiser maintenant');
  assert.equal(a.reloads(), 0);
  a.document.busy = true;
  await a.check();
  assert.equal(a.reloads(), 0);
  assert.match(b.nextElementSibling.textContent, /opération en cours/);
  a.document.busy = false;
  await a.check();
  assert.equal(a.reloads(), 1);
});

test('manual update never reloads an edited document', async () => {
  const a = app(2);
  await flush();
  await a.document.emit('change',{target:{closest:()=>null}});
  await a.activate(3);
  a.setRelease(revision(3));
  await a.check();
  a.idle();
  assert.equal(a.reloads(), 0);
  assert.match(a.buttons[0].nextElementSibling.textContent, /Enregistrez/);
});

test('offline and stale release responses do not falsely report success or a new version', async () => {
  const a = app(2);
  await flush();
  a.navigator.onLine = false;
  await a.check();
  const b = a.buttons[0];
  assert.match(b.nextElementSibling.textContent, /Hors ligne/);
  assert.equal(a.requests.length, 1);
  a.navigator.onLine = true;
  a.setRelease(revision(1));
  await a.check();
  assert.equal(b.nextElementSibling.dataset.state, 'error');
  assert.equal(b.version.textContent, 'Version 4.3.2');
  assert.equal(a.calls.length, 0);
});
