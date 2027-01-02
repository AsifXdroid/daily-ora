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
let navStack = [];
let sheetOpen = false;
let sheetReturn = null;
let openDetailId = null;
let taskQuery = '';
let noteQuery = '';
const MOD_KEY='dailyora.modules.v1';
const loadMods=()=>{try{return JSON.parse(localStorage.getItem(MOD_KEY))||{}}catch{return{}}};
const saveMods=(m)=>localStorage.setItem(MOD_KEY,JSON.stringify(m));
let mods=Object.assign({capture:[],groceries:[],money:[],fitness:[],supplements:[],care:[],work:[],vision:[],focusLog:[]},loadMods());
const saveMod=()=>saveMods(mods);
const mid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,7);
let focus={mins:25,left:25*60,running:false,timer:null,task:''};
const fmtT=(sec)=>`${String(Math.floor(sec/60)).padStart(2,'0')}:${String(sec%60).padStart(2,'0')}`;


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
  timer: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M9 2.5h6"/></svg>',
  bolt: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 2L4.5 13.5H11L9.5 22 19 10h-6.5z"/></svg>',
  list: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/></svg>',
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
      <div>${t.due_date ? `Due ${esc(t.due_date)}${t.due_time?' '+esc(t.due_time):''}` : 'No due date'} · priority ${esc(t.priority || 'none')}${t.repeat?' · repeats '+esc(t.repeat):''}</div>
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
    <div class="quick-row"><button class="ghost" data-act="go" data-view="focus">${I.timer} Focus ${focus.mins}m</button>
    <button class="ghost" data-act="go" data-view="capture">${I.bolt} Capture${mods.capture.length?` (${mods.capture.length})`:''}</button></div>
    ${total ? `<p class="progress-line"><b data-roll="${doneCount}">0</b> of ${total} done today</p>
      <div class="progress-bar"><i style="width:${pct}%"></i></div>` : ''}
    ${snap.schedule.length ? `<div class="section-label">Schedule</div>${snap.schedule.map(scheduleRow).join('')}` : ''}
    <div class="section-label">Tasks</div>
    ${snap.tasks.length ? snap.tasks.map(taskRow).join('') : '<p class="empty">No tasks for today.</p>'}
    <div class="section-label">Habits</div>
    ${snap.habits.length ? snap.habits.map(habitRow).join('') : '<p class="empty">No habits today.</p>'}`;
}

function viewTasks() {
  const q=taskQuery.trim().toLowerCase();
  const tasks = recordsOf(data, 'tasks').filter(t=>!q||titleOf(t).toLowerCase().includes(q)||String(t.notes||'').toLowerCase().includes(q)).sort((a, b) =>
    ((a.status === 'done' ? 1 : 0) - (b.status === 'done' ? 1 : 0))
    || String(a.due_date || '9999').localeCompare(String(b.due_date || '9999'))
    || (a.position ?? 0) - (b.position ?? 0));
  return `<input class="search" id="taskSearch" placeholder="Search tasks" value="${esc(taskQuery)}">`+(tasks.length ? tasks.map(taskRow).join('')
    : '<p class="empty">No tasks match.<br>Tap + to add one.</p>');
}

function viewHabits() {
  const snap = dailySnapshot(data);
  const all = recordsOf(data, 'habits').filter((h) => !h.archived);
  const todayIds = new Set(snap.habits.map((h) => h.id));
  const rest = all.filter((h) => !todayIds.has(h.id));
  return `
    <div class="section-label">Today</div>
    ${snap.habits.length ? snap.habits.map(h=>habitRow(h)+`<div class="week-dots">${weekDots(h)}</div>`).join('') : '<p class="empty">No habits scheduled today.</p>'}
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
    ${menuItem('go', 'focus', I.timer, 'Focus timer', focus.running?fmtT(focus.left):'')}
    ${menuItem('go', 'capture', I.bolt, 'Quick capture', mods.capture.length?String(mods.capture.length):'')}
    ${menuItem('go', 'life', I.list, 'Life lists', 'Groceries · Money · Fitness')}
    ${menuItem('go', 'sync', I.sync, 'Sync', getToken() ? 'On' : 'Not set up')}
    ${menuItem('go', 'settings', I.sliders, 'Settings', glassOn() ? 'Glass on' : '')}`;
}

function viewSettings() {
  return `
    <div class="section-label">Design preview — compare, then choose</div>
    <div class="chip-row">${[['a','A · Dawn Editorial'],['b','B · Instrument']].map(([v,l])=>`<button class="ghost chip ${dirPref()===v?'on':''}" data-act="direction" data-v="${v}">${l}</button>`).join('')}</div>
    <p class="hint">Same app, two looks. Use each for a day, tell Yue A or B. Nothing final until you choose.</p>
    <div class="menu-item" style="cursor:default">
      <span class="grow">Glass effect
        <div class="note-preview">Floating bar and buttons only</div></span>
      <button class="toggle" role="switch" aria-checked="${glassOn()}"
        data-act="toggle-glass" aria-label="Glass effect"></button>
    </div>
    <div class="section-label">Accent</div>
    <div class="chip-row">${[['amber','Amber'],['green','Soft green'],['white','White']].map(([v,l])=>`<button class="ghost chip ${accentPref()===v?'on':''}" data-act="accent" data-v="${v}">${l}</button>`).join('')}</div>
    <div class="section-label">Text size</div>
    <div class="chip-row">${[['s','Small'],['m','Medium'],['l','Large']].map(([v,l])=>`<button class="ghost chip ${fontPref()===v?'on':''}" data-act="fontsize" data-v="${v}">${l}</button>`).join('')}</div>
    <p class="hint">Black stays. Accent and text size stay on this phone.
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
    const pct=mine.length?Math.round(done/mine.length*100):0;
    return `<div class="goal-head"><h3>${esc(titleOf(g))}</h3>
      ${mine.length ? `<span class="meta">${done} / ${mine.length} · ${pct}%</span>` : ''}
      <button class="ghost mini" data-act="delete-goal" data-id="${esc(g.id)}">Delete</button></div>
      ${mine.length?`<div class="progress-bar"><i style="width:${pct}%"></i></div>`:''}
      ${mine.length ? mine.map((s) => `<div class="row ${s.done || s.done_at ? 'done' : ''}">
        <button class="check" data-act="toggle-step" data-id="${esc(s.id)}" aria-label="Toggle step">${I.check}</button>
        <div class="title">${esc(titleOf(s))}</div>
        <button class="ghost mini" data-act="delete-step" data-id="${esc(s.id)}">Delete</button></div>`).join('')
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
  const q=noteQuery.trim().toLowerCase();
  const pages = recordsOf(data, 'notebook_pages')
    .filter(pg=>!q||titleOf(pg).toLowerCase().includes(q)||noteText(pg).toLowerCase().includes(q))
    .sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')));
  const search=`<input class="search" id="noteSearch" placeholder="Search notebook" value="${esc(noteQuery)}">`;
  if (!pages.length) return search+'<p class="empty">No pages match.<br>Tap + to write one.</p>';
  return search+pages.map((p) => `<div class="row" data-act="open-note" data-id="${esc(p.id)}">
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


const accentPref=()=>localStorage.getItem('dailyora.accent')||'amber';
const fontPref=()=>localStorage.getItem('dailyora.fontsize')||'m';
const dirPref=()=>localStorage.getItem('dailyora.direction')||'a';
function applyPrefs(){
  const accents={amber:'#e8a33d',green:'#4ade80',white:'#ffffff'};
  document.documentElement.style.setProperty('--accent',accents[accentPref()]||accents.amber);
  document.body.classList.remove('fs-s','fs-l');
  if(fontPref()==='s')document.body.classList.add('fs-s');
  if(fontPref()==='l')document.body.classList.add('fs-l');
  document.body.classList.remove('dir-a','dir-b');
  document.body.classList.add(dirPref()==='b'?'dir-b':'dir-a');
}
function weekDots(h){
  const logs=recordsOf(data,'habit_logs').filter(l=>l.habit_id===h.id);
  const byDate=new Map(logs.map(l=>[l.date,l.count||0]));
  let out='';let streak=0;
  for(let i=6;i>=0;i--){const d=new Date();d.setDate(d.getDate()-i);const iso=todayISO(d);
    const done=(byDate.get(iso)||0)>=(h.target||h.target_per_day||1);
    out+=`<span class="wdot ${done?'on':''}" title="${iso}"></span>`;}
  for(let i=0;;i++){const d=new Date();d.setDate(d.getDate()-i);const iso=todayISO(d);
    if((byDate.get(iso)||0)>=(h.target||h.target_per_day||1))streak++;else if(i===0)continue;else break;if(i>365)break;}
  return out+`<span class="meta">${streak?streak+' day streak':'last 7 days'}</span>`;
}
const localNote='<p class="hint">On this phone only for now — not synced. Nothing is silently lost: it stays here until sync for these lists is built deliberately.</p>';
function listView(key,title,placeholder,extra=''){
  const items=mods[key]||[];
  return `${extra}<form class="inline-add" data-list="${key}"><input name="t" required maxlength="160" placeholder="${placeholder}"><button class="primary" type="submit">Add</button></form>
  ${items.length?items.map(it=>`<div class="row ${it.done?'done':''}">
    <button class="check" data-act="mod-toggle" data-k="${key}" data-id="${it.id}" aria-label="Toggle">${I.check}</button>
    <div class="title">${esc(it.t)}${it.sub?`<div class="note-preview">${esc(it.sub)}</div>`:''}</div>
    ${it.amt!=null?`<div class="meta">₹${esc(it.amt)}</div>`:''}
    <button class="ghost mini" data-act="mod-del" data-k="${key}" data-id="${it.id}">Delete</button></div>`).join('')
    :'<p class="empty">Nothing here yet.</p>'}${localNote}`;
}
function viewLife(){
  return `
    ${menuItem('go','groceries',I.list,'Groceries',String(mods.groceries.filter(x=>!x.done).length||''))}
    ${menuItem('go','money',I.list,'Money','')}
    ${menuItem('go','fitness',I.goal,'Fitness','')}
    ${menuItem('go','supplements',I.check,'Supplements','')}
    ${menuItem('go','care',I.note,'Care','')}
    ${menuItem('go','work',I.list,'Work','')}
    ${menuItem('go','vision',I.goal,'Vision','')}
    ${menuItem('go','assistant',I.bolt,'Assistant','Quick add by words')}`;
}
function viewFocus(){
  const todayMins=mods.focusLog.filter(f=>f.date===todayISO()).reduce((a,f)=>a+f.mins,0);
  return `<div class="focus-clock">${fmtT(focus.left)}</div>
  <p class="hint" style="text-align:center">${focus.running?'Focusing. One thing only.':'Pick a length, tap Start.'}${todayMins?` Done today: ${todayMins} min.`:''}</p>
  <div class="chip-row center">${[15,25,50].map(m=>`<button class="ghost chip ${focus.mins===m?'on':''}" data-act="focus-mins" data-v="${m}">${m} min</button>`).join('')}</div>
  <div class="sheet-actions center">
    ${focus.running?'<button class="primary" data-act="focus-pause">Pause</button>':'<button class="primary" data-act="focus-start">Start</button>'}
    <button class="ghost" data-act="focus-reset">Reset</button></div>
  ${mods.focusLog.length?`<div class="section-label">Recent sessions</div>${mods.focusLog.slice(-5).reverse().map(f=>`<div class="row"><div class="title">${f.mins} min focus</div><div class="meta">${esc(f.date)}</div></div>`).join('')}`:''}
  ${localNote}`;
}
function viewCapture(){
  return `<form class="inline-add" data-list="capture"><input name="t" required maxlength="200" placeholder="Capture anything, sort later"><button class="primary" type="submit">Capture</button></form>
  ${mods.capture.length?mods.capture.map(it=>`<div class="row"><div class="title">${esc(it.t)}</div>
    <button class="ghost mini" data-act="capture-task" data-id="${it.id}">Task</button>
    <button class="ghost mini" data-act="capture-note" data-id="${it.id}">Note</button>
    <button class="ghost mini" data-act="mod-del" data-k="capture" data-id="${it.id}">Delete</button></div>`).join('')
    :'<p class="empty">Inbox empty. Capture first, decide later.</p>'}${localNote}`;
}
function viewMoney(){
  const total=mods.money.reduce((a,x)=>a+(Number(x.amt)||0),0);
  return listView('money','Money','What was it? e.g. Food -80',`<p class="progress-line">Balance of entries: <b>₹${total}</b> · add amount at end, minus for spending</p>`);
}
function viewAssistant(){
  return `<p class="hint">Type it plainly. Examples: <b>task Read chapter 2</b> · <b>habit Water 4</b> · <b>note Idea for tomorrow</b> · <b>capture Call home</b></p>
  <form class="inline-add" id="assistantForm"><input name="t" required maxlength="200" placeholder="task / habit / note / capture …"><button class="primary" type="submit">Do it</button></form>`;
}

const VIEWS = {
  today: ['Today', viewToday], tasks: ['Tasks', viewTasks],
  habits: ['Habits', viewHabits], more: ['More', viewMore],
  calendar: ['Calendar', viewCalendar], goals: ['Goals', viewGoals],
  notebook: ['Notebook', viewNotebook], sync: ['Sync', viewSync],
  settings: ['Settings', viewSettings],
  focus: ['Focus', viewFocus], capture: ['Quick capture', viewCapture],
  life: ['Life lists', viewLife],
  groceries: ['Groceries', () => listView('groceries','Groceries','Add item')],
  money: ['Money', viewMoney],
  fitness: ['Fitness', () => listView('fitness','Fitness','e.g. Walk 30 min')],
  supplements: ['Supplements', () => listView('supplements','Supplements','e.g. Vitamin D')],
  care: ['Care', () => listView('care','Care','Care reminder')],
  work: ['Work', () => listView('work','Work','Work item')],
  vision: ['Vision', () => listView('vision','Vision','Vision / goal note')],
  assistant: ['Assistant', viewAssistant],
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
  $('#backBtn').classList.toggle('hidden', view==='today' && !navStack.length && !calExpanded);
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
  const ts=$('#taskSearch'); if(ts) ts.addEventListener('input',()=>{taskQuery=ts.value;const v=ts.value;render();const n=$('#taskSearch');n.focus();n.setSelectionRange(v.length,v.length);});
  const ns=$('#noteSearch'); if(ns) ns.addEventListener('input',()=>{noteQuery=ns.value;const v=ns.value;render();const n=$('#noteSearch');n.focus();n.setSelectionRange(v.length,v.length);});
  document.querySelectorAll('.inline-add[data-list]').forEach(f=>f.addEventListener('submit',async(e)=>{
    e.preventDefault();const key=f.dataset.list;let t=f.t.value.trim();if(!t)return;
    let amt=null; if(key==='money'){const m=t.match(/(-?\d+(?:\.\d+)?)\s*$/); if(m){amt=Number(m[1]);t=t.slice(0,m.index).trim()||'Entry';}}
    mods[key].unshift({id:mid(),t,amt,done:false,date:todayISO()});saveMod();render();toast('Added.');
  }));
  const af=$('#assistantForm'); if(af) af.addEventListener('submit',async(e)=>{
    e.preventDefault();const raw=af.t.value.trim();const m=raw.match(/^(task|habit|note|capture)\s+(.+)$/i);
    if(!m){toast('Start with task, habit, note or capture.');return;}
    const kind=m[1].toLowerCase();let rest=m[2].trim();closeSheet();
    if(kind==='task') await commit(addTask(data,{title:rest,dueDate:todayISO()}),'Task added.');
    else if(kind==='habit'){const hm=rest.match(/^(.*?)\s+(\d+)$/);await commit(addHabit(data,{title:hm?hm[1]:rest,target:hm?Number(hm[2]):1}),'Habit added.');}
    else if(kind==='note') await commit(saveNote(data,null,{title:rest.slice(0,60),text:rest}),'Note saved.');
    else {mods.capture.unshift({id:mid(),t:rest,done:false,date:todayISO()});saveMod();render();toast('Captured.');}
  });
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

function go(next, push=true) {
  if (next === view) { render(true); return; }
  if (push) navStack.push({view, calExpanded, calSelected});
  view = next; render(true); window.scrollTo(0, 0);
}
function handleBack() {
  if (sheetOpen) {
    if (sheetReturn) { const r=sheetReturn; sheetReturn=null; r(); }
    else closeSheet();
    return true;
  }
  if (openDetailId) {
    document.getElementById(`detail-${openDetailId}`)?.classList.remove('open');
    openDetailId=null; return true;
  }
  if (view==='today' && calExpanded) { calExpanded=false; render(); return true; }
  if (navStack.length) {
    const prev=navStack.pop();
    view=prev.view; calExpanded=prev.calExpanded; calSelected=prev.calSelected;
    render(true); window.scrollTo(0,0); return true;
  }
  if (view!=='today') { view='today'; render(true); return true; }
  return false; // root Today, nothing open: allow exit
}
window.__dailyOraBack = handleBack;

/* ---------- sheets ---------- */

function openSheet(html, returnTo=null) {
  sheetOpen=true; sheetReturn=returnTo;
  $('#sheet').innerHTML = html;
  $('#sheetWrap').classList.remove('hidden');
  document.body.classList.add('sheet-open');
  const first = $('#sheet input, #sheet textarea');
  if (first) setTimeout(() => first.focus(), 280);
}
function closeSheet() {
  sheetOpen=false; sheetReturn=null;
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
    ${item('add-goal', I.goal, 'Goal')}
    ${item('go-capture', I.bolt, 'Quick capture')}
    ${item('go-focus', I.timer, 'Focus timer')}`);
}

function sheetActions(saveLabel, extra = '') {
  return `<div class="sheet-actions">
    <button class="primary" type="submit">${saveLabel}</button>${extra}
    <button class="ghost" type="button" data-act="close-sheet">Cancel</button></div>`;
}

function taskSheet(task = null, fromAdd=false) {
  openSheet(`<h2>${task ? 'Edit task' : 'New task'}</h2>
    <form id="taskForm">
      <label>Title</label>
      <input id="fTitle" required maxlength="200" value="${esc(task?.title || '')}" placeholder="What needs doing?">
      <label>Due date</label>
      <input id="fDue" type="date" value="${esc(task?.due_date || todayISO())}">
      <label>Time (optional)</label>
      <input id="fTime" type="time" value="${esc(task?.due_time || '')}">
      <label>Repeat</label>
      <select id="fRepeat">${['','daily','weekly','monthly'].map(r=>`<option value="${r}" ${task?.repeat===r?'selected':''}>${r||'never'}</option>`).join('')}</select>
      <label>Notes</label>
      <textarea id="fNotes" class="short">${esc(task?.notes || '')}</textarea>
      <label>Priority</label>
      <select id="fPrio">
        ${['none', 'low', 'medium', 'high'].map((p) =>
          `<option value="${p}" ${task?.priority === p ? 'selected' : ''}>${p}</option>`).join('')}
      </select>
      ${sheetActions(task ? 'Save' : 'Add task')}
    </form>`);
  if (fromAdd) sheetReturn=addSheet;
  $('#taskForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = $('#fTitle').value.trim();
    if (!title) return;
    const patch = { title, due_date: $('#fDue').value || todayISO(), due_time: $('#fTime').value||null, repeat: $('#fRepeat').value||null, priority: $('#fPrio').value, notes: $('#fNotes').value.trim() };
    closeSheet();
    const next = task ? editTask(data, task, patch)
      : addTask(data, { title, dueDate: patch.due_date, priority: patch.priority });
    await commit(task ? next
      : editTask(next, recordsOf(next, 'tasks').find((t) => t.title === title && t.due_date === patch.due_date), { notes: patch.notes, due_time: patch.due_time, repeat: patch.repeat }),
    task ? 'Task saved.' : 'Task added.');
  });
}

function habitSheet(habit = null, fromAdd=false) {
  openSheet(`<h2>${habit ? 'Edit habit' : 'New habit'}</h2>
    <form id="habitForm">
      <label>Title</label>
      <input id="fTitle" required maxlength="120" value="${esc(habit ? titleOf(habit) : '')}" placeholder="e.g. Read 10 pages">
      <label>Times per day</label>
      <input id="fTarget" type="number" min="1" max="99" value="${esc(habit?.target_per_day ?? 1)}">
      ${sheetActions(habit ? 'Save' : 'Add habit',
        habit ? '<button class="ghost danger" type="button" data-act="delete-habit">Delete</button>' : '')}
    </form>`);
  if (fromAdd) sheetReturn=addSheet;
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

function schedSheet(item = null, date = null, fromAdd=false) {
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
  if (fromAdd) sheetReturn=addSheet;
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

function goalSheet(goalId = null, fromAdd=false) {
  openSheet(`<h2>${goalId ? 'New step' : 'New goal'}</h2>
    <form id="goalForm">
      <label>Title</label>
      <input id="fTitle" required maxlength="200" placeholder="${goalId ? 'e.g. Finish chapter 1' : 'e.g. Learn CT positioning'}">
      ${sheetActions('Add')}
    </form>`);
  if (fromAdd) sheetReturn=addSheet;
  $('#goalForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = $('#fTitle').value.trim();
    if (!title) return;
    closeSheet();
    await commit(goalId ? addGoalStep(data, { goalId, title }) : addGoal(data, { title }),
      goalId ? 'Step added.' : 'Goal added.');
  });
}

function noteSheet(page = null, fromAdd=false) {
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
  if (fromAdd) sheetReturn=addSheet;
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
    if (act === 'add-goal') { goalSheet(null,true); return; }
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
    if (act === 'add-task') { taskSheet(null,true); return; }
    if (act === 'add-habit') { habitSheet(null,true); return; }
    if (act === 'add-sched') { schedSheet(null,null,true); return; }
    if (act === 'add-note') { noteSheet(null,true); return; }
    if (act === 'close-sheet') { closeSheet(); return; }
    if (act === 'clear-token') { setToken(''); setBanner(null); toast('Token removed from this phone.'); render(); return; }
    if (act === 'go-capture') { closeSheet(); go('capture'); return; }
    if (act === 'go-focus') { closeSheet(); go('focus'); return; }
    if (act === 'accent') { localStorage.setItem('dailyora.accent',el.dataset.v); applyPrefs(); render(); return; }
    if (act === 'direction') { localStorage.setItem('dailyora.direction',el.dataset.v); applyPrefs(); render(); toast(el.dataset.v==='b'?'Direction B · Instrument':'Direction A · Dawn Editorial'); return; }
    if (act === 'fontsize') { localStorage.setItem('dailyora.fontsize',el.dataset.v); applyPrefs(); render(); return; }
    if (act === 'mod-toggle') { const it=mods[el.dataset.k].find(x=>x.id===id); if(it){it.done=!it.done;saveMod();render();} return; }
    if (act === 'mod-del') { mods[el.dataset.k]=mods[el.dataset.k].filter(x=>x.id!==id); saveMod(); render(); return; }
    if (act === 'capture-task') { const it=mods.capture.find(x=>x.id===id); mods.capture=mods.capture.filter(x=>x.id!==id); saveMod(); await commit(addTask(data,{title:it.t,dueDate:todayISO()}),'Task added.'); return; }
    if (act === 'capture-note') { const it=mods.capture.find(x=>x.id===id); mods.capture=mods.capture.filter(x=>x.id!==id); saveMod(); await commit(saveNote(data,null,{title:it.t.slice(0,60),text:it.t}),'Note saved.'); return; }
    if (act === 'delete-goal') { const g=find('goals',id); const {tombstone}=await import('./merge.js'); let n=await import('./store.js').then(m=>m.upsert(data,'goals',tombstone(g))); await commit(n,'Goal deleted.'); return; }
    if (act === 'delete-step') { const st=find('goal_steps',id); const mg=await import('./merge.js'); const ms=await import('./store.js'); await commit(ms.upsert(data,'goal_steps',mg.tombstone(st)),'Step deleted.'); return; }
    if (act === 'focus-mins') { focus.mins=Number(el.dataset.v); focus.left=focus.mins*60; focus.running=false; clearInterval(focus.timer); render(); return; }
    if (act === 'focus-start') { focus.running=true; clearInterval(focus.timer);
      focus.timer=setInterval(()=>{ focus.left--; if(focus.left<=0){clearInterval(focus.timer);focus.running=false;focus.left=focus.mins*60;mods.focusLog.push({id:mid(),mins:focus.mins,date:todayISO()});saveMod();toast('Focus done.');} if(view==='focus')render(); },1000);
      render(); return; }
    if (act === 'focus-pause') { focus.running=false; clearInterval(focus.timer); render(); return; }
    if (act === 'focus-reset') { focus.running=false; clearInterval(focus.timer); focus.left=focus.mins*60; render(); return; }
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
  if (row) { const d=document.getElementById(`detail-${row.dataset.detail}`); d?.classList.toggle('open');
    openDetailId=d?.classList.contains('open')?row.dataset.detail:null; }
});

document.querySelectorAll('#pill button').forEach((b) =>
  b.addEventListener('click', () => go(b.dataset.view)));
$('#addBtn').addEventListener('click', () => {
  if (view === 'tasks') taskSheet();
  else if (view === 'habits') habitSheet();
  else if (view === 'calendar') schedSheet(null, calSelected);
  else if (view === 'notebook') noteSheet();
  else if (view === 'goals') goalSheet();
  else if (['groceries','money','fitness','supplements','care','work','vision','capture'].includes(view)) document.querySelector('.inline-add input')?.focus();
  else if (view === 'focus' || view === 'life' || view === 'assistant') addSheet();
  else addSheet();
});
$('#sheetBackdrop').addEventListener('click', closeSheet);
$('#backBtn').addEventListener('click', () => handleBack());
$('#syncBtn').addEventListener('click', () => runSync(true));
$('#viewSub').addEventListener('click', () => {
  if (view === 'today') { calExpanded = !calExpanded; render(); }
});
window.addEventListener('online', () => runSync(false));
window.addEventListener('resize', moveGlide);

applyPrefs();
render();
runSync(false);
/* Hardware back: never close app except root Today with nothing open.
   Capacitor App plugin (native) + history trap fallback (browser). */
try {
  const AppPlugin = window.Capacitor?.Plugins?.App;
  if (AppPlugin?.addListener) {
    AppPlugin.addListener('backButton', () => {
      if (!handleBack()) AppPlugin.exitApp?.();
    });
  }
} catch { /* web preview: history trap below */ }
history.pushState({dailyOra:true}, '');
window.addEventListener('popstate', () => {
  if (handleBack()) history.pushState({dailyOra:true}, '');
});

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
