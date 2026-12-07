// Runs the site's own loaders on live SEC data for a few tickers and prints the KPI and guidance series,
// with the sentence behind each figure, to audit them against the filings. Read-only.
// Usage: SEC_UA="name contact" node scripts/kpiaudit.mjs CMG,KSS,WRBY,TXRH
await import('./secshim.mjs');
const {loadCompany, loadDeep} = await import('../public/js/data.js');
const {buildModel} = await import('../public/js/model.js');
const {retailSeries, kpiSources} = await import('../public/js/retail.js');
const {guidanceHistory, guideMatrix} = await import('../public/js/guidance.js');

const pct = v => v == null ? '' : (v * 100).toFixed(1) + '%';
const M = v => v == null ? '' : v >= 1e6 ? '$' + (v / 1e6).toFixed(2) + 'M' : '$' + (v / 1e3).toFixed(1) + 'K';
for (const sym of process.argv[2].split(',')) {
  console.log('\n==================== ' + sym);
  let co;
  try { co = await loadCompany(sym); } catch (e) { console.log('load failed', e.message); continue; }
  co.recentForms = (co.recentForms || []).filter(f => /^10-[KQ]/.test(f.form));
  const deep = await loadDeep(co, {});
  const m = co.stm ? buildModel(co.stm, {years: 10}) : null;
  const os = Object.values(deep.outlooks || {}).sort((a, b) => a.date.localeCompare(b.date));
  console.log(`8-Ks read: ${os.length} (${os.filter(o => o.kind === 'IM').length} investor material); exhibits: ${os.reduce((s, o) => s + (o.docs?.length || 0), 0)}; 10-Q/10-K read: ${Object.keys(deep.periodic || {}).length}`);
  console.log('--- documents with KPIs');
  for (const o of os) for (const d of o.docs || []) { const k = d.kpi || {}; if (!k.comps && !k.stores && !k.auv && k.netNew == null) continue;
    console.log(`${o.date} ${d.kind.padEnd(10)} end=${k.end || '?'} q=${k.q || '?'} fy=${k.fy || '?'} comps=${pct(k.comps?.v)} stores=${k.stores?.n || ''} net=${k.netNew ?? ''} auv=${M(k.auv?.v)}${k.auv?.weekly ? '/wk' : ''}`);
    if (k.stores) console.log('     stores: ' + k.stores.text.slice(0, 200));
    if (k.auv) console.log('     auv: ' + k.auv.text.slice(0, 200)); }
  for (const d of Object.values(deep.periodic || {}).sort((a, b) => a.date.localeCompare(b.date))) { const k = d.kpi || {};
    console.log(`${d.date} ${d.form.padEnd(10)} end=${k.end || '?'} comps=${pct(k.comps?.v)} stores=${k.stores?.n || ''} net=${k.netNew ?? ''} auv=${M(k.auv?.v)}${k.auv?.weekly ? '/wk' : ''}`);
    if (k.comps) console.log('     comps: ' + k.comps.text.slice(0, 200));
    if (k.stores) console.log('     stores: ' + k.stores.text.slice(0, 200));
    if (k.auv) console.log('     auv: ' + k.auv.text.slice(0, 200)); }
  const kpis = retailSeries({releases: kpiSources(deep, co), facts: co.storeFacts || [], m, cik: co.entry?.cik});
  console.log('--- KPI series (oldest first)');
  console.log('qtr    end         comps        stores          net      nug     auv             awv          est');
  const s = x => x?.src ? '[' + (x.src.kind || '?')[0] + ']' : '';
  for (const r of [...kpis].reverse()) console.log(`${String(r.label).padEnd(6)} ${String(r.end).padEnd(11)} ${(pct(r.comps?.v) + s(r.comps)).padEnd(12)} ${((r.stores?.n ?? '') + s(r.stores)).toString().padEnd(15)} ${(r.netNew ? r.netNew.n + s(r.netNew) : r.netNewYoY != null ? r.netNewYoY + 'y' : '').toString().padEnd(8)} ${pct(r.nug?.v).padEnd(7)} ${(M(r.auv?.v) + s(r.auv)).padEnd(15)} ${(M(r.awv?.v) + s(r.awv)).padEnd(12)} ${M(r.auvEst?.v)}${r.storesDropped ? '  DROPPED stores ' + r.storesDropped.map(c => c.n + '[' + c.src.kind + ']').join(',') : ''}${r.dropped ? '  DROPPED ' + r.dropped.map(d => d.what + ' ' + M(d.v)).join(',') : ''}`);
  const issues = [];
  const gs = guidanceHistory(deep.outlooks, m, {issues});
  console.log('--- held back by the data checks'); for (const x of [...kpis.issues, ...issues]) console.log('  ' + x);
  const {cols, rows} = guideMatrix(gs);
  console.log(`--- guidance: ${rows.length} figures over ${cols.length} dates; sources: ${[...new Set(gs.flatMap(g => g.rows.map(x => x.kind)))].join(', ')}`);
  for (const {g} of rows.slice(0, 40)) console.log(`${(g.label + ' ' + g.period.label).padEnd(34)} ${g.rows.map(x => `${x.date.slice(2)} ${x.low === x.high ? x.low : x.low + '..' + x.high}${x.kind !== 'Release' ? '[' + x.kind[0] + ']' : ''}`).join(' | ')}${g.actual != null ? '  actual ' + g.actual : ''}`);
}
