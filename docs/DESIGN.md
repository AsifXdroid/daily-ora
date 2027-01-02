# Daily Ora design

- Colour: black ~70%, white ~20%, amber/gold ~10% rare/small (Asif rejected
  navy 2027-01-02). Not Toho Transfer green/black.
- Fancy preview (branch fancy-preview, 2027-01-02): one direction after Asif
  rejected Design Studio A Dawn Editorial / B Instrument. "Ora glow": soft
  amber aura, big tight type with amber full-stop, fading hairlines, gradient
  moments (today coin, plus, progress, focus clock), jewel pill navbar,
  true full screen. Still minimal, flat unless glass opted in. Preview only
  until Asif's phone verdict; main unchanged.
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

## Logo (temporary)
Temporary logo accepted 2027-01-02: bold off-white D on deep navy, small amber
piece peeking behind the curve top-right. Not final; no more logo cycles
until Asif asks. Source image stored base64 at
android-res/logo-temporary.png.b64 (512px PNG) for the CI icon step to decode
into mipmap densities. Navbar: exactly Today / Tasks / More in a compact
floating pill on the left; amber plus separate on the right. Habits lives on
Today and inside More. Today weekly strip expands into the full month.
