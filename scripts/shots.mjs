// Screenshots of company pages at phone and desktop widths, for checking layout changes.
// Runs in GitHub Actions (ticker-desk-shots.yml) through Access with the jobs' service token.
// Usage: node scripts/shots.mjs AMZN,COF  → shots/<SYM>-phone.png, shots/<SYM>-desk.png
import {chromium} from 'playwright';
import fs from 'node:fs';
const site = process.env.TD_SITE || 'https://td-a36557b4.pages.dev';
const host = new URL(site).host;
const syms = (process.argv[2] || 'AMZN,COF').split(',').map(s => s.trim()).filter(Boolean);
const ah = process.env.TD_ACCESS_ID ? {'cf-access-client-id': process.env.TD_ACCESS_ID, 'cf-access-client-secret': process.env.TD_ACCESS_SECRET} : {};
fs.mkdirSync('shots', {recursive: true});
const browser = await chromium.launch();
const sizes = [['phone', {width: 390, height: 844}, 2, true], ['desk', {width: 1440, height: 900}, 1, false]];
for (const [name, viewport, dpr, mobile] of sizes) {
  const ctx = await browser.newContext({viewport, deviceScaleFactor: dpr, isMobile: mobile, hasTouch: mobile});
  // the service token goes to this site only
  await ctx.route('**/*', r => new URL(r.request().url()).host === host ? r.continue({headers: {...r.request().headers(), ...ah}}) : r.continue());
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  for (const s of syms) {
    await page.goto(`${site}/#/t/${encodeURIComponent(s)}`, {waitUntil: 'domcontentloaded', timeout: 90000}).catch(e => errs.push('goto ' + e.message));
    await page.waitForSelector('#cs, #snap', {timeout: 60000}).catch(() => errs.push(`${s}: no page`));
    await page.waitForTimeout(6000);
    // the top of the Overview tab: price, capital structure (up to Guidance)
    const h = await page.evaluate(() => { const v = document.querySelector('#guide, #val'); return v ? Math.ceil(v.getBoundingClientRect().top + scrollY) : 2400; });
    await page.screenshot({path: `shots/${s}-${name}.png`, clip: {x: 0, y: 0, width: viewport.width, height: Math.min(h, 4000)}, fullPage: true});
    // a small copy in the log too, since artifacts can't always be downloaded where the pictures are checked
    const jpg = await page.screenshot({type: 'jpeg', quality: 45, scale: 'css', clip: {x: 0, y: 0, width: viewport.width, height: Math.min(h, 4000)}, fullPage: true});
    console.log(`IMG ${s}-${name} ${jpg.toString('base64')}`);
    // hover the price chart and the first trend chart, to check the readouts
    // (a viewport shot, not full page: a full-page shot resizes the window, and the chart redraws on resize)
    const svg = await page.$('#chart svg');
    if (svg) await svg.scrollIntoViewIfNeeded().catch(() => {});
    const b = svg && await svg.boundingBox();
    if (b) { await page.mouse.move(b.x + b.width * 0.6, b.y + b.height / 2); await page.waitForTimeout(400);
      const clip = {x: 0, y: Math.max(0, b.y - 70), width: viewport.width, height: Math.min(b.height + 130, viewport.height - Math.max(0, b.y - 70))};
      await page.screenshot({path: `shots/${s}-${name}-hover.png`, clip});
      console.log(`IMG ${s}-${name}-hover ${(await page.screenshot({type: 'jpeg', quality: 50, scale: 'css', clip})).toString('base64')}`); }
    // locators, not element handles: a late price or data update redraws the section, and a locator finds it again
    const hit = page.locator('#trend .hit').last();
    if (await hit.count()) try { await hit.scrollIntoViewIfNeeded({timeout: 5000}); await hit.hover({timeout: 5000}); await page.waitForTimeout(300);
      await page.screenshot({path: `shots/${s}-${name}-trend.png`}); } catch (e) { errs.push('trend hover ' + e.message.split('\n')[0]); }
    console.log(`SI ${s} ${(await page.locator('#si').textContent({timeout: 3000}).catch(() => '(none)')).replace(/\s+/g, ' ')}`);
    // the price chart on Max (desktop only): the full history loads when pressed
    if (!mobile) try {
      const mx = page.locator('.rng button[data-r="max"]');
      if (await mx.count()) { await mx.click({timeout: 5000}); await page.waitForFunction(() => !document.querySelector('#chlg')?.textContent.includes('loading the full history'), null, {timeout: 20000}).catch(() => {});
        const ch = page.locator('#snap .chart'); await ch.scrollIntoViewIfNeeded().catch(() => {});
        console.log(`MAX ${s} ${(await page.locator('#chlg').textContent().catch(() => '')).replace(/\s+/g, ' ')} | from ${await page.locator('#chart svg > text[x="2"]').first().textContent().catch(() => '?')}`);
        console.log(`IMG ${s}-${name}-max ${(await ch.screenshot({type: 'jpeg', quality: 55, scale: 'css', timeout: 10000})).toString('base64')}`);
        await page.locator('.rng button[data-r="ytd"]').click({timeout: 5000}).catch(() => {}); }
    } catch (e) { errs.push('max ' + e.message.split('\n')[0]); }
    // the header multiples on each basis (desktop only): fiscal, then calendar where the switch shows
    if (!mobile) try {
      for (const b of ['fy', 'cy']) {
        const btn = page.locator(`#hm button[data-hb="${b}"]`); if (await btn.count()) { await btn.first().click({timeout: 5000}); await page.waitForTimeout(400); } else if (b === 'cy') break;
        const hm = page.locator('#hm'); if (await hm.count()) { await hm.scrollIntoViewIfNeeded().catch(() => {}); console.log(`IMG ${s}-${name}-hm-${b} ${(await hm.screenshot({type: 'jpeg', quality: 60, scale: 'css', timeout: 10000})).toString('base64')}`); }
      }
    } catch (e) { errs.push('hm ' + e.message.split('\n')[0]); }
    // the Financials tab's P&L table (desktop only), for checking the statements' cell marks
    if (!mobile) try {
      await page.goto(`${site}/#/t/${encodeURIComponent(s)}/financials`, {waitUntil: 'domcontentloaded', timeout: 90000});
      await page.waitForSelector('#pl table', {timeout: 60000}); await page.waitForTimeout(1500);
      const pl = page.locator('#pl');
      if (await pl.count()) console.log(`IMG ${s}-${name}-pl ${(await pl.screenshot({type: 'jpeg', quality: 55, scale: 'css'})).toString('base64')}`);
    } catch (e) { errs.push('pl ' + e.message.split('\n')[0]); }
    // Berkshire's Value review on the Valuation tab
    if (/^BRK/.test(s)) try {
      await page.goto(`${site}/#/t/${encodeURIComponent(s)}/valuation`, {waitUntil: 'domcontentloaded', timeout: 90000});
      await page.waitForSelector('#brk', {timeout: 60000}); await page.waitForTimeout(1500);
      const b = page.locator('#brk');
      if (await b.count()) console.log(`IMG ${s}-${name}-brk ${(await b.screenshot({type: 'jpeg', quality: 55, scale: 'css'})).toString('base64')}`);
    } catch (e) { errs.push('brk ' + e.message.split('\n')[0]); }
    // every tab draws (desktop only): its sections, the statement figures that open their filing, any page errors
    if (!mobile) for (const t of ['overview', 'financials', 'valuation', 'industry', 'research', 'sources']) try {
      await page.goto(`${site}/#/t/${encodeURIComponent(s)}${t === 'overview' ? '' : '/' + t}`, {waitUntil: 'domcontentloaded', timeout: 90000});
      await page.waitForSelector(`main[data-tab="${t}"] section`, {timeout: 60000}); await page.waitForTimeout(1000);
      const n = await page.evaluate(() => ({secs: document.querySelectorAll('main section').length, links: document.querySelectorAll('main a.fl').length,
        screens: document.documentElement.scrollHeight / innerHeight, per: [...document.querySelectorAll('main section[id]')].map(x => `${x.id} ${(x.getBoundingClientRect().height / innerHeight).toFixed(1)}`).join(', ')}));
      console.log(`TAB ${s} ${t}: ${n.secs} sections, ${n.screens.toFixed(1)} screens (${n.per})${n.links ? `, ${n.links} figures link to their filing` : ''}`);
      // the peer table once today's quotes are in
      if (t === 'industry' && await page.locator('#peers').count()) {
        await page.waitForFunction(() => !document.querySelector('#peers .note')?.textContent.includes('quotes are loading'), null, {timeout: 20000}).catch(() => {});
        const pe = page.locator('#peers'); await pe.scrollIntoViewIfNeeded().catch(() => {});
        console.log(`PEERS ${s} ${(await pe.locator('tbody th[scope=row] a').allTextContents()).join(',')} | ${(await pe.locator('.note').textContent()).replace(/\s+/g, ' ').slice(0, 160)}`);
        console.log(`IMG ${s}-${name}-peers ${(await pe.screenshot({type: 'jpeg', quality: 55, scale: 'css', timeout: 10000})).toString('base64')}`);
      }
    } catch (e) { errs.push(`tab ${t} ` + e.message.split('\n')[0]); }
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
    console.log(`${s} ${name}: ${wide ? 'SIDEWAYS SCROLL' : 'fits'}${errs.length ? ' errors: ' + errs.join(' | ') : ''}`); errs.length = 0;
  }
  // the screen: every built company, once today's quotes are in
  try {
    await page.goto(`${site}/#/s`, {waitUntil: 'domcontentloaded', timeout: 90000});
    await page.waitForSelector('table.scr', {timeout: 60000});
    await page.waitForFunction(() => /at today's prices\./.test(document.querySelector('#app .sub')?.textContent || ''), null, {timeout: 60000}).catch(() => {});
    console.log(`SCREEN ${name} ${await page.locator('table.scr tbody tr').count()} rows | ${(await page.locator('#app p.sub').first().textContent()).replace(/\s+/g, ' ').slice(0, 120)}`);
    console.log(`IMG screen-${name} ${(await page.screenshot({type: 'jpeg', quality: 50, scale: 'css'})).toString('base64')}`);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
    console.log(`screen ${name}: ${wide ? 'SIDEWAYS SCROLL' : 'fits'}${errs.length ? ' errors: ' + errs.join(' | ') : ''}`); errs.length = 0;
  } catch (e) { console.log(`screen ${name}: failed ${e.message.split('\n')[0]}`); }
  await ctx.close();
}
await browser.close();
