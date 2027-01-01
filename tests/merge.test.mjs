import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeData, sanitizeData, touch, tombstone, toSyncFile, fromSyncFile } from '../www/js/merge.js';

const entry = (collection, record) => ({ collection, id: record.id, record });
const base = (id, extra = {}) => ({
  id, space_id: 's', created_at: '2027-01-01T00:00:00Z',
  updated_at: '2027-01-01T00:00:00Z', deleted_at: null, version: 1, ...extra,
});
const data = (records, kv = {}) => ({ format: 'daily-ora-data', version: 1, records, kv });
const get = (d, collection, id) =>
  d.records.find((e) => e.collection === collection && e.id === id)?.record;

test('newer version wins; stable id kept', () => {
  const a = data([entry('tasks', base('t1', { title: 'old', version: 2 }))]);
  const b = data([entry('tasks', base('t1', { title: 'new', version: 3 }))]);
  assert.equal(get(mergeData(a, b), 'tasks', 't1').title, 'new');
  assert.equal(get(mergeData(b, a), 'tasks', 't1').title, 'new');
});

test('tombstone beats stale live record, and wins version ties', () => {
  const live = data([entry('tasks', base('t1', { title: 'x', version: 2 }))]);
  const dead = data([entry('tasks', tombstone(base('t1', { title: 'x', version: 2 })))]);
  assert.ok(get(mergeData(live, dead), 'tasks', 't1').deleted_at);
  const tieDead = data([entry('tasks', base('t1', { deleted_at: '2027-01-02T00:00:00Z', version: 2 }))]);
  assert.ok(get(mergeData(live, tieDead), 'tasks', 't1').deleted_at);
});

test('records only on one side survive merge (no force-overwrite loss)', () => {
  const a = data([entry('tasks', base('t1', { title: 'a' }))]);
  const b = data([entry('habits', base('h1', { title: 'b' }))]);
  const m = mergeData(a, b);
  assert.equal(m.records.length, 2);
});

test('task completions and schedule done_dates union', () => {
  const a = data([
    entry('tasks', base('t1', { completions: ['2027-01-01'], version: 2 })),
    entry('schedule_items', base('s1', { done_dates: ['2027-01-01'], version: 2 })),
  ]);
  const b = data([
    entry('tasks', base('t1', { title: 'edited', completions: ['2027-01-02'], version: 3 })),
    entry('schedule_items', base('s1', { done_dates: ['2027-01-02'], version: 3 })),
  ]);
  const m = mergeData(a, b);
  assert.deepEqual(get(m, 'tasks', 't1').completions, ['2027-01-01', '2027-01-02']);
  assert.deepEqual(get(m, 'schedule_items', 's1').done_dates, ['2027-01-01', '2027-01-02']);
});

test('habit count: max on concurrent bump, winner on version difference (reset sticks)', () => {
  const a = data([entry('habit_logs', base('l1', { habit_id: 'h1', date: '2027-01-01', count: 1, version: 2 }))]);
  const b = data([entry('habit_logs', base('l1', { habit_id: 'h1', date: '2027-01-01', count: 2, version: 2 }))]);
  assert.equal(get(mergeData(a, b), 'habit_logs', 'l1').count, 2);
  const reset = data([entry('habit_logs', base('l1', { habit_id: 'h1', date: '2027-01-01', count: 0, version: 3 }))]);
  assert.equal(get(mergeData(reset, b), 'habit_logs', 'l1').count, 0);
});

test('notebook same-version conflict keeps a copy', () => {
  const a = data([entry('notebook_pages', base('n1', {
    title: 'Note', version: 2, blocks: [{ type: 'text', data: { html: 'A' } }],
  }))]);
  const b = data([entry('notebook_pages', base('n1', {
    title: 'Note', version: 2, blocks: [{ type: 'text', data: { html: 'B' } }],
  }))]);
  const m = mergeData(a, b);
  assert.equal(m.records.length, 2);
  assert.ok(m.records.some((e) => e.record.title.includes('conflict copy')));
});

test('sanitize drops unknown collections and non-allowlisted kv', () => {
  const raw = data(
    [entry('tasks', base('t1')), entry('vision_photos', base('v1'))],
    { 'sync.spaceId': 's', 'auth.token': 'secret' },
  );
  const clean = sanitizeData(raw);
  assert.equal(clean.records.length, 1);
  assert.deepEqual(clean.kv, { 'sync.spaceId': 's' });
});

test('touch bumps version and updated_at (editor rule)', () => {
  const r = touch(base('t1', { version: 4 }), '2027-01-03T00:00:00Z');
  assert.equal(r.version, 5);
  assert.equal(r.updated_at, '2027-01-03T00:00:00Z');
  assert.equal(r.id, 't1');
});

test('mediator adapter: collections format, status/name/body mapping, round-trip', () => {
  const internal = data([
    entry('tasks', base('t1', { title: 'x', status: 'todo' })),
    entry('habits', base('h1', { title: 'Read', target_per_day: 1 })),
    entry('notebook_pages', base('n1', { title: 'N', blocks: [{ type: 'text', data: { html: 'hi<br>there' } }] })),
  ]);
  const file = toSyncFile(internal);
  assert.equal(file.schema, 1);
  assert.equal(file.collections.tasks[0].status, 'open');
  assert.equal(file.collections.habits[0].name, 'Read');
  assert.equal(file.collections.notebook_pages[0].body, 'hi\nthere');
  const back = fromSyncFile(file);
  assert.equal(get(back, 'tasks', 't1').status, 'todo');
  assert.equal(get(back, 'habits', 'h1').title, 'Read');
  assert.ok(get(back, 'notebook_pages', 'n1').blocks[0].data.html.includes('hi'));
});

test('notebook edit: stale body does not shadow edited blocks; external body edit wins on pull', () => {
  const edited = data([entry('notebook_pages', base('n1', {
    title: 'N', body: 'old text', blocks: [{ type: 'text', data: { html: 'new text' } }],
  }))]);
  assert.equal(toSyncFile(edited).collections.notebook_pages[0].body, 'new text');
  const external = { schema: 1, collections: { notebook_pages: [
    base('n1', { title: 'N', body: 'from extension', blocks: [{ type: 'text', data: { html: 'stale' } }] }),
  ] } };
  assert.ok(get(fromSyncFile(external), 'notebook_pages', 'n1').blocks[0].data.html.includes('from extension'));
});

test('habit rename: title wins going out, name wins coming in', () => {
  const internal = data([entry('habits', base('h1', { title: 'New name', name: 'Old name' }))]);
  assert.equal(toSyncFile(internal).collections.habits[0].name, 'New name');
  const external = { schema: 1, collections: { habits: [base('h1', { title: 'Old name', name: 'Renamed' })] } };
  assert.equal(get(fromSyncFile(external), 'habits', 'h1').title, 'Renamed');
});
