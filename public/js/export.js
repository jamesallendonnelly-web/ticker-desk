// The model as an Excel workbook: the statements, cash conversion, SBC and dilution, and debt, years left to right
// (estimates in blue italics), money in one unit per company, with a sheet saying where every figure came from.
// Values only, as the site computed them in code from the filings; nothing typed by hand.
import {xlsxBytes} from './xlsx.js';
import {SPECS} from './tab-financials.js';

const num = v => typeof v === 'number' && Number.isFinite(v);
const STY = {m: 'money', neg: 'money', pct: 'pct', '%': 'pct', ps: 'ps', '$': 'ps', sh: 'money', x: 'mult', int: 'int', n1: 'n1'};
const EST = {money: 'moneyEst', pct: 'pctEst', mult: 'multEst', ps: 'psEst', int: 'moneyEst', n1: 'moneyEst'};

export function unitOf(m) {
  const big = Math.max(0, ...m.cols.map(c => Math.abs(m.lines.revenue?.[c.key]?.v || 0)), ...m.cols.map(c => Math.abs(m.lines.assets?.[c.key]?.v || 0)) .map(v => v / 4));
  return big >= 50e9 ? {div: 1e9, name: 'billions'} : {div: 1e6, name: 'millions'};
}

// One sheet from a table spec: [label, line, format, ...] rows; '#…' labels are group headings
export function sheetOf(name, m, spec, {cur = 'USD', quarters = false} = {}) {
  const u = unitOf(m), cols = quarters ? m.quarters.slice(-12) : m.cols;
  const head = [{v: `${cur} ${u.name}`, s: 'head'}, ...cols.map(c => ({v: c.label + (c.est && !/E$/.test(c.label) ? 'E' : ''), s: 'head'}))];
  const rows = [head];
  const has = line => cols.some(c => num(m.lines[line]?.[c.key]?.v));
  const kept = spec.filter(r => !r[1] || has(r[1])).filter((r, i, rs) => r[1] || (rs[i + 1] && rs[i + 1][1]));
  for (const [label, line, f] of kept) {
    if (!line) { rows.push([{v: label.slice(1), s: 'bold'}]); continue; }
    const st = STY[f] || 'money';
    rows.push([label + (f === 'sh' ? ' (millions of shares)' : f === 'int' && /days|DSO|DIO|DPO|cycle/i.test(label) ? '' : ''), ...cols.map(c => {
      const cell = m.lines[line]?.[c.key]; if (!cell || !num(cell.v)) return null;
      let v = f === 'neg' ? -cell.v : cell.v;
      if (f === 'm' || f === 'neg') v = v / u.div; else if (f === 'sh') v = v / 1e6;
      return {v: Math.round(v * 1e6) / 1e6, s: c.est || cell.e ? EST[st] || st : st};
    })]);
  }
  return {name, rows, widths: [44, ...cols.map(() => 12)]};
}

export function modelSheets(ctx) {
  const {co, m} = ctx, cur = co.stm?.currency || 'USD', fin = !!co.financial;
  const s = [sheetOf('Income statement', m, SPECS.PL, {cur}), sheetOf('Cash flow', m, SPECS.CF, {cur}), sheetOf('Balance sheet', m, SPECS.BS, {cur})];
  if (!fin) s.push(sheetOf('Working capital', m, SPECS.WC, {cur}));
  s.push(sheetOf('SBC and dilution', m, fin ? SPECS.SBC_BRIDGE : [...SPECS.SBC_CASH, ...SPECS.SBC_BRIDGE], {cur}));
  s.push(sheetOf('Debt and leverage', m, fin ? SPECS.LEV_FIN : SPECS.LEV, {cur}));
  if (m.quarters?.length) s.push(sheetOf('Quarters', m, SPECS.PL, {cur, quarters: true}));
  const p = co.stm || {}, last = (co.filings || []).find(f => /^(10-K|10-Q|20-F|40-F)/.test(f.form || ''));
  s.push({name: 'Sources', widths: [28, 90], freeze: 0, rows: [
    [{v: `${co.name || co.sym} (${co.sym})`, s: 'bold'}],
    ['Statements', `SEC XBRL filings${p.lastPeriodEnd ? `, through the period ended ${p.lastPeriodEnd}` : ''}, standardized and checked against the company's own statement tables`],
    ['Latest filing', last ? `${last.form} filed ${last.date}` : ''],
    ['Price', ctx.px?.last ? `${ctx.px.last} ${ctx.px.currency || cur}${ctx.px.ts ? ' as of ' + new Date(ctx.px.ts).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : ''} (${ctx.px.source || 'Yahoo'})` : 'none'],
    ['Units', `${cur} in ${unitOf(m).name} on every money row; shares in millions; per-share figures in ${cur}`],
    ['Estimates', 'Blue italic columns and cells are estimates: your figures where your research sets them, the company\'s guidance, else Ticker Desk\'s forecast'],
    ['Leases', 'EV, net debt and invested capital exclude operating leases; lease-adjusted lines add them on both sides'],
    ['Checks', `${(ctx.checks || []).filter(c => c.status === 'pass').length} data checks passed, ${(ctx.checks || []).filter(c => c.status === 'flag').length} flagged (see the Sources tab on the site)`],
    ['Made', new Date().toISOString().slice(0, 10) + ' by Ticker Desk; every figure is computed in code from the filings, none typed by hand'],
  ]});
  return s;
}

export function download(ctx) {
  const bytes = xlsxBytes(modelSheets(ctx));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bytes], {type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
  a.download = `${ctx.co.sym} model ${new Date().toISOString().slice(0, 10)}.xlsx`;
  document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
