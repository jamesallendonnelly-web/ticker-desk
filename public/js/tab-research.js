// The Research tab: your research notes, events and pay.
import {researchLock} from './data.js';
import {periodTable} from './ptable.js';
import {signed, f0, f2, short, fmt, dateFmt} from './fmt.js';
import {ago, esc, num} from './ui.js';
import {buyClusters, holders, insidersByPerson} from './owners.js';

// ---------- Your research: what your Stock Research Drive folder says about this company ----------
const driveUrl = u => typeof u === 'string' && /^https:\/\/(docs|drive)\.google\.com\/[^\s"'<>]*$/.test(u) ? u : null;
export function researchSection(ctx) {
  const {co} = ctx, px = co.price, r = co.research;
  if (!r) return researchLock.locked ? `<section id="mine"><h2>Your research</h2>
    <p class="note">${researchLock.why === 'sign-in' ? 'Your notes from Drive show here once this browser is signed in as you. Reload the page to sign in again.' : 'Your notes from Drive are on the site but hidden until sign-in is on. Once Cloudflare Access protects this site, they show here for you alone.'}</p></section>` : '';
  const v = r.value, cur = v?.currency || 'USD', last = px?.last;
  const up = x => num(x) && num(last) && (px.currency || 'USD') === cur ? `<span class="${x >= last ? 'up' : 'dn'}">${fmt.pct(x / last - 1)}</span> vs price` : '';
  const tiles = v ? [['Bear', v.bear], ['Base', v.base], ['Bull', v.bull]].filter(([, x]) => num(x))
    .map(([l, x]) => `<div class="tile"><div class="tl">${l} value</div><div class="tv">${fmt.price(x, cur)}</div><div class="ts">${up(x) || '&nbsp;'}</div></div>`) : [];
  const facts = [];
  if (v && tiles.length) facts.push(`<b>Values:</b> per share, from ${esc(v.doc || 'your value review')}${v.date ? ', ' + esc(dateFmt(v.date)) : ''}.`);
  const nk = {revenue: 'revenue', ebit: 'EBIT', ebitda: 'EBITDA', eps: 'EPS', fcf: 'free cash flow'};
  const ntm = Object.keys(nk).filter(k => num(r.ntm?.[k])).map(k => `${nk[k]} ${k === 'eps' ? (r.ntmCurrency && r.ntmCurrency !== 'USD' ? r.ntmCurrency + ' ' : '') + fmt.ps(r.ntm[k]) : fmt.money(r.ntm[k], r.ntmCurrency || cur)}`);
  if (ntm.length) facts.push(`<b>Your estimates:</b> ${ntm.join(', ')}${r.ntmBasis ? ' (' + esc(r.ntmBasis) + ')' : ''}.`);
  if (r.guidance) facts.push(`<b>Against guidance:</b> ${esc(r.guidance)}`);
  if (r.tam && r.thesis) facts.push(`<b>Market:</b> ${esc(r.tam)}`);
  if (r.cashConv) facts.push(`<b>Cash conversion:</b> ${esc(r.cashConv)}`);
  if (r.dilution) facts.push(`<b>Stock pay and dilution:</b> ${esc(r.dilution)}`);
  const docs = (r.docs || []).filter(d => driveUrl(d.url)).slice(0, 8);
  const newer = (r.newDocs || []).filter(d => driveUrl(d.url)).slice(0, 6);
  const folder = driveUrl(r.folder);
  const ul = (h, a) => a?.length ? `<div class="rcol"><h3>${h}</h3><ul class="facts">${a.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : '';
  const cols = [ul('Thesis', r.thesis), ul('Risks', r.risks), ul('What to watch', r.watch)].filter(Boolean);
  const valRows = (r.valuation || []).map(x => `<tr><th scope="row" class="lft">${esc(x.label)}</th><td>${esc(x.value)}</td></tr>`).join('');
  const cats = (r.catalysts || []).map(c => `<li><b>${esc(dateFmt(c.date))}:</b> ${esc(c.what)}</li>`).join('');
  const docList = d => `<li><a href="${esc(driveUrl(d.url))}" target="_blank" rel="noopener">${esc(d.title || 'Document')}</a>${d.date ? ' · ' + esc(dateFmt(d.date)) : ''}</li>`;
  return `<section id="mine"><h2>Your research</h2>
    ${r.view ? `<p class="view">${esc(r.view)}</p>` : r.summary ? `<p class="quote">${esc(r.summary)}<span class="qs">Summary of your Drive notes${r.asOf ? ', newest ' + esc(dateFmt(r.asOf)) : ''}</span></p>` : ''}
    ${tiles.length ? `<div class="tiles">${tiles.join('')}</div>` : ''}
    ${cols.length ? `<div class="rgrid">${cols.join('')}</div>` : ''}
    ${valRows ? `<h3>Valuation</h3><div class="tw"><table class="gtab"><tbody>${valRows}</tbody></table></div>` : ''}
    ${kpiTable(r.kpis)}
    ${kpiTable(r.kpisMonthly, 'Your monthly KPIs')}
    ${facts.length ? `<ul class="facts">${facts.map(f => `<li>${f}</li>`).join('')}</ul>` : ''}
    ${cats ? `<h3>Coming up</h3><ul class="facts">${cats}</ul>` : ''}
    ${r.pending ? `<p class="warn">This company's folder has no summary yet, only its newest documents. Ask Claude to refresh your research to add the summary, values and estimates.</p>` : ''}
    ${newer.length ? `<h3>Newer in Drive than this summary</h3><ul class="facts">${newer.map(docList).join('')}</ul>` : ''}
    ${docs.length ? `<details class="rdocs"><summary>Source documents (${docs.length})</summary><ul class="facts">${docs.map(docList).join('')}</ul></details>` : ''}
    <p class="note">From your Stock Research folder in Drive${r.asOf ? ', newest note ' + esc(dateFmt(r.asOf)) : ''}${folder ? ` (<a href="${esc(folder)}" target="_blank" rel="noopener">open folder</a>)` : ''}${researchLock.asOf ? ', synced ' + esc(ago(Date.parse(researchLock.asOf))) : ''}.</p></section>`;
}
// Your tracked KPIs, oldest period on the left, newest on the right
const curSym = c => ({USD: '$', CAD: 'C$', JPY: '¥', GBP: '£', EUR: '€', SEK: 'SEK '}[c || 'USD'] ?? c + ' ');
const kpiCell = (v, u, c) => !num(v) ? '—' : u === '%' ? fmt.pct1(v) : u === 'x' ? fmt.x(v) : u === 'bp' ? signed(f0.format(Math.abs(v)) + 'bp', v)
  : u === '$' ? signed(curSym(c) + (Math.abs(v) >= 1e5 ? short(Math.abs(v)) : (Math.abs(v) < 100 ? f2 : f0).format(Math.abs(v))), v) : Math.abs(v) >= 1e5 ? fmt.sh(v) : signed(f0.format(Math.abs(v)), v);
function kpiTable(k, title = 'Your KPIs') {
  if (!k?.rows?.length || !(k.periods?.length > 1)) return '';
  return `<h3>${esc(title)}</h3><div class="tw"><table class="gtab"><thead><tr><th class="corner lft" scope="col"></th>${k.periods.map(p => `<th scope="col">${esc(p)}</th>`).join('')}</tr></thead><tbody>
    ${k.rows.map(r => `<tr><th scope="row" class="lft">${esc(r.label)}${r.calc ? ' <span class="s">(worked out here)</span>' : ''}</th>${r.values.map(v => `<td>${kpiCell(v, r.unit, k.currency)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
    ${k.source ? `<p class="note">From ${esc(k.source)}.${k.rows.some(r => r.calc) ? ' Margins marked "worked out here" are the profit row ÷ the sales row, computed by the site rather than copied.' : ''}</p>` : ''}`;
}

// ---------- management pay ----------
export function paySection({co, m, deep}) {
  const p = deep.pay;
  if (!deep.pay && !deep.at) return `<section id="pay"><h2>Management pay</h2><p class="note">Reading the latest proxy statement…</p></section>`;
  if (!p) return `<section id="pay"><h2>Management pay</h2><p class="note">No proxy statement (DEF 14A) in the recent SEC filings.</p></section>`;
  const yrs = p.years.slice(-5);
  const peoVal = (r, tag) => { if (num(r[tag])) return r[tag]; const vs = Object.values(r.peo || {}).map(x => x[tag]).filter(num); return vs.length ? vs.reduce((s, v) => s + v, 0) : null; };
  const row = (l, f, cls = '') => `<tr class="${cls}"><th scope="row">${l}</th>${yrs.map(r => { const v = f(r); const ok = num(v) || (typeof v === 'string' && v); return `<td class="${(num(v) && v < 0) || (typeof v === 'string' && /^[−-]/.test(v)) ? 'neg' : ''}">${ok ? v : '—'}</td>`; }).join('')}</tr>`;
  const $m = v => num(v) ? fmt.money(v) : null;
  const ni = r => { const a = m?.allAnnual.find(x => Math.abs(Date.parse(x.end) - Date.parse(r.end)) < 20 * 86400000); return a ? m.lines.netIncome?.[a.key]?.v : r.NetIncomeLoss; };
  const tbl = yrs.length ? `<div class="tw"><table class="gtab"><thead><tr><th class="corner lft" scope="col"></th>${yrs.map(r => `<th scope="col">${esc(r.end.slice(0, 4))}</th>`).join('')}</tr></thead><tbody>
    ${row('CEO pay, summary table', r => $m(peoVal(r, 'PeoTotalCompAmt')), 'total')}
    ${row('CEO pay actually paid', r => $m(peoVal(r, 'PeoActuallyPaidCompAmt')))}
    ${row('Other executives, average', r => $m(r.NonPeoNeoAvgTotalCompAmt))}
    ${row('Other executives, actually paid', r => $m(r.NonPeoNeoAvgCompActuallyPaidAmt))}
    ${row('CEO pay ÷ net income', r => { const a = peoVal(r, 'PeoTotalCompAmt'), n = ni(r); return num(a) && num(n) && n > 0 ? fmt.pct(a / n) : null; }, 'ratio')}
    ${row('Value of $100 in the stock', r => num(r.TotalShareholderRtnAmt) ? '$' + f0.format(r.TotalShareholderRtnAmt) : null)}
    ${row('Value of $100 in peers', r => num(r.PeerGroupTotalShareholderRtnAmt) ? '$' + f0.format(r.PeerGroupTotalShareholderRtnAmt) : null)}
    ${p.measure ? row(esc(p.measure) + ' (company-chosen measure)', r => num(r.CoSelectedMeasureAmt) ? (Math.abs(r.CoSelectedMeasureAmt) > 1000 ? fmt.money(r.CoSelectedMeasureAmt) : f2.format(r.CoSelectedMeasureAmt)) : null) : ''}
  </tbody></table></div>` : '';
  // Summary compensation: one row per executive, fiscal years left to right
  const sctRows = p.sct ? p.sct.rows.filter(r => r.year >= Math.max(...p.sct.rows.map(x => x.year)) - 2) : [];
  const sctYears = [...new Set(sctRows.map(r => r.year))];
  const execs = [...new Set(sctRows.map(r => r.name))].slice(0, 10);
  const sct = sctRows.length ? `<h3>Summary compensation table, latest years</h3>${periodTable({corner: 'Executive', caption: 'Summary compensation',
    cols: sctYears.map(y => ({key: y, sort: String(y), label: String(y)})),
    rows: execs.map(n => ({label: esc(n), cell: c => { const r = sctRows.find(x => x.name === n && x.year === c.key); return r ? fmt.money(r.total * (p.scaledFromThousands ? 1000 : 1)) : null; }}))})}` : '';
  const ratio = p.payRatio ? `<p class="note"><b>CEO pay ratio:</b> ${f0.format(p.payRatio)} to 1${p.medianPay ? `; median employee ${fmt.money(p.medianPay)}` : ''}.</p>` : '';
  return `<section id="pay"><h2>Management pay</h2>
    <p class="note">From the <a href="${esc(p.url)}" target="_blank" rel="noopener">proxy filed ${dateFmt(p.date)}</a>${p.peoNames?.length ? ', CEO ' + esc(p.peoNames.join(', ')) : ''}. "Actually paid" is the SEC's measure that marks equity awards to market, so it moves with the stock.${p.scaledFromThousands ? ' The company tagged pay in thousands; shown here in dollars.' : ''}</p>
    ${tbl}${ratio}${sct}</section>`;
}

// ---------- events: the last 20 results releases ----------
export function eventsSection({co, deep}) {
  const rel = (co.materials || []).filter(x => x.kind === 'Results').slice(0, 20), ir = (co.materials || []).filter(x => x.kind !== 'Results').slice(0, 10);
  if (!rel.length && !ir.length) return `<section id="ev"><h2>Events</h2><p class="note">No earnings releases or investor materials in recent SEC filings.</p></section>`;
  const os = deep.outlooks || {};
  const prevMid = {};
  const sorted = [...rel].sort((a, b) => a.date.localeCompare(b.date));
  const notes = {};
  for (const r of sorted) { const o = os[r.acc]; if (!o) continue; const ch = [];
    for (const it of o.items || []) { const k = it.metric + '|' + (it.period?.label || ''), mid = (it.low + it.high) / 2;
      if (num(prevMid[k]) && prevMid[k]) { const d = mid / prevMid[k] - 1; if (Math.abs(d) > 0.002) ch.push(`<span class="${d > 0 ? 'up' : 'dn'}">${esc(it.label)} ${esc(it.period?.label || '')} ${d > 0 ? 'raised' : 'cut'} ${fmt.pct(Math.abs(d))}</span>`); }
      prevMid[k] = mid; }
    notes[r.acc] = {n: o.items?.length || 0, ch, s: o.sentences?.[0]}; }
  const callNotes = co.research?.events || {};
  const li = rel.map(r => { const n = notes[r.acc], d = r.docs.find(x => /^EX-99/i.test(x.type)) || r.docs[0];
    return `<li><div class="eh"><b>${dateFmt(r.date)}</b>${d ? `<a href="${esc(d.url)}" target="_blank" rel="noopener">Results release</a>` : ''}${r.docs.filter(x => x !== d && x.url).slice(0, 2).map(x => `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.label)}</a>`).join('')}
      <span class="note">${n ? (n.n ? `${n.n} guided figure${n.n === 1 ? '' : 's'}` : 'no figures in the outlook') : os && deep.at ? 'not readable' : 'reading…'}</span></div>
      ${n?.ch?.length ? `<ul class="eo">${n.ch.map(c => `<li>${c}</li>`).join('')}</ul>` : ''}${n?.s ? `<p class="quote">${esc(n.s.slice(0, 300))}</p>` : ''}${callNotes[r.date] ? `<p class="quote">${esc(callNotes[r.date])}<span class="qs">Your notes</span></p>` : ''}</li>`; }).join('');
  return `<section id="ev"><h2>Events: the last ${rel.length} results</h2><ul class="evl">${li}</ul>
    ${ir.length ? `<h3>Investor days, conferences and other materials</h3><ul class="evl">${ir.map(r => `<li><div class="eh"><b>${dateFmt(r.date)}</b>${r.docs.slice(0, 3).map(x => `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.label)}</a>`).join('')}</div></li>`).join('')}</ul>` : ''}
    <p class="note">Each results release's outlook is read for guided figures and compared with the one before. Guided figures said on earnings calls are read from the call transcripts saved each day (numbers only; the transcripts aren't shown here) and marked T; investor days and conferences come in through the slides companies file (8-K item 7.01) and your own call notes in the research file.</p></section>`;
}

// ---------- Holders of 5% or more: Schedule 13D and 13G (owners.js) ----------
const KIND = {active: ['13D', 'may act to influence the company'], institution: ['13G', 'institution, passive'], passive: ['13G', 'passive'], 'pre-listing': ['13G', 'held since before the listing']};
const secUrl = (cik, f) => `https://www.sec.gov/Archives/edgar/data/${+cik}/${f.acc.replace(/-/g, '')}/${f.doc}`;
export function ownersSection({co, deep}) {
  const o = deep.owners, cik = co.entry?.cik;
  if (!o || !cik) return '';
  const rows = holders(o.filings, cik);
  // stakes the company itself reported in others (Amazon in Agility Robotics)
  const out = (o.filings || []).filter(f => f.p && f.p.issuerCik !== +cik && f.p.filerCik === +cik);
  const lastOut = [...new Map(out.sort((a, b) => b.date.localeCompare(a.date)).map(f => [f.p.issuerCik, f])).values()];
  if (!rows.length && !lastOut.length) return o.all ? `<section id="own"><h2>Holders of 5% or more</h2><p class="note">${o.all} Schedule 13D and 13G filings name ${esc(co.sym)}, all in the text format used before December 2024, which isn't read here; they're on EDGAR.</p></section>` : '';
  const pct = v => num(v) ? f2.format(v).replace(/\.?0+$/, '') + '%' : '—';
  const chg = r => num(r.chg) && Math.abs(r.chg) >= 0.05 ? ` <span class="s${r.chg < 0 ? ' neg' : ''}">${r.chg > 0 ? '+' : '−'}${f2.format(Math.abs(r.chg)).replace(/\.?0+$/, '')} pts</span>` : '';
  const tr = r => { const [f, k] = KIND[r.kind]; return `<tr${r.exit ? ' class="ind"' : ''}><th scope="row" class="lft">${esc(caseName(r.name))}${r.others ? ` <span class="s">and ${r.others} related filer${r.others > 1 ? 's' : ''}, one group</span>` : ''}</th>
    <td>${pct(r.pct)}${chg(r)}</td><td>${num(r.shares) ? (r.shares ? fmt.shm(r.shares) : '0') : '—'}</td><td>${f} <span class="s">${esc(k)}</span></td><td>${dateFmt(r.event)}</td><td><a href="${esc(secUrl(cik, r))}" target="_blank" rel="noopener">${esc(r.form.replace('SCHEDULE ', ''))}</a> <span class="s">${dateFmt(r.date)}</span></td></tr>`; };
  const live = rows.filter(r => !r.exit), gone = rows.filter(r => r.exit);
  const head = '<thead><tr><th scope="col" class="corner lft">Holder</th><th scope="col">Stake</th><th scope="col">Shares</th><th scope="col">Form</th><th scope="col">As of</th><th scope="col">Latest filing</th></tr></thead>';
  const nOld = Math.max(0, (o.all || 0) - (o.filings || []).length);
  return `<section id="own"><h2>Holders of 5% or more</h2>
    ${rows.length ? `<div class="tw"><table class="gtab">${head}<tbody>${live.map(tr).join('')}${gone.length ? `<tr class="sub"><th scope="row" class="lft" colspan="6">Now under 5%</th></tr>${gone.map(tr).join('')}` : ''}</tbody></table></div>` : ''}
    ${lastOut.length ? `<h3>Stakes ${esc(co.sym)} has reported in other companies</h3><ul class="plain">${lastOut.map(f => { const p = f.p.people[0]; return `<li><a href="${esc(secUrl(cik, f))}" target="_blank" rel="noopener">${esc(f.p.form.replace('SCHEDULE ', ''))}</a> on ${esc(issuerName(f))}: ${pct(p.pct)}${num(p.shares) ? `, ${fmt.shm(p.shares)} shares` : ''}, as of ${dateFmt(f.p.event || f.date)}</li>`; }).join('')}</ul>` : ''}
    <p class="note">From each holder's latest Schedule 13D or 13G naming ${esc(co.sym)} as the issuer, with the change on that holder's previous one. A 13D is filed by a holder who may act to influence the company (an activist, a founder, a controlling group); a 13G by a passive one. A group's members each report the group's whole stake, so it shows once. The stake is the filing's percent of the class (${esc(rows[0]?.cls || 'common stock')}) on its event date; holders under 5% have to say so, which is how an exit shows.${nOld ? ` ${nOld} older filing${nOld > 1 ? 's' : ''} in the text format used before December 2024 aren't read here; they're on EDGAR.` : ''}</p></section>`;
}
// Insiders by person: open-market buys and sells from the Form 4s read for the price chart, the last 12 months and
// the whole period, and any cluster buying (three or more insiders within 90 days)
export function insidersSection({co, deep}) {
  const ins = deep.insider;
  if (!ins?.txs?.length) return '';
  const rows = insidersByPerson(ins.txs), cl = buyClusters(ins.txs);
  if (!rows.length) return '';
  const M = v => v ? fmt.money(v) : '—';
  // a trade filed without a price counts, but has no dollar figure
  const MN = (v, n, w) => v ? fmt.money(v) : n ? `<span class="s">${n} ${w}${n > 1 ? 's' : ''}, no price given</span>` : '—';
  const role = r => String(r.role || '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  const net = r => { const v = r.b1 - r.s1; return !v ? '—' : `<span class="${v > 0 ? 'up' : 'dn'}">${v > 0 ? '+' : '−'}${fmt.money(Math.abs(v))}</span>`; };
  const nameOf = n => /[a-z]/.test(n || '') ? n : String(n || '').toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase());
  const from = ins.from ? dateFmt(ins.from) : 'the start of the filings read';
  const tr = r => `<tr><th scope="row" class="lft">${esc(nameOf(r.own))} <span class="s">${esc(role(r))}</span></th><td>${M(r.b1)}</td><td>${M(r.s1)}</td><td>${net(r)}</td><td>${MN(r.b, r.nb, 'buy')}</td><td>${MN(r.s, r.ns, 'sale')}${num(r.planShare) && r.s ? ` <span class="s">${Math.round(r.planShare * 100)}% plan</span>` : ''}</td><td>${r.last ? `${r.last.c === 'P' ? 'Bought' : 'Sold'} ${esc(dateFmt(r.last.d))}` : '—'}</td></tr>`;
  const top = rows.slice(0, 15), more = rows.length - top.length;
  return `<section id="ins"><h2>Insiders, open market</h2>
    ${cl.length ? `<p><b>Cluster buying:</b> ${cl.slice(-3).reverse().map(c => `${c.people} insiders bought ${fmt.money(c.v)} between ${esc(dateFmt(c.from))} and ${esc(dateFmt(c.to))}`).join('; ')}.</p>` : ''}
    <div class="tw"><table class="gtab"><thead><tr><th scope="col" class="corner lft">Insider</th><th scope="col">Bought, 12 mo</th><th scope="col">Sold, 12 mo</th><th scope="col">Net, 12 mo</th><th scope="col">Bought since ${esc(from)}</th><th scope="col">Sold since ${esc(from)}</th><th scope="col">Last trade</th></tr></thead>
    <tbody>${top.map(tr).join('')}</tbody></table></div>
    <p class="note">Open-market purchases and sales of common stock only (Form 4 codes P and S), in dollars, from ${ins.read || 0} of ${ins.filings || 0} Form 4s filed since ${esc(from)}${ins.all > (ins.filings || 0) ? ` (${ins.all} in all; the older ones aren't read)` : ''}. Grants, option exercises, shares withheld for tax, gifts and transfers are left out, and so are sales of shares from a same-day option exercise. "Plan" is the share of a person's sales made under a 10b5-1 trading plan set up in advance. Cluster buying is three or more different insiders buying within 90 days.${more > 0 ? ` ${more} more insider${more > 1 ? 's' : ''} with smaller trades aren't shown.` : ''}</p></section>`;
}
// SEC filer names often come in capitals (THE GOLDMAN SACHS GROUP, INC.): title case, keeping short all-caps words
const caseName = n => /[a-z]/.test(n || '') ? n : String(n || '').toLowerCase().replace(/\b[a-z][a-z.&']*/g, w => w.length <= 3 && /^(llc|lp|llp|plc|inc|co|ltd|sa|ag|nv|fmr|ubs)\.?$/.test(w) ? w.toUpperCase().replace('INC', 'Inc').replace('LTD', 'Ltd').replace('CO', 'Co') : w[0].toUpperCase() + w.slice(1));
const issuerName = f => f.p.issuer || 'another company';
