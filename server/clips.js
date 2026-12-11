// Finding, paging, keeping and deleting recorded clips. The clip list is newest first.
const int = (v, lo, hi, d) => { v = Math.floor(Number(v)); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };

// One page of clips that match the filters, plus totals for the "page 1 / 660" counter.
//   cam: camera id · q: words to find in the camera name or trigger · from/to: start time range (ms)
//   kept: only clips marked Keep · page: from 1 · per: clips per page (12 to 200)
export function queryClips(list, f = {}) {
  const words = String(f.q || '').toLowerCase().split(/\s+/).filter(Boolean);
  const from = Number(f.from) || 0, to = Number(f.to) || Infinity, kept = f.kept === true || f.kept === '1' || f.kept === 'true';
  const hits = list.filter(c => (!f.cam || c.cam === f.cam) && c.start >= from && c.start < to && (!kept || c.keep)
    && words.every(w => `${c.name} ${c.why || ''}`.toLowerCase().includes(w)));
  const per = int(f.per, 12, 200, 60), pages = Math.max(1, Math.ceil(hits.length / per)), page = int(f.page, 1, pages, 1);
  return { items: hits.slice((page - 1) * per, page * per), total: hits.length, page, pages, per, all: list.length };
}

// Mark clips Keep (true) or not. Kept clips are skipped by the automatic cleanup.
export function keepClips(list, ids, keep) {
  const want = new Set(ids); let n = 0;
  for (const c of list) if (want.has(c.id)) { if (keep) c.keep = true; else delete c.keep; n++; }
  return n;
}

// Take clips out of the list and return them, so their files can be deleted.
export function removeClips(list, ids) {
  const want = new Set(ids), gone = [];
  for (let i = list.length - 1; i >= 0; i--) if (want.has(list[i].id)) gone.push(...list.splice(i, 1));
  return gone;
}

// Clips older than the retention setting that are not marked Keep.
export function expiredClips(list, days, now = Date.now()) {
  const cut = now - days * 86400000;
  return list.filter(c => c.start < cut && !c.keep).map(c => c.id);
}

export const cleanIds = ids => (Array.isArray(ids) ? ids : []).slice(0, 1000).map(String);
