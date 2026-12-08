# Sidequest Toronto

Mobile-web game on a real map of Toronto. Plan, phases and acceptance gates: [PLAN.md](PLAN.md).

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests (nav grid, A*, gesture classifier)
npm run smoke      # Playwright against a local production build (or BASE_URL)
```

Add `?debug` to the URL, or turn on Settings → Performance, to see fps, pixel ratio and input-to-motion latency.
The sky follows Toronto's real time of day. Add `?time=day`, `?time=dusk` or `?time=night` to pin a look for one
visit (Settings → Time of day does the same and remembers it), or `?clock=21:30` to set Toronto's clock.

## Map data

`src/game/data/queen-west.json` is generated, not hand-edited. It covers two playable rectangles (Queen St W from
Bathurst to University, and downtown from John St to Yonge St, Queen down to Front) and the blocks drawn around them:

```bash
# 1. Download 3DMassingShapefile_2025_WGS84.zip from https://open.toronto.ca/dataset/3d-massing/ and unzip it
# 2. Streets, laneways and streetcar tracks come from OpenStreetMap (Overpass); the response is cached locally
node scripts/import-block.mjs path/to/3DMassingShapefile_2025_WGS84.shp /tmp/osm-queen-west.json
```

The PATH (`scripts/import-path.mjs` → `path.json`) and the named buildings over it (`scripts/import-towers.mjs` →
`towers.json`, for the junction signs and "Where to?") come from OpenStreetMap too; each script caches its download.

The game doesn't read the imported data directly. After any importer, bake the street world:

```bash
npm run bake
```

The bake (`scripts/bake-world.mjs`, see `src/game/bake.ts`) places everything once (houses, shop signs, furniture,
lamps, trees, parked cars, the nav grid) and cuts it into 128 m map tiles. It writes:

- `src/game/data/world/`: the map-wide part, shipped in the bundle.
- `public/world/<version>/`: one file per tile, fetched as the player gets near (`src/game/world/tiles.ts`).

Commit both. `bake.test.ts` fails if they're out of date.

Building footprints and heights: City of Toronto 3D Massing, Open Government Licence – Toronto.
Streets: © OpenStreetMap contributors, ODbL. Both are credited in the game's Settings sheet.

## Contributing and licence

Anyone is welcome to continue this game: start with [CONTRIBUTING.md](CONTRIBUTING.md) and [PLAN.md](PLAN.md).

Sidequest Toronto is a fan-made game. Real people, teams and places appear in made-up, light-hearted situations.
None of them made, endorse or are connected with this game. Team names belong to their owners; no logos are used.

Code: [MIT](LICENSE). Map, transit and weather data: their own open-data licences (OpenStreetMap ODbL, Open
Government Licence – Toronto, ECCC); see [DATA_LICENSES.md](DATA_LICENSES.md).
