# Strength, speed & quickness tracker

A phone workout logger for a 6-day lower/upper split built around strength, speed and quickness. Each set has its own editor with plus and minus buttons. It suggests a weight from your last session and shows which plates go on each side of the bar. It also tracks a rest timer, a consistency grid, rep records and progress charts. It installs to your home screen and works offline at the gym.

## Run it on your computer

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000. Opening `index.html` straight from the file system won't work, because the program loads from `program.json`.

## Install it on your phone

A home-screen app needs an https address, so host the folder on any static host. GitHub Pages, Netlify, Cloudflare Pages and a Railway static site all work. Then open the address on your phone:

- **iPhone (Safari):** tap Share, then Add to Home Screen.
- **Android (Chrome):** tap the ⋮ menu, then Install app (or Add to Home screen).

Once it's installed, it opens full screen and works without signal. Your log is saved on that phone only. Use History → Copy as CSV to back it up.

## Change the program

Edit `program.json`. Each exercise has a name, a target (`4×4-6`), a rest time (`90 s`, `2–3 min`), its equipment (`barbell`, `dumbbell`, …) and a cue. Bar weights and your plates are under `equipment`. If you rename an exercise, add `"id"` with its old slug so its history carries over. See `CLAUDE.md` for the details.

After you change any file, bump `VERSION` in `sw.js` so installed copies pick it up. The update shows the next time the app opens.
