# Daily Ora

Planner-only Android app for the Daily Planner / habit tracker that lives in
the BetterTab extension. Dark, minimal, mostly black. Today / Tasks / Habits
in a floating pill; Calendar, Goals, Notebook and Sync behind More.

- **Wrapper:** Capacitor 9.2.0 (pinned exact: `@capacitor/core`,
  `@capacitor/cli`, `@capacitor/android`), plain JS web UI in `www/`,
  Node 24 + Java 21 + Android SDK 37 in CI.
- **Build:** GitHub Actions (`.github/workflows/build.yml`) builds a
  debug-signed test APK and publishes it as a GitHub Release with a fresh
  version tag on every run. No hosting, no server.
- **Data:** same record model as the extension (tasks, habits, habit_logs,
  schedule_items, goals, goal_steps, notebook_pages; envelope `id`,
  `space_id`, `created_at`, `updated_at`, `deleted_at`, `version`). Today
  uses the extension's `getDailySnapshot()` rules exactly.

## Sync

Sync goes through one lean plaintext file, `planner-sync.json`, in a
**private** mediator repo. The app pulls it on open and pushes ticks/counts
back. Full contract: [docs/SYNC_CONTRACT.md](docs/SYNC_CONTRACT.md).

Editor rules for anyone or anything editing that file:

1. **Stable ids** — never change a record's id; new records get a fresh UUID.
2. **Bump on every edit** — `version` +1 and `updated_at` set to now.
3. **Tombstones, not removal** — delete by setting `deleted_at`; never
   remove a record from the file.
4. **Sha-checked merge-and-retry** — write against the sha you read; on
   conflict re-read, re-merge, retry. Never force-overwrite.

The GitHub token (fine-grained, mediator repo only, Contents read/write) is
entered on-device in More → Sync and stored only on the device. It is never
hardcoded or committed. With no token or no connection the app says it
couldn't check — never "empty" — and local changes queue for the next push.

## Develop

```sh
npm install
node --test tests/*.test.mjs     # merge-logic tests
npx cap add android    # first time only
npx cap sync android
```

No personal data lives in this repo; first-open sample records are synthetic
and are excluded from sync.
