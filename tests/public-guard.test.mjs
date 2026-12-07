import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, writeFileSync, mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {scan} from '../scripts/public-guard.mjs';
import {publicUrl} from '../scripts/drive-refresh.mjs';

test('the repository carries no holdings, account numbers or call quotes (it is public)', () => {
  assert.deepEqual(scan(join(dirname(fileURLToPath(import.meta.url)), '..')), []);
});

test('the guard catches holdings markers, Drive account numbers and call quotes', () => {
  const d = mkdtempSync(join(tmpdir(), 'guard-'));
  mkdirSync(join(d, 'research'));
  writeFileSync(join(d, 'a.md'), 'Sold half of my position in XYZ');
  writeFileSync(join(d, 'b.csv'), 'account,U1234567,CASH' + '_USD');
  writeFileSync(join(d, 'research', 'research.json'), JSON.stringify({X: {docs: [{url: 'https://docs.google.com/document/d/a/edit?usp=drivesdk&o' + 'uid=123'}],
    transcripts: [{items: [{metric: 'revenue', text: 'we expect'}]}]}}));
  const got = scan(d).map(x => x.marker).sort();
  assert.ok(got.includes('first-person holding'));
  assert.ok(got.includes('IBKR account number'));
  assert.ok(got.includes('cash line'));
  assert.ok(got.includes('Drive account number'));
  assert.ok(got.includes('call quote (X)'));
});

test('Drive links lose their account number and still open', () => {
  assert.equal(publicUrl('https://docs.google.com/document/d/a/edit?usp=drivesdk&o' + 'uid=123'), 'https://docs.google.com/document/d/a/edit?usp=drivesdk');
  assert.equal(publicUrl('https://docs.google.com/document/d/a/edit?o' + 'uid=123&usp=drivesdk'), 'https://docs.google.com/document/d/a/edit?usp=drivesdk');
  assert.equal(publicUrl('https://drive.google.com/drive/folders/abc'), 'https://drive.google.com/drive/folders/abc');
});

test('cleanResearch drops Drive account numbers and call quotes and keeps the figures', async () => {
  const {cleanResearch} = await import('../scripts/public-guard.mjs');
  const d = cleanResearch({X: {docs: [{url: 'https://docs.google.com/document/d/a/edit?usp=drivesdk&o' + 'uid=1'}],
    transcripts: [{url: 'https://drive.google.com/file/d/b/view?o' + 'uid=2&usp=drivesdk', items: [{metric: 'revenue', low: 1, text: 'q'}], kpi: {comps: {v: 0.02, text: 'q'}}}]}});
  assert.equal(d.X.docs[0].url, 'https://docs.google.com/document/d/a/edit?usp=drivesdk');
  assert.equal(d.X.transcripts[0].url, 'https://drive.google.com/file/d/b/view?usp=drivesdk');
  assert.deepEqual(d.X.transcripts[0].items, [{metric: 'revenue', low: 1}]);
  assert.deepEqual(d.X.transcripts[0].kpi.comps, {v: 0.02});
});
