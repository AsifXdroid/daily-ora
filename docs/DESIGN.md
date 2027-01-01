# Daily Ora design

- Colour: deep ink navy ~70%, warm off-white ~20%, amber/gold ~10% rare/small.
  Dawn/morning feel. Not Toho Transfer green/black.
- One primary thing per screen. Big plain words, say it once, generous space.
- Today: what's-next hero, then schedule (time order), tasks (open/priority),
  habits (count/target). Week strip one-tap to a day.
- Pill: Today / Tasks / Habits / More. Calendar, Goals, Notebook, Sync,
  Settings behind More. No sidebar, no fixed bars, no tab swipe.
- Flat by default. Glass is opt-in in Settings, default off, applies instantly,
  floating surfaces only (pill, add button, toast).
- Icons: drawn, one stroke, clear gaps. No glyphs, discs or badge clusters.
- Type: three weights, tight headings, generous line spacing.
- Motion under 300ms, no bounce: pill glide, view fade-rise, number roll,
  sheet rise with page recede, check pop.
- One clear button per action; actions hide until relevant (row detail, sheets).
- Sync states visible with reason; couldn't-check is never shown as empty.
- Data contract unchanged: my-planner planner-sync.json, merge rules as in
  docs/SYNC_CONTRACT.md.
- Signing: stable keystore via Actions secrets only
  (ANDROID_KEYSTORE_BASE64 / _PASSWORD, ANDROID_KEY_ALIAS / ANDROID_KEY_PASSWORD).
  Without secrets, CI ships a debug-signed test build, labelled as such.
