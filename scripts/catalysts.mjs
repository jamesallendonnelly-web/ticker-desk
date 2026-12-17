// Special situations deadlines within 14 days, as a phone alert. Reads the Special Situations Tracker
// sheet (kept by the Saturday 6 AM special situations run) with the read-only Drive sign-in, after that
// run: the Calendar tab (Date, Ticker, Event, ..., Status) and the Tracker tab's Catalyst date column.
// One alert lists what falls in the next 14 days; a second says so if the sheet wasn't refreshed this
// week (the Saturday run missed). Logs show counts only. Needs GDRIVE_TOKEN; always exits 0.
import {execFileSync} from 'node:child_process';

const SHEET = process.env.SPECSIT_SHEET || '1u5jdFQiBsASRiHhZuWu0GWDn9RJ7uXQcd7xhoiWGE2Q';
const DONE = /\b(done|passed|completed?|closed|cancel+ed|withdrawn|terminated|broken)\b/i;
const ISO = /^\s*(\d{4}-\d{2}-\d{2})\b/;

// Rows of one tab (first row = headers) -> [{date, ticker, event}] within `days` from `today` (YYYY-MM-DD)
export function upcoming(rows, today, days = 14, {dateCol = 'Date', eventCol = 'Event', statusCol = 'Status'} = {}) {
  if (!rows || rows.length < 2) return [];
  const head = rows[0].map(h => String(h || '').trim().toLowerCase());
  const at = n => head.indexOf(n.toLowerCase());
  const d = at(dateCol), t = at('Ticker'), e = at(eventCol), s = at(statusCol);
  if (d < 0) return [];
  const end = new Date(Date.parse(today + 'T00:00:00Z') + days * 86400e3).toISOString().slice(0, 10);
  const out = [];
  for (const r of rows.slice(1)) {
    const m = ISO.exec(String(r[d] || ''));
    if (!m || m[1] < today || m[1] > end) continue;
    if (s >= 0 && DONE.test(String(r[s] || ''))) continue;
    out.push({date: m[1], ticker: String(r[t] || '').trim(), event: String(e >= 0 ? r[e] || '' : '').trim()});
  }
  return out;
}

// Calendar rows first; a Tracker catalyst for the same ticker and day adds nothing
export function merge(...lists) {
  const seen = new Set(), out = [];
  for (const x of lists.flat()) { const k = x.ticker.toUpperCase() + '|' + x.date; if (!seen.has(k)) { seen.add(k); out.push(x); } }
  return out.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.ticker.localeCompare(b.ticker));
}

export function alertText(items) {
  const day = iso => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', {weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC'});
  const lines = items.slice(0, 8).map(x => `${day(x.date)}: ${x.ticker}${x.event ? ', ' + x.event.slice(0, 90) : ''}`);
  if (items.length > 8) lines.push(`and ${items.length - 8} more in the sheet's Calendar tab`);
  return lines.join('\n');
}

const token = process.env.GDRIVE_TOKEN;
async function get(url) {
  const r = await fetch(url, {headers: {authorization: 'Bearer ' + token}, signal: AbortSignal.timeout(30000)});
  if (!r.ok) throw new Error(r.status);
  return r;
}
function csv(text) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; } else if (c !== '\r') f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows;
}
async function tab(name) {
  try { return (await (await get(`https://sheets.googleapis.com/v4/spreadsheets/${SHEET}/values/${encodeURIComponent(name + '!A1:AF400')}`)).json()).values || []; }
  catch { return csv(await (await get(`https://docs.google.com/spreadsheets/d/${SHEET}/gviz/tq?tqx=out:csv&headers=1&sheet=${encodeURIComponent(name)}`)).text()); }
}
const alert = (...a) => execFileSync('node', ['scripts/alert.mjs', ...a], {stdio: 'inherit'});

if (process.argv[1] && process.argv[1].endsWith('catalysts.mjs')) {
  try {
    if (!token) throw new Error('no Drive token');
    const today = new Date().toISOString().slice(0, 10), link = `https://docs.google.com/spreadsheets/d/${SHEET}/edit`;
    const meta = await (await get(`https://www.googleapis.com/drive/v3/files/${SHEET}?fields=modifiedTime`)).json();
    const ageDays = (Date.now() - Date.parse(meta.modifiedTime)) / 86400e3;
    const cal = upcoming(await tab('Calendar'), today);
    const trk = upcoming(await tab('Tracker'), today, 14, {dateCol: 'Catalyst date', eventCol: 'Next catalyst'});
    const items = merge(cal, trk);
    console.log(`sheet updated ${ageDays.toFixed(1)} days ago; ${cal.length} calendar and ${trk.length} tracker dates in the next 14 days; ${items.length} after merging`);
    if (items.length) alert('catalyst', 'catalyst:' + today, `${items.length} special situation deadline${items.length > 1 ? 's' : ''} in the next 14 days`, alertText(items), link);
    if (ageDays > 8) alert('stale', 'stale:specsit', 'Special situations sheet not refreshed this week',
      `Last updated ${Math.round(ageDays)} days ago, so the Saturday run may have missed. These dates may be out of date.`, link);
  } catch (e) {
    console.log(`couldn't read the special situations sheet (${e.message})`);
  }
}
