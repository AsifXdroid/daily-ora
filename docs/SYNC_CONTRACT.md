# Sync contract — planner-sync.json

One lean plaintext file is the meeting point for every editor of the planner:
the phone app, the BetterTab extension, and any person or agent adding tasks
or habits. It lives in a **private** mediator repo
(`AsifXdroid/my-planner/planner-sync.json`), never in this public app repo.

## File format

```json
{
  "schema": 1,
  "version": 1,
  "updated_at": "ISO-8601",
  "collections": {
    "tasks": [], "habits": [], "habit_logs": [], "schedule_items": [],
    "goals": [], "goal_steps": [], "notebook_pages": []
  }
}
```

- Collections: `tasks`, `habits`, `habit_logs`, `schedule_items`, `goals`,
  `goal_steps`, `notebook_pages`. Nothing else — no photos, files, or local
  app state (those stay in the separate whole-snapshot backup).
- Every record carries the common envelope: `id`, `space_id`, `created_at`,
  `updated_at`, `deleted_at`, `version`.
- Field names follow the mediator contract: task `status` is `open|done`,
  habits use `name`, notebook pages use `body`. The app maps these to its
  internal names (`todo`, `title`, text blocks) in `www/js/merge.js`
  (`toSyncFile`/`fromSyncFile`) and preserves unknown fields untouched.

## Editor rules (binding on every editor)

1. **Stable ids.** Never change a record's `id`. New records get a fresh
   unique id (UUID).
2. **Bump on every edit.** Each change increments `version` by 1 and sets
   `updated_at` to now (ISO 8601 UTC). An edit without a bump can lose a
   merge silently.
3. **Tombstones, not removal.** To delete, set `deleted_at` (and bump
   version/`updated_at`). Never remove a record from the file: removal looks
   like "never existed" to other editors, and the record will come back on
   their next push.
4. **Sha-checked merge-and-retry.** Read the file together with its blob
   sha, merge your change into that exact content, write back with that sha.
   If the write conflicts (another editor landed first), re-read, re-merge,
   and retry. **Never force-overwrite** another editor's write.

## Merge rules (implemented in `www/js/merge.js`, tested in `tests/`)

- Records merge by `collection + id`; records present on only one side are
  kept.
- Higher `version` wins; ties break on `updated_at`; a tombstone wins ties.
- `tasks.completions` and `schedule_items.done_dates` are unioned, so a tick
  is not lost because the other side edited the title later.
- `habit_logs.count`: max when versions are equal (concurrent bumps),
  winner's count when versions differ (a deliberate reset to 0 sticks).
- Notebook pages edited on both sides at the same version keep the winner
  plus a `(conflict copy)` of the loser — never a silent overwrite.

## Token handling

The phone app uses a fine-grained GitHub token scoped to the mediator repo
only (Contents: read and write), entered on-device and stored only on the
device. Tokens are never hardcoded, committed, or baked into the APK.
Without a token (or offline) the app says it **couldn't check** — that state
is never shown as "empty" or "none", and local changes queue for the next
successful push.
