import {
  loadData, saveData, seedSampleIfEmpty, todayISO, recordsOf,
  dailySnapshot, addTask, editTask, toggleTask, deleteTask,
  addHabit, bumpHabit, editHabit, deleteHabit,
  addSchedule, editSchedule, deleteSchedule, toggleSchedule,
  addGoal, addGoalStep, toggleGoalStep,
  saveNote, deleteNote, getToken, setToken,
} from './store.js';
import { syncNow, push, MEDIATOR } from './sync.js';

const $ = (s) => document.querySelector(s);
let data = seedSampleIfEmpty();
let view = 'today';
let calMonth = new Date();
let calSelected = todayISO();
let lastSync = null;
let calExpanded = false;

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
  .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const titleOf = (r) => r.title || r.name || 'Untitled';

/* drawn icons: one stroke, clear gaps, no glyphs */
const I = {
  check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  chev: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>',
  cal: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="16" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>',
  goal: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1" fill="currentColor" stroke="none"/></svg>',
  note: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3.5h9L19 7.5v13H6z"/><path d="M14.5 3.5v4.5H19M9 12h6M9 15.5h6"/></svg>',
  sync: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v4h-4"/></svg>',
  sliders: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h9M18 7h1M5 12h3M12 12h7M5 17h11M20 17h-1"/><circle cx="16" cy="7" r="2.2"/><circle cx="10" cy="12" r="2.2"/><circle cx="18" cy="17" r="2.2"/></svg>',
};

/* glass: opt-in, default off, applies instantly, floating surfaces only */
const GLASS_KEY = 'dailyora.glass';
const glassOn = () => localStorage.getItem(GLASS_KEY) === '1';
function applyGlass() { document.body.classList.toggle('glass', glassOn()); }
applyGlass();

let toastTimer;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3000);
}

function setBanner(status) {
  lastSync = status;
  const el = $('#syncBanner');
  if (!status || status.state === 'ok') { el.classList.add('hidden'); el.innerHTML = ''; return; }
  el.innerHTML = `<b>Couldn't check sync.</b> ${esc(String(status.message || '').replace(/^couldn'?t check[^.]*\.\s*/i,''))}`;
  el.classList.remove('hidden');
}

let queue = Promise.resolve();
function serialized(fn) {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
}

function runSync(manual = false) {
  return serialized(() => runSyncInner(manual));
}

async function runSyncInner(manual = false) {
  $('#syncBtn').classList.add('spinning');
  try {
    const status = await syncNow();
    data = loadData();
    setBanner(status);
    if (manual) toast(status.state === 'ok' ? 'Synced.' : status.message);
    render();
  } finally {
    $('#syncBtn').classList.remove('spinning');
  }
}

function commit(next, msg) {
  return serialized(() => commitInner(next, msg));
}

async function commitInner(next, msg) {
  data = next;
  saveData(data);
  render();
  const status = await push();
  data = loadData();
  setBanner(status.state === 'ok' ? null : status);
  toast(msg || (status.state === 'ok' ? 'Saved.' : status.message));
  render();
}

/* number roll: count up in under 300ms, no bounce */
function rollNumbers() {
  document.querySelectorAll('[data-roll]').forEach((el) => {
    const target = Number(el.dataset.roll);
    if (!Number.isFinite(target) || target === 0) { el.textContent = String(target || 0); return; }
    const start = performance.now();
    const step = (t) => {
      const p = Math.min(1, (t - start) / 260);
      el.textContent = String(Math.round(target * p));
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}

/* ---------- row builders ---------- */

function taskRow(t) {
  const done = t.status === 'done';
  const dueLabel = !t.due_date ? '' : t.due_date < todayISO() && !done
    ? `overdue · ${esc(t.due_date)}`
    : t.due_date === todayISO() ? 'today' : esc(t.due_date);
  const meta = [
    dueLabel,
    t.priority === 'high' ? '<span class="prio">high</span>' : '',
  ].filter(Boolean).join(' · ');
  return `<div>
    <div class="row ${done ? 'done' : ''}" data-detail="${esc(t.id)}">
      <button class="check" data-act="toggle-task" data-id="${esc(t.id)}" aria-label="Toggle task">${I.check}</button>
      <div class="title">${esc(titleOf(t))}</div>
      ${meta ? `<div class="meta">${meta}</div>` : ''}
    </div>
    <div class="detail" id="detail-${esc(t.id)}">
      ${t.notes ? `<div>${esc(t.notes)}</div>` : ''}
      <div>${t.due_date ? `Due ${esc(t.due_date)}` : 'No due date'} · priority ${esc(t.priority || 'none')}</div>
      <div class="actions">
        <button class="ghost" data-act="edit-task" data-id="${esc(t.id)}">Edit</button>
        <button class="ghost danger" data-act="delete-task" data-id="${esc(t.id)}">Delete</button>
      </div>
    </div>
  </div>`;
}

function habitRow(h) {
  return `<div class="row ${h.done ? 'done' : ''}">
    <div class="title" data-act="edit-habit" data-id="${esc(h.id)}">${esc(titleOf(h))}</div>
    <button class="count-btn" data-act="bump-habit" data-id="${esc(h.id)}"
      aria-label="Count ${esc(titleOf(h))}"><span class="n">${esc(h.count)}</span> / ${esc(h.target)}</button>
  </div>`;
}

function scheduleRow(s) {
  return `<div class="row ${s.done ? 'done' : ''}">
    <button class="check" data-act="toggle-sched" data-id="${esc(s.id)}" aria-label="Toggle schedule">${I.check}</button>
    <div class="time">${esc(s.time || '—')}</div>
    <div class="title" data-act="edit-sched" data-id="${esc(s.id)}">${esc(titleOf(s))}</div>
  </div>`;
}

/* ---------- views ---------- */

function weekStrip() {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay());
  let cells = '';
  for (let i = 0; i < 7; i += 1) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const iso = todayISO(d);
    cells += `<button class="week-day ${iso === todayISO() ? 'today' : ''}"
      data-act="go-day" data-date="${iso}" aria-label="Open ${iso}">
      <span>${'SMTWTFS'[i]}</span><b>${d.getDate()}</b></button>`;
  }
  return `<div class="week-strip">${cells}</div>
    <button class="cal-expand" data-act="toggle-cal" aria-expanded="${calExpanded}">
      <span>${calExpanded ? 'Collapse calendar' : 'Expand calendar'}</span>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>
    </button>
    ${calExpanded ? `<div class="cal-month">${monthGrid()}</div>` : ''}`;
}

function monthGrid() {
  const y = calMonth.getFullYear();
  const m = calMonth.getMonth();
  const first = new Date(y, m, 1);
  const daysInMonth = new Date(y, m + 1, 0).getDate();
  const marked = new Set([
    ...recordsOf(data, 'schedule_items').map((s) => s.date),
    ...recordsOf(data, 'tasks').map((t) => t.due_date),
  ]);
  const iso = (d) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  let cells = ['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d) => `<div class="dow">${d}</div>`).join('');
  cells += '<div></div>'.repeat(first.getDay());
  for (let d = 1; d <= daysInMonth; d += 1) {
    const date = iso(d);
    cells += `<button class="cal-day ${date === todayISO() ? 'today' : ''} ${date === calSelected ? 'selected' : ''}"
      data-act="cal-day" data-date="${date}">${d}${marked.has(date) ? '<span class="dot"></span>' : ''}</button>`;
  }
  return `<div class="cal-head">
      <button class="icon-btn" data-act="cal-prev" aria-label="Previous month">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button>
      <h3>${first.toLocaleString('en', { month: 'long', year: 'numeric' })}</h3>
      <button class="icon-btn" data-act="cal-next" aria-label="Next month">${I.chev}</button>
    </div><div class="cal-grid">${cells}</div>`;
}

function whatsNext(snap) {
  const sched = snap.schedule.find((s) => !s.done);
  if (sched) return { kicker: 'Next up', title: titleOf(sched), when: sched.time ? `Today · ${sched.time}` : 'Today' };
  const task = snap.tasks.find((t) => t.status !== 'done');
  if (task) return { kicker: 'Next up', title: titleOf(task), when: task.priority === 'high' ? 'High priority' : 'Today' };
  const habit = snap.habits.find((h) => !h.done);
  if (habit) return { kicker: 'Next up', title: titleOf(habit), when: `${habit.count} of ${habit.target} today` };
  return null;
}

function viewToday() {
  const snap = dailySnapshot(data);
  const doneCount = snap.tasks.filter((t) => t.status === 'done').length
    + snap.habits.filter((h) => h.done).length
    + snap.schedule.filter((s) => s.done).length;
  const total = snap.tasks.length + snap.habits.length + snap.schedule.length;
  const next = whatsNext(snap);
  const hero = next
    ? `<div class="hero"><p class="kicker">${esc(next.kicker)}</p>
       <p class="next">${esc(next.title)}</p><p class="when">${esc(next.when)}</p></div>`
    : total
      ? `<div class="hero"><p class="kicker">Today</p><p class="next">All done.</p>
         <p class="when">Nothing left for today.</p></div>`
      : `<div class="hero"><p class="kicker">Today</p><p class="next">Nothing planned yet.</p>
         <p class="when">Tap + to add your first thing.</p></div>`;
  const pct = total ? Math.round((doneCount / total) * 100) : 0;
  return `${weekStrip()}${hero}
    ${total ? `<p class="progress-line"><b data-roll="${doneCount}">0</b> of ${total} done today</p>
      <div class="progress-bar"><i style="width:${pct}%"></i></div>` : ''}
    ${snap.schedule.length ? `<div class="section-label">Schedule</div>${snap.schedule.map(scheduleRow).join('')}` : ''}
    <div class="section-label">Tasks</div>
    ${snap.tasks.length ? snap.tasks.map(taskRow).join('') : '<p class="empty">No tasks for today.</p>'}
    <div class="section-label">Habits</div>
    ${snap.habits.length ? snap.habits.map(habitRow).join('') : '<p class="empty">No habits today.</p>'}`;
}

function viewTasks() {
  const tasks = recordsOf(data, 'tasks').sort((a, b) =>
    ((a.status === 'done' ? 1 : 0) - (b.status === 'done' ? 1 : 0))
    || String(a.due_date || '9999').localeCompare(String(b.due_date || '9999'))
    || (a.position ?? 0) - (b.position ?? 0));
  return tasks.length ? tasks.map(taskRow).join('')
    : '<p class="empty">No tasks yet.<br>Tap + to add one.</p>';
}

function viewHabits() {
  const snap = dailySnapshot(data);
  const all = recordsOf(data, 'habits').filter((h) => !h.archived);
  const todayIds = new Set(snap.habits.map((h) => h.id));
  const rest = all.filter((h) => !todayIds.has(h.id));
  return `
    <div class="section-label">Today</div>
    ${snap.habits.length ? snap.habits.map(habitRow).join('') : '<p class="empty">No habits scheduled today.</p>'}
    ${rest.length ? `<div class="section-label">Other days</div>${rest.map((h) =>
      `<div class="row"><div class="title">${esc(titleOf(h))}</div><div class="meta">${esc(h.target_per_day ?? 1)} a day</div></div>`).join('')}` : ''}`;
}

function menuItem(act, viewName, icon, label, val) {
  return `<button class="menu-item" data-act="${act}" data-view="${viewName}">
    <span class="mi">${icon}</span><span class="grow">${label}</span>
    <span class="val">${esc(val)}${I.chev}</span></button>`;
}

function viewMore() {
  const goals = recordsOf(data, 'goals').length;
  const notes = recordsOf(data, 'notebook_pages').length;
  return `
    ${menuItem('go', 'calendar', I.cal, 'Calendar', '')}
    ${menuItem('go', 'habits', I.goal, 'Habits', '')}
    ${menuItem('go', 'goals', I.goal, 'Goals', goals ? String(goals) : '')}
    ${menuItem('go', 'notebook', I.note, 'Notebook', notes ? String(notes) : '')}
    ${menuItem('go', 'sync', I.sync, 'Sync', getToken() ? 'On' : 'Not set up')}
    ${menuItem('go', 'settings', I.sliders, 'Settings', glassOn() ? 'Glass on' : '')}`;
}

function viewSettings() {
  return `
    <div class="menu-item" style="cursor:default">
      <span class="grow">Glass effect
        <div class="note-preview">Floating bar and buttons only</div></span>
      <button class="toggle" role="switch" aria-checked="${glassOn()}"
        data-act="toggle-glass" aria-label="Glass effect"></button>
    </div>
    <p class="hint">Off is flat and calm. On adds a soft blur behind the
    floating bar, add button and messages. Nothing else changes.</p>`;
}

function viewCalendar() {
  const y = calMonth.getFullYear();
  const m = calMonth.getMonth();
  const first = new Date(y, m, 1);
  const daysInMonth = new Date(y, m + 1, 0).getDate();
  const marked = new Set([
    ...recordsOf(data, 'schedule_items').map((s) => s.date),
    ...recordsOf(data, 'tasks').map((t) => t.due_date),
  ]);
  const iso = (d) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  let cells = ['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d) => `<div class="dow">${d}</div>`).join('');
  cells += '<div></div>'.repeat(first.getDay());
  for (let d = 1; d <= daysInMonth; d += 1) {
    const date = iso(d);
    cells += `<button class="cal-day ${date === todayISO() ? 'today' : ''} ${date === calSelected ? 'selected' : ''}"
      data-act="cal-day" data-date="${date}">${d}${marked.has(date) ? '<span class="dot"></span>' : ''}</button>`;
  }
  const snap = dailySnapshot(data, calSelected);
  const dayTasks = recordsOf(data, 'tasks').filter((t) => t.due_date === calSelected);
  return `
    <div class="cal-head">
      <button class="icon-btn" data-act="cal-prev" aria-label="Previous month">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button>
      <h3>${first.toLocaleString('en', { month: 'long', year: 'numeric' })}</h3>
      <button class="icon-btn" data-act="cal-next" aria-label="Next month">${I.chev}</button>
    </div>
    <div class="cal-grid">${cells}</div>
    <div class="cal-tools">
      <button class="ghost" data-act="cal-today">Today</button>
      <button class="ghost" data-act="add-sched-day">Add for this day</button>
    </div>
    <div class="section-label">${esc(new Date(`${calSelected}T12:00:00`).toLocaleDateString('en', { weekday: 'long', day: 'numeric', month: 'long' }))}</div>
    ${snap.schedule.length ? snap.schedule.map(scheduleRow).join('') : ''}
    ${dayTasks.length ? dayTasks.map(taskRow).join('') : ''}
    ${!snap.schedule.length && !dayTasks.length ? '<p class="empty">Nothing on this day.</p>' : ''}`;
}

function viewGoals() {
  const steps = recordsOf(data, 'goal_steps');
  const goals = recordsOf(data, 'goals')
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  if (!goals.length) return '<p class="empty">No goals yet.<br>Tap + to add one.</p>';
  return goals.map((g) => {
    const mine = steps.filter((s) => s.goal_id === g.id);
    const done = mine.filter((s) => s.done || s.done_at).length;
    return `<div class="goal-head"><h3>${esc(titleOf(g))}</h3>
      ${mine.length ? `<span class="meta">${done} / ${mine.length}</span>` : ''}</div>
      ${mine.length ? mine.map((s) => `<div class="row ${s.done || s.done_at ? 'done' : ''}">
        <button class="check" data-act="toggle-step" data-id="${esc(s.id)}" aria-label="Toggle step">${I.check}</button>
        <div class="title">${esc(titleOf(s))}</div></div>`).join('')
        : '<p class="empty">No steps yet.</p>'}
      <button class="ghost add-step" data-act="add-step" data-id="${esc(g.id)}">Add step</button>`;
  }).join('');
}

function noteText(page) {
  return (page.blocks || [])
    .filter((b) => b.type === 'text')
    .map((b) => String(b.data?.html || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''))
    .join('\n');
}

function viewNotebook() {
  const pages = recordsOf(data, 'notebook_pages')
    .sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')));
  if (!pages.length) return '<p class="empty">No pages yet.<br>Tap + to write one.</p>';
  return pages.map((p) => `<div class="row" data-act="open-note" data-id="${esc(p.id)}">
    <div class="title">${esc(titleOf(p))}<div class="note-preview">${esc(noteText(p).slice(0, 90))}</div></div>
    <div class="meta">${esc(String(p.updated_at || '').slice(0, 10))}</div></div>`).join('');
}

function viewSync() {
  const has = !!getToken();
  const state = !has
    ? 'Not set up. This phone cannot check for updates yet — your planner still works here, offline.'
    : lastSync && lastSync.state !== 'ok'
      ? `Couldn't check. ${lastSync.message || ''}`
      : 'On. This phone pulls on open and sends your ticks and counts back.';
  return `
    <p class="hint"><b>${esc(state)}</b></p>
    <p class="hint">One private file: <b>${MEDIATOR.path}</b> in
    <b>${MEDIATOR.owner}/${MEDIATOR.repo}</b>.</p>
    <div class="section-label">Token</div>
    <p class="hint">Fine-grained GitHub token, only the <b>${MEDIATOR.repo}</b>
    repository, Contents read and write. It stays on this phone only.</p>
    <form id="tokenForm">
      <input id="tokenInput" type="password" autocomplete="off"
        placeholder="${has ? 'Paste a new token to replace' : 'github_pat_…'}">
      <div class="sheet-actions">
        <button class="primary" type="submit">Save token</button>
        ${has ? '<button class="ghost danger" type="button" data-act="clear-token">Remove</button>' : ''}
      </div>
    </form>`;
}

const VIEWS = {
  today: ['Today', viewToday], tasks: ['Tasks', viewTasks],
  habits: ['Habits', viewHabits], more: ['More', viewMore],
  calendar: ['Calendar', viewCalendar], goals: ['Goals', viewGoals],
  notebook: ['Notebook', viewNotebook], sync: ['Sync', viewSync],
  settings: ['Settings', viewSettings],
};
const PILL_VIEWS = ['today', 'tasks', 'more'];

function moveGlide() {
  const active = document.querySelector('#pill button.active');
  const glide = $('#pillGlide');
  if (!active || !glide) return;
  glide.style.width = `${active.offsetWidth}px`;
  glide.style.transform = `translateX(${active.offsetLeft}px)`;
}

function render(animate = false) {
  const [title, fn] = VIEWS[view];
  $('#viewTitle').textContent = title;
  const subs = {
    today: new Date().toLocaleDateString('en', { weekday: 'long', day: 'numeric', month: 'long' }),
    tasks: `${recordsOf(data, 'tasks').filter((t) => t.status !== 'done').length} open`,
    habits: 'Tap count to add one',
    calendar: 'Tap a day to open it',
    more: '',
    settings: '',
  };
  $('#viewSub').textContent = subs[view] || '';
  $('#viewSub').classList.toggle('tappable', view === 'today');
  $('#backBtn').classList.toggle('hidden', PILL_VIEWS.includes(view));
  $('#syncBtn').classList.toggle('needs-setup', !getToken());
  document.querySelectorAll('#pill button').forEach((b) => {
    const active = b.dataset.view === view
      || (b.dataset.view === 'more' && !PILL_VIEWS.includes(view));
    b.classList.toggle('active', active);
    if (active) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  const main = $('#view');
  main.innerHTML = fn();
  if (animate) {
    main.classList.remove('view-in');
    void main.offsetWidth;
    main.classList.add('view-in');
  }
  rollNumbers();
  requestAnimationFrame(moveGlide);
  const form = $('#tokenForm');
  if (form) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const v = $('#tokenInput').value.trim();
      if (!v) { toast('Paste a token first.'); return; }
      setToken(v);
      toast('Token saved on this phone.');
      await runSync(true);
    });
  }
}

function go(next) { view = next; render(true); window.scrollTo(0, 0); }

/* ---------- sheets ---------- */

function openSheet(html) {
  $('#sheet').innerHTML = html;
  $('#sheetWrap').classList.remove('hidden');
  document.body.classList.add('sheet-open');
  const first = $('#sheet input, #sheet textarea');
  if (first) setTimeout(() => first.focus(), 280);
}
function closeSheet() {
  $('#sheetWrap').classList.add('hidden');
  document.body.classList.remove('sheet-open');
}

function addSheet() {
  const item = (act, icon, label) =>
    `<button class="menu-item" data-act="${act}"><span class="mi">${icon}</span>
     <span class="grow">${label}</span><span class="val">${I.chev}</span></button>`;
  openSheet(`<h2>Add</h2>
    ${item('add-task', I.check, 'Task')}
    ${item('add-habit', I.goal, 'Habit')}
    ${item('add-sched', I.cal, 'Schedule item')}
    ${item('add-note', I.note, 'Notebook page')}
    ${item('add-goal', I.goal, 'Goal')}`);
}

function sheetActions(saveLabel, extra = '') {
  return `<div class="sheet-actions">
    <button class="primary" type="submit">${saveLabel}</button>${extra}
    <button class="ghost" type="button" data-act="close-sheet">Cancel</button></div>`;
}

function taskSheet(task = null) {
  openSheet(`<h2>${task ? 'Edit task' : 'New task'}</h2>
    <form id="taskForm">
      <label>Title</label>
      <input id="fTitle" required maxlength="200" value="${esc(task?.title || '')}" placeholder="What needs doing?">
      <label>Due date</label>
      <input id="fDue" type="date" value="${esc(task?.due_date || todayISO())}">
      <label>Notes</label>
      <textarea id="fNotes" class="short">${esc(task?.notes || '')}</textarea>
      <label>Priority</label>
      <select id="fPrio">
        ${['none', 'low', 'medium', 'high'].map((p) =>
          `<option value="${p}" ${task?.priority === p ? 'selected' : ''}>${p}</option>`).join('')}
      </select>
      ${sheetActions(task ? 'Save' : 'Add task')}
    </form>`);
  $('#taskForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = $('#fTitle').value.trim();
    if (!title) return;
    const patch = { title, due_date: $('#fDue').value || todayISO(), priority: $('#fPrio').value, notes: $('#fNotes').value.trim() };
    closeSheet();
    const next = task ? editTask(data, task, patch)
      : addTask(data, { title, dueDate: patch.due_date, priority: patch.priority });
    await commit(task || !patch.notes ? next
      : editTask(next, recordsOf(next, 'tasks').find((t) => t.title === title && t.due_date === patch.due_date), { notes: patch.notes }),
    task ? 'Task saved.' : 'Task added.');
  });
}

function habitSheet(habit = null) {
  openSheet(`<h2>${habit ? 'Edit habit' : 'New habit'}</h2>
    <form id="habitForm">
      <label>Title</label>
      <input id="fTitle" required maxlength="120" value="${esc(habit ? titleOf(habit) : '')}" placeholder="e.g. Read 10 pages">
      <label>Times per day</label>
      <input id="fTarget" type="number" min="1" max="99" value="${esc(habit?.target_per_day ?? 1)}">
      ${sheetActions(habit ? 'Save' : 'Add habit',
        habit ? '<button class="ghost danger" type="button" data-act="delete-habit">Delete</button>' : '')}
    </form>`);
  $('#habitForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = $('#fTitle').value.trim();
    if (!title) return;
    const target = Math.max(1, Number($('#fTarget').value) || 1);
    closeSheet();
    await commit(habit
      ? editHabit(data, habit, { title, name: title, target_per_day: target })
      : addHabit(data, { title, target }), habit ? 'Habit saved.' : 'Habit added.');
  });
  const del = document.querySelector('[data-act="delete-habit"]');
  if (del) del.addEventListener('click', async () => {
    closeSheet();
    await commit(deleteHabit(data, habit), 'Habit deleted.');
  });
}

function schedSheet(item = null, date = null) {
  openSheet(`<h2>${item ? 'Edit schedule item' : 'New schedule item'}</h2>
    <form id="schedForm">
      <label>Title</label>
      <input id="fTitle" required maxlength="200" value="${esc(item ? titleOf(item) : '')}" placeholder="e.g. X-ray training">
      <label>Date</label>
      <input id="fDate" type="date" value="${esc(item?.date || date || todayISO())}">
      <label>Time</label>
      <input id="fTime" type="time" value="${esc(item?.time || '')}">
      ${sheetActions(item ? 'Save' : 'Add',
        item ? '<button class="ghost danger" type="button" data-act="delete-sched">Delete</button>' : '')}
    </form>`);
  $('#schedForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = $('#fTitle').value.trim();
    if (!title) return;
    const patch = { title, date: $('#fDate').value || todayISO(), time: $('#fTime').value || null };
    closeSheet();
    await commit(item ? editSchedule(data, item, patch) : addSchedule(data, patch),
      item ? 'Schedule saved.' : 'Added to schedule.');
  });
  const del = document.querySelector('[data-act="delete-sched"]');
  if (del) del.addEventListener('click', async () => {
    closeSheet();
    await commit(deleteSchedule(data, item), 'Schedule item deleted.');
  });
}

function goalSheet(goalId = null) {
  openSheet(`<h2>${goalId ? 'New step' : 'New goal'}</h2>
    <form id="goalForm">
      <label>Title</label>
      <input id="fTitle" required maxlength="200" placeholder="${goalId ? 'e.g. Finish chapter 1' : 'e.g. Learn CT positioning'}">
      ${sheetActions('Add')}
    </form>`);
  $('#goalForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = $('#fTitle').value.trim();
    if (!title) return;
    closeSheet();
    await commit(goalId ? addGoalStep(data, { goalId, title }) : addGoal(data, { title }),
      goalId ? 'Step added.' : 'Goal added.');
  });
}

function noteSheet(page = null) {
  openSheet(`<h2>${page ? 'Notebook page' : 'New page'}</h2>
    <form id="noteForm">
      <label>Title</label>
      <input id="fTitle" required maxlength="200" value="${esc(page?.title || '')}">
      <label>Text</label>
      <textarea id="fText">${esc(page ? noteText(page) : '')}</textarea>
      ${sheetActions('Save',
        page ? '<button class="ghost danger" type="button" data-act="delete-note">Delete</button>' : '')}
    </form>`);
  const delNote = document.querySelector('[data-act="delete-note"]');
  if (delNote) delNote.addEventListener('click', async () => {
    closeSheet();
    await commit(deleteNote(data, page), 'Page deleted.');
  });
  $('#noteForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = $('#fTitle').value.trim();
    if (!title) return;
    closeSheet();
    await commit(saveNote(data, page, { title, text: $('#fText').value }), 'Page saved.');
  });
}

/* ---------- events ---------- */

const find = (collection, id) => recordsOf(data, collection).find((r) => r.id === id);

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]');
  if (el) {
    const { act, id } = el.dataset;
    if (act === 'toggle-task') { e.stopPropagation(); await commit(toggleTask(data, find('tasks', id))); return; }
    if (act === 'bump-habit') {
      el.classList.add('pop');
      await commit(bumpHabit(data, find('habits', id)));
      document.querySelector(`[data-act="bump-habit"][data-id="${CSS.escape(id)}"]`)?.classList.add('pop');
      return;
    }
    if (act === 'toggle-sched') { await commit(toggleSchedule(data, find('schedule_items', id), view === 'calendar' ? calSelected : todayISO())); return; }
    if (act === 'toggle-step') { await commit(toggleGoalStep(data, find('goal_steps', id))); return; }
    if (act === 'edit-task') { taskSheet(find('tasks', id)); return; }
    if (act === 'delete-task') { await commit(deleteTask(data, find('tasks', id)), 'Task deleted.'); return; }
    if (act === 'go') { go(el.dataset.view); return; }
    if (act === 'toggle-cal') { calExpanded = !calExpanded; render(); return; }
    if (act === 'cal-day') { calSelected = el.dataset.date; render(); return; }
    if (act === 'cal-prev') { calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() - 1, 1); render(); return; }
    if (act === 'cal-next') { calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() + 1, 1); render(); return; }
    if (act === 'edit-habit') { habitSheet(find('habits', id)); return; }
    if (act === 'edit-sched') { schedSheet(find('schedule_items', id)); return; }
    if (act === 'add-goal') { goalSheet(); return; }
    if (act === 'add-step') { goalSheet(id); return; }
    if (act === 'go-day') {
      calSelected = el.dataset.date;
      calMonth = new Date(`${calSelected}T12:00:00`);
      go('calendar'); return;
    }
    if (act === 'cal-today') {
      calSelected = todayISO(); calMonth = new Date(); render(); return;
    }
    if (act === 'add-sched-day') { schedSheet(null, calSelected); return; }
    if (act === 'open-note') { noteSheet(find('notebook_pages', id)); return; }
    if (act === 'add-task') { taskSheet(); return; }
    if (act === 'add-habit') { habitSheet(); return; }
    if (act === 'add-sched') { schedSheet(); return; }
    if (act === 'add-note') { noteSheet(); return; }
    if (act === 'close-sheet') { closeSheet(); return; }
    if (act === 'clear-token') { setToken(''); setBanner(null); toast('Token removed from this phone.'); render(); return; }
    if (act === 'toggle-glass') {
      const next = !glassOn();
      localStorage.setItem(GLASS_KEY, next ? '1' : '0');
      applyGlass();
      el.setAttribute('aria-checked', String(next));
      toast(next ? 'Glass on.' : 'Glass off.');
      return;
    }
  }
  const row = e.target.closest('[data-detail]');
  if (row) document.getElementById(`detail-${row.dataset.detail}`)?.classList.toggle('open');
});

document.querySelectorAll('#pill button').forEach((b) =>
  b.addEventListener('click', () => go(b.dataset.view)));
$('#addBtn').addEventListener('click', () => {
  if (view === 'tasks') taskSheet();
  else if (view === 'habits') habitSheet();
  else if (view === 'calendar') schedSheet(null, calSelected);
  else if (view === 'notebook') noteSheet();
  else if (view === 'goals') goalSheet();
  else addSheet();
});
$('#sheetBackdrop').addEventListener('click', closeSheet);
$('#backBtn').addEventListener('click', () => go('more'));
$('#syncBtn').addEventListener('click', () => runSync(true));
$('#viewSub').addEventListener('click', () => {
  if (view === 'today') { calExpanded = !calExpanded; render(); }
});
window.addEventListener('online', () => runSync(false));
window.addEventListener('resize', moveGlide);

render();
runSync(false);

/* ---------- auto-update: check once per open, Update / Not now only ----------
   State machine in the sheet itself (never a disappearing toast):
   available -> permission -> downloading % -> installing -> error+Retry.
   Sheet stays open until the installer is launched; if the pop-up does
   not appear, one Install button relaunches it from the downloaded file. */
const UPDATE_KEY = 'dailyora.pendingUpdate';
async function checkForUpdate() {
  if (!navigator.onLine) return;
  const plugin = window.Capacitor?.Plugins?.DailyOraUpdater;
  if (!plugin) return;
  try {
    const [version, res] = await Promise.all([
      plugin.getVersion(),
      fetch('https://api.github.com/repos/AsifXdroid/daily-ora/releases/latest',
        { headers: { Accept: 'application/vnd.github+json' } }),
    ]);
    if (!res.ok) return;
    const release = await res.json();
    const match = /^v0\.1\.(\d+)$/.exec(release.tag_name || '');
    const asset = (release.assets || []).find((a) => a.name.endsWith('.apk'));
    if (!match || !asset) return;
    if (Number(match[1]) <= Number(version.versionCode)) {
      localStorage.removeItem(UPDATE_KEY);
      return;
    }
    const pending = { tag: release.tag_name, url: asset.browser_download_url };
    localStorage.setItem(UPDATE_KEY, JSON.stringify(pending));
    showUpdateSheet(plugin, pending, version.hasDownloadedUpdate ? 'downloaded' : 'available');
  } catch { /* offline or rate-limited: stay quiet, planner still works */ }
}

function showUpdateSheet(plugin, pending, state, detail = '') {
  const mb = (n) => `${(n / 1048576).toFixed(1)} MB`;
  const views = {
    available: `<h2>Update available</h2>
      <p class="hint">Daily Ora ${esc(pending.tag)} is ready.
      Your tasks, habits and sync settings stay as they are.</p>
      <div class="sheet-actions">
        <button class="primary" id="updateNow">Update</button>
        <button class="ghost" data-act="close-sheet">Not now</button>
      </div>`,
    permission: `<h2>One permission first</h2>
      <p class="hint">Android needs your OK before Daily Ora can install
      its own update. Tap Continue, allow installs for Daily Ora, then
      come back here — this screen will be waiting.</p>
      <div class="sheet-actions">
        <button class="primary" id="updateNow">Continue</button>
        <button class="ghost" data-act="close-sheet">Not now</button>
      </div>`,
    downloading: `<h2>Downloading update</h2>
      <p class="hint">Daily Ora ${esc(pending.tag)} — keep the app open.
      The install pop-up appears here when the download finishes.</p>
      <div class="progress-bar update-bar"><i id="updateBar" style="width:0%"></i></div>
      <p class="progress-line"><b id="updatePct">0%</b>
      <span id="updateSize"></span></p>`,
    downloaded: `<h2>Update downloaded</h2>
      <p class="hint">Daily Ora ${esc(pending.tag)} is on this phone.
      Tap Install and follow the Android pop-up to finish.</p>
      <div class="sheet-actions">
        <button class="primary" id="updateInstall">Install</button>
        <button class="ghost" data-act="close-sheet">Not now</button>
      </div>`,
    installing: `<h2>Installing</h2>
      <p class="hint">Follow the Android install pop-up to finish.
      If no pop-up appeared, tap Install again — the download is
      already on this phone, nothing downloads twice.</p>
      <div class="sheet-actions">
        <button class="primary" id="updateInstall">Install</button>
        <button class="ghost" data-act="close-sheet">Close</button>
      </div>`,
    error: `<h2>Update didn't finish</h2>
      <p class="hint">${esc(detail || 'Something stopped the update.')}
      Your planner and data are untouched.</p>
      <div class="sheet-actions">
        <button class="primary" id="updateNow">Retry</button>
        <button class="ghost" data-act="close-sheet">Not now</button>
      </div>`,
  };
  openSheet(views[state] || views.available);

  const startDownload = async () => {
    showUpdateSheet(plugin, pending, 'downloading');
    const onProgress = (e) => {
      const bar = $('#updateBar'); const pct = $('#updatePct'); const size = $('#updateSize');
      if (!bar || !pct) return;
      if (e.percent >= 0) { bar.style.width = `${e.percent}%`; pct.textContent = `${e.percent}%`; }
      if (e.total > 0) size.textContent = `· ${mb(e.downloaded)} of ${mb(e.total)}`;
    };
    let handle;
    try {
      handle = await plugin.addListener?.('updateProgress', onProgress);
      const result = await plugin.installApk({ url: pending.url });
      if (result?.needsPermission) {
        showUpdateSheet(plugin, pending, 'permission');
      } else {
        showUpdateSheet(plugin, pending, 'installing');
      }
    } catch (err) {
      showUpdateSheet(plugin, pending, 'error',
        String(err?.message || err || 'Download failed.'));
    } finally {
      handle?.remove?.();
    }
  };

  $('#updateNow')?.addEventListener('click', async () => {
    try {
      const version = await plugin.getVersion();
      if (version.canInstall === false) {
        await plugin.requestInstallPermission();
        showUpdateSheet(plugin, pending, 'permission');
        const wait = setInterval(async () => {
          if (!$('#updateNow')) { clearInterval(wait); return; }
          const v = await plugin.getVersion().catch(() => null);
          if (v?.canInstall) { clearInterval(wait); startDownload(); }
        }, 1200);
        setTimeout(() => clearInterval(wait), 120000);
        return;
      }
    } catch { /* older plugin without permission API: try download path */ }
    startDownload();
  });

  $('#updateInstall')?.addEventListener('click', async () => {
    try {
      const result = await plugin.installDownloaded();
      if (result?.needsPermission) showUpdateSheet(plugin, pending, 'permission');
      else showUpdateSheet(plugin, pending, 'installing');
    } catch (err) {
      showUpdateSheet(plugin, pending, 'error',
        String(err?.message || err || 'Installer could not open.'));
    }
  });
}
checkForUpdate();
