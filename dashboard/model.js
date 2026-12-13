/* nest/model.js — the radar's whole model, written for this entry (v4).
   main.ts runs this file in Node to write board.json; the dashboard page runs
   the same file again in the browser and checks every value against board.json.
   Nothing here names a protocol: every number comes from the snapshot's own
   fields (tvl_usd, change_7d, listed_at, category, chains, mcap_usd).
   Estimand: implied value = P(token within 2 years | no token yet) x value if
   it launches. Both factors are fitted at runtime on the snapshot's own
   protocols, and every candidate term joins only when it lowers the held-out
   miss on two independent tests. v4 adds interaction/curvature candidate terms
   to both ladders (size x age, age squared, growth split by sign, dated flag);
   the ladders keep only what both held-out tests reward. */
(function (root) {
'use strict';
const YEAR = 365.25 * 864e5, H_YEARS = 2, HUBER = 1, CAT_SHRINK = 4, CAT_PRIOR = 8;
const OUT_CAT = { Bridge: 'bridge', 'Canonical Bridge': 'bridge', 'Liquid Staking': 'lst', 'Liquid Restaking': 'lst', 'Restaked BTC': 'lst', CEX: 'exchange' };
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/, WRAPPED = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;

/* Every protocol lands in exactly one lane: the protocol ledger. */
const LANES = [
  ['watch', 'Ranked · watchlist'], ['early', 'Ranked · early, below the floor'], ['offlist', 'Ranked · off-list, parent recorded'],
  ['comp', 'Token trades · priced comp'], ['nocap', 'Token recorded · not priced'], ['bridge', 'Out · bridge'],
  ['lst', 'Out · liquid staking'], ['exchange', 'Out · exchange'], ['versioned', 'Out · versioned or wrapped']];
function ruleOut(p) {
  if (OUT_CAT[p.category]) return OUT_CAT[p.category];
  if (EXCHANGE.test(p.name)) return 'exchange';
  return VERSIONED.test(p.name) || WRAPPED.test(p.name) ? 'versioned' : null;
}
function laneOf(p, watch, floor) {
  if (p.gecko_id != null || p.symbol != null) return p.mcap_usd > 0 && !ruleOut(p) ? 'comp' : 'nocap';
  if (watch.has(p.slug)) return 'watch';
  return ruleOut(p) || (p.tvl_usd >= floor ? 'offlist' : 'early');
}

/* ---- small numerics: everything below is deterministic, no clock, no Math.random ---- */
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const median = (a) => quantile(a, 0.5);
function quantile(a, q) {
  const s = [...a].sort((x, y) => x - y), i = (s.length - 1) * q, lo = Math.floor(i);
  return s.length ? s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (i - lo) : NaN;
}
function hashUnit(str) { let h = 2166136261; for (const c of str) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0) / 4294967296; }
function rng(seed) { let s = seed >>> 0; return () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9 >>> 0) / 4294967296); }
function solve(A, b) {
  const n = b.length;
  for (let i = 0; i < n; i++) {
    let m = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[m][i])) m = r;
    [A[i], A[m]] = [A[m], A[i]]; [b[i], b[m]] = [b[m], b[i]];
    for (let r = i + 1; r < n; r++) { const f = A[r][i] / A[i][i]; for (let c = i; c < n; c++) A[r][c] -= f * A[i][c]; b[r] -= f * b[i]; }
  }
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) { let t = b[i]; for (let c = i + 1; c < n; c++) t -= A[i][c] * x[c]; x[i] = t / A[i][i]; }
  return x;
}
/* Weighted least squares with a light ridge on every slope (never the intercept). */
function wls(X, y, w, ridge) {
  const k = X[0].length, A = Array.from({ length: k }, () => new Array(k).fill(0)), b = new Array(k).fill(0);
  for (let i = 0; i < X.length; i++) for (let a = 0; a < k; a++) { b[a] += w[i] * X[i][a] * y[i]; for (let c = 0; c < k; c++) A[a][c] += w[i] * X[i][a] * X[i][c]; }
  for (let a = 1; a < k; a++) A[a][a] += ridge;
  return solve(A, b);
}
const dot = (b, x) => x.reduce((s, v, j) => s + v * b[j], 0);
const sig = (z) => 1 / (1 + Math.exp(-z));
/* ---- the value model: ln(cap) of a traded token from its own record, Huber loss, category effect shrunk ---- */
const VALUE_TERMS = [
  ['lt', 'size curve, ln TVL'], ['cat', 'category effect, shrunk'], ['ch', 'chain count, ln'],
  ['g', '7-day TVL growth'], ['age', 'years listed, ln'], ['lt2', 'size squared'],
  ['ltag', 'size x age'], ['gpos', 'growth, positive part'], ['noise', 'control: a coin flip per row']];
function fitValue(rows, terms) {
  const num = terms.filter((t) => t !== 'cat'), useCat = terms.includes('cat');
  const X = rows.map((r) => [1, ...num.map((t) => r.f[t])]);
  if (!terms.includes('lt')) { // the flat multiple: cap = TVL x one median multiple
    const m = median(rows.map((r) => r.y - Math.log(r.p.tvl_usd)));
    return { flat: true, b: [m], cat: {}, num, predict: (f, p) => Math.log(p.tvl_usd) + m };
  }
  let w = rows.map(() => 1), ce = {}, b = null;
  for (let it = 0; it < 20; it++) { // Huber IRLS: downweight the rows the fit misses worst
    b = wls(X, rows.map((r) => r.y - (ce[r.p.category] || 0)), w, 1e-3);
    const base = X.map((x) => dot(b, x));
    if (useCat) {
      const s = {}, n = {};
      rows.forEach((r, i) => { const c = r.p.category; s[c] = (s[c] || 0) + w[i] * (r.y - base[i]); n[c] = (n[c] || 0) + w[i]; });
      ce = {}; for (const c in s) ce[c] = s[c] / (n[c] + CAT_SHRINK);
    }
    w = rows.map((r, i) => { const e = Math.abs(r.y - base[i] - (ce[r.p.category] || 0)); return e <= HUBER ? 1 : HUBER / e; });
  }
  return { b, cat: ce, num, predict: (f, p) => dot(b, [1, ...num.map((t) => f[t])]) + (ce[p.category] || 0) };
}
/* Held-out residuals two ways: leave-one-out, and walk-forward (each newer token priced only from older ones). */
function looResiduals(rows, terms) { return rows.map((r, i) => { const m = fitValue(rows.filter((_, j) => j !== i), terms); return r.y - m.predict(r.f, r.p); }); }
function byListing(rows) { return [...rows].sort((a, b) => (a.p.listed_at || '0000').localeCompare(b.p.listed_at || '0000') || a.p.slug.localeCompare(b.p.slug)); }
function wfResiduals(rows, terms) {
  const s = byListing(rows), out = [];
  for (let i = Math.floor(s.length * 0.6); i < s.length; i++) out.push(s[i].y - fitValue(s.slice(0, i), terms).predict(s[i].f, s[i].p));
  return out;
}
const miss = (res) => Math.exp(median(res.map(Math.abs)));
/* The ladder: terms join in a fixed order and stay only if they lower BOTH held-out misses. */
function valueLadder(rows) {
  let kept = [], cur = { loo: miss(looResiduals(rows, [])), wf: miss(wfResiduals(rows, [])) };
  const steps = [{ term: 'flat', label: 'flat median multiple', ...cur, kept: true, base: true }];
  for (const [t, label] of VALUE_TERMS) {
    const trial = [...kept, t], m = { loo: miss(looResiduals(rows, trial)), wf: miss(wfResiduals(rows, trial)) };
    const ok = m.loo < cur.loo && m.wf < cur.wf;
    steps.push({ term: t, label, ...m, kept: ok });
    if (ok) { kept = trial; cur = m; }
  }
  return { kept, steps, final: cur };
}
/* Nested: the ladder itself re-run inside each of ten folds, so the miss also pays for choosing the terms. */
function nestedMiss(comps) {
  const res = [], picks = {};
  for (let k = 0; k < 10; k++) {
    const tr = comps.filter((_, i) => i % 10 !== k), te = comps.filter((_, i) => i % 10 === k), lad = valueLadder(tr), m = fitValue(tr, lad.kept);
    picks[lad.kept.join('+') || 'flat'] = (picks[lad.kept.join('+') || 'flat'] || 0) + 1;
    for (const r of te) res.push(r.y - m.predict(r.f, r.p));
  }
  return { miss: miss(res), picks };
}
function bootstrap(comps, terms, n) {
  const R = rng(20261214), draws = [];
  for (let i = 0; i < n; i++) { const s = comps.map(() => comps[Math.floor(R() * comps.length)]); draws.push(fitValue(s, terms).b); }
  return draws[0].map((_, j) => { const v = draws.map((d) => d[j]), m = v.reduce((a, b) => a + b, 0) / n; return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (n - 1)); });
}
/* Are the printed ranges honest? Leave-one-out: each token's band from the other tokens' held-out misses.
   Walk-forward: each newer token's band from older tokens alone, their own leave-one-out misses. */
function rangeHonesty(comps, terms, loo) {
  const inBand = (e, pool) => [quantile(pool, 0.25) <= e && e <= quantile(pool, 0.75), quantile(pool, 0.1) <= e && e <= quantile(pool, 0.9), Math.abs(e) <= Math.log(3)];
  const L = loo.map((e, i) => inBand(e, loo.filter((_, j) => j !== i)));
  const s = byListing(comps), W = [];
  for (let i = Math.floor(s.length * 0.6); i < s.length; i++) { const tr = s.slice(0, i); W.push(inBand(s[i].y - fitValue(tr, terms).predict(s[i].f, s[i].p), looResiduals(tr, terms))); }
  const share = (a, k) => a.filter((x) => x[k]).length / a.length;
  return { loo: [share(L, 2), share(L, 0), share(L, 1)], wf: [share(W, 2), share(W, 0), share(W, 1)], nWf: W.length };
}


/* ---- token odds: the share of peers like this one that record a token, logistic, then a 2-year hazard ---- */
const ODDS_TERMS = [['age', 'years listed, ln'], ['cs', 'category token share, shrunk'], ['lt', 'size, ln TVL'], ['g', '7-day TVL growth'], ['ch', 'chain count, ln'],
  ['lt2', 'size squared'], ['age2', 'age squared'], ['ltag', 'size x age'], ['gpos', 'growth, positive part'], ['gneg', 'growth, negative part'],
  ['dated', 'listing date recorded'], ['nch', 'chain count, raw'], ['noise', 'control: a coin flip per row']];
function catShares(train) {
  const n = {}, k = {}, p0 = train.reduce((s, r) => s + r.y, 0) / train.length;
  for (const r of train) { const c = r.p.category; n[c] = (n[c] || 0) + 1; k[c] = (k[c] || 0) + r.y; }
  return { p0, of: (r, self) => { const c = r.p.category, d = self ? r.y : 0, nn = (n[c] || 0) - (self ? 1 : 0); return ((k[c] || 0) - d + CAT_PRIOR * p0) / (nn + CAT_PRIOR * 1); } };
}
function fitOdds(train, terms) {
  const cs = catShares(train), lg = (q) => Math.log(clamp(q, 1e-3, 1 - 1e-3) / (1 - clamp(q, 1e-3, 1 - 1e-3)));
  const row = (r, f, self) => [1, ...terms.map((t) => (t === 'cs' ? lg(cs.of(r, self)) : f[t]))];
  const X = train.map((r) => row(r, r.f, true)), y = train.map((r) => r.y);
  let b = new Array(X[0].length).fill(0); b[0] = lg(cs.p0);
  for (let it = 0; it < 25; it++) { // IRLS for the logistic fit, ridge 0.5 on slopes
    const mu = X.map((x) => sig(dot(b, x))), w = mu.map((m) => Math.max(m * (1 - m), 1e-4));
    b = wls(X, X.map((x, i) => dot(b, x) + (y[i] - mu[i]) / w[i]), w, 0.5);
  }
  return { b, terms, prob: (r, f) => sig(dot(b, row(r, f || r.f, false))) };
}
const brier = (pairs) => pairs.reduce((s, [q, y]) => s + (q - y) ** 2, 0) / pairs.length;
function auc(pairs) { // rank AUC with ties counted half
  const pos = pairs.filter(([, y]) => y === 1).map(([q]) => q), neg = pairs.filter(([, y]) => y === 0).map(([q]) => q);
  if (!pos.length || !neg.length) return NaN;
  let wins = 0;
  for (const p of pos) for (const n of neg) wins += p > n ? 1 : p === n ? 0.5 : 0;
  return wins / (pos.length * neg.length);
}
function oddsCvPairs(rows, terms) { // ten folds by slug order
  const out = [];
  for (let k = 0; k < 10; k++) { const tr = rows.filter((_, i) => i % 10 !== k), m = fitOdds(tr, terms); rows.forEach((r, i) => { if (i % 10 === k) out.push([m.prob(r), r.y]); }); }
  return out;
}
const oddsCv = (rows, terms) => brier(oddsCvPairs(rows, terms));
function oddsWf(rows, terms) { // older-listed peers price the newest 40%, in four blocks
  const s = byListing(rows), n = s.length, out = [];
  for (let k = 0; k < 4; k++) {
    const a = Math.floor(n * (0.6 + 0.1 * k)), z = Math.floor(n * (0.7 + 0.1 * k)), m = fitOdds(s.slice(0, a), terms);
    for (let i = a; i < z; i++) out.push([m.prob(s[i]), s[i].y]);
  }
  return { brier: brier(out), auc: auc(out), base: brier(out.map(([, y]) => [s.slice(0, Math.floor(n * 0.6)).reduce((t, r) => t + r.y, 0) / Math.floor(n * 0.6), y])), hit: out.filter(([q, y]) => (q >= 0.5) === (y === 1)).length / out.length };
}
function oddsLadder(rows) {
  let kept = [], cur = { cv: oddsCv(rows, []), wf: oddsWf(rows, []).brier };
  const steps = [{ term: 'base', label: 'base rate of peers', ...cur, kept: true, base: true }];
  for (const [t, label] of ODDS_TERMS) {
    const trial = [...kept, t], m = { cv: oddsCv(rows, trial), wf: oddsWf(rows, trial).brier }, ok = m.cv < cur.cv && m.wf < cur.wf;
    steps.push({ term: t, label, ...m, kept: ok });
    if (ok) { kept = trial; cur = m; }
  }
  return { kept, steps, final: cur };
}

/* ---- farm plans: concrete steps, each with its cost and its time ---- */
const GAS = { Ethereum: 3.5, Bitcoin: 1.5, Tron: 1.2, Solana: 0.01, BSC: 0.08, Avalanche: 0.05, Base: 0.05, Arbitrum: 0.05, Polygon: 0.02 }; // $ a transaction
const KIND = {
  lend: ['Lending', 'CDP', 'CDP Manager', 'Uncollateralized Lending', 'Collateral Markets', 'Dual-Token Stablecoin', 'Collateral Management'],
  trade: ['Dexs', 'Derivatives', 'Options', 'Prediction Market', 'Synthetics', 'Interest Rate Derivatives', 'OTC Marketplace'],
  vault: ['Risk Curators', 'Onchain Capital Allocator', 'Yield', 'Yield Aggregator', 'Stablecoin Wrapper', 'Basis Trading', 'Liquidity Manager', 'Leveraged Farming', 'Indexes', 'Farm', 'Options Vault', 'CeDeFi'],
  stake: ['Restaking', 'Staking Pool', 'Chain', 'Governance Incentives', 'Insurance', 'Anchor BTC', 'Decentralized BTC'],
  rwa: ['RWA'], pay: ['Payments'],
};
const kindOf = (c) => Object.keys(KIND).find((k) => KIND[k].includes(c)) || 'vault';
const ACT = { lend: 'supply USDC and borrow at most 30% against it', trade: 'provide two-sided liquidity or trade its core market', vault: 'deposit USDC into its largest vault', stake: 'stake or delegate into its main pool', rwa: 'pass KYC and mint its tokenised asset with USDC', pay: 'open a channel or route payments through it' };
const fmt = (x) => (x >= 100 ? `$${Math.round(x).toLocaleString('en-US')}` : `$${x.toFixed(2)}`);
/* Scenario (stated on the page, not hidden): 10% of the implied value goes to users; an active farmer's
   qualifying actions earn 10x a passive deposit's share; the ticket scales with the protocol's size
   ($500 under $10M TVL, $1,000 under $100M, $2,500 under $1B, $5,000 above) held for 26 weeks — a
   points season, not a quarter; capital charged 2% a year (above T-bills); time is not charged,
   but FARM needs $20 of net per hour of work. */
const TICKETS = [[1e7, 500], [1e8, 1000], [1e9, 2500], [Infinity, 5000]];
function ticketFor(tvl) { for (const [lim, t] of TICKETS) if (tvl < lim) return t; return 5000; }
function farmPlan(r, o) {
  const p = r.p, chain = p.chains[0] || 'Ethereum', gas = GAS[chain] ?? 0.3, k = kindOf(p.category), T = ticketFor(p.tvl_usd), W = o.weeks;
  const kyc = k === 'rwa', bps = { lend: 5, trade: 30, vault: 0, stake: 0, rwa: 10, pay: 5 }[k];
  const steps = [
    { day: 'Day 0', text: `Fund a fresh wallet on ${chain} with ${fmt(T)} of USDC and ${fmt(gas * 8)} of gas from an exchange`, cost: gas + 1, min: 15 },
    kyc ? { day: 'Day 0', text: `Pass ${p.name}'s KYC with that wallet (1 to 3 days) before any deposit`, cost: 0, min: 30 } : { day: 'Day 0', text: `Read ${p.name}'s docs for a points or season page and its withdrawal delay; note both`, cost: 0, min: 20 },
    { day: kyc ? 'Day 3' : 'Day 1', text: `Approve and ${ACT[k]} on ${p.name} with the ${fmt(T)}`, cost: 2 * gas + (T * bps) / 1e4, min: 15 },
    { day: `Weekly ×${W}`, text: `Check the position, any points balance and its TVL against today's ${fmt(p.tvl_usd / 1e6)}M; top up gas`, cost: 0, min: 5 * W },
    { day: 'Any day', text: `Exit early if TVL falls 40% below today or a risk report names ${p.name}; claim only from a link its own app shows`, cost: 0, min: 0 },
    { day: `Day ${7 * W}`, text: `Withdraw (queues can take days), swap back to USDC and return it to the exchange`, cost: 2 * gas + (T * bps) / 1e4 + 1, min: 25 },
  ];
  const carry = T * o.carry * (W / 52), fees = steps.reduce((s, x) => s + x.cost, 0), hours = steps.reduce((s, x) => s + x.min, 0) / 60;
  const slice = ((T * W / 52) / p.tvl_usd) * o.activity; // your share of counted dollar-days, times the activity multiple
  const drop = r.implied * o.share * slice, net = drop - fees - carry, perHour = net / hours;
  const verdict = net > 0 && perHour >= o.hurdle ? 'FARM' : net > 0 ? 'MARGINAL' : 'SKIP';
  steps.push({ day: 'Budget', text: `${fmt(fees)} gas and fees + ${fmt(carry)} capital charge (${(o.carry * 100).toFixed(0)}% a year) on ${fmt(T)} for ${W} weeks, ${hours.toFixed(1)} h of work, against an expected drop of ${fmt(drop)} (${(o.share * 100).toFixed(0)}% of ${fmt(r.implied / 1e6)}M to users, your ${(slice * 100).toFixed(4)}% of counted dollar-days at ${o.activity}x activity): net ${fmt(net)} (${perHour >= 0 ? '+' : '-'}$${Math.abs(perHour).toFixed(0)}/h vs the $${o.hurdle}/h hurdle), ${verdict}`, cost: fees + carry, min: 0 });
  return { steps, fees, carry, hours, drop, net, perHour, verdict, slice, kind: k };
}

/* ---- run everything ---- */
function run(snap, opt) {
  const o = Object.assign({ share: 0.10, weeks: 26, carry: 0.02, activity: 10, hurdle: 20, tickets: '$500 under $10M TVL, $1,000 under $100M, $2,500 under $1B, $5,000 above', nested: true, boot: 200 }, opt || {});
  const asOf = Date.parse(snap.as_of), watch = new Set(snap.watchlist), floor = snap.floor_usd;
  const ages = snap.protocols.filter((p) => p.listed_at).map((p) => (asOf - Date.parse(p.listed_at)) / YEAR), undated = median(ages);
  const all = snap.protocols.map((p) => ({ p, lane: laneOf(p, watch, floor), f: features(p, asOf, undated) }));
  const ledger = LANES.map(([id, label]) => ({ id, label, n: all.filter((r) => r.lane === id).length }));
  // value
  const comps = all.filter((r) => r.lane === 'comp').map((r) => ({ ...r, y: Math.log(r.p.mcap_usd) }));
  const vl = valueLadder(comps), vm = fitValue(comps, vl.kept), loo = looResiduals(comps, vl.kept), wfr = wfResiduals(comps, vl.kept);
  const q = { p10: quantile(loo, 0.1), p25: quantile(loo, 0.25), p75: quantile(loo, 0.75), p90: quantile(loo, 0.9) };
  const ranges = rangeHonesty(comps, vl.kept, loo);
  const nested = o.nested ? nestedMiss(comps) : null;
  const boot = o.boot > 0 ? bootstrap(comps, vl.kept, o.boot) : [];
  // odds
  const peers = all.filter((r) => !ruleOut(r.p)).map((r) => ({ ...r, y: r.lane === 'comp' || r.lane === 'nocap' ? 1 : 0 }));
  const ol = oddsLadder(peers), om = fitOdds(peers, ol.kept), owf = oddsWf(peers, ol.kept), ob = oddsWf(peers, []);
  const record = [[0, 1], [1, 2], [2, 3], [3, 99]].map(([a, z]) => { const g = peers.filter((r) => r.f.dated && r.f.yrs >= a && r.f.yrs < z); return { a, z, n: g.length, share: g.length ? g.reduce((s, r) => s + r.y, 0) / g.length : 0 }; });
  // the board: every protocol with no token recorded that the house's own rule does not set aside.
  // Off-list rows carry a x0.5 haircut: DefiLlama records a parent protocol for them, so they are
  // likely not a standalone launch; the full value is shown beside the haircut on the detail view.
  const board = all.filter((r) => ['watch', 'early', 'offlist'].includes(r.lane)).map((r) => {
    const v = Math.exp(vm.predict(r.f, r.p)), now = om.prob(r), later = om.prob(r, features(r.p, asOf + H_YEARS * YEAR, undated));
    const odds = clamp((later - now) / (1 - now), 0.01, 0.95); // a token within 2 years, given none so far
    const haircut = r.lane === 'offlist' ? 0.5 : 1;
    return { ...r, value: v, now, odds, haircut, implied: Math.max(1, Math.round(v * odds * haircut)) };
  });
  board.sort((a, b) => b.implied - a.implied || a.p.slug.localeCompare(b.p.slug));
  board.forEach((r, i) => { r.rank = i + 1; r.plan = farmPlan(r, o); r.lo = { p10: r.implied * Math.exp(q.p10), p25: r.implied * Math.exp(q.p25), p75: r.implied * Math.exp(q.p75), p90: r.implied * Math.exp(q.p90) }; });
  const compsOut = comps.map((r, i) => ({ slug: r.p.slug, name: r.p.name, category: r.p.category, tvl: r.p.tvl_usd, cap: r.p.mcap_usd, fit: Math.exp(r.y - loo[i]), listed: r.p.listed_at }));
  return { o, asOf: snap.as_of, undated, ledger, value: { ladder: vl, model: { b: vm.b, num: vm.num, cat: vm.cat }, q, ranges, nested, boot, bootN: o.boot, n: comps.length, wfN: wfr.length, within3: loo.filter((e) => Math.abs(e) <= Math.log(3)).length / loo.length },
    odds: { ladder: ol, b: om.b, terms: ol.kept, final: ol.final, auc: { cv: auc(oddsCvPairs(peers, ol.kept)), wf: owf.auc }, wf: owf, base: ob, n: peers.length, tokens: peers.filter((r) => r.y).length, record }, board, comps: compsOut };
}
/* ---- features: the snapshot's figures, nothing else ---- */
function features(p, asOf, undatedYears) {
  const yrs = p.listed_at ? Math.max(0, (asOf - Date.parse(p.listed_at)) / YEAR) : null;
  const lt = Math.log(p.tvl_usd / 1e8), age = Math.log1p(yrs ?? undatedYears), g = clamp((p.change_7d ?? 0) / 100, -0.5, 0.5);
  return {
    yrs, dated: yrs != null, lt, g, age,
    lt2: lt * lt, age2: age * age, ltag: lt * age,
    gpos: Math.max(0, g), gneg: Math.min(0, g),
    ch: Math.log(Math.max(1, p.chains.length)), nch: Math.min(10, p.chains.length), noise: hashUnit(p.slug) - 0.5,
  };
}
root.Radar = { run, farmPlan, LANES, VALUE_TERMS, ODDS_TERMS, kindOf, quantile };
})(typeof window !== 'undefined' ? window : globalThis);
