// Local store. localStorage (app-private in the Capacitor WebView) because the
// lean sync payload is small; the whole record set is one JSON value, which
// keeps pull/merge/push atomic. Token lives under its own key, on-device only.
import { emptyData, sanitizeData, touch, tombstone } from './merge.js';

const DATA_KEY = 'planner.data.v1';
const TOKEN_KEY = 'planner.githubToken';
const PENDING_KEY = 'planner.pendingPush';
const SEEDED_KEY = 'planner.seededSample';

export function todayISO(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function makeId(prefix = 'rec') {
  return typeof crypto?.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function loadData() {
  try {
    const raw = localStorage.getItem(DATA_KEY);
    if (raw) return sanitizeData(JSON.parse(raw));
  } catch { /* fall through to empty */ }
  return emptyData();
}

export function saveData(data) {
  localStorage.setItem(DATA_KEY, JSON.stringify(sanitizeData(data)));
}

export function getToken() { return localStorage.getItem(TOKEN_KEY) || ''; }
export function setToken(t) {
  if (t) localStorage.setItem(TOKEN_KEY, t.trim());
  else localStorage.removeItem(TOKEN_KEY);
}
export function isPendingPush() { return localStorage.getItem(PENDING_KEY) === '1'; }
export function setPendingPush(v) {
  if (v) localStorage.setItem(PENDING_KEY, '1');
  else localStorage.removeItem(PENDING_KEY);
}
export function isSeededSample() { return localStorage.getItem(SEEDED_KEY) === '1'; }

// Synthetic sample only, so a first open is not a blank screen before sync is
// set up. Sample records are excluded from push and dropped on first
// successful pull (see sync.js).
export function seedSampleIfEmpty() {
  const data = loadData();
  // Only a truly first open (no stored data at all) seeds the sample.
  // An empty-but-synced planner must stay empty, not reseed.
  if (data.records.length || localStorage.getItem(DATA_KEY)) return data;
  const now = new Date().toISOString();
  const today = todayISO();
  const base = { space_id: 'local-space', created_at: now, updated_at: now, deleted_at: null, version: 1 };
  const rec = (collection, record) => ({ collection, id: record.id, record });
  const seeded = {
    ...emptyData(),
    records: [
      rec('schedule_items', { ...base, id: 'sample-sched-1', title: 'Sample: morning plan', date: today, time: '09:00', position: 1, done_at: null, done_dates: [] }),
      rec('tasks', { ...base, id: 'sample-task-1', title: 'Sample task — tap the circle', notes: '', kind: 'personal', status: 'todo', priority: 'high', due_date: today, due_time: null, parent_id: null, position: 1, repeat: null, completed_at: null, completions: [] }),
      rec('tasks', { ...base, id: 'sample-task-2', title: 'Add your token in More → Sync to see your real planner', notes: '', kind: 'personal', status: 'todo', priority: 'medium', due_date: today, due_time: null, parent_id: null, position: 2, repeat: null, completed_at: null, completions: [] }),
      rec('habits', { ...base, id: 'sample-habit-1', title: 'Sample habit', archived: false, days: [], position: 1, target_per_day: 2 }),
      rec('goals', { ...base, id: 'sample-goal-1', title: 'Sample goal', status: 'active', done_at: null, position: 1 }),
      rec('goal_steps', { ...base, id: 'sample-step-1', goal_id: 'sample-goal-1', title: 'First step', done: false, done_at: null }),
      rec('notebook_pages', { ...base, id: 'sample-note-1', title: 'Sample note', paper: 'plain', blocks: [{ type: 'text', data: { html: 'Your notebook pages will appear here after sync.' } }], position: 1, tone: null, height: null, date: today }),
    ],
    kv: { 'sync.spaceId': 'local-space' },
  };
  saveData(seeded);
  localStorage.setItem(SEEDED_KEY, '1');
  return seeded;
}

export function dropSample(data) {
  // Pure: does not clear the seeded flag. Callers clear it only after the
  // sample-free data is actually saved/pushed, so a failed push cannot
  // strand sample records in local data with the flag already gone
  // (they would then sync to the mediator as if real).
  const kept = data.records.filter((e) => !String(e.id).startsWith('sample-'));
  return { ...data, records: kept };
}

export function clearSeededSample() { localStorage.removeItem(SEEDED_KEY); }

export function recordsOf(data, collection) {
  return data.records
    .filter((e) => e.collection === collection && !e.record.deleted_at)
    .map((e) => e.record);
}

export function upsert(data, collection, record) {
  const records = data.records.filter((e) => !(e.collection === collection && e.id === record.id));
  records.push({ collection, id: record.id, record });
  return { ...data, records };
}

export function spaceId(data) {
  const first = data.records.find((e) => e.record.space_id);
  return first?.record.space_id || data.kv?.['sync.spaceId'] || 'local-space';
}

function baseRecord(data) {
  const now = new Date().toISOString();
  return {
    id: makeId(), space_id: spaceId(data), created_at: now,
    updated_at: now, deleted_at: null, version: 1,
  };
}

export function addTask(data, { title, dueDate, priority = 'none' }) {
  const record = {
    ...baseRecord(data), title: title.trim().slice(0, 200), notes: '',
    kind: 'personal', status: 'todo', priority, due_date: dueDate || todayISO(),
    due_time: null, parent_id: null, position: Date.now(), repeat: null,
    completed_at: null, completions: [],
  };
  return upsert(data, 'tasks', record);
}

export function editTask(data, task, patch) {
  return upsert(data, 'tasks', touch({ ...task, ...patch }));
}

export function toggleTask(data, task) {
  const now = new Date().toISOString();
  const today = todayISO();
  const done = task.status !== 'done';
  const completions = new Set(task.completions || []);
  if (done) completions.add(today); else completions.delete(today);
  return upsert(data, 'tasks', touch({
    ...task,
    status: done ? 'done' : 'todo',
    completed_at: done ? now : null,
    completions: [...completions].sort(),
  }));
}

export function deleteTask(data, task) {
  return upsert(data, 'tasks', tombstone(task));
}

export function addHabit(data, { title, target = 1 }) {
  const record = {
    ...baseRecord(data), title: title.trim().slice(0, 120),
    archived: false, days: [], position: Date.now(),
    target_per_day: Math.max(1, target),
  };
  return upsert(data, 'habits', record);
}

export function bumpHabit(data, habit, dateStr = todayISO()) {
  const target = Math.max(1, habit.target_per_day ?? 1);
  const log = recordsOf(data, 'habit_logs')
    .find((l) => l.habit_id === habit.id && l.date === dateStr);
  if (log) {
    const cur = log.count ?? 0;
    return upsert(data, 'habit_logs', touch({ ...log, count: cur >= target ? 0 : cur + 1 }));
  }
  return upsert(data, 'habit_logs', {
    ...baseRecord(data), habit_id: habit.id, date: dateStr, count: 1,
  });
}

export function addSchedule(data, { title, date, time }) {
  const record = {
    ...baseRecord(data), title: title.trim().slice(0, 200),
    date: date || todayISO(), time: time || null, position: Date.now(),
    done_at: null, done_dates: [],
  };
  return upsert(data, 'schedule_items', record);
}

export function toggleSchedule(data, item, dateStr = todayISO()) {
  const dates = new Set(item.done_dates || []);
  const isDone = !!item.done_at || dates.has(dateStr);
  if (isDone) dates.delete(dateStr); else dates.add(dateStr);
  return upsert(data, 'schedule_items', touch({
    ...item,
    done_at: isDone ? null : new Date().toISOString(),
    done_dates: [...dates].sort(),
  }));
}

export function editHabit(data, habit, patch) {
  return upsert(data, 'habits', touch({ ...habit, ...patch }));
}
export function deleteHabit(data, habit) {
  return upsert(data, 'habits', tombstone(habit));
}
export function editSchedule(data, item, patch) {
  return upsert(data, 'schedule_items', touch({ ...item, ...patch }));
}
export function deleteSchedule(data, item) {
  return upsert(data, 'schedule_items', tombstone(item));
}
export function addGoal(data, { title }) {
  const record = {
    ...baseRecord(data), title: title.trim().slice(0, 200),
    status: 'active', done_at: null, position: Date.now(),
  };
  return upsert(data, 'goals', record);
}
export function addGoalStep(data, { goalId, title }) {
  const record = {
    ...baseRecord(data), goal_id: goalId,
    title: title.trim().slice(0, 200), done: false, done_at: null,
    position: Date.now(),
  };
  return upsert(data, 'goal_steps', record);
}
export function deleteNote(data, page) {
  return upsert(data, 'notebook_pages', tombstone(page));
}

export function toggleGoalStep(data, step) {
  const done = !(step.done || step.done_at);
  return upsert(data, 'goal_steps', touch({
    ...step, done, done_at: done ? new Date().toISOString() : null,
  }));
}

export function saveNote(data, page, { title, text }) {
  const html = text
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/\n/g, '<br>');
  const record = page
    ? touch({ ...page, title, body: text, blocks: [{ type: 'text', data: { html } }] })
    : {
        ...baseRecord(data), title, paper: 'plain',
        body: text, blocks: [{ type: 'text', data: { html } }],
        position: Date.now(), tone: null, height: null, date: todayISO(),
      };
  return upsert(data, 'notebook_pages', record);
}

// Same Today rules as getDailySnapshot() in the extension's planner-db.js.
export function dailySnapshot(data, dateStr = todayISO()) {
  const weekday = new Date(`${dateStr}T12:00:00`).getDay();
  const prioOrder = { high: 0, medium: 1, low: 2, none: 3 };
  const tasks = recordsOf(data, 'tasks')
    .filter((t) => {
      if (t.status === 'done') {
        const compDate = typeof t.completed_at === 'string' ? t.completed_at.slice(0, 10) : null;
        return compDate === dateStr || t.due_date === dateStr
          || (Array.isArray(t.completions) && t.completions.includes(dateStr));
      }
      return !t.due_date || t.due_date <= dateStr;
    })
    .sort((a, b) =>
      ((a.status === 'done' ? 1 : 0) - (b.status === 'done' ? 1 : 0))
      || ((prioOrder[a.priority] ?? 3) - (prioOrder[b.priority] ?? 3))
      || ((a.position ?? 0) - (b.position ?? 0)));
  const logs = recordsOf(data, 'habit_logs').filter((l) => l.date === dateStr);
  const logByHabit = new Map(logs.map((l) => [l.habit_id, l]));
  const habits = recordsOf(data, 'habits')
    .filter((h) => !h.archived)
    .filter((h) => !Array.isArray(h.days) || h.days.length === 0 || h.days.includes(weekday))
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
    .map((h) => {
      const count = logByHabit.get(h.id)?.count ?? 0;
      const target = Math.max(1, h.target_per_day ?? 1);
      return { ...h, count, target, done: count >= target };
    });
  const schedule = recordsOf(data, 'schedule_items')
    .filter((s) => s.date === dateStr)
    .sort((a, b) => String(a.time || '99:99').localeCompare(String(b.time || '99:99'))
      || (a.position ?? 0) - (b.position ?? 0))
    .map((s) => ({ ...s, done: !!s.done_at || (s.done_dates || []).includes(dateStr) }));
  return { date: dateStr, tasks, habits, schedule };
}
