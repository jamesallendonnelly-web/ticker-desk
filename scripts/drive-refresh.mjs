// Weekday Drive check for Ticker Desk's research. With a Google service account that has read-only
// access to the Stock Research folder, it lists each company folder and records in research/research.json:
//   newDocs: documents added or changed since that company's summary (title, link, date), and
//   pending: a company folder that has no summary yet, with its newest documents.
//   transcripts: guided figures and retail KPIs read from call and event transcripts in the folder.
// Apart from transcripts it reads file names, links and dates only, so summaries, values and estimates
// still come from the on-request refresh (research/SYNC.md). Nothing is written to Drive. The run log
// prints counts only.
// Usage: GDRIVE_TOKEN=<read-only Drive access token> node scripts/drive-refresh.mjs [folderId]
// In GitHub Actions the token comes from keyless sign-in (Workload Identity Federation, see
// .github/workflows/ticker-desk-drive.yml). GDRIVE_SA_KEY (a key's JSON) still works where keys are allowed.
// Exit codes: 0 done (prints "changed" or "unchanged"), 2 no token or key, 1 error.
import {readFileSync, writeFileSync} from 'node:fs';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createSign} from 'node:crypto';
import {extractOutlook} from '../public/js/text.js';
import {extractRetailKpis} from '../public/js/retail.js';
import {parseCsv, parseScoreboard} from './scoreboard.mjs';

const FILE = join(dirname(fileURLToPath(import.meta.url)), '..', 'research', 'research.json');
const CALLS = join(dirname(fileURLToPath(import.meta.url)), '..', 'research', 'calls.json');
const ROOT = process.argv[2] || process.env.STOCK_RESEARCH_FOLDER || '1-G5NVyYy0vCjbn80NXYGGFZH50KB6J9O';
const DRIVE = /^https:\/\/(docs|drive)\.google\.com\/[^\s"'<>]*$/;
const FOLDER = 'application/vnd.google-apps.folder';
const b64u = b => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const txt = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
const day = iso => String(iso || '').slice(0, 10);

// A read-only Drive token for the service account (OAuth JWT bearer grant)
export async function driveToken(key, fetchFn = fetch) {
  const now = Math.floor(Date.now() / 1000);
  const head = b64u(JSON.stringify({alg: 'RS256', typ: 'JWT'}));
  const claim = b64u(JSON.stringify({iss: key.client_email, scope: 'https://www.googleapis.com/auth/drive.readonly',
    aud: key.token_uri || 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600}));
  const sig = createSign('RSA-SHA256').update(head + '.' + claim).sign(key.private_key);
  const r = await fetchFn(key.token_uri || 'https://oauth2.googleapis.com/token', {method: 'POST', headers: {'content-type': 'application/x-www-form-urlencoded'},
    body: new URLSearchParams({grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claim}.${b64u(sig)}`})});
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error(`Google sign-in for the service account failed (${r.status} ${j.error || ''})`);
  return j.access_token;
}

async function children(token, id, fetchFn) {
  const out = []; let page = '';
  do {
    const q = new URLSearchParams({q: `'${id}' in parents and trashed = false`, pageSize: '1000', orderBy: 'modifiedTime desc',
      fields: 'nextPageToken,files(id,name,mimeType,modifiedTime,webViewLink)', supportsAllDrives: 'true', includeItemsFromAllDrives: 'true', ...(page ? {pageToken: page} : {})});
    const r = await fetchFn('https://www.googleapis.com/drive/v3/files?' + q, {headers: {authorization: 'Bearer ' + token}});
    if (!r.ok) throw new Error(`Drive listing failed (${r.status})${r.status === 404 ? ': is the folder shared with the service account?' : ''}`);
    const j = await r.json(); out.push(...(j.files || [])); page = j.nextPageToken || '';
  } while (page);
  return out;
}
// Files in a company folder and its subfolders (two levels), newest first
async function filesUnder(token, id, fetchFn, depth = 2) {
  const kids = await children(token, id, fetchFn);
  const files = kids.filter(f => f.mimeType !== FOLDER);
  if (depth > 0) for (const sub of kids.filter(f => f.mimeType === FOLDER).slice(0, 20)) files.push(...await filesUnder(token, sub.id, fetchFn, depth - 1));
  return files.sort((a, b) => String(b.modifiedTime).localeCompare(String(a.modifiedTime)));
}
// This file is public: Drive links lose their ouid= (a Google account number); they still open for the accounts they're shared with
export const publicUrl = u => String(u || '').replace(/([?&])ouid=[^&#]*&?/g, (m, p) => m.endsWith('&') ? p : '').replace(/[?&]$/, '');
const doc = f => DRIVE.test(f.webViewLink || '') ? {title: txt(f.name, 140) || 'Document', url: publicUrl(f.webViewLink), date: day(f.modifiedTime)} : null;
const folderId = url => (String(url || '').match(/\/folders\/([\w-]+)/) || [])[1] || null;
// "KSS - Kohl's", "Kohl's (KSS)", "KSS": the ticker in a company folder's name
export const tickerOf = name => { const s = String(name || '').trim(); const m = s.match(/\(([A-Z][A-Z0-9.\-]{0,9})\)/) || s.match(/^([A-Z][A-Z0-9.\-]{0,9})(?:\s*[-–:|]|\s*$)/); return m ? m[1] : null; };

// research (the parsed research.json) + the company folders listed -> the updated research object
export function applyListing(research, folders) {
  const out = JSON.parse(JSON.stringify(research));
  const byFolder = {};
  for (const [t, e] of Object.entries(out)) if (t !== '_meta' && folderId(e.folder)) byFolder[folderId(e.folder)] = t;
  for (const {folder, files} of folders) {
    const t = byFolder[folder.id] || tickerOf(folder.name);
    if (!t || !/^[A-Z][A-Z0-9.\-]{0,9}$/.test(t)) continue;
    const docs = files.map(doc).filter(Boolean);
    const e = out[t];
    if (e && !e.pending) {
      // Newer than the summary: changed after the newest document the summary used
      const since = e.asOf || '';
      const newer = docs.filter(d => d.date > since).slice(0, 6);
      if (newer.length) e.newDocs = newer; else delete e.newDocs;
    } else {
      out[t] = {name: txt(folder.name.replace(/\(([A-Z][A-Z0-9.\-]{0,9})\)|^[A-Z][A-Z0-9.\-]{0,9}\s*[-–:|]\s*/g, ''), 120) || t,
        folder: `https://drive.google.com/drive/folders/${folder.id}`, pending: true, docs: docs.slice(0, 8)};
    }
  }
  out._meta = {...(out._meta || {}), tickers: Object.keys(out).filter(k => k !== '_meta').length};
  return out;
}

// Transcripts: a call or event transcript (Markdown, text or a Google Doc) in a company folder
export const isTranscript = f => /transcript/i.test(f.name || '') && /^(text\/|application\/vnd\.google-apps\.document$)/.test(f.mimeType || '');
// "CVNA - Q3 2026 full earnings call transcript.md" -> {q: 3, fy: 2026}
export const quarterOf = name => { const m = String(name).match(/\bQ([1-4])\s*(?:FY)?'?(20\d\d|\d\d)\b/i) || String(name).match(/\b([1-4])Q\s*'?(20\d\d|\d\d)\b/i);
  return m ? {q: +m[1], fy: m[2].length === 2 ? 2000 + +m[2] : +m[2]} : null; };
// One transcript's text -> what the site keeps: guided figures and KPIs, short excerpts only
export function readTranscript(text, f) {
  const date = day(f.modifiedTime), qp = quarterOf(f.name);
  const o = extractOutlook(text, date);
  const k = extractRetailKpis(text);
  const kpi = k && (k.comps || k.stores || k.auv || k.netNew != null) ? {end: k.end, q: k.q || qp?.q || null, fy: k.fy || qp?.fy || null,
    comps: k.comps && {v: k.comps.v}, stores: k.stores && {n: k.stores.n, what: k.stores.what},
    netNew: k.netNew, auv: k.auv && {v: k.auv.v, weekly: k.auv.weekly}} : null;
  // numbers only: no quoted call text goes in the public research file
  return {title: txt(f.name, 140), url: publicUrl(f.webViewLink), date, q: qp?.q || null, fy: qp?.fy || null, modified: f.modifiedTime,
    items: o.items.slice(0, 40).map(({text, ...x}) => x), kpi};
}
async function transcriptText(token, f, fetchFn) {
  const url = f.mimeType === 'application/vnd.google-apps.document'
    ? `https://www.googleapis.com/drive/v3/files/${f.id}/export?mimeType=text/plain` : `https://www.googleapis.com/drive/v3/files/${f.id}?alt=media&supportsAllDrives=true`;
  const r = await fetchFn(url, {headers: {authorization: 'Bearer ' + token}});
  if (!r.ok) throw new Error('read ' + r.status);
  return (await r.text()).slice(0, 2e6);
}
// Reads transcripts not read before (or changed since) and stores them on each company's entry
export async function applyTranscripts(research, folders, token, fetchFn) {
  let read = 0;
  for (const {folder, files} of folders) {
    const t = Object.entries(research).find(([k, e]) => k !== '_meta' && folderId(e.folder) === folder.id)?.[0] || tickerOf(folder.name);
    const e = research[t]; if (!e) continue;
    const have = Object.fromEntries((e.transcripts || []).map(x => [publicUrl(x.url), x]));
    const out = [];
    for (const f of files.filter(isTranscript).filter(f => DRIVE.test(f.webViewLink || '')).slice(0, 12)) {
      const old = have[publicUrl(f.webViewLink)];
      if (old && old.modified === f.modifiedTime) { out.push(old); continue; }
      try { out.push(readTranscript(await transcriptText(token, f, fetchFn), f)); read++; } catch { if (old) out.push(old); }
    }
    if (out.length) e.transcripts = out; else delete e.transcripts;
  }
  return read;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const given = process.env.GDRIVE_TOKEN, raw = process.env.GDRIVE_SA_KEY;
  if (!given && !raw) { console.log('Neither GDRIVE_TOKEN nor GDRIVE_SA_KEY is set: nothing to do.'); process.exit(2); }
  try {
    const token = given || await driveToken(JSON.parse(raw));
    // Drive lists nothing, without an error, for a folder it can't see, so check access to it first
    const root = await fetch(`https://www.googleapis.com/drive/v3/files/${ROOT}?fields=id&supportsAllDrives=true`, {headers: {authorization: 'Bearer ' + token}});
    if (!root.ok) throw new Error(`Signed in, but can't open the Stock Research folder (${root.status})${root.status === 404 ? ': share it with the service account as Viewer' : ''}.`);
    const kids = await children(token, ROOT, fetch);
    const folders = [];
    for (const f of kids.filter(x => x.mimeType === FOLDER)) folders.push({folder: f, files: await filesUnder(token, f.id, fetch)});
    const before = JSON.parse(readFileSync(FILE, 'utf8'));
    const after = applyListing(before, folders);
    const nRead = await applyTranscripts(after, folders, token, fetch);
    // The newest Coverage scoreboard sheet at the top of the folder, for the Calls page (research values only)
    let callsChanged = false;
    const sb = kids.filter(f => /^coverage scoreboard/i.test(f.name || '') && f.mimeType === 'application/vnd.google-apps.spreadsheet')
      .sort((a, b) => String(b.modifiedTime).localeCompare(String(a.modifiedTime)))[0];
    if (sb) {
      const r = await fetch(`https://www.googleapis.com/drive/v3/files/${sb.id}/export?mimeType=text/csv`, {headers: {authorization: 'Bearer ' + token}});
      const res = r.ok ? parseScoreboard(parseCsv(await r.text()), {title: sb.name, link: publicUrl(sb.webViewLink), modified: sb.modifiedTime}) : null;
      if (res) { let old = ''; try { old = readFileSync(CALLS, 'utf8'); } catch { /* first time */ }
        const next = JSON.stringify(res, null, 1) + '\n'; if (next !== old) { writeFileSync(CALLS, next); callsChanged = true; } }
    }
    const strip = o => JSON.stringify({...o, _meta: {...o._meta, driveCheckedAt: null}});
    const changed = strip(before) !== strip(after) || callsChanged;
    after._meta.driveCheckedAt = new Date().toISOString();
    if (strip(before) !== strip(after)) writeFileSync(FILE, JSON.stringify(after, null, 1) + '\n');
    const newer = Object.values(after).filter(e => e?.newDocs?.length).length, pend = Object.values(after).filter(e => e?.pending).length;
    // Counts only: names and titles stay out of the run log
    const nT = Object.values(after).filter(e => e?.transcripts?.length).length;
    console.log(`${folders.length} company folders read; ${newer} with documents newer than their summary; ${pend} not summarized yet; ${nRead} transcripts read, ${nT} companies with transcripts.`);
    console.log(changed ? 'changed' : 'unchanged');
  } catch (e) { console.error(e.message); process.exit(1); }
}
