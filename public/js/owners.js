// Holders of 5% or more: the structured Schedule 13D and 13G filings (EDGAR, since December 2024) that list the
// company as the issuer. A 13D is filed by a holder who may act to influence the company (an activist, a founder,
// a controlling group); a 13G by a passive holder (Rule 13d-1(b): an institution in the ordinary course; (c): any
// other passive holder; (d): an owner since before the listing). Older filings are text, not read here.
const num = v => typeof v === 'number' && isFinite(v);
const iso = d => { const m = String(d || '').match(/^(\d{2})\/(\d{2})\/(\d{4})$/); return m ? `${m[3]}-${m[1]}-${m[2]}` : null; };
const n = s => { const v = parseFloat(String(s ?? '').replace(/,/g, '')); return isFinite(v) ? v : null; };
const unesc = s => String(s).replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").trim();

// One filing's primary_doc.xml → {form, issuerCik, issuer, filerCik, event, signed, cls, rule, people: [{name, cik, shares, pct, type}]}
export function parse13(xml) {
  if (!/<(?:\w+:)?submissionType>\s*SCHEDULE 13[DG]/.test(xml || '')) return null;
  const out = {people: []};
  let cur = null, pend = null;   // a 13D gives each person's CIK just before the name
  const re = /<(?:\w+:)?([A-Za-z0-9]+)(?:\s[^>]*)?>([^<]*)<\/(?:\w+:)?\1>/g;
  let m;
  while ((m = re.exec(xml))) {
    const [, tag, raw] = m, v = unesc(raw);
    if (!v) continue;
    switch (tag) {
      case 'submissionType': out.form = v; break;
      case 'issuerCik': case 'issuerCIK': out.issuerCik ??= +v; break;
      case 'cik': out.filerCik ??= +v; break;
      case 'securitiesClassTitle': out.cls ??= v; break;
      case 'issuerName': out.issuer ??= v; break;
      case 'eventDateRequiresFilingThisStatement': case 'dateOfEvent': out.event ??= iso(v); break;
      case 'designateRulePursuantThisScheduleFiled': out.rule ??= (v.match(/13d-1\(([bcd])\)/) || [])[1] || null; break;
      case 'amendmentNo': out.amendNo = +v || null; break;
      case 'date': out.signed = iso(v) || out.signed; break;
      // each reporting person's cover page; the same names again in the signature block carry no figures
      case 'reportingPersonName': cur = {name: v, cik: pend, shares: null, pct: null, type: null}; pend = null; out.people.push(cur); break;
      case 'reportingPersonCIK': pend = +v || null; break;
      case 'reportingPersonBeneficiallyOwnedAggregateNumberOfShares': case 'aggregateAmountOwned': if (cur && cur.shares == null) cur.shares = n(v); break;
      case 'classPercent': case 'percentOfClass': if (cur && cur.pct == null) cur.pct = n(v); break;
      case 'typeOfReportingPerson': if (cur && !cur.type) cur.type = v; break;
    }
  }
  out.people = out.people.filter(p => num(p.shares) || num(p.pct));
  return out.form && out.people.length ? out : null;
}

// The filings about the company (filed by others, or by it about itself), newest first → one row per holder:
// the latest filing of each filer, its change on that filer's previous one, the group's largest stake (a group's
// members each report the group's aggregate), and whether it's now under 5% (an exit)
export function holders(filings, issuerCik) {
  const mine = (filings || []).filter(f => f?.p && f.p.issuerCik === +issuerCik).sort((a, b) => b.date.localeCompare(a.date) || b.acc.localeCompare(a.acc));
  const by = new Map();
  for (const f of mine) {
    const key = f.p.filerCik || f.p.people[0]?.cik || f.p.people[0]?.name;
    if (!by.has(key)) by.set(key, []);
    by.get(key).push(f);
  }
  const rows = [...by.values()].map(fs => {
    const f = fs[0], top = f.p.people.reduce((a, b) => (b.pct ?? -1) > (a.pct ?? -1) ? b : a);
    const prev = fs[1] ? fs[1].p.people.reduce((a, b) => (b.pct ?? -1) > (a.pct ?? -1) ? b : a) : null;
    const d = /13D/.test(f.p.form);
    return {name: top.name, others: f.p.people.length - 1, pct: top.pct, shares: top.shares, type: top.type,
      kind: d ? 'active' : f.p.rule === 'b' ? 'institution' : f.p.rule === 'd' ? 'pre-listing' : 'passive',
      form: f.p.form, event: f.p.event || f.date, date: f.date, acc: f.acc, doc: f.doc, cls: f.p.cls,
      chg: prev && num(prev.pct) && num(top.pct) ? top.pct - prev.pct : null, exit: num(top.pct) && top.pct < 5, n: fs.length};
  });
  return rows.sort((a, b) => (a.exit - b.exit) || (b.pct ?? 0) - (a.pct ?? 0));
}
