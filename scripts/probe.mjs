// Prints what live sources look like, so parsers can be checked against them. Read-only.
// Now: Berkshire Hathaway's shareholder letters (public, berkshirehathaway.com) and its latest 10-K and 10-Q text,
// for the Berkshire valuation (docs/berkshire.md). Each line is printed as "L <source> <text>".
import {htmlToText} from '../public/js/text.js';
import {execSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
const UA = process.env.SEC_UA || 'TickerDesk personal research';
const H = {'User-Agent': UA, 'Accept-Encoding': 'gzip, deflate'};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const get = async (u, h = H) => { await sleep(300); const r = await fetch(u, {headers: h}); if (!r.ok) throw new Error(u + ' ' + r.status); return r; };
const safe = async (label, f) => { try { await f(); } catch (e) { console.log('ERR', label, e.message); } };
const out = (src, text) => { let n = 0; for (const line of text.split('\n')) { const t = line.replace(/\s+/g, ' ').trim(); if (t) { console.log('L', src, t); n++; } } console.log('END', src, n); };

const BASE = 'https://www.berkshirehathaway.com/letters/';
const WEB = {'User-Agent': 'Mozilla/5.0 (personal research)'};
const fetchDoc = async (url, name) => {
  const r = await get(url, WEB);
  if (/\.pdf$/i.test(url)) { writeFileSync('/tmp/l.pdf', Buffer.from(await r.arrayBuffer())); out(name, execSync('pdftotext -layout /tmp/l.pdf -', {maxBuffer: 1 << 27}).toString()); return []; }
  const t = await r.text(), txt = /<pre/i.test(t) ? t.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ') : htmlToText(t);
  out(name, txt);
  return txt.length < 4000 ? [...t.matchAll(/href="([^"]+\.(?:pdf|html?))"/gi)].map(m => new URL(m[1], url).href).filter(u => /(19|20)\d\d/.test(u)) : [];
};
await safe('letters', async () => {
  const idx = await (await get(BASE + 'letters.html', WEB)).text();
  const links = [...new Set([...idx.matchAll(/href="([^"]+)"/gi)].map(m => m[1]).filter(h => /(19|20)\d\d/.test(h) && /\.(html?|pdf)$/i.test(h)))];
  console.log('LINKS', links.join(' '));
  for (const h of links) {
    const url = new URL(h, BASE).href, name = (h.match(/(19|20)\d\d/) || [''])[0] + '-' + h.replace(/[^a-z0-9]/gi, '').slice(0, 24);
    await safe(url, async () => { for (const u of await fetchDoc(url, name)) await safe(u, () => fetchDoc(u, name + '-' + u.replace(/[^a-z0-9]/gi, '').slice(-16))); });
  }
});

// Berkshire's latest 10-K and 10-Q, whole text
await safe('sec', async () => {
  const sub = await (await get('https://data.sec.gov/submissions/CIK0001067983.json')).json(), r = sub.filings.recent;
  for (const form of ['10-K', '10-Q']) {
    const i = r.form.indexOf(form); if (i < 0) continue;
    const u = `https://www.sec.gov/Archives/edgar/data/1067983/${r.accessionNumber[i].replace(/-/g, '')}/${r.primaryDocument[i]}`;
    console.log('DOC', form, r.reportDate[i], u);
    out(form + '-' + r.reportDate[i], htmlToText(await (await get(u)).text()));
  }
});
