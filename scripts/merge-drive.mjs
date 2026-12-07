// Keeps the weekday Drive check's findings when a deploy publishes this folder's research.json.
// The check commits newDocs, transcripts, pending folders and _meta.driveCheckedAt straight to the branch, so a
// deploy from an older local copy would drop them. Usage: node scripts/merge-drive.mjs <branch file> <local file>
// Writes the merged result to the local file. The local summaries, values and estimates always win.
import {readFileSync, writeFileSync} from 'node:fs';
export function mergeDrive(branch, local) {
  const b = branch?._meta?.driveCheckedAt || '', l = local?._meta?.driveCheckedAt || '';
  if (!b || b <= l) return local;
  const out = JSON.parse(JSON.stringify(local));
  for (const [t, e] of Object.entries(branch)) {
    if (t === '_meta' || !e) continue;
    if (!out[t]) { if (e.pending) out[t] = e; continue; }
    if (out[t].pending && !e.pending) continue;
    if (e.newDocs?.length) out[t].newDocs = e.newDocs; else delete out[t].newDocs;
    if (e.transcripts?.length) out[t].transcripts = e.transcripts; else delete out[t].transcripts;
  }
  out._meta = {...(out._meta || {}), driveCheckedAt: b, tickers: Object.keys(out).filter(k => k !== '_meta').length};
  return out;
}
if (process.argv[3]) {
  const [bf, lf] = process.argv.slice(2);
  let branch; try { branch = JSON.parse(readFileSync(bf, 'utf8')); } catch { process.exit(0); }
  const local = JSON.parse(readFileSync(lf, 'utf8'));
  const merged = mergeDrive(branch, local);
  if (merged !== local) { writeFileSync(lf, JSON.stringify(merged, null, 1) + '\n'); console.log('kept the Drive check findings from the branch'); }
}
