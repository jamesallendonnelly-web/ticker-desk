// Every time series on the site reads left to right, oldest to newest: periods are columns, never rows.
// periodTable() is the one way to draw one: it sorts the columns by date, pins the label column and
// lets the table scroll sideways on a phone (the .tw wrapper starts scrolled to the newest column).
// Pure: returns HTML.

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

// Columns: [{key, label, sort, sub?, cls?}] where sort is an ISO date (or any string that orders by time).
export const sortPeriods = cols => [...cols].sort((a, b) => String(a.sort).localeCompare(String(b.sort)));

// rows: [{label (html), cls?, cell(col) -> {html, cls?} | html string | null}]
// tail: extra non-period columns after the periods (e.g. Actual), [{label, cell(row)}]
export function periodTable({corner = '', cols, rows, cls = 'gtab', tail = [], caption = ''}) {
  const cs = sortPeriods(cols);
  const head = `<thead><tr><th class="corner lft" scope="col">${corner}</th>${cs.map(c => `<th scope="col"${c.cls ? ` class="${c.cls}"` : ''}>${c.label}${c.sub ? `<span class="yr">${c.sub}</span>` : ''}</th>`).join('')}${tail.map(t => `<th scope="col" class="tl">${t.label}</th>`).join('')}</tr></thead>`;
  const body = rows.map(r => {
    if (r.group) return `<tr class="grp"><th scope="rowgroup" class="lft">${r.label}</th>${cs.map(() => '<td></td>').join('')}${tail.map(() => '<td></td>').join('')}</tr>`;
    const tds = cs.map(c => { const v = r.cell(c); const o = v == null ? {html: '—'} : typeof v === 'string' ? {html: v} : v; return `<td${o.cls ? ` class="${o.cls}"` : ''}>${o.html ?? '—'}</td>`; }).join('');
    const tl = tail.map(t => { const v = t.cell(r); const o = v == null ? {html: '—'} : typeof v === 'string' ? {html: v} : v; return `<td class="tl${o.cls ? ' ' + o.cls : ''}">${o.html ?? '—'}</td>`; }).join('');
    return `<tr${r.cls ? ` class="${r.cls}"` : ''}><th scope="row" class="lft">${r.label}</th>${tds}${tl}</tr>`;
  }).join('');
  return `<div class="tw ts" tabindex="0" aria-label="${esc(caption || 'table')}, scrolls sideways"><table class="${cls} pt">${head}<tbody>${body}</tbody></table></div>`;
}
