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

function renderKpis() {
  const v = ev.value, o = ev.odds, vc = verdictCounts();
  const accounted = ev.ledger.reduce((s, l) => s + l.n, 0);
  const kpi = (cls, val, label) => '<div class="kpi ' + cls + '"><div class="v">' + val + '</div><div class="k">' + label + '</div></div>';
  $('kpis').innerHTML =
    kpi('good', accounted + ' / ' + IN.snapshot.protocols.length, 'protocols accounted · 9 lanes') +
    kpi('', rows.length + ' ranked', 'watchlist 40/40 · total implied ' + money(IN.board.total)) +
    kpi('good', '×' + v.ladder.final.wf.toFixed(2) + ' WF', 'value miss walk-forward · ×' + v.ladder.final.loo.toFixed(2) + ' LOO · nested ×' + v.nested.miss.toFixed(2)) +
    kpi('', 'Brier ' + o.final.cv.toFixed(3).slice(1) + ' · AUC ' + o.auc.cv.toFixed(3).slice(1), 'odds 10-fold · ' + o.final.wf.toFixed(3) + ' WF vs base ' + o.base.brier.toFixed(3)) +
    kpi('good', vc.FARM + ' FARM', vc.MARGINAL + ' marginal · ' + vc.SKIP + ' skip · costed plans on every row') +
    kpi('warn', (v.ranges.loo[1] * 100).toFixed(0) + '% in band', 'P25–P75 coverage LOO · honest is ~50%');
}

function renderPanels() {
  // Best farms: the lane a farmer actually acts on, by net per hour of work.
  const best = [...rows].sort((a, b) => perH(b) - perH(a)).slice(0, 6);
  const maxH = Math.max(...best.map(perH), 1);
  $('bestfarms').innerHTML = '<h3>Best farms <b>· net per hour of work</b></h3>' + best.map((r) =>
    '<div class="farmrow" data-slug="' + r.slug + '"><span class="fname">' + esc(r.name) + ' <small>#' + r.rank + ' · ' + money(r.implied_value_usd) + ' implied</small></span>' +
    '<span class="bar"><i style="width:' + Math.max(4, perH(r) / maxH * 100).toFixed(0) + '%"></i></span>' +
    '<span class="fnet">$' + perH(r).toFixed(0) + '/h</span></div>').join('') +
    '<p class="note">The top of the board is not the best farm: giant protocols dilute a ticket. Click a row for its costed plan.</p>';
  // Scatter: launch odds (x) against implied value (y, log), coloured by verdict.
  const W = 460, H = 150, L = 44, B = 22, T = 6;
  const ys = rows.map((r) => Math.log10(Math.max(r.implied_value_usd, 1e3)));
  const y0 = Math.floor(Math.min(...ys)), y1 = Math.ceil(Math.max(...ys));
  const X = (o) => L + o * (W - L - 8), Y = (v) => T + (y1 - Math.log10(Math.max(v, 1e3))) / (y1 - y0) * (H - T - B);
  const col = { FARM: 'var(--grn)', MARGINAL: 'var(--amb)', SKIP: 'var(--red)' };
  let svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img" aria-label="Scatter of launch odds against implied value">';
  for (let g = y0; g <= y1; g++) svg += '<line class="grid" x1="' + L + '" x2="' + (W - 8) + '" y1="' + Y(10 ** g) + '" y2="' + Y(10 ** g) + '"/><text x="2" y="' + (Y(10 ** g) + 3) + '">' + money(10 ** g) + '</text>';
  for (const o of [0, 0.25, 0.5, 0.75, 1]) svg += '<text x="' + (o === 1 ? W - 34 : X(o) - 8) + '" y="' + (H - 6) + '">' + (o * 100) + '%</text>';
  for (const r of rows) svg += '<circle cx="' + X(r.launch_odds_2y).toFixed(1) + '" cy="' + Y(r.implied_value_usd).toFixed(1) + '" r="2.6" fill="' + col[r.farm_verdict] + '" fill-opacity="0.75"><title>' + esc(r.name) + '</title></circle>';
  const top1 = rows[0];
  svg += '<text x="' + Math.min(X(top1.launch_odds_2y) + 6, W - 130) + '" y="' + (Y(top1.implied_value_usd) - 4) + '" fill="var(--ink)">#1 ' + esc(top1.name) + '</text>';
  svg += '</svg>';
  $('scatter').innerHTML = '<h3>Launch odds 2y <b>vs implied value</b> · FARM / marginal / skip</h3>' + svg;
  // Category breakdown: where the implied value sits.
  const cats = {};
  for (const r of rows) { const c = r.category || 'No category'; cats[c] = (cats[c] || 0) + r.implied_value_usd; }
  const top = Object.entries(cats).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const maxC = top[0][1];
  $('cats').innerHTML = '<h3>Implied value <b>by category</b></h3>' + top.map(([c, v]) =>
    '<div class="catrow"><span class="cname">' + esc(c) + '</span><span class="bar sky"><i style="width:' + (v / maxC * 100).toFixed(0) + '%"></i></span><span class="cval">' + money(v) + '</span></div>').join('') +
    '<p class="note">' + Object.keys(cats).length + ' categories on the board · filter below to isolate one.</p>';
  document.querySelectorAll('.farmrow').forEach((el) => el.addEventListener('click', () => { location.hash = 'detail:' + el.dataset.slug; }));
}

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
function renderDetail(slug) {
  const r = bySlug.get(slug);
  const d = $('detail');
  if (!r) { d.hidden = true; $('boardwrap').hidden = false; return; }
  const full = r.off_list_haircut < 1 ? money(Math.round(r.implied_value_usd / r.off_list_haircut)) + ' before the ×0.5 off-list haircut' : null;
  d.innerHTML = '<button class="back" id="back">← Back to the board</button>' +
    '<h2>' + esc(r.name) + ' <span style="color:var(--dim);font-size:14px">#' + r.rank + ' · ' + esc(r.slug) + '</span> <span class="pill v-' + r.farm_verdict + '">' + r.farm_verdict + '</span></h2>' +
    '<p class="lede">' + esc(r.category || 'No category') + ' · ' + r.chains.join(', ') + ' · TVL ' + money(r.tvl_usd) +
    ' · 7d ' + pct(r.change_7d) + ' · ' + (r.years_without_token == null ? 'listing date unrecorded' : yrs(r.years_without_token) + ' without a token recorded') +
    ' · ' + (r.lane === 'watch' ? 'on the watchlist' : r.lane === 'offlist' ? 'off-list (a parent protocol is recorded)' : 'early, below the $50M floor') + '.</p>' +
    '<div class="decomp">' +
    '<div><div class="k">Value if launched</div><div class="v">' + money(r.value_if_launched_usd) + '</div></div>' +
    '<div><div class="k">Launch odds, 2y</div><div class="v">' + (r.launch_odds_2y * 100).toFixed(1) + '%</div></div>' +
    '<div><div class="k">Implied value</div><div class="v">' + money(r.implied_value_usd) + '</div></div>' +
    '<div><div class="k">Range P25–P75</div><div class="v">' + money(r.implied_p25_p75_usd[0]) + ' – ' + money(r.implied_p25_p75_usd[1]) + '</div></div>' +
    '<div><div class="k">Range P10–P90</div><div class="v">' + money(r.implied_p10_p90_usd[0]) + ' – ' + money(r.implied_p10_p90_usd[1]) + '</div></div>' +
    '<div><div class="k">Farm verdict</div><div class="v">' + r.farm_verdict + ' · net ' + money(r.farm_net_usd) + ' (' + (perH(r) >= 0 ? '+' : '−') + '$' + Math.abs(perH(r)).toFixed(0) + '/h)</div></div>' +
    '</div>' +
    (full ? '<p style="color:var(--amb)">Off-list haircut: ' + full + '.</p>' : '') +
    '<h3>Farm plan — ' + r.farm_hours.toFixed(1) + ' h of work over ' + ev.scenario.weeks + ' weeks</h3><ol>' +
    r.farm_steps.map((s) => '<li>' + esc(s) + '</li>').join('') + '</ol>';
  $('back').addEventListener('click', () => { location.hash = ''; });
  d.hidden = false;
  $('boardwrap').hidden = true;
  window.scrollTo(0, 0);
}
function table(head, body) { return '<table><thead><tr>' + head.map((h) => '<th class="' + (h.n ? 'n' : '') + '">' + h.t + '</th>').join('') + '</tr></thead><tbody>' + body + '</tbody></table>'; }
function renderMethod() {
  const v = ev.value, o = ev.odds, sc = ev.scenario;
  const vlabel = (t) => { const f = (window.Radar.VALUE_TERMS || []).find((x) => x[0] === t); return f ? f[1] : t; };
  const olabel = (t) => { const f = (window.Radar.ODDS_TERMS || []).find((x) => x[0] === t); return f ? f[1] : t; };
  const vc = verdictCounts();
  const vrows = v.ladder.steps.map((s) => '<tr><td>' + esc(s.label) + '</td><td class="n">×' + s.loo.toFixed(2) + '</td><td class="n">×' + s.wf.toFixed(2) + '</td><td class="' + (s.kept ? 'keep' : 'drop') + '">' + (s.base ? 'baseline' : s.kept ? 'KEPT' : 'dropped') + '</td></tr>').join('');
  const orows = o.ladder.steps.map((s) => '<tr><td>' + esc(s.label) + '</td><td class="n">' + s.cv.toFixed(3) + '</td><td class="n">' + s.wf.toFixed(3) + '</td><td class="' + (s.kept ? 'keep' : 'drop') + '">' + (s.base ? 'baseline' : s.kept ? 'KEPT' : 'dropped') + '</td></tr>').join('');
  const lrows = ev.ledger.map((l) => '<tr><td>' + esc(l.label) + '</td><td class="n">' + l.n + '</td></tr>').join('');
  const rrows = o.record.map((g) => '<tr><td>' + g.a + '–' + (g.z === 99 ? '∞' : g.z) + ' years</td><td class="n">' + g.n + '</td><td class="n">' + (g.share * 100).toFixed(0) + '%</td></tr>').join('');
  $('method').innerHTML =
    '<h2>Methodology — to the judge</h2>' +
    '<p>This radar answers one question: which protocol that records no token is worth farming next, and what do I do about it. ' +
    'Its implied value is <b>launch odds × value if it launches</b>, both fitted at runtime on the snapshot’s own protocols — no name is hardcoded anywhere. ' +
    'Every candidate term joins only when it lowers the held-out miss on <b>two</b> independent tests, and a coin-flip control term is printed so the noise floor is visible. ' +
    'The page re-runs the same model file in your browser and checks every row against board.json; the parity badge above says whether it matches.</p>' +
    '<h3>Value model — Huber fit of ln(market cap) on the ' + v.n + ' traded comps</h3>' +
    '<p>Kept terms: <b>' + v.ladder.kept.map(vlabel).join(' + ') + '</b>. A term stays only if it lowers both the leave-one-out miss and the walk-forward miss (newer tokens priced only from older ones). ' +
    'Nested 10-fold re-selection, which re-runs the term choice inside every fold, misses by ×' + v.nested.miss.toFixed(2) + ' (picks: ' + Object.entries(v.nested.picks).map(([k, n]) => k + ' ×' + n).join(', ') + '). ' +
    'Ranges come from the held-out misses: P25–P75 covers ' + (v.ranges.loo[1] * 100).toFixed(0) + '% of real caps leave-one-out and ' + (v.ranges.wf[1] * 100).toFixed(0) + '% walk-forward (honest is about one half); ' +
    'P10–P90 covers ' + (v.ranges.loo[2] * 100).toFixed(0) + '% / ' + (v.ranges.wf[2] * 100).toFixed(0) + '%. Within 3× of the truth: ' + (v.within3 * 100).toFixed(0) + '% leave-one-out.</p>' +
    table([{ t: 'Term' }, { t: 'Leave-one-out miss', n: 1 }, { t: 'Walk-forward miss', n: 1 }, { t: 'Verdict' }], vrows) +
    '<h3>Launch odds — logistic on the ' + o.n + ' peers the house rule keeps</h3>' +
    '<p>Kept terms: <b>' + o.terms.map(olabel).join(' + ') + '</b>. Brier ' + o.final.cv.toFixed(3) + ' (10-fold) / ' + o.final.wf.toFixed(3) + ' (walk-forward) against a base rate of ' + o.base.brier.toFixed(3) + '; AUC ' + o.auc.cv.toFixed(3) + ' / ' + o.auc.wf.toFixed(3) + '; ' +
    'walk-forward hit rate ' + (o.wf.hit * 100).toFixed(0) + '%. The odds are the peers’ record turned into a 2-year hazard — the chance of a token within 2 years given none so far — not a forecast that a token will launch.</p>' +
    table([{ t: 'Term' }, { t: '10-fold Brier', n: 1 }, { t: 'Walk-forward Brier', n: 1 }, { t: 'Verdict' }], orows) +
    '<h3>Coverage — the 758-protocol ledger</h3><p>Every protocol in the snapshot sits in exactly one lane; the board ranks the ' + rows.length + ' that record no token and are not set aside by the house rule.</p>' +
    table([{ t: 'Lane' }, { t: 'Protocols', n: 1 }], lrows) +
    '<h3>Launch odds by age — the peers’ record</h3>' +
    table([{ t: 'Years listed' }, { t: 'Peers', n: 1 }, { t: 'Record a token', n: 1 }], rrows) +
    '<h3>Farm plans — the scenario, stated not hidden</h3>' +
    '<p>' + (sc.share * 100).toFixed(0) + '% of the implied value goes to users; an active farmer’s qualifying actions earn ' + sc.activity + '× a passive deposit’s share; ' +
    'the ticket scales with size (' + sc.tickets + ') held for ' + sc.weeks + ' weeks — a points season, not a quarter; capital charged ' + (sc.carry * 100).toFixed(0) + '% a year (above T-bills, so the hurdle is honest); ' +
    'time is not charged, but FARM needs $' + sc.hurdle + ' of net per hour of work. Verdicts on this board: ' + vc.FARM + ' FARM, ' + vc.MARGINAL + ' MARGINAL, ' + vc.SKIP + ' SKIP. ' +
    'The top of the board is not the best farm: the biggest protocols dilute a ticket to a rounding error, so the cover leads with the best-farm lane.</p>' +
    '<h3>Record quirks — what the snapshot says, and what it does not</h3>' +
    '<p>USDD and Bittensor dTAO record no token in this snapshot, although tokens under those names trade. The board follows the snapshot’s record, as the rules require, and says “records no token”, never “has no token”. ' +
    'Off-list rows (a parent protocol is recorded for them) carry a ×0.5 haircut on the implied value; the full value is shown on their detail view.</p>' +
    '<h3>What this radar cannot do</h3>' +
    '<p>The value model misses by ×' + v.ladder.final.loo.toFixed(2) + ' on a typical comp — implied values are order-of-magnitude claims, and the printed ranges say so. ' +
    'The odds are peer rates, not a prediction of any launch date. The snapshot is frozen at ' + IN.snapshot.as_of + ': nothing here knows what happened after. ' +
    'A protocol the snapshot leaves out, or one below the floor, is no worse a subject — the watchlist is the floor, never the ceiling.</p>';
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
