// Companies opened on this device, kept in IndexedDB so they open instantly (and offline).
// The server keeps its own saved copy too, so a company opened on the phone is quick on the laptop.
const DB = 'ticker-desk', ST = 'co';
let dbp = null;
function db() {
  if (!dbp) dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(ST, {keyPath: 'sym'});
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  return dbp;
}
const tx = async (mode, fn) => { const d = await db(); return new Promise((res, rej) => {
  const t = d.transaction(ST, mode), req = fn(t.objectStore(ST)); t.oncomplete = () => res(req?.result); t.onerror = () => rej(t.error); }); };

export const getCompany = sym => tx('readonly', s => s.get(sym)).catch(() => null);
export const saveCompany = co => tx('readwrite', s => s.put(co)).catch(() => null);
export const forgetCompany = sym => tx('readwrite', s => s.delete(sym)).catch(() => null);
// [{sym, name, refreshedAt, savedAt}], newest first
export async function listCompanies() {
  const all = await tx('readonly', s => s.getAll()).catch(() => []);
  return (all || []).map(c => ({sym: c.sym, name: c.name, refreshedAt: c.refreshedAt, savedAt: c.savedAt})).sort((a, b) => b.savedAt - a.savedAt);
}
