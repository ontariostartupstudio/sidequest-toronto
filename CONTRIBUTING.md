# Continuing Sidequest Toronto

This game is open source so anyone can pick it up and keep going. You don't need permission to fork it.

## Where things stand

[`PLAN.md`](PLAN.md) is the record of what is built, what each step had to prove, and the ideas that were never
scheduled. Read its phase tables first. In short:

- **Phase 0** (one real block of Queen St W, live weather, Toronto's clock, missions) and **Phase 1** (the PATH,
  Line 1 stations, downtown from John St to Yonge, Nathan Phillips Square) are built and live.
- Never done: the five-player playtest and a frame-rate check on a real mid-range Android phone (see
  [`docs/playtest-checklist.md`](docs/playtest-checklist.md)).
- Ideas never started: a phone-app wrap with real-world check-ins, sponsored missions, habit crews, player-posted
  missions. They are described in `PLAN.md`; treat them as suggestions.

## Getting started

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests
npm run smoke      # Playwright smoke run against a local production build
```

The map data is generated; see "Map data" in the [README](README.md) to rebuild or extend it.

## House rules the game was built to

- **Controls come first.** Tap-to-walk, a floating joystick, a camera that never gets stuck, one gesture per
  mini-game. A change that makes the game harder to steer on a phone is a regression. The full list is under
  "Controls" in `PLAN.md`.
- **Never disable page zoom.** The smoke run checks the viewport meta.
- **Real places, no brands.** Independent shops keep their real names; chains get plain descriptions; no logos.
  Real people and teams can appear by name, only kindly and in made-up situations, under the fan-made disclaimer
  (Settings and README).
- **Keep the data credits** (see [`DATA_LICENSES.md`](DATA_LICENSES.md)).

## Pull requests

CI runs the typecheck, unit tests and build. The Playwright smoke run walks to a mission marker on each Vercel
preview. Keep both green and describe what you checked on a phone.
