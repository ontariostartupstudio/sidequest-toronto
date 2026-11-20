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
Add `?time=day`, `?time=dusk` (default) or `?time=night` to preview the lighting.

## Map data

`src/game/data/queen-west.json` is generated, not hand-edited:

```bash
# 1. Download 3DMassingShapefile_2025_WGS84.zip from https://open.toronto.ca/dataset/3d-massing/ and unzip it
# 2. Streets, laneways and streetcar tracks come from OpenStreetMap (Overpass); the response is cached locally
node scripts/import-block.mjs path/to/3DMassingShapefile_2025_WGS84.shp /tmp/osm-queen-west.json
```

Building footprints and heights: City of Toronto 3D Massing, Open Government Licence – Toronto.
Streets: © OpenStreetMap contributors, ODbL. Both are credited in the game's Settings sheet.
