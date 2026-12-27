// Run from the repository root with node --test tests/pwa.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const source = require('node:fs').readFileSync('js/pwa.js', 'utf8');
const base = 'https://example.org/sbi/';
const revision = n => (1800000000 + n) + '-' + 'a'.repeat(40);
const worker = n => ({scriptURL: base + 'service-worker.js?v=' + revision(n)});

function app(version) {
  let now = 0, release = revision(2), reloads = 0, interval, retry;
  const calls = [];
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
    querySelectorAll() { return []; }
  });
  vm.runInNewContext(source, {
    window, document, navigator, URL, screen:{}, Date:{now:()=>now}, console,
    location:{reload(){ reloads++; }},
    fetch:async (url, options) => {
      assert.equal(url.href, base + 'sbi-release.txt');
      assert.equal(options.cache, 'no-store');
      return {ok:true, text:async()=>release};
    },
    setTimeout(fn){ retry = fn; }, clearTimeout(){ retry = null; },
    setInterval(fn, ms){ assert.equal(ms, 300000); interval = fn; }
  });
  return {
    calls, document, window, navigator, reloads:()=>reloads,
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
