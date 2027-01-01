import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.localStorage = {
  _m: new Map(),
  getItem(k) { return this._m.get(k) ?? null; },
  setItem(k, v) { this._m.set(k, String(v)); },
  removeItem(k) { this._m.delete(k); },
};
const store = await import('../www/js/store.js');
const { emptyData } = await import('../www/js/merge.js');

test('goal + step creation, step toggles', () => {
  let d = store.addGoal(emptyData(), { title: 'Learn CT' });
  const goal = store.recordsOf(d, 'goals')[0];
  assert.equal(goal.title, 'Learn CT');
  d = store.addGoalStep(d, { goalId: goal.id, title: 'Chapter 1' });
  const step = store.recordsOf(d, 'goal_steps')[0];
  assert.equal(step.goal_id, goal.id);
  d = store.toggleGoalStep(d, step);
  assert.equal(store.recordsOf(d, 'goal_steps')[0].done, true);
});

test('habit/schedule/note edit + tombstone delete', () => {
  let d = store.addHabit(emptyData(), { title: 'Read', target: 1 });
  const h = store.recordsOf(d, 'habits')[0];
  d = store.editHabit(d, h, { title: 'Read more', name: 'Read more', target_per_day: 3 });
  assert.equal(store.recordsOf(d, 'habits')[0].target_per_day, 3);
  d = store.deleteHabit(d, store.recordsOf(d, 'habits')[0]);
  assert.equal(store.recordsOf(d, 'habits').length, 0);
  assert.ok(d.records[0].record.deleted_at);

  d = store.addSchedule(d, { title: 'Training', date: '2027-01-05', time: '09:00' });
  const s = store.recordsOf(d, 'schedule_items')[0];
  d = store.editSchedule(d, s, { title: 'CT training', date: '2027-01-06', time: '10:00' });
  assert.equal(store.recordsOf(d, 'schedule_items')[0].date, '2027-01-06');
  d = store.deleteSchedule(d, store.recordsOf(d, 'schedule_items')[0]);
  assert.equal(store.recordsOf(d, 'schedule_items').length, 0);

  d = store.saveNote(d, null, { title: 'Note', text: 'hello' });
  d = store.deleteNote(d, store.recordsOf(d, 'notebook_pages')[0]);
  assert.equal(store.recordsOf(d, 'notebook_pages').length, 0);
});
