# Sidequest Toronto — PLAN

Verified-at: `main` @ 520d7f7 (PR #29 merged 2026-12-18 with livesoftca#40: **https://game.livesoft.ca/sidequest-toronto/** is a landing page and the game is at `/sidequest-toronto/play/`. CI `check` and Preview `smoke` passed on its head. Probed live: the landing loads with no failed requests and its clip plays, Play links to play/, `/play` 308s to the slash, the privacy page answers 200, unknown paths 404, and the old sidequest-toronto-eight.vercel.app 308s `/` and `/privacy` to the landing). Real-phone fps not measured yet; the pointer and the PATH pigeon not yet tried on a phone.

This file is the source of truth for what is built, what is next and how each step is accepted.
The game started as a pitch for a real-map Toronto exploration game; the pitch itself is not part of this repository.

## What the game is

A mobile-web game on a real map of Toronto. Players walk real streets and do small, kind missions:

- **City missions** spawned by live weather and Toronto time (save a cat, feed pigeons, shovel snow for a stranger).
- **Neighbour missions** posted by shop staff and players from templates.
- **Sponsored missions**, such as a realtor's presale model-suite tour, paid per verified visit.

Later phases add a real-world layer: paid walk-ins verified by QR + GPS, and habit crews
(pickup soccer, basketball, run clubs) with real home courts mirrored in the game.
Guardrails: public places only, location never shared, meetups 18+.

## Phases

| Phase | Scope | Length | Status |
|---|---|---|---|
| **0 · Style slice** | One playable block of Queen St W in the final art style, with three missions | 3 weeks | **Live** since 2026-11-25 (20 missions in batches since); playtest gates not run yet |
| 1 · Neighbourhood | **Focus: the PATH** (the product owner, 2026-11-18: "phase 1's focus should be the path") — downtown's underground walkway network, reached from the street; plus more blocks streamed from open data, more City missions, accounts | not scheduled | **P1-1 to P1-4 done**, on production |
| 2 · Phone app + real visits | Capacitor wrap, store builds, GPS + QR walk-in verification | not scheduled | Not started |
| 3 · Sponsors | Sponsored missions, sponsor dashboard, per-visit billing | not scheduled | Not started |
| 4 · Crews | Habit crews with real home courts, streaks | not scheduled | Not started |
| 5 · Neighbours | Shop- and player-posted missions from templates | not scheduled | Not started |

Phases 2–5 are ideas, not commitments; this file tracks Phase 0 and Phase 1 in detail.

### Phase 0 build order — check in with the product owner after each step, never skip ahead

| Step | What | Acceptance | Status |
|---|---|---|---|
| **1 · Feel prototype** | Grey boxes only: character, camera, tap-to-walk, floating joystick, pinch zoom, settings | The product owner signs off on the feel from a preview link on his own phone | **Signed off 2026-11-17** ("overall good to go", after his iPhone test) |
| 2 · One real block | Queen St W from OpenStreetMap + City of Toronto 3D massing. Art direction changed 2026-11-17 from the pitch's low-poly dusk to a bright, realistic-stylised look (reference: the Hạ Long game). Getting around the Hạ Long way (2026-11-18): ambient traffic, hop-on streetcars, Bike Share, taxi | The product owner signs off on the look | **In progress** — look, real places, 2b and the street to University built; 2c-2 (traffic and rides) in progress (see below) |
| 3 · Three missions | Save the cat, Shovel for a stranger, Lam's Variety raccoon. Live Toronto weather (Open-Meteo), day/night from Toronto time | Playtest gates below | **Plan approved 2026-11-21** — 3a (Toronto's clock, PR #10), 3b (live weather, PR #12) and 3c (missions + the Raccoon heist, PR #13) merged. Launch with the raccoon; the cat and the shovel move to the mission batches (see Launch plan) |

### Step 3 plan (approved 2026-11-21)

Plan with wireframes, a weather and night style sample: https://claude.ai/artifact/AJVtw4F8Bz7r7HKvnBFtQH. The product owner
approved it with all six picks ("Yes, build Step 3") and made it the main line: "get it ready to be played first"
(P1-4 on hold). His picks: Environment Canada for weather; missions follow live conditions, with "Play it now" for
one that's waiting; Toronto's clock for everyone, Settings to pin a time; open Wolseley St (Bathurst → Ace Lane)
for the cat; Thanks only, kept on the phone; the first playtest gate becomes the walk to the nearest mission in
under 45 s.

- **Missions**, all on the Queen West block: *Raccoon heist* (Neighbour, from Lam's Variety across Queen into Perry
  Lane; chase, then hold), *Save the cat* (City, a porch roof on Wolseley St after dark or at 0°C and below; flick to
  toss), *Shovel for a stranger* (City, the westbound Queen at Augusta stop when it's snowing or there's snow on the
  ground; drag to scrape before the sidewalk plow comes back). Thanks only, kept on the phone; the test markers go.
- **Weather:** proposed source Environment Canada's Toronto city page (free, commercial use allowed with a credit,
  answers the browser directly). Open-Meteo's free tier is non-commercial only. Rain, snow, cloud, fog and wind
  drawn on the street; none underground.
- **Day and night:** the sun's real position over Toronto from the clock; the built day/dusk/night looks blended by
  sun height; lamps, windows and signs follow. Settings → Sky pins a time or weather on one phone.
- **Build order:** 3a Toronto's clock · 3b live weather · 3c mission system + raccoon · 3d cat (opens Wolseley St
  from Bathurst to Ace Lane, re-baked) · 3e shovel. Then the Phase 0 playtest.
- **Shared with P1-4:** Step 3 builds the mission system (markers, card, objective line, mini-game frame, done card,
  Thanks on the phone). P1-4's City missions use it, and its accounts take over the Thanks.
- **3a · Toronto's clock (built):** `sun.ts` works out the sun's position over Toronto on the device (sunrise and
  sunset within 2 minutes of Environment Canada's and the US Naval Observatory's on five dates, unit-tested).
  `timeOfDay.ts` blends the day, dusk, a new dawn and night looks by the sun's height, with the light coming from
  the real sun (shadows fall the way they do on Queen at that hour) and from a fixed moon after dark (no shadows
  then, and the shadow pass is skipped; clouds hidden); it eases every frame, so nothing jumps. Lamps, windows (fewer lit after 11 pm, fewest 2–5 am), shop signs, the PATH door panels,
  the skyline and the CN Tower's ring follow it by uniforms and material values only: a whole simulated day compiles
  no new shader (29 programs before and after, checked in the smoke test). Night windows are now a warm glow (the
  big shopfront panes had saturated to flat cream). The place chip shows Toronto's time; Settings → Time of day
  pins Day, Dusk or Night; `?clock=HH:MM` sets the clock for playtest links. Shop-sign glow is drawn per tile the
  first time it gets dark, as before only when needed.
- **3b · Live weather (built):** `weather.ts` reads Environment Canada's Toronto city page from the phone (no key,
  any origin allowed, cached 15 min, refreshed every 15 min; about half of Canada's city pages carry no observed
  condition, so it falls back to the first hourly forecast) and the Toronto City station's daily record for snow on
  the ground (today's or yesterday's only, and not above 3°C). The words map to what's drawn: cloud cover greys the
  sky and flattens the light (no shadows under a full deck; night's moonlight stays), rain and snow fall
  (`world/Precipitation.tsx`: one draw call each, moved on the GPU in a box that follows the camera, 1,600 drops /
  1,100 flakes on High, 600 / 450 on Low, halved with Reduce motion, slanted by the real wind), wet streets darken,
  lying snow whitens roofs, cornices, yards and sidewalks (less on roads) in the shader, fog closes to 90 m and
  hides the far skyline (mist and haze only soften it), thunder flashes in a storm. The chip reads "10:00 pm · 5°C
  · Clear"; Settings → Weather pins Clear, Rain or Snow (the chip then adds "showing Snow"), with the credit and a
  link to the licence. If Environment Canada is down the sky is clear and Settings says "Weather unavailable".
  Rain and snow shaders compile the first time the street is on screen, so weather arriving mid-game compiles
  nothing (smoke test). Tested against 10 real city-page responses saved 2026-11-21 (`src/game/fixtures/`).
- **3c · Missions and the Raccoon heist (built):** `missions.ts` holds the missions (marker spot, who posted it, the
  card's words, reward), the Thanks count and which are done today (kept on the phone until accounts; a mission
  done today comes back after Toronto's midnight), and the chase. The five test markers are gone: the map's named
  places (Graffiti Alley, Queen & Bathurst, Osgoode, Union) stay as taxi destinations. *Raccoon heist* (Neighbour,
  Lam's Variety): tap the marker at Lam's, "Chase it", and the raccoon (`world/Raccoon.tsx`, low-poly, the lunch
  in its mouth) runs across Queen, down Bathurst and into Perry Lane; it hides behind a green bin, on a garage
  roof, then is cornered at the board fence where the lane bends south (157 m, all walkable: unit-tested). Come
  within 6 m and it bolts (it runs at 7 m/s, a little faster than you); tap it to run after it. Cornered: hold the
  pad (or Space) for 2 s; let go early and it startles and the hold starts again; walk off and the chase is back
  on. Done: +20 Thanks, the clerk's thank-you, the next mission nearby. HUD: the card (tag, story, place, minutes,
  reward), an objective line under the place chip with a way out, the hold pad, the done card, and the Thanks
  count beside Settings. The pin carries a drawn raccoon face. Smoke: tap the marker and the card opens (from 6 m:
  GitHub's GPU-less runner plays about 30× slower than real time); and the whole heist end to end on desktop,
  locally only (`npm run smoke`; skipped when `CI` is set, where it would take over an hour; the unit tests play the
  chase on every push). The heist test picks the chase up south of Queen: in software rendering the cars queued at
  Bathurst hold a walk across for minutes. The playtest checklist now times the walk to the nearest
  mission (under 45 s).

### Launch plan (the product owner, 2026-11-25)

The product owner: "It's taking forever", then "Yes, launch with one" and "Launch, then batches". The public launch ships with
the raccoon heist (3c) as the only mission; the cat (3d) and the shovel (3e) move into the batches below.

- **Launch:** 3c merged, then `launch/indexing` (production host open to search engines, every other host keeps
  `noindex`; `robots.txt` allows crawling; `sitemap.xml`; canonical link; the production smoke run checks all three); the share card re-shot from the live game at 11 am with the test markers gone).
  Still from the product owner: a contact address to show in the game, Web Analytics switched on in the Vercel project, five
  minutes on his iPhone once 3c is live, and whether to move to a domain (one value each in `vercel.json`,
  `robots.txt`, `sitemap.xml` and `index.html`).
- **Launch gaps (2026-11-27, branch `launch/privacy-404-analytics`, draft PR):** the game's own 404 page (still a
  404 status), a privacy page at `/privacy` (linked from Settings and the 404 page, in the sitemap, and a
  `rel="privacy-policy"` link), and Vercel Web Analytics in the code (`inject()` in `src/main.tsx`; smoke-test
  browsers are left out). The privacy text is a draft: it goes live only once the company's legal owner approves
  it. Its contact line is one marked slot (`data-slot="contact"` in `public/privacy.html`) waiting for the address.
  `src/launch.test.ts` fails if the game stores a new key or calls a new outside service that the page doesn't name.
  Analytics only starts counting once it's switched on in the Vercel project (Analytics tab, Enable).
- **20 missions, in batches after launch.** Four reusable mission types, each built once, so a mission is data on
  places that already exist: *Show the way* (someone follows you; uses the PATH routing and "Where to?"),
  *Delivery* (pick up, drop off, sometimes timed), *Find it* (a warmer/colder hint), *Chase* (the raccoon's, with
  a new route and animal). Weather and the clock pick which are out; every hour has several. Each batch gets a
  sign-off sample of its new on-screen pieces before it's built.

| # | Mission | Type | Where | When | Batch |
|---|---|---|---|---|---|
| 1 | Raccoon heist | Chase | Lam's, Queen & Bathurst | Any time | Launch (3c) |
| 2 | Lost in the PATH: walk a visitor to Union Station | Show the way | First Canadian Place (PATH) → Union | Any time | 1 (built) |
| 3 | Wrong exit: a student to their interview lobby | Show the way | St Andrew (PATH) → Toronto-Dominion Bank Tower | Weekdays 8 am–5 pm | 1 (built) |
| 4 | Late for the streetcar: the westbound stop before it pulls in | Show the way, timed | Queen & Peter → the westbound stop at Spadina | Any time | 1 (built) |
| 5 | Stay dry: Osgoode station to Royal Bank Plaza, never outside | Show the way | Osgoode → Line 1 → St Andrew → PATH | Rain or snow | 1 (built) |
| 6 | The courthouse gate: a tourist wants Osgoode Hall | Show the way | Queen & John → Osgoode Hall's gate | 8 am–7 pm | 1 (built) |
| 7 | Walk them home after a late shift | Show the way | Osgoode station → a house on Bulwer St | 9 pm–1 am | 1 (built) |
| 8 | Lunch order: two soups to an office before they go cold | Delivery, timed (2:30) | Queen & University → First Canadian Place (PATH) | 11:30 am–2 pm | 2 (built) |
| 9 | Left-behind keys, back to someone waiting at an exit | Delivery | Lam's (Queen & Bathurst) → Osgoode station | Any time | 2 (built) |
| 10 | Closing-time bouquet for a party in Royal Bank Plaza | Delivery | Queen & John → Royal Bank Plaza (PATH) | 5–8 pm | 2 (built) |
| 11 | Hot drinks for a busker | Delivery, timed (1:40) | A PATH café by the TD Centre → Union | 5°C or colder | 2 (built) |
| 12 | Umbrella run: three spares to the people at the stops | Delivery, three stops | Lam's → the Queen and Bathurst stops | Rain | 2 (built) |
| 13 | A lost mitten | Find it | Queen & Augusta, west towards Bathurst | 0°C or colder | 2 (built) |
| 14 | A dropped phone | Find it | PATH under the TD Centre | Weekdays 8 am–6 pm | 2 (built) |
| 15 | The dog's lost tag | Find it | Perry Lane, from Bathurst | 8 am–7 pm | 2 (built) |
| 16 | Off the leash: a puppy bolts; stop close by, crouch, and it comes back | Chase | Queen & Spadina, north side | 8 am–7 pm | 3 (built) |
| 17 | Bagel thief: a squirrel runs tree to tree, then up one | Chase | Osgoode Hall lawn | 8 am–5 pm | 3 (built) |
| 18 | Return a stranger's bike to a dock with space | Ride | Queen & John → the dock by Spadina | Not in snow | 3 (built) |
| 19 | Save the cat: flick treats up to coax it off a porch roof | Hand-built | Wolseley St, by Ace Lane | After dark (5 pm–7 am) or 0°C and below | 3 (built) |
| 20 | Shovel for a stranger: scrape the stop clear before the plow | Hand-built, timed (1:00) | The westbound stop at Queen & Augusta | Snowing or snow on the ground | 3 (built) |
| 21 | Feed the pigeons: flick crumbs to draw the flock off a bench so a senior can sit | Hand-built | Nathan Phillips Square, a bench south of the pool | 11:30 am–2 pm, not in rain or snow | P1-4 4c (built) |

**Batch 1 · Show the way (built).** Sign-off sample: https://claude.ai/artifact/FusDp1b6Z1Bc4JvKAxGdbM; the product owner
signed it off with the recommended picks ("Yes, start batch 1"). Someone lost waits at the marker, turned towards
you; after "Show the way" they walk a few metres behind along your own footsteps (`guide.ts`), so they take the same
doors, stairs and crossings, and stairs, a station entrance or the subway take them along while they're with you.
Tap-walks go at walking pace during the mission; run ahead and the chip under the objective line turns amber ("Wait
up!"), and past 30 m they stop and wait where they are: walk back within 25 m and they follow again (no failing).
"Which way?" on the objective line draws the way on the ground for ten seconds, across the PATH's floors; where the
way takes a train (Stay dry, from the street) it's said in words. The streetcar one counts down 1:40 of game time;
missing it still counts, at 10 Thanks instead of 25, with its own thank-you. Stay dry's walker won't walk along the
street in the rain, only the few metres to the station entrance. Markers can now stand in the PATH (shown on their
own floor); missions come out by Toronto's clock, weekdays and weather. Changed from the sample: Wrong exit starts at
St Andrew, not King station (King is past the map's east edge).

**Batch 2 · Deliver and find (built).** Sign-off sample: https://claude.ai/artifact/NHh2BthZjUczji9z5JSQ1f; the product owner
signed it off with the recommended picks ("Yes, build batch 2"). Delivery (`errand.ts`): "Pick it up" puts the
parcel in your hands (drawn in front of you, a "Carrying" chip on screen); the people it's for wait at the drop-off
and walking up to one hands it over, in any order where there are several (a count of what's left). Timed ones show
how long it stays hot; gone cold still counts at fewer Thanks with its own thank-you. Long ones can be ridden (the
card for the keys says the 501 gets you there). Find it: the lost thing lies at a fixed real spot; a meter reads
Cold, Cool, Warm, Warmer, Hot (by distance, 120/60/30/12 m; Cold from another level, working across the PATH's two
floors), with a clue under it and a ring around you that beats faster the warmer you are; within 8 m it glints, and
within 3 m a tap on it (or "Pick up …") takes it, then it's a delivery back to its owner at the marker. "Which way?"
leads to whoever is waiting, never to the lost thing. Missions can now come out by temperature (with no reading, snow
or freezing rain counts as cold). Changed from the sample: the mitten's owner waits at Queen & Augusta instead of
Lam's, and the keys' pin stands on the Queen & Bathurst north-west corner (three of Lam's pins in one spot was a
pile-up).

**Batch 3 · Chase and ride (built).** Sign-off sample: https://claude.ai/artifact/199HSj9p9rapaRBVSmFzLL; the product owner signed
it off with the recommended picks ("Yes, build batch 3"). The raccoon's chase now drives any animal (`chases.ts`:
route, speed, spots, hold words; `world/Critter.tsx` draws the raccoon, the squirrel or the puppy). The squirrel
runs three trees on the Osgoode Hall lawn (drawn by the game; the lawn's own aren't in the open data) and is held
under the third. The puppy runs laps of the north sidewalk east of Spadina while you come at it (within 6 m), and
comes back if you stop within 16 m, crouch on the hold pad and keep still; moving or letting go and it bolts again.
Return the bike hands you a Bike Share bike; the docks by John and by Osgoode read Full and turn it away, the one by
Spadina reads 4 free (made-up fullness: the game has the real docks, not their live counts). Save the cat: an orange
tabby on a porch roof on Wolseley St; flick up from the pad towards her and each treat that reaches her brings her a
hop down (roof edge, porch post, sidewalk); a toss that goes wide says which way. Shovel: the westbound Augusta stop
under half-metre cells of snow; drag across the street view to scrape (along the whole drag, so a quick swipe
works), 85 % clear to finish, a minute before the plow (late still counts, fewer Thanks). Wolseley St opened: a third
playable rectangle up Bathurst to Wolseley and east past Ace Lane (`import-block.mjs` REGIONS; the houses there moved
from context to playable; re-baked). The street-life import wasn't re-run (it re-downloads), so Wolseley has houses
and porches but no new bins or signs.

### Step 2 detail

**Block:** Queen St W from Bathurst to Augusta (about 360 m), with Ace Lane behind the north side and Rush Lane
behind the south side (the raccoon chase in Step 3). Playable area 440 × 144 m; the blocks around it are drawn but
not walkable; downtown towers and the CN Tower sit on the skyline at their true size as seen from Queen.

**Data** (`scripts/import-block.mjs` → `src/game/data/queen-west.json`, 72 KB gzipped):
footprints and heights from the City of Toronto 3D Massing 2025 (mostly lidar heights); streets, laneways, streetcar
tracks and parks from OpenStreetMap. Local frame: origin at Queen & Bathurst, rotated 15.6° so Queen runs along x.
Both sources are credited in Settings (ODbL and OGL-Toronto require it).

**Street life** (`scripts/import-street-life.mjs` → `src/game/data/street-life.json`): the block's real shops,
cafés and restaurants (OSM) and the City's street furniture where it actually stands: litter bins, transit
shelters, post-and-ring bike stands, poster columns, newspaper boxes (City of Toronto Street furniture datasets,
OGL-Toronto), plus bike-share docks, hydrants and traffic signals (OSM). Independent businesses keep their real name
on the sign; chains get a plain description ("Pharmacy", "Grocery", "Coffee") and no name or logo; cannabis, vape,
liquor and adult venues are left as unlabelled shopfronts; vacant units say "For Lease". The City lists no benches on
this stretch, so benches come with the transit shelters and the café patio tables.

| Sub-step | What | Status |
|---|---|---|
| 2a · Real block, base look | Real footprints and heights, real streets, laneways and rails, skyline + CN Tower. Physics = convex pieces of each footprint; nav grid rasterises the real polygons. | **Built** |
| 2a+ · Realistic look (the product owner, after his phone test: "higher level of realistic, like the Hạ Long one" — game.thienban.vn) | Bright day by default with sun shadows that follow the player and filmic tone mapping; clouds. Facades with brick texture, white-framed windows, shopfronts with sign bands, cornices, gravel roofs; awnings on Queen/Bathurst frontages. Paved sidewalks to the building line, kerbs, textured asphalt, double-yellow centre and dashed lane lines, ladder crosswalks at every main-street intersection, grass yards. Leafy trees, parked cars (walk-around obstacles), people strolling the sidewalks. Settings → Graphics High/Low (Low: no shadows or people, resolution cap 1.25). Dusk/night kept as `?time=` previews. | **Built** — the product owner then defined realism as real places (next row) |
| 2a++ · Real places (the product owner: "realism here mean having actual store, attraction, benches, etc.") | 91 of the block's 96 real shops signed on their own facade (plain lettering, lit at night). Graffiti Alley (Rush Lane east of Portland) painted with original murals floor to roof. City street furniture at its real positions: 9 bins, 3 shelters with benches, 51 bike rings, a bike-share dock, 5 hydrants, traffic-signal poles at each signalised corner, café patio tables at the 5 cafés. Solid pieces block the player and feed the nav grid; bike rings don't. Laneways and main-street frontages paved, not lawn. | **Built — waiting on the product owner's check** |
| 2b · Detail pass (the product owner: "Yes, do 2b") | Bay-and-gable houses on the side streets: a steep painted gable per house, a canted two-storey bay, a porch, Victorian brick facades (5 terraces in the playable block on Wolseley, 35 around it); every other low building on a side street drawn as housing, not shops. Lam's Variety on the Queen & Bathurst north-east corner, signed on both street walls, with a fruit stand and an ice chest. 63 garages and about 490 m of board fence along the laneways (not in Graffiti Alley). A five-section streetcar waiting at the real westbound Bathurst stop; overhead wire above every track. Centre and lane lines now stop at intersections. | **Built — waiting on the product owner's check** |
| 2c · Real transit (the product owner: "per commute, I want real life level methods. like trams, subway, bus, exact lines"; then "Reach the subway") | Real routes, stops and vehicles from the TTC's published GTFS timetable data (City open data, monthly), with no operator logos. In the block per the Nov 2026 data: 501 Queen, 504 King (diverted onto Queen) and 511 Bathurst streetcars, night 301/304 cars and the 307 Bathurst bus. Nearest subway: Osgoode (Line 1) at Queen & University, 1.3 km east of spawn. | Split in three, below |
| 2c-1 · Reach University Ave | Playable street extended east from Augusta to University Ave (Osgoode station): 440 m → 1.54 km, 320 playable + 670 surrounding buildings, 277 real shops signed, City street furniture re-imported, test marker 4 at Osgoode. To keep it fast: all buildings batched per map tile with one facade-atlas material (dithered per-building fades instead of per-building meshes); buildings, furniture, trees, lamps and cars culled per tile in the fog; placement and pathfinding made to scale (load-time placement 2 s → 0.45 s; a 1.2 km path plans in about 11 ms). | **Built — waiting on the product owner's check** |
| 2c-2 · Getting around, the Hạ Long way (the product owner: "I think we can draw back a bit. See Ha Long…"; then "Yes, Hạ Long way") | Replaces the timetable plan. The Hạ Long game has no routes or schedules: generic traffic flows on the road graph (cars, taxis, motorbikes, buses with simple car-following), and players walk, summon a vehicle and drive it, or call a taxi. Here: **A** — ambient cars, taxis, cyclists, buses and streetcars on the real roads and tracks (streetcars on the rails, real route numbers on their signs, pausing at the real stops); **B** — hop on a streetcar and get off at any stop, a Bike Share bike from a real dock, call a taxi. | **A and B built — waiting on the product owner's check** |
| 2c-3 · Osgoode station (the product owner: "Do Osgoode next") | The 4 real entrances (OSM) on the Queen & University corners; "Enter Osgoode station" takes you down to the real island platform under University Ave (OSM outline; a second walkable level with its own nav grid, colliders, camera floor). Line 1 trains run in both directions at Osgoode's real departure times (TTC GTFS, Toronto time) — roll in, doors open 25 s, leave; the banner shows the next train each way. Board → ride to the next station (St Andrew / St Patrick) → an arrival card (St Andrew: "the PATH starts here — Phase 1") → ride back. Stairs at each end exit to the nearest entrance. | **Built — waiting on the product owner's check** |

### Phase 1 plan — the PATH (started 2026-11-19; the product owner picked P1-1 first)

The product owner: "start Phase 1, the PATH". Data: OpenStreetMap has the PATH mapped — about 19 km of underground walkways
(774 ways around Union, King, Queen, St Andrew and the Eaton Centre) with their levels (-1, -2), stairs and
entrances up to the street, named concourses ("PATH Main Route", "Bay Concourse", "York Concourse", "St. Andrew
Station Concourse"…). The City's Pedestrian Network is street-level only (no PATH).

Measured 2026-11-19 on a real GPU (M4 Pro, phone-sized viewport, also with the CPU slowed 4×): this game is ready
in 4.7 s (6.1 s slowed), 1.3 MB in 3 files, 60 fps; the Hạ Long game streams ~9 MB in ~250 files and also runs at
60 fps. The "struggle" in the numbers above is the GPU-less CI runners (software rendering, 0–3 fps), not the
game. What will hurt as the world grows is start-up: everything is built in the browser from one JSON at load
(solved by P1-0's tiles, below).
Hạ Long streams its world in chunks (near chunks in detail, far ones merged into one simplified mesh).

| Step | What | Acceptance |
|---|---|---|
| P1-0 · Streaming tiles — **done, merged 2026-11-20 (PR #4)** (the product owner, 2026-11-19: "tiles first", as P1-2's first slice) | The importers bake per-tile files (buildings, roads, props, decals) ahead of time; the game loads only the tiles around the player and drops far ones. Start-up stops growing with the map. | Ready time and memory flat when the map doubles; no pop-in inside the fog |
| P1-1 · St Andrew + the first PATH — **built, on production** | Ride Line 1 one stop to St Andrew for real: its platform and concourse, then the PATH from St Andrew to Union (Royal Bank Plaza, TD Centre, the Union concourses) from OSM, with its real shops and food courts on their levels, and the stairs and doors up to King, York, Bay and Front | Walk St Andrew → Union underground; come up at a real exit (exits are signed; coming up waits for P1-2's streets) |
| P1-2 · The streets above (the product owner, 2026-11-20: "University to Bay"; plan approved 2026-11-21) — **done: 2a streets (PR #5) and 2b exits (PR #6) merged 2026-11-21** | Downtown street tiles over the PATH, University → Bay and Queen → Front (57 of the 86 PATH exits), in two PRs: **2a** the streets, **2b** the exits work both ways | Every PATH exit in the slice lands on a modelled street |
| P1-3 · Getting around the PATH (the product owner, 2026-11-21: "P1-3 wayfinding", plan approved with plain navy signs, tower names, street routing later) — **done: 3a routes and map (PR #7), 3b signs (PR #8), 3c Union connected (PR #9), merged 2026-11-21** | Wayfinding like the real one: signs to exits and towers, the map showing both levels, tap-to-walk across levels (stairs and escalators) | Tap a destination on the other level and walk there |
| P1-4 · More of the network, more City missions, accounts — **plan approved 2026-11-27; 4a (PR #20) and 4b (PR #21) merged 2026-11-28, 4c built; 4d dropped (the product owner, 2026-11-28: finish 4c, then stop)** | Streets John → Yonge with the rest of the connected PATH, Union and King on Line 1, Nathan Phillips Square, the fogged map | Every connected PATH exit John → Yonge comes up on a modelled street; ride Line 1 to King |

#### P1-4 plan (approved 2026-11-27)

Plan with wireframes, a fogged-map sample and the decisions: https://claude.ai/artifact/5aqzYoKZh4qXUHWsK7UoZ8.
The product owner approved it with all six picks ("Approve my picks"): east to Yonge, west to John and Nathan Phillips Square;
Union and King as real Line 1 stations; progress on the phone, accounts in Phase 2 as the pitch says; the pitch's
named missions now, the three weather missions later; the fogged map in P1-4; map work first.

- **The pitch's Phase 1** is "about 3 × 3 km, fogged map, ten City missions, live weather, runs well on phones";
  accounts are in its Phase 2 (the phone app).
- **Sized from OSM (2026-11-21):** the connected PATH network is 12.3 km; the game has 9.7 km. Not imported yet:
  1.25 km under today's streets (Queen → Adelaide), 1.2 km east of Bay (Scotia Plaza, Commerce Court, King
  station), 0.2 km towards City Hall. 24 of the 86 imported exits come up west of University (12) or east of Bay
  (12), where there's no street yet. The Eaton Centre (2.4 km, 179 shops) is a separate piece in OSM (an 18.6 m gap
  under Queen at Yonge); the PATH south of Union isn't connected.
- **Since the plan was written,** mission batches 1 and 2 shipped three of its four missions (Show the way covers
  the tourist, Late for the streetcar and A lost mitten are built), missions already come out by clock, weekday and
  weather, and Thanks are kept on the phone. So the build order is now:
  - **4a** streets John → Yonge, Queen → Front, and the PATH importer widened north and east;
  - **4b** Union and King as Line 1 stations;
  - **4c** Nathan Phillips Square, with Feed the pigeons there (lunchtime, dry days) as a mission in the table;
  - **4d** the fogged map, kept on the phone beside the Thanks. **Dropped** (the product owner, 2026-11-28: "Finish 4c, then stop").
- **With the batches:** 4a–4c re-bake the world, as batch 3 (PR #18, opens Wolseley St) does, so each is rebased and
  re-baked on whatever merged first.
- **4a · John → Yonge (built):** the downtown rectangle is now John St → Yonge St (x 1060–2140), Queen → Front,
  re-imported from City 3D Massing 2025 and OSM of 2026-11-27: 1,136 playable buildings (was 764), 856 shops (was
  597; 42 more chain names, street and PATH, shown by what they sell), City furniture and the streetcar stops out to Yonge
  (King St at John, Bay and Yonge; King station). The PATH importer's box widens north and east and keeps only what
  lies under the playable streets in the game's frame (`KEEP`: no aquarium tunnels south-west of Front, no Eaton
  Centre north of Queen, no Osgoode platform); `path.ts` builds the floors from John to Yonge, Queen to Union (was
  University to Bay, south of Richmond to Union). Of the 117 exits that come up in the playable area: 108 doors both ways
  (was 54), 4 share a door, 2 in pieces OSM doesn't connect, 3 past the PATH built. Towers 26 → 51 (shop,
  broadcaster and company names on buildings skipped), junction signs 106 → 160. "Where to?" from King station
  reaches St Andrew, Union and Metro Hall. Measured (headless, software GL, phone viewport, 3 runs each, against
  `main` @ 1e363c9): ready 6.75 s vs 6.45 s (+4.6 %), heap after GC 67 MB vs 65 MB; the bundle +33 KB gzipped (nav
  grid 71 KB, index 96 KB). Building the PATH on first going underground: 87 ms vs 43 ms on an M4 Pro, 2,459 rock
  colliders vs 1,370; to check on a phone (if it hitches, mount only the rock near the player).
- **4b · Union and King (built):** Line 1 now stops at four stations, Osgoode → St Andrew → Union → King, each at its
  real departures (TTC GTFS of 2026-11-01, `import-subway.mjs`: departures and the stations after each, by the way the
  trip runs round the U). One platform model for all four (`subway.ts`): the frame comes from OSM's platform outlines
  (one island, or two side platforms drawn as an island between them), its long axis pointed the way a Finch-bound
  train runs, so Union faces east and King north; Osgoode and St Andrew come out as before to the centimetre. King's
  platform is at St Andrew's depth with stairs at both ends up into the concourse; Union's is a floor further down,
  with one stairway up from the middle of the platform into the lower-level concourse OSM maps over it. Platform
  signs use each platform's own word ("Northbound · to Finch" at King; "Trains to Finch" at Union, whose two platforms
  are both "Northbound" in GTFS). A ride goes one stop at a time: the train pulls in on time and you're on the
  platform beside it, doors open, so "Board" again carries on. Osgoode → King took 3 min 56 s at 5 pm on a Saturday;
  then up into the PATH at King, "Where to?" → Exit · King St E (50 m), and up onto King St E. "Where to?" and the
  junction signs list all three PATH stations (`Union · Line 1` replaces the plain `Union`, a walkway spot);
  the status line gives the distance to each.
- **4c · Nathan Phillips Square (built):** a fourth playable rectangle north of Queen, University → Bay, up to
  Hagerman St behind City Hall (`import-block.mjs`), with a backdrop rectangle behind City Hall. `import-square.mjs` →
  `data/square.json` from OSM: the square's outline (paved edge to edge), its six lawns, the pool OSM tags as the
  rink, the three arches across it, and 47 real benches, each facing the pool or the square. The pool is water, or
  ice with white boards from December to mid-March (`world/Square.tsx`); the arches are 9 m parabolas; the pool and
  the arches' feet are solid. City Hall is the massing data's own building. The PATH importer and `path.ts` reach
  under the square to City Hall: its stairs up are a door named for the building ("Toronto City Hall"). Unnamed exits
  inside a named building now take that name everywhere (First Canadian Place, Scotia Plaza, Royal Bank Plaza…),
  instead of the nearest street. Exits: 109 doors, 4 share one, 2 in pieces OSM doesn't connect, 5 past the PATH
  built (2 of them City Hall's parking stairs). Parked cars are seeded per street, so opening more map no longer
  moves the cars on streets already open. **Feed the pigeons** (mission 21, `chores.ts` flock rules,
  `world/Pigeons.tsx`): nine pigeons on and around a real bench south of the pool, the senior waiting beside it. Flick
  from the pad to toss crumbs (up the screen is ahead, a longer flick goes further, 3–9 m); crumbs any pigeon can see
  (11 m) draw the whole flock, which pecks them up and walks or flies home. Keep the bench clear 5 s and the senior
  sits down (+15 Thanks). A toss into the pool or out of their sight says so. "Nathan Phillips Square" is a taxi stop.

#### P1-1 detail

- **Data:** `scripts/import-path.mjs` → `data/path.json` from OSM (bbox King & University → Union): corridors by level
  with their mapped widths (3.5 m at least), stairs between levels, 86 exits named after the nearest street (59 of
  them; the rest go up into tower lobbies and say "Exit"), and 196 shops, cafés and food counters on their level.
  Same shop rules as the street: chains (brand-tagged, or on the importer's list) are shown by what they sell
  ("Coffee", "Burgers", "Pharmacy"); no cannabis, vape or liquor shops; no transit operators' names.
  `import-subway.mjs` now also writes St Andrew's GTFS departures.
- **Floors:** `path.ts` rasterises each floor (-1 at 6 m down, -2 at 12 m) into 1 m cells, then builds from the
  raster: a nav grid (cells a wall away from rock), merged floor/ceiling rectangles, wall runs, and rock blocks for
  the colliders (~1,330 boxes). Only the floor the player is on is drawn (`world/Path.tsx`): terrazzo floor, lit
  ceiling, tiled walls; shops get a glass front and a name band on the nearest free wall.
- **Stations:** `subway.ts` builds a station frame from any platform outline, so Osgoode and St Andrew share one
  model (platform, trains, timetable). St Andrew's south stairs come up into the concourse; the north end has no
  mapped concourse above it.
- **The ride:** boarding southbound at Osgoode, the ride lasts as long as the real trip (about a minute: the same
  train is due at St Andrew then, from GTFS) and ends on St Andrew's platform beside it. Northbound from St Andrew
  comes back to Osgoode the same way. Trains to stations the game doesn't have yet (Union, St Patrick) end in the
  overlay with a ride back.
- **Levels:** `street`, `osgoode`, `standrew`, `path` (-1), `pathLower` (-2), each with its own floor height, ceiling
  and nav grid. The HUD's banner names the part of the PATH you're in (nearest named concourse or promenade) and how
  far St Andrew and Union are.
- **Not yet:** exits outside P1-2's slice are signs; Union's Line 1 platform isn't a station yet; a few
  mapped corridor pieces that OSM doesn't connect stay unreachable; tap-to-walk works on one floor at a time (P1-3).

#### P1-2 detail (the streets above)

- **Area:** a second playable rectangle, University → Bay and Queen → Front, joined to Queen West at Queen &
  University (the product owner chose University to Bay; it runs up to Queen, not just Adelaide, so Osgoode connects). The
  playable area is now a union of rectangles (`regions` in the data, `src/game/regions.ts`): the importers, the nav
  grid (the bounding box's parts outside the area are obstacles), the invisible walls (along the outline) and
  traffic all follow it. A building counts as playable (solid) if any of it is inside the area.
- **2a, the streets (merged, PR #5):** City 3D Massing + OSM re-imported (OSM box widened east to Yonge): 764 playable
  buildings (373 of them downtown, 79 over 100 m), 945 around them; 625 streets; 597 shops (271 downtown) with the
  same rules (more chains shown by what they sell; Via Rail removed as a transit operator); City furniture, King's
  streetcar stops. No bay-and-gable houses downtown. Lamps and trees on the primary streets too (University).
  Test marker 5 on Front across from Union Station. The HUD chip names the street you're on.
- **Long walks** plan in two passes (`tiledNav.ts`): a coarse 4 m grid first, then the real grid inside a corridor
  around the coarse route, aiming along it. Downtown's big blocks made a plain search flood: 459 ms for the 2 km
  walk from the start to Union; now 12–20 ms, routes no longer.
- **Far towers:** downtown's towers are a kilometre and more from Queen West, past the tiles streamed in; tall
  blocks (35 m+) have plain stand-ins (`world/FarTowers.tsx`, the skyline's look) drawn while their tile isn't. The
  far skyline is laid out around the middle of the whole drawn area.
- **Per-tile reach:** each tile has its own reach (Union Station's train shed reaches 213 m out of its tile), so one
  long footprint doesn't widen every tile's draw radius.
- **Walks wait for traffic:** a tap-to-walk blocked by a vehicle (cars queued at a light across a side street) waits
  for it, up to 30 s, instead of giving up (more cars now: 54 on High, 22 on Low, for the bigger map).
- **Measured:** start-up at Queen West 5.8 s / 66 MB heap vs `main` 5.3–5.6 s / 63 MB (headless, software GL), for
  a map about 1.5× the size.
- **2b, the exits (merged, PR #6):** every PATH exit whose top is on the playable street and that can be reached
  underground is a door both ways: 49 doors for 51 exits (two share one). Underground, standing by an exit offers
  "Up to King St W"; on the street, a free-standing "PATH" sign (plain lettering, no logo) stands by each door and
  standing there offers "Down to the PATH". The bake works the doors out (`bake.ts` pathDoors): the street door is
  the first walkable spot from the exit's mapped top towards the street it's named after (many come up inside tower
  lobbies, up to 70 m in), and the PATH end has to connect to St Andrew across the stairs. Of the 62 exits in the
  slice, 8 are in corridor pieces OSM doesn't connect and 3 lie past the PATH built so far: no way to them
  underground, so no door (`bake.test.ts` accounts for every one).
- **Camera fixes found on the way:** the camera now applies its floor and ceiling limits before checking for walls
  (underground, the full distance was above the ceiling, clear of everything, while the spot under it was in the
  rock: at a dead-end exit the camera sat in the rock looking at the sky). Through a door it turns to look back at
  the player from the open side. The PATH's floors have solid rock round their edges. Off-screen marker pills that
  can't find room by sliding now take the nearest free spot on any edge (with five markers they could overlap).

#### P1-3 detail (getting around the PATH)

Plan with wireframes, approved 2026-11-21: https://claude.ai/artifact/FmWZQ67BTwD2pvwdQ8gEKE (the product owner's picks: plain
navy signs, real tower names in plain text, "Where to?" from the street later).

- **3a, routes and the map (merged, PR #7):** `route.ts` plans a walk across the PATH's two levels: the stairs that make
  it shortest (the best three by straight line, walked for real), as legs the player walks one after another,
  taking the stairs at the end of each ("Stairs down to Bay St Promenade" on screen). The map view underground
  shows the other level as a blue plan over this one and both levels' stairs in yellow; two chips ("Concourse",
  "Lower level") pick the level a tap walks to. "Where to?" underground lists Union, St Andrew · Line 1 (walks to
  its stairs and takes them down to the platform) and each exit's nearest door, nearest first with distances on
  foot (one Dijkstra flood per level, across the stairs).
- **3b, the signs (merged, PR #8):** 64 overhead signs at the concourse's junctions (where three or more mapped
  corridors meet), plain navy like the street "PATH" signs: up to three lines (the nearer station, the nearest
  exit, the nearest tower), each arrow from the first leg of the real walk and each distance its length. Baked
  (`bake.ts` pathSigns); double-sided, each face's arrows for someone facing it; hung across the corridor that runs
  straight through; not drawn within 1.6 m of the camera. Towers: `scripts/import-towers.mjs` → `towers.json`
  (OSM's named buildings; a complex's parts under one name), and the bake keeps the 24 with connected walkway within
  45 m of their middle (Royal Bank Plaza, First Canadian Place, Commerce Court, Brookfield Place, the TD towers…);
  they join "Where to?".
- **Union connected (3c, merged, PR #9):** Union's concourses south of Front St weren't connected to the rest of the PATH. Two
  causes in the import: Union's Line 1 platforms are now tagged level -3, beneath the -2 subway concourse, and the
  importer cut 6 m of walkway out around every platform on the lower floor, which erased the concourse over them;
  and the -1/-2 changes there are drawn as one walkway each side of a shared point (steps tagged on one level).
  The importer keeps each platform's level (only same-level platforms are cut out) and adds stairs where a -1 and a
  -2 walkway meet end-on. With today's OSM: 58 of the 62 exits in the slice come up on the street (was 51), 26
  towers, 106 signs (11 on the lower level); "Union" walks down to the subway concourse over its platform.

#### P1-0 detail (streaming tiles)

Before: `main` @ d0e296e, headless Chromium, software GPU, phone viewport: ready in 5.3 s, JS heap 80 MB.
Shader compiles (2.8 s, far less on a real GPU) and painting the facade atlas (1 s) don't grow with the map;
placement and the nav grid (~0.7 s) did, and so did geometry, colliders and the nav grid's memory (one dense grid,
~15 MB for Queen West; over Queen West plus downtown it would have passed 100 MB).

- **Bake at build time** (`npm run bake` → `scripts/bake-world.mjs`, `src/game/bake.ts`): today's load-time
  placement (`place.ts`: houses, shop signs, City furniture, lamps, trees, parked cars, nav obstacles) runs once
  with the game's own code. It writes the map-wide part (streets, tracks, parks, skyline, bike docks, signals, the
  tile list) and the nav grid to `src/game/data/world/` (in the bundle), and one file per 128 m tile (buildings
  with house shapes, signs, murals, awnings, props, collider prisms) to `public/world/<version>/`. The version
  is a hash of the tiles, so a page loaded before a deploy never mixes bakes. `bake.test.ts` fails if the
  committed bake is out of date with the importers.
- **Load what's near** (`world/tiles.ts`): the start's tiles are fetched as the game loads, and the game starts
  once every tile within the fog is drawn and every tile near the player is solid (the player isn't mounted before
  then). Walking, the next tiles come in one per pass; a jump (back up from the subway, a ride's end) rebuilds the
  view at once. Tiles past ~880 m are dropped and their geometry disposed. Colliders only for tiles within ~190 m.
  A tile that won't load is retried with backoff, and the HUD says "Map not loading · retrying".
- **Ground in chunks** (`world/Ground.tsx`): streets, sidewalks, markings, rails and parks are built per 2 × 2
  tiles from the stretches of street near each chunk, clipped to its square (1–2 ms a chunk). The lawn follows
  the camera.
- **Nav across tiles** (`tiledNav.ts`): the street's grid is stored per tile (run-length encoded, decoded when
  first used, at most 64 kept); A* allocates working memory only for the tiles it reaches. Routes prefer cells a
  full clearance from walls, so straight legs are checked against the grid alone: a 1.24 km walk plans in about
  11 ms (same as before) and no leg comes within the player's radius of a wall (checked against exact outlines).
- **Result:** ready 4.9 s, heap 63 MB (from 5.3 s and 80 MB). With a test map twice the size (Queen West plus a
  shifted copy, 348 tiles): ready 4.9 s, heap 62 MB, so start-up no longer grows with the map. Walking spawn →
  Osgoode, no tile within the fog was ever missing (sampled every 0.5 s). Screenshots at six spots match `main`
  (under 2 % of pixels differ, from traffic, people and the lawn's grass pattern). Draw calls are about 15 % up
  (per-tile signs and awnings), triangles about 20 % down (tiles beyond the fog aren't drawn).
- **Seen while testing, not caused by this:** on `main` too, a long tap-to-walk gave up when cars stood in a
  crossing (it re-planned once, then stopped). Fixed in P1-2 2a: a walk blocked by a vehicle waits (up to 30 s).

Phase 0 Step 3 (the three missions, live weather, day/night): the product owner chose 2026-11-21 to run it alongside P1-4; its
plan is under "Step 3 plan (proposed)" above.

## Stack

- Vite + TypeScript + React 19.
- @react-three/fiber (Three.js) for rendering; @react-three/rapier for physics.
  The character is a **kinematic character controller** (Rapier `KinematicCharacterController`):
  it slides along walls and steps up kerbs and never clips through geometry.
- HUD is plain HTML/CSS over the canvas. No UI framework.
- Capacitor-ready: relative asset paths (`base: './'`), no server rendering, no browser-only APIs
  without a fallback. Settings use `localStorage` behind try/catch (swap for Capacitor Preferences later).

## Controls spec (the core of Phase 0)

1. **Tap-to-walk is the default.** Tap the street and the character pathfinds there (A* on a 0.5 m nav grid
   built from the same obstacle data as the physics colliders). Tap a marker and it walks over and opens the
   mission card. Markers have a 44 px screen-space hit radius, so a thumb doesn't have to land on the sprite.
   Tapping a building walks to the nearest reachable point in front of it. One thumb, works in portrait.
   Markers off screen show as tappable pills at the screen edge (direction + distance); they stay in the upper
   part of the screen, out of the bottom 42 % thumb zone, so a joystick or look drag never starts on one.
2. **Optional floating joystick.** It appears wherever the left thumb lands in the left half, once the thumb
   has moved 8 px (a quick tap there still walks). Small dead zone (12 %); push past 85 % to run. Can be
   turned off in Settings.
3. **Camera follows on its own.** It eases behind the direction of travel (joystick: forward motion only, so
   strafing never spins the camera into a circle). It pulls in when its spot would be inside a wall and fades
   buildings that block the view instead of clipping through them. Dragging the other half looks around (a swipe
   across half a phone turns it about 125°); it stays where you leave it, the tilt levels off about 2 s after
   release, and walking swings the view behind you again. Pinch zooms continuously from street view (5.5 m) to an
   overhead map view (90 m). The Map button does the same with one finger (WCAG 2.5.1 single-pointer alternative).
4. **Mini-games** (Step 3) use one gesture each — drag to scrape, flick to toss, hold to coax — with a
   ghost-hand hint the first time. No virtual buttons. Step 1 uses the same ghost-hand pattern for the
   first "tap the street to walk" hint.
5. **Never disable page zoom.** No `user-scalable=no` or `maximum-scale` (the reference game does both; it fails
   WCAG 1.4.4). `touch-action: none` on the game canvas only. Overscroll and pull-to-refresh blocked with
   `overscroll-behavior: none`. Controls stay at least 24 px from screen edges so they don't trigger swipe-back.
6. **Thumb zones.** Actions in the bottom corners; mission card is a bottom sheet in portrait; nothing
   important at top centre.
7. **Performance.** Under 50 ms from input to motion; 60 fps target on a mid-range Android; dynamic resolution
   steps the pixel ratio down when fps drops below 50 and back up when it holds 58+; input is never blocked
   while content loads.
8. **Vehicles** (Step 2): riding the streetcar auto-steers along the tracks; the player controls speed only.
9. **Desktop:** WASD / arrows to move (Shift to walk slowly), click-to-walk, drag to look, wheel to zoom,
   M toggles the map, Esc closes the card.
10. **Settings:** left-handed mirror (joystick and look swap halves, the Map button moves to the left corner),
    reduce motion (no camera auto-follow, instant camera moves, no marker bob; defaults to the OS setting),
    text size (S / M / L), joystick on/off, performance overlay.

## Release gate

- Repo `ontariostartupstudio/sidequest-toronto`, git-linked to Vercel project `sidequest-toronto` in team
  `on-startup-studio` (production branch `main`). Every PR gets its own public preview. Previews send
  `X-Robots-Tag: noindex`.
- **Where players play:** `https://game.livesoft.ca/sidequest-toronto/` is a hand-written landing page (livesoftca
  `public/sidequest-toronto/index.html`, clip.mp4 cut from the promo). The game is at `.../sidequest-toronto/play/`, a copy of this repo's `dist/` (without
  `404.html`, `robots.txt`, `sitemap.xml`) in `ontariostartupstudio/livesoftca` under `public/sidequest-toronto/play/`,
  with its test `test/seo/sidequest-toronto.test.ts`. **A merge here does not reach players by itself:** rebuild,
  re-copy into livesoftca and merge a PR there. Vercel's production alias `sidequest-toronto-eight.vercel.app`
  only 308s to the landing page; every Vercel host sends noindex.
- **CI on every push/PR** (`.github/workflows/ci.yml`): typecheck, unit tests (nav grid, A*, gesture classifier),
  production build.
- **Preview smoke** (`.github/workflows/preview-smoke.yml`): when Vercel reports a successful deployment,
  Playwright opens the preview (desktop + Android-sized touch), waits for the scene, walks to a marker with
  scripted input (a real tap on the marker's screen position, plus WASD on desktop), checks the mission card
  opens, checks the viewport meta never disables zoom, fails on console errors, and logs fps and
  input-to-motion latency to the job summary. CI fps is software-rendered and is logged, not gated.
- `/code-review` on the branch before opening any PR. Every review comment fixed or answered before merge.

## Acceptance gates for Phase 0 (playtest)

Checklist: [`docs/playtest-checklist.md`](docs/playtest-checklist.md). Five first-time players, on their own phones:

- Reach a marker 50 m away in under 15 s with no instructions.
- Zero "camera stuck in a wall" moments.
- 4 of 5 finish all three missions unaided (Step 3).
- 50+ fps on a 3-year-old Android (performance overlay in Settings).

## Guardrails

- No real brand logos (TTC, PRESTO, chains). Real place names are fine: independent shops keep their names, chains
  are shown by what they sell.
- Real people and teams may appear by name (the product owner, 2026-12-08: "Real names"), only in kind,
  light-hearted, made-up situations, never with a logo, and with the fan-made disclaimer in Settings and the README.
  No voice that imitates a real person.
- English only.

## Known limits

1. The repo has been public since 2026-12-08, so GitHub can now enforce required checks (CI `check`, Preview `smoke`)
   on `main`; that branch rule isn't turned on yet, so "can't merge red" is still by convention.
2. The preview smoke job is pinned to `ubuntu-24.04`: `ubuntu-latest` is 26.04, which Playwright 1.56 can't install
   browsers on. Unpin when Playwright is upgraded.
3. CI fps is software-rendered (about 6 fps in GitHub Actions), so it is logged, not gated. Real fps comes from phones.
4. Lam's Variety (the Step 3 mission store) stands on the Queen & Bathurst north-east corner in place of the real
   shop there ("Convenience Canada"); it is the one fictional storefront on the block.
5. Tap-to-walk paths still run down the carriageway: the street nav has no road cost, so a long walk along Queen
   (the Raccoon heist pill from spawn, for one) goes straight down the streetcar tracks. Until 2026-12-20 that
   deadlocked: the streetcar stopped for the player in its lane, the player's walk waited for the vehicle in its
   way, and after ~40 s the walk gave up with no message (3 of 3 in review, right at spawn, not only near McCaul).
   Now a vehicle stopped for the player is never waited for: the player steps out of its lane, lets it pass and walks
   on (`giveWay.ts`, test `giveWay.test.ts`), and a walk that still can't get through says "Can't get through here.
   Try another way". Left: walks in the road look odd and stop traffic; the real fix is a carriageway cost in the nav
   bake (`bake.ts` / `tiledNav.ts`) so routes keep to sidewalks and cross at crosswalks.
6. A tap from Queen to Wolseley St costs one slow path search (about 30 ms on a laptop, so roughly three times that
   on a phone). The coarse grid (4 m cells) counts the fenced back yards behind the Wolseley houses as a way
   through, the corridor search along that route finds none, and the whole-map search runs. The fix is coarse cells
   that know which of their parts connect (a flood fill per cell at bake time). The nav test allows that one walk
   40 ms instead of 30.

7. **Found in the 2026-12-08 simulator playtest (iPhone 17): the animal you're after is hard to find.** In Save the
   cat the camera never frames the cat, so "flick up towards her" can't be followed; only blind flicks to the right
   worked (1 in 3). In the Raccoon heist the raccoon is small and dark at night, and neither the street nor the Map
   view marks it: the banner's distance ("Hiding · 58 m") is the only clue. Fix before the five-player playtest: an
   on-screen pointer to the animal (and frame the cat when the flick pad shows). Walk to the nearest mission: 41 s
   (gate 45 s); drag-to-look, pinch and the Map/Street toggle all passed.
   **Built in PR #24 (merged 2026-12-08):** an arrow over the animal (or cat, or toque) drawn through walls, an edge
   pill that points the way and walks you there, and the camera framing the cat at the porch. Not yet re-checked on a
   phone.
8. Fixed in PR #25: the sky smoke test now sets and reads the clock in one call and allows the
   minute to tick ("10:01 pm" failed it once under load).
9. Fixed in PR #25: nothing a Find it or delivery drew showed underground (the lost thing, the
   ring, the parcel, the waiting people were in the street-only group), so the PATH's pigeon, phone, lunch and
   busker missions had nothing to see; the pigeon is now drawn as a pigeon. Critters in general are small on a phone.
10. Fixed in PR #25: with a mission on, the PATH/ride banner joins the top stack under the objective line.
    Fixed in the 2026-12-20 sweep: with a mission on, a toast joins the top stack under the objective line (on
    phones it used to land on the line and its close button).

## Post-launch ideas (not scheduled)

Picked up from [PHỐ CÓ HẸN](https://www.spawn.co/@lukasgame/pho-co-hen), a browser life sim of Hà Nội's Old
Quarter (the product owner, 2026-11-23: "Yes, add them"). Each needs its own plan and the product owner's sign-off before it's built.

1. **Real-place photo spots.** A few landmarks on the map (Osgoode Hall, a PATH junction, a Queen West corner) get a
   marked spot. The player takes an in-game photo, then sees it beside a photo of the real place. Ours is the real
   map, so this shows it off. Needs our own or openly licensed real photos.
2. **An early reward that also brings friends.** The first finished mission gives a shareable card (the mission,
   the street, the time and weather it was done in) with a link back to the game. This is the invite loop, with no
   accounts needed.
3. **Never an empty street.** Whenever a player arrives, there is something to do. Weather and the clock change
   *which* missions show up, never whether any do. Worth checking against Step 3's missions before launch, not only
   after.
4. **A sit-down game at a real public spot.** For example, a chess table in a park or square: sit, play a short
   game, and a second player who sits down plays you. This belongs with Phase 4's crews, once there are other
   players to meet.
5. **Missions players make themselves** (the product owner, 2026-11-26: "just like roblox", then "Yes, add it"). Every mission
   is already data (a type, pins on the real map, who posted it, the card's words, when it's out, the Thanks), so a
   maker is four steps: pick a type (Show the way, Delivery, Find it), drop the pins, write the card, pick when it's
   out. Two stages. **Share by link first:** made on the phone and sent as a link only the people who get it can play,
   so there is no public board to moderate and no accounts needed, and it shows whether people make missions at all.
   **A public board later:** needs accounts (P1-4), reporting, and moderation of what people write, because missions
   sit on real streets: personal details, harassment aimed at a real address, and fake missions in a real business's
   name are the risks. Best after the three mission batches.

## Measured so far (local, headless Chromium, software GL)

- 50 m laneway marker: reached in 10.6 s of game time from the tap (gate: under 15 s).
- Input to motion: 16–31 ms desktop (keys, click). In Android emulation 40–110 ms, of which all but a few ms is
  the emulator's own touch-dispatch delay (event timestamp → handler); the game reacts on the next frame.
  Real-phone numbers come from Settings → Performance during the playtest.
- Step 2a (real block): Rush Lane walk 8.8 s of game time (iPhone Simulator and Playwright). Scene ≈ 34k triangles,
  ~100 draw calls. Headless software-GL fps 40–47 locally, 2–6 on GitHub's runners (no GPU; logged, not gated).
  Real-phone fps still to measure (Settings → Performance) — it decides whether 2b needs a lighter context ring.
- Step 2a++ (real places), headless software GL, same machine, old vs new production build: Graphics Low 18 → 16
  fps, High 14 → 11 fps, ≈ 99k triangles (+12k), +10 draw calls, start-up +1 s (the sign-and-mural texture upload
  in software GL; tens of ms on a phone GPU). The first push timed out the preview smoke check on GitHub's runner
  (0 fps there): per-building sign layers cost 47 draw calls (now one merged mesh, one texture, one call) and the
  wider paved frontages made 8× anisotropic ground filtering expensive (now 4× on High, 1× on Low).
- Step 2b, same method, previous build (c80445e) vs new: Low 17 → 15–16 fps, High 12 → 11, ≈ 108k triangles (+9k),
  +31 draw calls (furniture now split into 64 m tiles so tiles behind the camera are culled — the first try drew all
  300 garage/fence instances every frame and cost 3 fps). Placement at load ≈ 275 ms on this Mac (was 146).
  Preview smoke limits raised (test 180 s, laneway walk 150 s, job 25 min): GitHub's runners render in software at
  1–2 fps and the laneway walk had reached 102 s of its 120 s. The gates themselves are in game time and unchanged.
- Step 2c-1 (1.54 km street), same method, previous build (f9a5c03, 440 m) vs new: walking Queen at Low 17–22 → 14–21
  fps with the same triangle count (≈ 104k) and fewer draw calls (131 → 92); the spawn view looking down the whole
  street Low 15 → 11, High 11 → 8 (≈ 139k triangles: half a kilometre of Queen in view before the fog). Start-up
  ≈ +1 s in software GL (bigger nav grid, placement, atlas). Pathfinding is weighted A* (h × 1.05) plus string
  pulling: paths can be up to ~1 % longer than optimal and have a few more waypoints.
- Step 2c-2 A (traffic), previous build (bc398ba) vs new, same method: spawn view Low 11 → 11 fps, High 8 → 8; walking
  Low 13–20 → 16–18 fps; +14k triangles, +15–28 draw calls. One simulation step < 2 ms in unit tests (67 vehicles).
- Known follow-up: per-frame vector allocations in the player/camera loop (GC hitches risk on low-end Android) —
  the edge-pill layout is done; player/camera still to do.

## Log

- 2026-11-17 — Repo created; PLAN written; Step 1 grey-box feel prototype built. Added beyond the spec after a
  portrait check: tappable edge indicators for off-screen markers (the 50 m marker is off-screen at spawn in portrait).
  `/code-review` run on the branch: 7 findings fixed, 1 deferred (allocations). CLI preview deployed. Vercel Authentication
  turned off at the product owner's request so testers can open previews without a Vercel account (still noindexed); smoke checks
  pass against the public preview.
- 2026-11-17 — Moved to OSS's standard setup: repo transferred to `ontariostartupstudio`, Vercel project recreated in
  team `on-startup-studio` (git-linked, public noindexed previews, GitHub deployment events on so the preview smoke
  workflow fires). The temporary `oss-free` project was deleted.
- 2026-11-17 — the product owner's phone test (iOS, Messenger browser): a drag left a blue text-selection mark over the edge pills.
  Cause: only the canvas blocked selection, the HUD next to it didn't. Fixed at the page root (no selection, copy
  callout or tap flash anywhere); reproduced and confirmed fixed in the iOS Simulator; smoke test now fails if the
  HUD is selectable.
- 2026-11-17 — Edge pills moved out of the thumb zone (bottom 42 % of the screen): they keep to the upper band and
  spill onto the top edge instead of overlapping. Smoke test turns the camera a full circle and fails if a pill
  enters the thumb zone or two pills overlap. The product owner signed off on the Step 1 feel.
- 2026-11-17 — PR #1 merged (Step 1). Step 2a built: the real Queen & Bathurst → Augusta block from City massing +
  OSM, in the pitch's dusk style. Marker walks verified in the iOS Simulator (Rush Lane in 8.8 s). Skyline thinned to
  the 4 tallest towers per 0.75° of bearing (70k → 34k triangles) after a headless fps drop.
- 2026-11-17 — the product owner's phone test of 2a: "graphic was blinking" and "I want higher level of realistic — like the Hạ Long one".
  Blinking: the adaptive resolution oscillated (11 canvas resizes on a one-minute walk, now 3 at start-up then
  steady); building fades now hold 0.6 s. Look: rebuilt as a bright realistic-stylised day scene (see 2a+).
  Headless software-GL fps dropped (~27 vs ~47) with shadows and street life; added Graphics High/Low.
  Real-phone fps still to measure.
- 2026-11-18 — the product owner: "realism here mean having actual store, attraction, benches, etc." Built 2a++ from open data:
  real shop signs, Graffiti Alley murals, City street furniture at real positions (see Step 2 detail). Also fixed a
  pre-existing bug where the lawn plane showed through sidewalks as grass strips at low camera angles (one 2.4 km
  quad lost the depth test to a sidewalk 1 cm above it; now 4 cm below). `/code-review`: 9 findings, all fixed;
  new unit tests pin sign readability/overlap and furniture placement.
- 2026-11-18 — the product owner approved the real-places look ("Yes, do 2b"). Step 2b built (see Step 2 detail). Dev builds
  take `?at=x,z,yaw` to start anywhere for visual checks (ignored in production). `/code-review`: 5 findings, 3
  fixed (camera could enter the streetcar; gables over notched footprints; per-candidate array copies), 2 left with
  reasons. The product owner also asked for real transit ("trams, subway, bus, exact lines"): 2c re-scoped to TTC GTFS data,
  scope question open.
- 2026-11-18 — the product owner chose "Reach the subway": 2c split into 2c-1 (reach University Ave), 2c-2 (ride the real
  streetcars), 2c-3 (Osgoode station). 2c-1 built: City massing re-imported out to University (road widths now from
  OSM lane counts), buildings re-architected as tile batches with an atlas material and dithered fades, fog-distance
  culling, faster placement and pathfinding, chain list extended for the new shops. Dev builds expose
  `window.__scene`.
- 2026-11-18 — 2c-2 A built: ambient traffic (`traffic.ts`, `world/Traffic.tsx`) on the OSM road graph and tracks —
  40 cars, 10 taxis, 3 buses, 10 cyclists, 6 streetcars on High (about half on Low). Right-hand lanes, one-way streets
  from OSM (`oneway` added to the importer), each track's direction from which side of the street it's on, junction
  curves skipped; queues with a safe gap, red/green at signalised junctions (40 s cycle), stop for the player.
  Streetcars carry real route numbers and destinations (501 Neville Park / Humber on Queen, 510 on Spadina, 511 on
  Bathurst; from the TTC GTFS) and pause at the 14 real stops (`scripts/import-transit-stops.mjs` →
  `data/stops.json`). Vehicles near the player get pooled kinematic colliders. The parked 2b streetcar is gone.
  Known gaps: traffic-light heads don't change colour yet; tap-to-walk paths still cross the carriageway freely.
- 2026-11-18 — 2c-2 B built (`rides.ts`, HUD actions/banner/taxi sheet): **streetcar** — "Board 501 …" appears when
  a car is waiting at the stop you're at (from the kerb, across the lane) and has another stop on the map; ride with
  the camera pulled back, "Get off next stop" / "Get off here", out onto the sidewalk side. **Bike Share** — take a
  bike at any of the 5 real docks in the playable area, ride at about 2× running speed, dock it or lock it anywhere and
  come back to it. **Taxi** — "Call a taxi": one starts ~150 m up the road and drives to your kerb (about 12 s),
  "Where to?" lists the map's places, it drives the real streets there (shortest route, one-ways respected); leaves
  after a minute's wait or if you walk off. Riding: "Hold to go faster" runs your vehicle 4× (the controls spec's
  "speed only"). Road and track lines are now split wherever they share a point, so junctions connect; each stop is
  on its own street's track. Smoke test added for calling a taxi.
- 2026-11-19 — 2c-3 built: `scripts/import-subway.mjs` → `data/subway.json` (OSM entrances, platform, tracks; GTFS
  Osgoode departures by direction and day — 343/346 on weekdays — and the stations each way), `subway.ts` (station
  frame, trains by time), `world/Station.tsx` (entrances, platform hall, trains), levels in `runtime.ts` (`setLevel`,
  per-level nav grids — the PATH will be another underground level). The street is hidden while underground.
- 2026-11-19 — `/code-review` (high) over everything since 2b (2c-1, 2c-2, 2c-3): 6 findings, all fixed — traffic stopped
  for a player who was underground (jamming Queen & University), a taxi with no route to the chosen place drove off
  aimlessly with the rider, "Board" could pick a different streetcar than the one offered, "Ride back" set the player
  inside a platform column, a flaky 2 ms timing assertion, and per-frame allocations in the traffic step.
- 2026-11-19 — Preview smoke failed on desktop twice on slow runners (0 fps at full resolution). Cause: the adaptive
  resolution threw away any measuring window over 3 s (meant for hidden tabs), so below ~0.3 fps it never stepped
  down. Fixed: only hidden-tab windows are skipped. The same bug would have hit the slowest real phones.
- 2026-11-19 — P1-1 built (see P1-1 detail): ride Line 1 from Osgoode to St Andrew in real time, up into the PATH
  concourse, and walk to Union past the real shops and food courts, down to Union Market on the lower level. The
  first import left the network in pieces: OSM maps some flights as steps within one level, which the importer had
  dropped; they are walkway now. Fixed on the way: street walkers were placed with the current level's nav grid (a
  dev start underground crashed the street), and entering Osgoode put the player inside a platform column. On phones
  the ride banner now sits under the place chip instead of over it. Dev builds take `&level=` with `?at=` to start
  underground.
- 2026-11-19 — PR #2 (Step 2) merged into `main` on the product owner's go-ahead, with all checks green. PR #3 (P1-1) now targets `main`.
- 2026-11-19 — PR #3 (P1-1) merged into `main` on the product owner's go-ahead; production deploy passed the smoke workflow (10/10)
  and serves the ride to St Andrew and the PATH. Next: P1-2, proposed with streaming tiles (P1-0) as its first slice;
  waiting on the product owner's sign-off.
- 2026-11-20 — P1-0 built (see P1-0 detail): the street world is baked into 128 m tiles and streamed around the
  player; start-up 5.3 s → 4.9 s, heap 80 → 63 MB, both unchanged with a map twice the size. `/code-review`
  (high): 10 findings, all fixed (ground chunks rebuilt whole streets, a failing tile could hang loading, the
  player could move before colliders, jumps streamed back slowly, too small a margin for buildings overhanging
  their tile, unversioned tile files, per-pass scans, stale docs, a copied hash).
- 2026-11-20 — PR #4 (P1-0) merged into `main` on the product owner's go-ahead, all checks green and no open review comments;
  production passed the smoke checks (10/10) and serves the versioned tiles. Next: the rest of P1-2 (downtown
  streets), waiting on the product owner's choice of area and where Phase 0 Step 3 goes.
- 2026-11-21 — P1-2 2a built (see P1-2 detail): downtown University → Bay, Queen → Front is playable and joined to
  Queen West at Osgoode; 57 of the 86 PATH exits now sit on a modelled street. Long walks plan through a coarse
  corridor (2 km in 12–20 ms, was 459 ms); far towers stand in for downtown from Queen West; walks wait for
  traffic. `/code-review` (high): 8 findings, all fixed.
- 2026-11-21 — PR #5 (P1-2 2a) merged into `main` on the product owner's go-ahead, all checks green and no open review comments;
  production passed the smoke checks (10/10) and serves the downtown tiles. Next: P1-2 2b (PATH exits both ways).
- 2026-11-21 — P1-2 2b built (see P1-2 detail): the PATH's exits work both ways, 49 doors on the downtown streets
  with "PATH" signs; every exit reachable underground in the slice lands on a modelled street. `/code-review`
  (high): 5 findings, all fixed.
- 2026-11-21 — PR #6 (P1-2 2b) merged into `main` on the product owner's go-ahead, all checks green and no open review comments;
  production passed the smoke checks (10/10). P1-2 is done. Next: P1-3 (wayfinding across the PATH's levels), and
  the product owner's call on where Phase 0 Step 3 goes.
- 2026-11-21 — P1-3 plan approved (wireframes and a sign sample on a private page). 3a built: walks across the
  PATH's levels (the map's level chips, "Where to?"); `/code-review` (high): 5 findings, all fixed.
- 2026-11-21 — P1-3 3b built: junction signs and towers (see P1-3 detail); found that Union's concourses south of
  Front aren't connected in the imported OSM data. `/code-review` (high): 4 findings, all fixed.
- 2026-11-21 — P1-3 3c: Union's concourses connected (re-imported the PATH from today's OSM; platform levels kept,
  stairs where -1 and -2 walkways meet end-on): 58 of 62 slice exits now reach the street. `/code-review` (high):
  1 finding, fixed.
- 2026-11-21 — PRs #7, #8, #9 (P1-3) merged into `main` in order on the product owner's go-ahead, each with all checks green and
  no open review comments; production passed the smoke checks (10/10). P1-3 is done. Next: P1-4 (more of the
  network, more City missions, accounts, per the pitch) and the product owner's call on Phase 0 Step 3.
- 2026-11-21 — Step 3 plan proposed (private page with wireframes, a weather and night style sample and six open
  decisions, linked under "Step 3 plan (proposed)"); waiting on the product owner's sign-off before any build.
- 2026-11-21 — the product owner approved the Step 3 plan with all six picks ("Yes, build Step 3") and made it the main line ("get
  it ready to be played first"; P1-4 on hold). 3a built (Toronto's clock, see Step 3 plan). `/code-review` (high):
  5 findings, all fixed (signs dimmed after midnight, a shader check that could flake, the shadow pass running all
  night, a stale time in Settings, clouds at night).
- 2026-11-22 — Launch basics (the product owner: "keep going til launchable"): a share card for shared links (`public/og.jpg`,
  1200×630, from the game on Queen West, with Open Graph and Twitter tags), an iPhone icon, a web manifest with
  192 and 512 px icons, and `favicon.ico`. Still to do for a public launch: a domain (production stays
  `noindex` and `robots.txt` disallows all while it's on `*.vercel.app`; a sitemap waits for the domain), Vercel Web
  Analytics switched on in the project's settings (the script 404s and fails the smoke check until then), and a
  privacy note, terms and a contact address once the company approves the text. Re-shoot the share card once
  Step 3's missions replace the test markers (it shows markers 1 and 2), and change `og:url` and `og:image` in
  `index.html` when the domain arrives.
- 2026-11-22 — 3b built (live weather, see Step 3 plan). `/code-review` (high): 5 findings, all fixed (a two-day-old
  snow reading left snow lying at 5°C, mist and haze drawn as thick fog, a cached reading could be 30 minutes old,
  rain shaders not precompiled when a visit starts underground, no link to the weather licence). PR #10 (3a) is
  green and mergeable; its merge needs the product owner's own go-ahead in this session.
- 2026-11-23 — Added "Post-launch ideas" (photo spots at real places, a shareable first-mission card, never an empty
  street, a sit-down game at a real spot), picked up from another browser city game. None is scheduled.
- 2026-11-25 — the product owner wants to launch sooner: 3c wrapped as it stands (missions + the Raccoon heist), 3d and 3e held
  so he can launch with one mission and add the cat and the shovel as updates. `/code-review` (high): 5 findings,
  all fixed (the mission store re-rendered the HUD every frame, the playtest checklist still used the test
  markers, a done mission didn't return after midnight, an emoji pin glyph could render as a box, the hold counted
  from a block away).
- 2026-11-25 — Launch plan (the product owner: "Launch, then batches"): launch with the raccoon heist only, then 20 missions in
  three batches built on four reusable mission types (see Launch plan). `launch/indexing` prepared and held until
  3c merges.
- 2026-11-25 — Launched (PR #14): production open to search engines, previews `noindex`, production smoke passed
  with the launch-host check. The product owner signed off batch 1 ("Yes, start batch 1"): the six Show the way missions built
  on `batch-1/show-the-way` (see the Batch 1 note under the mission table).
- 2026-11-26 — Batch 1 merged (PR #15); every mission walked end to end in the local smoke run. The product owner, playing
  from Vietnam (Toronto is dark for most of his day): "it's dark when the time is dark" and "change angle is so
  hard". Nights and dusk lit brighter, still on Toronto's clock (a lit city street: sidewalk, shopfronts and people
  easy to see); a look drag turns the view about 70 % further, and the view now stays where it's turned until you
  walk (it used to swing back behind you 2 s after you let go). Underground (the PATH, the platforms) is now lit like
  midday at any hour and in any weather: it used to take the outdoor night's light and turn dark blue.
- 2026-11-26 — Batch 2 sample published and signed off (the product owner: "Yes, build batch 2"); the five deliveries and three
  Find its built on `batch-2/deliver-and-find` (see the Batch 2 note under the mission table).
- 2026-11-27 — Batch 2 merged (PR #17). Its production smoke run never started: GitHub refused the job ("recent
  account payments have failed or your spending limit needs to be increased" on the organization). Batch 3 sample
  signed off (the product owner: "Yes, build batch 3") and built on `batch-3/chase-and-ride`. The product owner on the look: "the menu etc are
  very Claude like", "make it more game-like"; three looks published for a pick
  (https://claude.ai/artifact/G9GH3e9QWsvABMC2BjLHdR).
- 2026-11-27 — P1-4 plan approved (the product owner: "Approve my picks"). Trimmed to the map work and the fogged map, since
  batches 1 and 2 built three of its four missions; Feed the pigeons joins the mission table with the square (4c).
  4a (streets John → Yonge, the rest of the connected PATH) started on `phase-1/p1-4-plan`.
- 2026-11-28 — 4a up as PR #20. The product owner: "Go on to 4b". 4b (Union and King on Line 1) built on `phase-1/p1-4b`,
  stacked on 4a. GitHub Actions has refused every run since 2026-11-27 05:12 UTC, on `main` and every PR (the
  organization's billing), so the preview smoke ran from a laptop against each PR's Vercel preview instead.
- 2026-11-28 — PRs #20 and #21 merged (the product owner: "Merge both"). Batch 3 (PR #18) rebased onto them and re-baked
  (the product owner: "Rebase #18, merge, then 4c"), so 4c's pigeons can use Save the cat's flick. The product owner: "Finish 4c, then stop":
  4d (the fogged map) dropped. 4c (Nathan Phillips Square, Feed the pigeons) built on `phase-1/p1-4c`, stacked on
  batch 3.
- 2026-11-27 — Launch gaps found by probing production: Vercel's plain 404 text, no `/privacy`, no analytics, no
  contact. Fixed on `launch/privacy-404-analytics` (see Launch plan); the privacy text waits on legal approval and
  the contact address before merge. `vite preview` now answers like Vercel (clean URLs, the 404 page with a 404
  status), so the smoke checks run the same locally.
- 2026-12-08 — Open-sourced (the product owner: "opensource so whoever wanna continue can continue"; MIT, pitch removed,
  docs anonymized): LICENSE, DATA_LICENSES.md, CONTRIBUTING.md, OGL-Toronto credits wording, repo made public, which
  also ended the Actions billing block. Path-planning time budgets in the nav test are x3 on CI runners and unit tests
  get 30 s. PR #23 merged, then PR #19 (privacy page now points to the repo's GitHub issues for contact) — the product
  owner: "merge both when CI passes". Production probed (see Verified-at).
- 2026-12-08 — Simulator playtest of the checklist: see Known limits 7. Ten Toronto missions drafted for sign-off
  (the Mayor's speech, raccoon at the podium, hockey night, parade aftermath, short turn, rink rescue, goose
  standoff, toque on a lamppost, pigeon on the escalator, the proposal); not built. Real people's and teams' names
  vs roles and parody names is the product owner's call.
- 2026-12-08 — The ten Toronto missions built with real names (the product owner: "Real names", "Build all, with
  marker"), plus the pointer to the animal from Known limits 7, a goose model, a toque version of the flick mission
  and the TORONTO sign. Full local smoke: 37 passed, 2 failed while the GPU was shared with a long recording (11 fps);
  both passed alone on a fresh build. PR #24 merged on green CI (the product owner: "Yes, merge on green"). A 44 s
  vertical promo video with a narrator voice was made in a separate local HyperFrames project
  (`sidequest-toronto-video`, not in this repo). Merged worktrees and local branches removed.
- 2026-12-08 — PR #25 merged on green CI (the product owner: "Yes, merge on green"): Find it and delivery missions
  in the PATH now draw their lost thing, ring, parcel and people underground (they were in the street-only group);
  the escalator pigeon is a pigeon; the route banner stacks under the objective line; the sky test tolerates a tick.
  Local unit timing budgets (ground chunk, nav search) ran ~2x over at load average 38 from other work; CI passed.
- 2026-12-18 — Moved to the LiveSoft game shelf (the product owner: "add to livesoft then"): livesoftca#38 adds the
  build at game.livesoft.ca/sidequest-toronto/ with a shelf card; PR #26 points canonical, og, sitemap and the privacy
  link at it and makes the old vercel.app address forward there. The build already used relative paths, so no base
  change was needed. Worktree, branches and the local preview removed.
- 2026-12-18 — PR #27: the production check on #26 failed because Vercel's `/:path*` doesn't match `/`, so the old root still
  served the previous build (blank page, React errors) while its files forwarded. Added an explicit `/` rule; the old
  root now 308s to LiveSoft.
- 2026-12-18 — PR #28 (the product owner: "It should lead to the landing page"): the old vercel.app link now lands on
  the LiveSoft games page, game.livesoft.ca, for every path, instead of going straight into the game.
- 2026-12-18 — PR #29 with livesoftca#40 (the product owner: "this link should get you to the landing, then the game";
  "Merge it" after seeing the preview): a landing page at /sidequest-toronto/ with a muted loop from the promo, the
  favours, noon and night shots, an FAQ with the disclaimer, and Play buttons. The game moves to /play/. The old
  vercel.app link now opens the landing page (it pointed at the games page briefly in #28).
