// The Excel export: a valid workbook, money in one unit, estimates marked, every sheet left to right
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import {parseCompanyFacts} from '../public/js/sec.js';
import {buildModel} from '../public/js/model.js';
import {sheetOf, modelSheets, unitOf} from '../public/js/export.js';
import {SPECS} from '../public/js/tab-financials.js';
import {xlsxBytes} from '../public/js/xlsx.js';

const model = t => buildModel(parseCompanyFacts(JSON.parse(zlib.gunzipSync(fs.readFileSync(new URL(`./fixtures/sec-${t}.json.gz`, import.meta.url))))), {});

test('income statement sheet: one unit, periods as columns, values computed from the model', () => {
  const m = model('MLM'), s = sheetOf('IS', m, SPECS.PL, {cur: 'USD'});
  assert.equal(unitOf(m).name, 'millions');
  assert.equal(s.rows[0][0].v, 'USD millions');
  assert.deepEqual(s.rows[0].slice(1).map(c => c.v), m.cols.map(c => c.label + (c.est && !/E$/.test(c.label) ? 'E' : '')));
  const rev = s.rows.find(r => r[0] === 'Revenue'), k = m.cols.findIndex(c => c.key === 'FY2025');
  assert.equal(rev[k + 1].v, Math.round(m.lines.revenue.FY2025.v / 1e6 * 1e6) / 1e6);
});

test('a workbook is a zip with a sheet per part and the right content types', () => {
  const m = model('MLM'), bytes = xlsxBytes(modelSheets({co: {sym: 'MLM', name: 'Martin Marietta', stm: {currency: 'USD'}}, m, checks: []}));
  assert.equal(bytes[0], 0x50); assert.equal(bytes[1], 0x4b);   // PK
  const text = Buffer.from(bytes).toString('latin1');
  for (const p of ['xl/workbook.xml', 'xl/styles.xml', 'xl/worksheets/sheet1.xml', '[Content_Types].xml']) assert.ok(text.includes(p), p);
  assert.ok(text.includes('Working capital') && text.includes('SBC and dilution') && text.includes('Sources'));
});
