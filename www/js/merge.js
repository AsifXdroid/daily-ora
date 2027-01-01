// Pure merge logic for planner-sync.json. No DOM, no network: unit-tested in tests/.
//
// EDITOR RULES (any editor of planner-sync.json — app, extension, human, agent):
// 1. Stable ids: never change a record's id; new records get a fresh unique id.
// 2. Every edit bumps `version` by 1 and sets `updated_at` to now (ISO 8601 UTC).
// 3. Deletes are tombstones: set `deleted_at` (and bump version/updated_at).
//    Never remove a record from the file — removal looks like "never existed"
//    to other editors and the record will come back on their next push.
// 4. Writes are sha-checked: read the file + its blob sha, merge your change
//    into that exact content, write back with that sha. On sha conflict,
//    re-read, re-merge, retry. Never force-overwrite another editor's write.

export const COLLECTIONS = [
  'tasks', 'habits', 'habit_logs', 'schedule_items',
  'goals', 'goal_steps', 'notebook_pages',
];

// Only these kv keys may travel in the sync file. Everything else stays local.
export const KV_ALLOWLIST = ['sync.spaceId'];

export function emptyData() {
  return { format: 'daily-ora-data', version: 1, exportedAt: null, records: [], kv: {} };
}

export function sanitizeData(raw) {
  const out = emptyData();
  if (!raw || typeof raw !== 'object') return out;
  const seen = new Set();
  for (const entry of Array.isArray(raw.records) ? raw.records : []) {
    if (!entry || !COLLECTIONS.includes(entry.collection)) continue;
    const rec = entry.record;
    if (!rec || typeof rec.id !== 'string' || !rec.id) continue;
    const key = `${entry.collection}/${rec.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const v = Math.floor(Number(rec.version));
    const clean = Number.isFinite(v) && v > 0 ? { ...rec, version: v } : { ...rec, version: 1 };
    out.records.push({ collection: entry.collection, id: rec.id, record: clean });
  }
  if (raw.kv && typeof raw.kv === 'object') {
    for (const k of KV_ALLOWLIST) {
      if (k in raw.kv) out.kv[k] = raw.kv[k];
    }
  }
  return out;
}

function cmpStamp(a, b) {
  const va = a.version || 1;
  const vb = b.version || 1;
  if (va !== vb) return va - vb;
  return String(a.updated_at || '').localeCompare(String(b.updated_at || ''));
}

function union(a, b) {
  return [...new Set([...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])])].sort();
}

function mergeRecord(collection, a, b) {
  // Returns { record, conflictCopy? }
  const cmp = cmpStamp(a, b);
  let winner;
  let loser;
  if (cmp > 0) { winner = a; loser = b; }
  else if (cmp < 0) { winner = b; loser = a; }
  else if (a.deleted_at && !b.deleted_at) { winner = a; loser = b; } // tombstone wins ties
  else if (b.deleted_at && !a.deleted_at) { winner = b; loser = a; }
  else { winner = a; loser = b; }

  const merged = { ...winner };

  // Union fields survive regardless of winner, so a tick made on one side
  // is not lost because the other side edited the title later.
  if (collection === 'tasks') merged.completions = union(a.completions, b.completions);
  if (collection === 'schedule_items') merged.done_dates = union(a.done_dates, b.done_dates);
  if (collection === 'habit_logs') {
    // Same version = concurrent bumps: take max so no count is lost.
    // Different versions: winner's count stands, so a deliberate reset to 0
    // (which bumps version) is not undone by a stale higher count.
    merged.count = (a.version || 1) === (b.version || 1)
      ? Math.max(a.count ?? 0, b.count ?? 0)
      : winner.count ?? 0;
  }

  // Notebook: same version, different content = two editors wrote at once.
  // Keep the winner, preserve the loser as a conflict copy instead of
  // silently overwriting it.
  let conflictCopy = null;
  if (
    collection === 'notebook_pages' && cmp === 0 &&
    !a.deleted_at && !b.deleted_at &&
    JSON.stringify(a.blocks || []) !== JSON.stringify(b.blocks || [])
  ) {
    conflictCopy = {
      ...loser,
      id: `${loser.id}-conflict-${String(loser.updated_at || '').replace(/[^0-9]/g, '').slice(0, 14) || 'copy'}`,
      title: `${loser.title || 'Untitled'} (conflict copy)`,
    };
  }
  return { record: merged, conflictCopy };
}

export function mergeData(localRaw, remoteRaw) {
  const local = sanitizeData(localRaw);
  const remote = sanitizeData(remoteRaw);
  const byKey = new Map();
  for (const e of remote.records) byKey.set(`${e.collection}/${e.id}`, e);
  for (const e of local.records) {
    const key = `${e.collection}/${e.id}`;
    const other = byKey.get(key);
    if (!other) {
      byKey.set(key, e);
    } else {
      const { record, conflictCopy } = mergeRecord(e.collection, e.record, other.record);
      byKey.set(key, { collection: e.collection, id: record.id, record });
      if (conflictCopy && !byKey.has(`${e.collection}/${conflictCopy.id}`)) {
        byKey.set(`${e.collection}/${conflictCopy.id}`, {
          collection: e.collection, id: conflictCopy.id, record: conflictCopy,
        });
      }
    }
  }
  const records = [...byKey.values()].sort((x, y) =>
    x.collection.localeCompare(y.collection) || x.id.localeCompare(y.id));
  return {
    format: 'daily-ora-data',
    version: 1,
    exportedAt: new Date().toISOString(),
    records,
    kv: { ...remote.kv, ...local.kv },
  };
}

export function touch(record, now = new Date().toISOString()) {
  return { ...record, updated_at: now, version: (record.version || 1) + 1 };
}

export function tombstone(record, now = new Date().toISOString()) {
  return { ...touch(record, now), deleted_at: now };
}

// --- Mediator file adapter -------------------------------------------------
// On-disk contract (PLANNER-SYNC.md in the private mediator repo):
// { schema:1, version:1, updated_at, collections:{ tasks:[record...], ... } }
// Internal app format is { records:[{collection,id,record}], kv }.
// Field mapping: tasks status open<->todo (extension uses todo);
// habits name<->title; notebook_pages body<->text block. Unknown fields are
// preserved untouched in both directions.

function blocksToText(blocks) {
  return (blocks || [])
    .filter((b) => b.type === 'text')
    .map((b) => String(b.data?.html || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''))
    .join('\n');
}

function textToBlocks(text) {
  const html = String(text || '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/\n/g, '<br>');
  return [{ type: 'text', data: { html } }];
}

function recordToSync(collection, rec) {
  const out = { ...rec };
  if (collection === 'tasks') out.status = rec.status === 'done' ? 'done' : 'open';
  // Internal canonical is title; mediator canonical is name. Title wins so
  // a phone-side rename is not shadowed by a stale name field.
  if (collection === 'habits') out.name = rec.title || rec.name || 'Untitled';
  // Mediator canonical is body. When blocks exist they are what the phone
  // edited, so body is re-derived; a stale body must not shadow the edit.
  if (collection === 'notebook_pages' && Array.isArray(rec.blocks)) {
    out.body = blocksToText(rec.blocks);
  }
  return out;
}

function recordFromSync(collection, rec) {
  const out = { ...rec };
  if (collection === 'tasks') out.status = rec.status === 'done' ? 'done' : 'todo';
  // Mediator canonical is name; it wins over a stale internal title.
  if (collection === 'habits') out.title = rec.name || rec.title || 'Untitled';
  if (collection === 'notebook_pages') {
    // Body is canonical in the mediator file. Regenerate blocks when they
    // are missing or no longer match body (another editor changed body);
    // keep blocks untouched when they already agree (rich content kept).
    if (!Array.isArray(out.blocks) || blocksToText(out.blocks) !== String(rec.body ?? '')) {
      if (rec.body != null || !Array.isArray(out.blocks)) out.blocks = textToBlocks(rec.body);
    }
  }
  return out;
}

export function toSyncFile(data) {
  const clean = sanitizeData(data);
  const collections = {};
  for (const c of COLLECTIONS) collections[c] = [];
  for (const e of clean.records) collections[e.collection].push(recordToSync(e.collection, e.record));
  return {
    schema: 1,
    version: 1,
    updated_at: new Date().toISOString(),
    collections,
  };
}

export function fromSyncFile(raw) {
  if (!raw || typeof raw !== 'object') return emptyData();
  if (Array.isArray(raw.records)) return sanitizeData(raw); // tolerate internal shape
  const records = [];
  const cols = raw.collections && typeof raw.collections === 'object' ? raw.collections : {};
  for (const c of COLLECTIONS) {
    for (const rec of Array.isArray(cols[c]) ? cols[c] : []) {
      if (rec && typeof rec.id === 'string' && rec.id) {
        records.push({ collection: c, id: rec.id, record: recordFromSync(c, rec) });
      }
    }
  }
  return sanitizeData({ records, kv: raw.kv || {} });
}
