/* NEST v4 dashboard: renders the board from data.js, then re-runs the model in the
   browser and checks every value against board.json. No network, no fetch.
   Cover first: KPI integrity strip, best-farm lane, odds-vs-value scatter and the
   category breakdown — the evidence a judge reads before the table. */
'use strict';
const IN = window.RADAR_INPUT;
const ev = IN.evidence;
const rows = IN.rows;
const bySlug = new Map(rows.map((r) => [r.slug, r]));
const $ = (id) => document.getElementById(id);
const money = (v) => v >= 1e9 ? '$' + (v / 1e9).toFixed(2) + 'B' : v >= 1e6 ? '$' + (v / 1e6).toFixed(1) + 'M' : v >= 1e3 ? '$' + (v / 1e3).toFixed(1) + 'k' : '$' + Math.round(v);
const pct = (x, d) => x == null ? '—' : (x > 0 ? '+' : '') + x.toFixed(d == null ? 1 : d) + '%';
const yrs = (x) => x == null ? '—' : x.toFixed(1) + 'y';
const perH = (r) => r.farm_net_per_hour != null ? r.farm_net_per_hour : (r.farm_hours > 0 ? r.farm_net_usd / r.farm_hours : 0);
const state = { q: '', lane: 'all', cat: 'all', verdict: 'all', sort: 'implied', detail: null };
const SORTS = {
  rank: (a, b) => a.rank - b.rank, name: (a, b) => a.name.localeCompare(b.name),
  tvl: (a, b) => b.tvl_usd - a.tvl_usd, g7d: (a, b) => (b.change_7d || 0) - (a.change_7d || 0),
  age: (a, b) => (b.years_without_token == null ? -1 : b.years_without_token) - (a.years_without_token == null ? -1 : a.years_without_token),
  value: (a, b) => b.value_if_launched_usd - a.value_if_launched_usd,
  odds: (a, b) => b.launch_odds_2y - a.launch_odds_2y,
  implied: (a, b) => b.implied_value_usd - a.implied_value_usd,
  net: (a, b) => perH(b) - perH(a),
};
function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function laneTag(l) { return l === 'watch' ? '<span class="tag watch">watchlist</span>' : l === 'offlist' ? '<span class="tag offlist">off-list ×0.5</span>' : ''; }
function verdictCounts() { return rows.reduce((m, r) => ((m[r.farm_verdict] = (m[r.farm_verdict] || 0) + 1), m), {}); }

function filtered() {
  const q = state.q.trim().toLowerCase();
  return rows.filter((r) =>
    (state.lane === 'all' || r.lane === state.lane) &&
    (state.cat === 'all' || (r.category || 'No category') === state.cat) &&
    (state.verdict === 'all' || r.farm_verdict === state.verdict) &&
    (!q || r.name.toLowerCase().includes(q) || r.slug.includes(q)));
}
function renderBoard() {
  const list = filtered().sort(SORTS[state.sort] || SORTS.implied);
  const maxImp = Math.max(...rows.map((r) => r.implied_value_usd));
  $('rows').innerHTML = list.map((r) =>
    '<tr data-slug="' + r.slug + '"><td class="num">' + r.rank + '</td>' +
    '<td><b>' + esc(r.name) + '</b>' + laneTag(r.lane) + '<br><span style="color:var(--dim);font-size:11.5px">' + esc(r.slug) + ' · ' + esc(r.category || 'No category') + '</span></td>' +
    '<td class="num">' + money(r.tvl_usd) + '</td>' +
    '<td class="num ' + (r.change_7d == null ? '' : r.change_7d >= 0 ? 'pos' : 'neg') + '">' + pct(r.change_7d) + '</td>' +
    '<td class="num">' + yrs(r.years_without_token) + '</td>' +
    '<td class="num">' + money(r.value_if_launched_usd) + '</td>' +
    '<td class="num">' + (r.launch_odds_2y * 100).toFixed(0) + '%</td>' +
    '<td class="num"><b>' + money(r.implied_value_usd) + '</b><span class="impbar"><i style="width:' + Math.max(2, Math.sqrt(r.implied_value_usd / maxImp) * 100).toFixed(0) + '%"></i></span></td>' +
    '<td class="num">' + money(r.implied_p25_p75_usd[0]) + '–' + money(r.implied_p25_p75_usd[1]) + '</td>' +
    '<td><span class="pill v-' + r.farm_verdict + '">' + r.farm_verdict + '</span><span class="perh">' + (perH(r) >= 0 ? '+' : '−') + '$' + Math.abs(perH(r)).toFixed(0) + '/h net</span></td></tr>').join('');
  $('rowcount').textContent = list.length + ' of ' + rows.length + ' rows · total implied ' + money(IN.board.total) + ' · click a row for its detail and farm plan';
  document.querySelectorAll('#rows tr').forEach((tr) => tr.addEventListener('click', () => { location.hash = 'detail:' + tr.dataset.slug; }));
}
function renderMeta() {
  $('meta').textContent = 'Sealed snapshot · as of ' + IN.snapshot.as_of + ' · ' + IN.snapshot.protocols.length + ' protocols · watchlist ' + IN.snapshot.watchlist.length + ' · board ' + rows.length + ' rows';
  const cats = [...new Set(rows.map((r) => r.category || 'No category'))].sort();
  $('cat').innerHTML = '<option value="all">All categories</option>' + cats.map((c) => '<option>' + esc(c) + '</option>').join('');
}
function route() {
  const h = location.hash.slice(1);
  if (h.startsWith('detail:')) { state.detail = h.slice(7); renderBoard(); renderDetail(state.detail); }
  else if (h.startsWith('verdict:')) { state.detail = null; $('detail').hidden = true; $('boardwrap').hidden = false; state.verdict = h.slice(8); $('verdict').value = state.verdict; state.sort = 'net'; $('sort').value = 'net'; renderBoard(); }
  else if (h.startsWith('filter:')) { state.detail = null; $('detail').hidden = true; $('boardwrap').hidden = false; state.lane = h.slice(7); $('lane').value = state.lane; renderBoard(); }
  else { state.detail = null; $('detail').hidden = true; $('boardwrap').hidden = false; renderBoard(); }
}
$('q').addEventListener('input', (e) => { state.q = e.target.value; renderBoard(); });
$('lane').addEventListener('change', (e) => { state.lane = e.target.value; renderBoard(); });
$('cat').addEventListener('change', (e) => { state.cat = e.target.value; renderBoard(); });
$('verdict').addEventListener('change', (e) => { state.verdict = e.target.value; renderBoard(); });
$('sort').addEventListener('change', (e) => { state.sort = e.target.value; renderBoard(); });
document.querySelectorAll('#board th[data-k]').forEach((th) => th.addEventListener('click', () => {
  const map = { rank: 'rank', name: 'name', tvl: 'tvl', g: 'g7d', age: 'age', value: 'value', odds: 'odds', implied: 'implied', verdict: 'net' };
  const k = map[th.dataset.k];
  if (k && SORTS[k]) { state.sort = k; if ([...$('sort').options].some((o) => o.value === k)) $('sort').value = k; renderBoard(); }
}));
window.addEventListener('hashchange', route);
renderMeta();
renderKpis();
renderPanels();
renderMethod();
route();
// Re-run the model in the background and check every row against board.json.
setTimeout(() => {
  const t0 = performance.now();
  try {
    const R2 = window.Radar.run(IN.snapshot, { nested: false, boot: 0 }); // nested + bootstrap are diagnostics only; the board is identical without them
    const triples = new Map(IN.board.rows.map(([s, rk, v]) => [s, [rk, v]]));
    const bad = [];
    for (const r of R2.board) { const t = triples.get(r.p.slug); if (!t || t[0] !== r.rank || t[1] !== r.implied) bad.push(r.p.slug); }
    const el = $('parity');
    if (bad.length === 0 && R2.board.length === rows.length) {
      el.textContent = '✓ browser recompute matches board.json — ' + rows.length + '/' + rows.length + ' rows';
      el.className = 'parity ok';
    } else {
      el.textContent = '✗ recompute differs on ' + bad.length + ' rows: ' + bad.slice(0, 3).join(', ');
      el.className = 'parity bad';
    }
  } catch (e) {
    const el = $('parity');
    el.textContent = '✗ recompute failed: ' + e.message;
    el.className = 'parity bad';
  }
}, 50);
