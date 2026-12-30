const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require.resolve('../js/app.js'), 'utf8');
function section(start, end) {
  const i = source.indexOf(start), j = source.indexOf(end, i);
  assert(i >= 0 && j > i, start);
  return source.slice(i, j);
}
function picker() {
  const rows = [], machines = [], plans = [], selected = [];
  const ctx = {
    CHARIOTS: machines, selectedChariotQrs: selected, plans,
    els: {form: {dataset: {}}, search: {value: '', setAttribute() {}}, searchResults: {style: {}}},
    isAdmin: () => true,
    readSbiScheduleEvents: async types => {
      assert.equal(types.join(), 'Date prévue livraison');
      return rows;
    }
  };
  const helpers = source.split('\n').filter(line =>
    /^(const (\$=s=>|norm=)|function (fmtCapacity|normalizeStatus|isDelivered|stockLabel|statusClass|formatPlannedDate|parseLocalDate)\()/.test(line)
  ).join('\n');
  vm.runInNewContext([
    helpers,
    section('function parseEventPayload(', 'function eventDetails('),
    section("const forecastType='Date prévue livraison'", 'function renderSelectedChariots('),
    section('function chariotSearchText(', 'function refreshChariotOptions('),
    section('function renderSearchResults({showSuggestions=false}', 'function selectSearchResult(')
  ].join('\n'), ctx);
  const add = (qr, client = '', status = 'Réservé') =>
    machines.push({qr_id: qr, chassis: qr, client, status, stock: 'STOCK1'});
  const date = (qr_id, planned_delivery_date) =>
    rows.push({qr_id, travaux: JSON.stringify({planned_delivery_date})});
  const ids = (query = '', limit = 20) =>
    Array.from(ctx.deliveryMatches(ctx.searchTokens(query), limit), c => c.qr_id);
  return {ctx, plans, selected, add, date, ids};
}

test('earliest forecast first, then clients and natural chassis order, undated last', async () => {
  const {ctx, add, date, ids} = picker();
  add('G1', '   '); add('G10', 'A'); add('G2', 'B'); add('G5'); add('G6', 'C'); add('G7');
  date('G6', '2025-01-01'); date('G6', '');
  date('G7', '2026-02-30');
  for (const qr of ['G1', 'G10', 'G2']) date(qr, '2027-01-01');
  date('G5', '2027-03-01'); date('G5', '2026-12-31');
  await ctx.loadDeliveryForecasts();
  assert.deepEqual(ids(), ['G5', 'G2', 'G10', 'G1', 'G6', 'G7']);
  assert.deepEqual(ids('G', 2), ['G5', 'G2']);
  date('G5', '');
  await ctx.loadDeliveryForecasts();
  assert.equal(ids()[0], 'G2');
});

test('omit blocked, delivered, planned and selected machines across all search results', async () => {
  const {ctx, plans, selected, add, ids} = picker();
  add('A', '', 'Bloqué / Non conforme'); add('B', '', 'Livré'); add('C'); add('D'); add('E');
  plans.push({id:'plan',qr:'C'}); selected.push('D');
  assert.deepEqual(ids(), ['E']);
  assert.deepEqual(ids('A', 100), []);
  ctx.els.form.dataset.edit='plan';
  assert.deepEqual(ids(), ['C', 'E']);
});

test('search displays escaped client, forecast, status and stock, sorting before result limit', async () => {
  const {ctx, add, date, ids} = picker();
  for (let i=0; i<30; i++) add('F'+i);
  add('Z90','Société <B>'); date('Z90','2027-01-03');
  await ctx.loadDeliveryForecasts();
  assert.deepEqual(ids('societe Z90'), ['Z90']);
  ctx.renderSearchResults({showSuggestions:true});
  const html=ctx.els.searchResults.innerHTML;
  assert.equal(html.match(/data-qr=/g).length,20);
  assert.equal(html.match(/data-qr="([^"]+)"/)[1],'Z90');
  for (const label of ['Livraison prévue · 03/01/2027','Société &lt;B&gt;', 'Réservé','Stock 1','Sans date prévue']) assert(html.includes(label), label);
});
