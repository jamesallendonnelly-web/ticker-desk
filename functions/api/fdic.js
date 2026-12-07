// GET /api/fdic?f=banks                 every active FDIC-insured bank over $500mm of assets (to match a
//                                       listed holding company to its banks by name)
// GET /api/fdic?f=fin&certs=628,3510    quarterly call-report figures for those banks (loans by type,
//                                       deposits, NIM, capital ratios, credit), last 6 years
// GET /api/fdic?f=agg&date=20260930     industry totals for one quarter (all insured banks)
// GET /api/fdic?f=h8                    the Fed's H.8 totals for all US commercial banks (FRED: loans and
//                                       leases TOTLL, deposits DPSACBW027SBOG), weekly, $bn
// FDIC BankFind (api.fdic.gov) and FRED are free and need no key. Saved like everything else.
import {stored, grab, head} from '../../lib/store.js';
import {json} from '../../lib/proxy.js';

const API = 'https://api.fdic.gov/banks';
const H = {'Accept': 'application/json'};
const isJSON = b => head(b, 1) === '{';
export const FIN_FIELDS = ['REPDTE', 'CERT', 'NAME', 'ASSET', 'DEP', 'DEPDOM', 'DEPUNINS', 'COREDEP', 'LNLSGR', 'LNLSNET', 'LNRE', 'LNRECONS',
  'LNREMULT', 'LNRENRES', 'LNRERES', 'LNREAG', 'LNCI', 'LNCRCD', 'LNAUTO', 'LNCON', 'LNCONOTH', 'LNAG', 'LNOTH', 'LNMUNI', 'LS',
  'NIMY', 'EEFFR', 'ROA', 'ROE', 'RBC1AAJ', 'RBCRWAJ', 'IDT1CER', 'IDT1RWAJR', 'NTLNLSR', 'NCLNLSR', 'LNATRESR', 'NTRER', 'NCRER',
  'NCCOMRER', 'NTCOMRER', 'NCREMULR', 'NTREMULR', 'NCRECONR', 'NTRECOSR', 'EQ', 'INTAN', 'NETINC', 'SC', 'NUMEMP', 'OFFDOM'];
const AGG_FIELDS = ['ASSET', 'DEP', 'DEPDOM', 'LNLSGR', 'LNRE', 'LNRECONS', 'LNREMULT', 'LNRENRES', 'LNRERES', 'LNCI', 'LNCRCD', 'LNAUTO', 'LNCON'];

export async function onRequestGet(ctx) {
  const p = new URL(ctx.request.url).searchParams, f = p.get('f');
  if (f === 'banks') {
    const q = `${API}/institutions?filters=${encodeURIComponent('ACTIVE:1 AND ASSET:[500000 TO *]')}&fields=CERT,NAME,NAMEHCR,RSSDHCR,ASSET,DEP,STALP,REPDTE&sort_by=ASSET&sort_order=DESC&limit=10000&format=json`;
    return stored(ctx, 'fdic:banks', 7 * 86400, () => grab(q, H, isJSON, 'FDIC'));
  }
  if (f === 'fin') {
    const certs = (p.get('certs') || '').split(',').filter(c => /^\d{1,6}$/.test(c)).slice(0, 40);
    if (!certs.length) return json({error: 'bad certs'}, 400);
    const since = String(new Date().getUTCFullYear() - 6) + '0101';
    const q = `${API}/financials?filters=${encodeURIComponent(`CERT:(${certs.join(' OR ')}) AND REPDTE:[${since} TO *]`)}&fields=${FIN_FIELDS.join(',')}&sort_by=REPDTE&sort_order=DESC&limit=2000&format=json`;
    return stored(ctx, 'fdic:fin:' + certs.join(','), 12 * 3600, () => grab(q, H, isJSON, 'FDIC'));
  }
  if (f === 'agg') {
    const d = p.get('date') || '';
    if (!/^\d{8}$/.test(d)) return json({error: 'bad date'}, 400);
    const q = `${API}/financials?filters=${encodeURIComponent('REPDTE:' + d)}&agg_by=REPDTE&agg_sum_fields=${AGG_FIELDS.join(',')}&limit=1&format=json`;
    return stored(ctx, 'fdic:agg:' + d, 30 * 86400, () => grab(q, H, isJSON, 'FDIC'));
  }
  if (f === 'h8') {
    const from = (new Date().getUTCFullYear() - 10) + '-01-01';
    return stored(ctx, 'fdic:h8', 3 * 86400, () => grab(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=TOTLL,DPSACBW027SBOG&cosd=${from}`,
      {'User-Agent': 'Mozilla/5.0'}, b => /TOTLL/.test(head(b, 80)), 'FRED', 'text/csv'));
  }
  return json({error: 'unknown f'}, 400);
}
