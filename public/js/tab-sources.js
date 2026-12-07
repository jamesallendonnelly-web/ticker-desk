// The Sources tab: checks, materials, filings and notes.
import {dateFmt} from './fmt.js';
import {esc} from './ui.js';
import {tagRuns, overrideOf} from './tagmap.js';
import {STATEMENT_ROWS} from './tab-financials.js';

// ---------- data checks ----------
export function checksSection({checks}) {
  if (!checks.length) return '';
  const pass = checks.filter(c => c.status === 'pass').length, flag = checks.filter(c => c.status === 'flag').length;
  return `<section id="chk"><h2>Data checks</h2><div class="ctot"><span class="up">${pass} pass</span><span class="${flag ? 'dn' : ''}">${flag} flag</span><span>${checks.length - pass - flag} not testable</span></div>
    <ul class="checks">${checks.map(c => `<li><span class="vd ${c.status === 'pass' ? 'ok' : c.status === 'flag' ? 'fl' : ''}">${c.status === 'pass' ? 'Pass' : c.status === 'flag' ? 'Flag' : 'n/a'}</span> ${esc(c.label)}${c.tested ? ` <span class="note">(${c.tested} tested${c.rule ? ', ' + esc(c.rule) : ''})</span>` : ''}
      ${c.bad.length ? `<span class="ex">${c.bad.slice(0, 6).map(esc).join('<br>')}${c.bad.length > 6 ? `<br>and ${c.bad.length - 6} more` : ''}</span>` : ''}${c.note && (c.bad.length || c.id === 'split' || c.id === 'fdso' || c.id === 'mine' || c.id === 'asrep') ? `<span class="ex">${esc(c.note)}</span>` : ''}</li>`).join('')}</ul></section>`;
}

// ---------- tag map ----------
// Which XBRL tag filled each statement line, year by year (tagmap.js). A line that changed tags is marked, since the
// new tag can mean something a little different (cash with or without restricted cash, D&A with or without amortization).
export function tagMapSection(co) {
  const src = co.stm?.src, years = co.stm?.annual || [];
  if (!src?.c || !years.length) return '';
  const keys = years.map(a => a.key), lab = Object.fromEntries(years.map(a => [a.key, a.label])), cik = co.entry?.cik;
  const span = r => r.from === r.to ? lab[r.from] : `${lab[r.from]}–${lab[r.to]}`;
  let switched = 0, hand = 0;
  const groups = STATEMENT_ROWS.map(([title, rows]) => {
    const seen = new Set(), out = [];
    for (const [label, line] of rows) {
      if (!line || seen.has(line)) continue; seen.add(line);
      const runs = tagRuns(src, line, keys); if (!runs.length) continue;
      const tags = new Set(runs.map(r => r.tag)), sw = tags.size > 1, o = overrideOf(line, cik);
      if (sw) switched++; if (o) hand++;
      out.push(`<tr${sw ? ' class="sw"' : ''}><th scope="row" class="lft">${esc(label.trim())}</th><td class="lft">${[...runs].reverse().map(r => `<code>${esc(r.tag.split(':').pop())}</code> ${esc(span(r))}`).join('<br>')}${o ? `<br><span class="note">Set by hand for this company: ${esc(o.why)}</span>` : ''}</td></tr>`);
    }
    return out.length ? `<details><summary>${esc(title)} (${out.length} lines)</summary><div class="tw"><table class="tagmap"><thead><tr><th scope="col" class="lft">Line</th><th scope="col" class="lft">Tag, latest first</th></tr></thead><tbody>${out.join('')}</tbody></table></div></details>` : '';
  }).join('');
  if (!groups) return '';
  return `<section id="tags"><h2>Tag map</h2><p class="note">Which tag in the company's XBRL filings fills each line, by fiscal year. ${switched ? `${switched} line${switched > 1 ? 's' : ''} changed tags over the years (shaded): the newer tag can be defined a little differently, so check the definition carried over before comparing across the change.` : 'Every line kept the same tag in every year.'}${hand ? ` ${hand} line${hand > 1 ? 's use' : ' uses'} tags set by hand for this company.` : ''}</p>${groups}</section>`;
}

export function materialsSection(co) {
  const ms = co.materials || [];
  const site = co.ir ? `<p class="note"><a href="${esc(co.ir)}" target="_blank" rel="noopener">${esc(co.name)} investor relations site →</a></p>` : '';
  if (!ms.length) return `<section id="ir"><h2>Company materials</h2>${site || ''}<p class="note">No earnings releases or investor materials found in recent SEC filings.</p></section>`;
  return `<section id="ir"><h2>Company materials</h2>${site}
    <ul class="fil mat">${ms.map(m => `<li><span class="ff">${esc(m.kind === 'Results' ? 'Results' : 'IR')}</span><span class="fd">${dateFmt(m.date)}</span><span class="docs">${m.docs.map(d => `<a href="${esc(d.url)}" target="_blank" rel="noopener">${esc(d.label)}</a>`).join('')}</span></li>`).join('')}</ul>
    <p class="note">Earnings releases, shareholder letters and presentations the company filed with the SEC (8-K exhibits, items 2.02 and 7.01). Companies post the same documents on their IR sites; decks they only post there, and call webcasts, are on the site linked above.</p></section>`;
}

export function filingsSection(co) {
  if (!co.filings.length) return `<section id="fil"><h2>Filings</h2><p class="note">No SEC filings index for this ticker.</p></section>`;
  return `<section id="fil"><h2>Filings</h2><ul class="fil">${co.filings.map(f => `<li><span class="ff">${esc(f.form)}</span><span class="fd">${dateFmt(f.date)}</span><a href="${esc(f.url)}" target="_blank" rel="noopener">${esc(f.desc || f.form)}${f.period ? ' · period ' + esc(f.period) : ''}</a></li>`).join('')}</ul>
    ${co.edgar ? `<p class="note"><a href="${esc(co.edgar)}" target="_blank" rel="noopener">All filings on EDGAR</a></p>` : ''}</section>`;
}

export function notesSection(co, ctx = {}) {
  const items = [];
  if (co.stm?.revFromFilings) { const rf = co.stm.revFromFilings; items.push(`Revenue from ${rf.from ? 'the year starting ' + dateFmt(rf.from) : 'the latest filings'} is the total ${esc(co.name || co.sym)} reports on its income statement (${esc(rf.tags.map(t => t.split(':').pop().replace(/([a-z])([A-Z])/g, '$1 $2')).join(', '))}), read from its last ${rf.filings} 10-Q and 10-K filings' own tables, because it stopped using a standard revenue tag that SEC's company facts carry. Earlier years use the standard tag, so the two may be defined differently.`); }
  if (co.stm?.fromProspectus?.length) { const ps = co.stm.fromProspectus; items.push(`${esc(co.name || co.sym)} has not filed a 10-K yet, so its audited years (${esc([...new Set(ps.flatMap(p => p.years))].map(y => 'FY' + String(y).slice(-2)).join(', '))}) and the balance sheets at those year ends are read from the financial statements in its prospectus (${ps.map(p => `<a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.form)} filed ${dateFmt(p.filed)}</a>`).join(', ')}). Each line is filed under the tag the company uses for the same line in its 10-Qs; the quarters come from the 10-Qs.`); }
  if (co.stm?.source === 'SEC') items.push('Statements come from the numbers each company tags in its 10-K and 10-Q (SEC XBRL "company facts"). When a filing restates a period, the latest filing wins. Line names are standardized, so a company\'s own subtotals may differ.');
  items.push('EV = market cap + debt − cash − short-term investments. Operating leases are left out of EV because lease cost stays inside EBIT.');
  if (ctx.fd) items.push('Share count is fully diluted, built here from the latest 10-Q or 10-K cover page plus options (treasury stock method), RSUs, PSUs, other share classes and in-the-money convertibles. It drives market cap, EV, per-share values and the DCF.');
  else if (co.stm?.shares?.basis?.includes('diluted')) items.push('No share count on the cover page, so market cap uses the latest diluted weighted-average share count. Companies with several share classes or Up-C structures can be off.');
  if (co.price?.source === 'Yahoo') items.push('Prices come from Yahoo Finance because Stooq and Nasdaq had no data for this ticker.');
  else if (co.price?.source) items.push(`Prices come from ${co.price.source}${co.price.source === 'Nasdaq' ? '\'s public quote data' : ''}.`);
  if (co.sources?.rf === 'Yahoo') items.push('The 10-year Treasury yield comes from Yahoo (^TNX) because Treasury.gov and FRED didn\'t answer.');
  else if (co.sources?.rf) items.push(`The 10-year Treasury yield is from ${co.sources.rf === 'Treasury' ? 'Treasury.gov\'s daily yield curve' : 'FRED (DGS10)'}${co.rfDate ? ', ' + dateFmt(co.rfDate) : ''}.`);
  if (co.problems.length) items.push('Didn\'t load: ' + co.problems.map(esc).join(' · '));
  return `<section id="notes"><h2>Notes</h2><ul class="facts">${items.map(i => `<li>${i}</li>`).join('')}</ul>
    <p class="foot">Analysis, not investment advice. Prices from ${esc(co.price?.source || 'Stooq')} can be delayed.</p></section>`;
}
