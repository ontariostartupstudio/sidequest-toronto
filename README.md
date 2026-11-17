# Sidequest Toronto

Mobile-web game on a real map of Toronto. Plan, phases and acceptance gates: [PLAN.md](PLAN.md).
Pitch: [docs/pitch/sidequest-toronto.html](docs/pitch/sidequest-toronto.html).

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests (nav grid, A*, gesture classifier)
npm run smoke      # Playwright against a local production build (or BASE_URL)
```

Add `?debug` to the URL, or turn on Settings → Performance, to see fps, pixel ratio and input-to-motion latency.
