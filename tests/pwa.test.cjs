// Run from the repository root with node --test tests/pwa.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const source = require('node:fs').readFileSync('js/pwa.js', 'utf8');
const base = 'https://example.org/sbi/';
const revision = n => (1800000000 + n) + '-' + String(n).repeat(40);
const worker = n => ({scriptURL: base + 'service-worker.js?v=' + revision(n)});

function app(version) {
  let now = 0, release = revision(2), reloads = 0, interval, retry;
  const calls = [], requests = [];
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
  const navigator = {serviceWorker, onLine:true};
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
    fetch:async (url, options) => {
      requests.push(url);
      assert.equal(url.origin + url.pathname, base + 'sbi-release.txt');
      assert.equal(options.cache, 'no-store');
      return {ok:true, text:async()=>release};
    },
    setTimeout(fn){ retry = fn; }, clearTimeout(){ retry = null; },
    setInterval(fn, ms){ assert.equal(ms, 300000); interval = fn; }
  });
  return {
    calls, document, window, navigator, buttons, requests, reloads:()=>reloads,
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
    assert.match(b.version.textContent, /2222222/);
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
  assert.match(b.version.textContent, /2222222/);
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
  assert.match(b.version.textContent, /2222222/);
  assert.equal(a.calls.length, 0);
});
