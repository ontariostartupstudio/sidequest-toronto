# Data licences

The source code is under the MIT License (see `LICENSE`). The map, transit and weather data are not: they come from
open-data sources under their own licences, which you must keep if you reuse or redistribute them.

| Data | Where it is in this repo | Source | Licence |
|---|---|---|---|
| Streets, laneways, streetcar tracks, parks, shops and places, the PATH, subway entrances and platforms, Nathan Phillips Square, named buildings | `src/game/data/*.json`, the baked tiles in `src/game/data/world/` and `public/world/` | © OpenStreetMap contributors | [Open Database License (ODbL) 1.0](https://opendatacommons.org/licenses/odbl/1-0/) |
| Building footprints and heights | `src/game/data/queen-west.json` and the baked tiles | City of Toronto, 3D Massing | [Open Government Licence – Toronto](https://open.toronto.ca/open-data-license/) |
| Street furniture (litter bins, transit shelters, bike rings, poster columns, newspaper boxes) | `src/game/data/street-life.json` and the baked tiles | City of Toronto, Street furniture datasets | [Open Government Licence – Toronto](https://open.toronto.ca/open-data-license/) |
| Transit stops, route numbers and Line 1 departure times | `src/game/data/stops.json`, `src/game/data/subway.json` | TTC Routes and Schedules (GTFS), City of Toronto open data | [Open Government Licence – Toronto](https://open.toronto.ca/open-data-license/) |
| Live weather and sunrise/sunset test fixtures | fetched at runtime by `src/game/weather.ts`; fixtures in `src/game/*.test.ts` | Environment and Climate Change Canada (MSC open data) | [ECCC data licence](https://eccc-msc.github.io/open-data/licence/readme_en/) |

The game shows these credits in Settings. If you publish a fork, keep them there.

ODbL is share-alike for databases: if you publish a changed version of the OpenStreetMap-derived data, publish it
under ODbL too. The scripts in `scripts/` rebuild every data file from the original sources.

No operator, chain or brand logos are included. Chain stores appear only as plain descriptions ("Pharmacy",
"Coffee"); please keep it that way in forks.
