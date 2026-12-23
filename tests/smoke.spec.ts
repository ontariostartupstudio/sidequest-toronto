import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { appendFileSync } from 'node:fs'
import { CHARACTER_ZONE, THUMB_ZONE } from '../src/hud/layout'

type State = {
  ready: boolean
  player: { x: number; z: number }
  walking: boolean
  openMarker: string | null
  arrivedIn: number | null
  fps: number
  dpr: number
  latencyMs: number[]
}

const state = (page: Page) => page.evaluate(() => window.__sq!.state() as unknown) as Promise<State>

function watchErrors(page: Page) {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  page.on('console', (m) => {
    // Environment Canada being down is handled (a clear sky, "Weather unavailable"); the browser still logs the
    // failed request, which says nothing about the game
    const weatherFeed = /weather\.gc\.ca/.test(m.location().url ?? '') || /weather\.gc\.ca/.test(m.text())
    // Vercel Web Analytics' script only exists once it's switched on in the Vercel project (and never under
    // `vite preview`); a missing counter says nothing about the game either
    const analytics = /\/_vercel\/insights\//.test(m.location().url ?? '')
    if (m.type() === 'error' && !weatherFeed && !analytics) errors.push(`console: ${m.text()}`)
  })
  return errors
}

/**
 * CI runners have no GPU, so shadows and street life make the scene crawl (about 1 fps). Gameplay checks run at
 * Graphics Low; the page-load check runs the default (High) so a broken high-quality scene still fails the gate.
 */
async function load(page: Page, graphics: 'low' | 'high' = 'low', query = '') {
  await page.goto(`/?graphics=${graphics}${query}`)
  await page.waitForFunction(() => {
    const s = window.__sq?.state() as { ready?: boolean } | undefined
    return !!s?.ready
  }, undefined, { timeout: 60_000 })
  // let physics take its first steps
  await page.waitForTimeout(800)
}

async function tapAt(page: Page, x: number, y: number, touch: boolean) {
  if (touch) await page.touchscreen.tap(x, y)
  else await page.mouse.click(x, y)
}

function logPerf(info: TestInfo, label: string, s: State, extra: Record<string, unknown> = {}) {
  const lat = s.latencyMs
  const row = {
    project: info.project.name,
    test: label,
    fps: s.fps,
    dpr: s.dpr,
    latencyAvgMs: lat.length ? Math.round(lat.reduce((a, b) => a + b, 0) / lat.length) : null,
    latencyMaxMs: lat.length ? Math.round(Math.max(...lat)) : null,
    ...extra,
  }
  console.log('PERF', JSON.stringify(row))
  info.annotations.push({ type: 'perf', description: JSON.stringify(row) })
  if (process.env.PERF_OUT) appendFileSync(process.env.PERF_OUT, JSON.stringify(row) + '\n')
}

async function walkToMarker(page: Page, info: TestInfo, id: string, budgetMs: number) {
  const touch = info.project.name === 'android'
  const p = await page.evaluate((m) => window.__sq!.markerScreen(m), id)
  const vp = page.viewportSize()!
  const onScreen = !!p && p.x > 8 && p.y > 8 && p.x < vp.width - 8 && p.y < vp.height - 8
  const t0 = Date.now()
  // a marker in view is tapped where it is drawn; one out of view through its edge pill, as a player would
  const pill = page.getByTestId(`edge-${id}`)
  if (onScreen) await tapAt(page, p!.x, p!.y, touch)
  // (the pill is placed by a frame loop: on a GPU-less runner give it a moment to show)
  else if (await pill.waitFor({ state: 'visible', timeout: 15_000 }).then(() => true, () => false)) await (touch ? pill.tap() : pill.click())
  // in the PATH the camera sits close and there are no edge pills: walk there as "Go there" does
  else await page.evaluate((m) => window.__sq!.walkToMarker(m), id)
  // wall time, not game time: on a GPU-less runner a frame can take over a second
  await expect.poll(async () => (await state(page)).walking || (await state(page)).openMarker === id, { timeout: 30_000 }).toBe(true)
  await expect.poll(async () => (await state(page)).openMarker, { timeout: budgetMs }).toBe(id)
  await expect(page.getByTestId('mission-card')).toBeVisible()
  const s = await state(page)
  logPerf(info, `walk-to-${id}`, s, { wallSeconds: (Date.now() - t0) / 1000, gameSeconds: s.arrivedIn })
  return s
}

test('page loads, keeps page zoom, no errors', async ({ page }) => {
  const errors = watchErrors(page)
  await load(page, 'high')
  const viewport = await page.locator('meta[name="viewport"]').getAttribute('content')
  expect(viewport).not.toMatch(/user-scalable\s*=\s*(no|0)/i)
  expect(viewport).not.toMatch(/maximum-scale/i)
  const touchAction = await page.evaluate(() => ({
    canvas: getComputedStyle(document.querySelector('#game canvas')!).touchAction,
    body: getComputedStyle(document.body).touchAction,
  }))
  expect(touchAction.canvas).toBe('none')
  expect(touchAction.body).not.toBe('none')
  // A game, not a document: a long press or drag must never select HUD text (iOS showed a
  // selection over the edge pills mid-joystick-drag). Check the HUD, not just the canvas.
  const select = await page.evaluate(() => {
    const st = getComputedStyle(document.querySelector('.hud')!)
    return st.userSelect || st.webkitUserSelect
  })
  expect(select).toBe('none')
  expect(errors).toEqual([])
})

test('launch pages: a helpful 404 that is still a 404, and the privacy page', async ({ page, request }) => {
  // an unknown path: a real 404 status, with the game's own page and a way back in
  const nf = await request.get('/no-such-page-on-the-map')
  expect(nf.status()).toBe(404)
  expect(await nf.text()).toContain('data-page="not-found"')
  await page.goto('/some/deep/wrong/turn')
  await expect(page.getByRole('heading', { name: 'Wrong turn.' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Back to the game' })).toHaveAttribute('href', '/')
  // the privacy page, at its clean address
  const pv = await request.get('/privacy')
  expect(pv.status()).toBe(200)
  expect(await pv.text()).toContain('data-page="privacy"')
  // and Settings links to it (in a new tab, so a mission in progress isn't lost)
  await load(page)
  await page.getByRole('button', { name: 'Settings' }).click()
  const link = page.getByTestId('privacy-link')
  await expect(link).toHaveAttribute('href', './privacy.html')
  await expect(link).toHaveAttribute('target', '_blank')
})

test("no WebGL: a page that says why the game can't start, not a blank screen", async ({ page }) => {
  // the first WebGL context (the up-front check) works and every later one fails, as when the GPU gives out at
  // start-up: the 3D view's own failure has to be caught, not just the up-front check
  await page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext as (this: HTMLCanvasElement, id: string, o?: unknown) => RenderingContext | null
    let left = 1
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, id: string, o?: unknown) {
      if (/webgl/.test(id) && left-- <= 0) return null
      return get.call(this, id, o)
    } as typeof HTMLCanvasElement.prototype.getContext
  })
  await page.goto('/')
  const box = page.getByTestId('cant-run')
  await expect(box).toBeVisible()
  await expect(box).toHaveAttribute('data-reason', 'webgl')
  await expect(page.getByRole('heading', { name: /can't draw the 3D street/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Reload' })).toBeVisible()
})

test("the sky follows Toronto's clock through a day without compiling a shader", async ({ page }) => {
  // two simulated days at a few seconds a step: GitHub's GPU-less desktop runner draws at 1–2 fps
  test.setTimeout(420_000)
  const errors = watchErrors(page)
  await load(page)
  await expect(page.getByTestId('clock')).toHaveText(/^\d{1,2}:\d{2} (am|pm)( · |$)/)
  // dusk lights the shop signs: the glow texture swaps in for a black one, same shader
  const walk = async () => {
    for (const hhmm of ['05:00', '07:30', '13:00', '16:45', '18:00', '23:30', '02:00']) {
      await page.evaluate((t) => window.__sq!.setClock(t), hhmm)
      await page.waitForTimeout(2600)
    }
  }
  const programs = async () => (await page.evaluate(() => window.__sq!.state() as { programs: number })).programs
  await page.waitForTimeout(3000)
  const start = await programs()
  await walk()
  const day1 = await programs()
  await walk()
  const day2 = await programs()
  console.log('PROGRAMS', JSON.stringify({ start, day1, day2 }))
  // the player stands still, so nothing else should compile meanwhile; a change of the sky must not either
  expect(day1, 'the first simulated day compiled new shaders').toBe(start)
  expect(day2, 'the second simulated day compiled new shaders').toBe(day1)
  // the game's clock, not the chip: on a GPU-less runner a frame takes seconds and the chip can lag behind. Set and
  // read in one go, and allow the minute to tick over in between (a slow frame did once: "10:01 pm")
  const clock = await page.evaluate(() => {
    window.__sq!.setClock('22:00')
    return (window.__sq!.state() as { clock: string }).clock
  })
  expect(clock).toMatch(/^10:0[01] pm$/)
  expect(errors).toEqual([])
})

test('weather: Environment Canada down means a clear sky; rain and snow arrive without compiling a shader', async ({ page }) => {
  test.setTimeout(300_000)
  const errors = watchErrors(page)
  // the feed fails: the game must carry on with a clear sky and say so in Settings
  await page.route(/api\.weather\.gc\.ca/, (r) => r.abort())
  await load(page)
  type W = { programs: number; weather: { status: string; showing: string; rain: number; snow: number } }
  const st = () => page.evaluate(() => window.__sq!.state() as unknown) as Promise<W>
  await expect.poll(async () => (await st()).weather.status, { timeout: 30_000 }).toBe('unavailable')
  expect((await st()).weather.showing).toBe('clear')
  await page.getByRole('button', { name: 'Settings' }).click()
  await expect(page.getByText('Weather unavailable')).toBeVisible()
  const before = (await st()).programs
  // pin rain, then snow, from Settings: drops start falling, and no shader is compiled for them mid-game
  const weatherGroup = page.getByRole('group', { name: 'Weather' })
  await weatherGroup.getByRole('button', { name: 'Rain' }).click()
  await expect.poll(async () => (await st()).weather.rain, { timeout: 30_000 }).toBeGreaterThan(0.5)
  await weatherGroup.getByRole('button', { name: 'Snow' }).click()
  await expect.poll(async () => (await st()).weather.snow, { timeout: 30_000 }).toBeGreaterThan(0.5)
  await weatherGroup.getByRole('button', { name: 'Toronto' }).click()
  await expect.poll(async () => (await st()).weather.snow, { timeout: 30_000 }).toBeLessThan(0.05)
  expect((await st()).programs, 'rain or snow compiled a shader mid-game').toBe(before)
  expect(errors).toEqual([])
})

test('tap a mission marker: the character walks there and the card opens', async ({ page }, info) => {
  // GitHub's GPU-less runner plays about 30x slower than real time (a 3 s walk takes 1.5 min): a short walk, and room
  test.setTimeout(360_000)
  const errors = watchErrors(page)
  await load(page)
  // start 6 m from the Raccoon heist marker at Lam's Variety, on the Queen sidewalk
  await page.evaluate(() => window.__sq!.jump(16, -8))
  await page.waitForTimeout(1500)
  await walkToMarker(page, info, 'raccoon', 180_000)
  await expect(page.getByTestId('mission-card')).toContainText('Raccoon heist')
  await page.getByRole('button', { name: 'Not now' }).click()
  await expect(page.getByTestId('mission-card')).toBeHidden()
  expect(errors).toEqual([])
})

test('the Raccoon heist plays end to end: chase it down Perry Lane, hold, get the Thanks', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'one long chase is enough per run')
  // a 160 m chase at 1/30 speed would take over an hour on GitHub's GPU-less runner: it runs locally (npm run smoke)
  test.skip(!!process.env.CI, 'the full chase runs locally; CI covers the card and the unit tests cover the chase')
  test.setTimeout(480_000)
  const errors = watchErrors(page)
  await load(page)
  type M = { walking: boolean; fps: number; player: { x: number; z: number }; mission: { stage: string | null; spot: number; running: boolean; hold: number; thanks: number } }
  const st = () => page.evaluate(() => window.__sq!.state() as unknown) as Promise<M>
  await page.evaluate(() => window.__sq!.jump(12, -7))
  await page.waitForTimeout(1500)
  await walkToMarker(page, info, 'raccoon', 60_000)
  await page.getByTestId('mission-start').click()
  await expect(page.getByTestId('objective')).toContainText('Raccoon heist')
  // it crosses Queen with the light; on a GPU-less runner the cars queued at Bathurst hold a walk for minutes, so the
  // test picks the chase up on the south sidewalk (the lane part is what's under test)
  await page.evaluate(() => window.__sq!.jump(10, 14))
  // follow it as a player would: walk to where it is, again and again, until it's cornered
  await expect
    .poll(
      async () => {
        const s = await st()
        // walk on only once stopped: a walk restarted every poll never gets anywhere at 1 fps
        if (s.mission.stage === 'chase' && !s.mission.running && !s.walking) {
          const r = await page.evaluate(() => window.__sq!.raccoon())
          await page.evaluate(([x, z]) => window.__sq!.walkTo(x, z), [r.x, r.z])
        }
        console.log('CHASE', JSON.stringify({ fps: s.fps, at: s.player, ...s.mission }))
        return s.mission.stage
      },
      { timeout: 360_000, intervals: [2000] },
    )
    .toBe('hold')
  const pad = page.getByTestId('hold')
  await pad.hover()
  await page.mouse.down()
  await expect.poll(async () => (await st()).mission.stage, { timeout: 60_000 }).toBe('done')
  await page.mouse.up()
  await expect(page.getByTestId('done-card')).toContainText('+20 Thanks')
  await expect(page.getByTestId('thanks')).toContainText('20')
  await page.getByRole('button', { name: 'Keep exploring' }).click()
  // done for today: its marker is gone, and the Thanks survive a reload
  await page.reload()
  await page.waitForFunction(() => (window.__sq?.state() as { ready?: boolean } | undefined)?.ready, undefined, { timeout: 60_000 })
  await expect(page.getByTestId('thanks')).toContainText('20')
  expect(await page.evaluate(() => window.__sq!.markerScreen('raccoon'))).toBeNull()
  expect(errors).toEqual([])
})

test('getting around: a called taxi comes for you', async ({ page }) => {
  const errors = watchErrors(page)
  await load(page)
  await page.getByTestId('act-taxi-call').click()
  await expect(page.getByTestId('ride')).toContainText('Taxi on its way')
  expect(errors).toEqual([])
})

test('keyboard: W moves the character forward', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'desktop controls')
  await load(page)
  const a = (await state(page)).player
  await page.locator('#game').focus().catch(() => {})
  await page.keyboard.down('KeyW')
  await expect.poll(async () => {
    const b = (await state(page)).player
    return Math.hypot(b.x - a.x, b.z - a.z)
  }, { timeout: 20_000 }).toBeGreaterThan(1.5)
  await page.keyboard.up('KeyW')
  logPerf(info, 'keyboard', await state(page))
})

test('floating joystick: drag on the left half moves the character', async ({ page }, info) => {
  test.skip(info.project.name !== 'android', 'touch controls')
  await load(page)
  const a = (await state(page)).player
  const cdp = await page.context().newCDPSession(page)
  const vp = page.viewportSize()!
  const x = vp.width * 0.25
  const y = vp.height * 0.7
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', px: number, py: number) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [{ x: px, y: py, id: 1, radiusX: 4, radiusY: 4, force: 1 }],
    })
  await touch('touchStart', x, y)
  for (let i = 1; i <= 8; i++) await touch('touchMove', x, y - i * 8)
  await expect.poll(async () => {
    const b = (await state(page)).player
    return Math.hypot(b.x - a.x, b.z - a.z)
  }, { timeout: 20_000 }).toBeGreaterThan(1.5)
  await touch('touchEnd', x, y - 64)
  logPerf(info, 'joystick', await state(page))
})

test('off-screen marker pills stay out of the bottom thumb zone and never overlap', async ({ page }, info) => {
  test.skip(info.project.name !== 'android', 'portrait phone layout')
  await load(page)
  const vp = page.viewportSize()!
  const thumbTop = vp.height * (1 - THUMB_ZONE)
  let seen = 0
  // turn the camera all the way round in steps (a mouse drag looks around, same as a right-half touch drag)
  for (let step = 0; step < 8; step++) {
    const y = vp.height * 0.7 // lower right: open street, clear of pills and the Map button
    await page.mouse.move(vp.width * 0.85, y)
    await page.mouse.down()
    await page.mouse.move(vp.width * 0.85 - 120, y, { steps: 6 })
    await page.mouse.up()
    await page.waitForTimeout(150)
    const rects = await page.$$eval('[data-testid^="edge-"]', (els) =>
      els
        .filter((e) => (e as HTMLElement).style.display !== 'none')
        .map((e) => {
          const r = e.getBoundingClientRect()
          return { id: (e as HTMLElement).dataset.testid!, top: r.top, bottom: r.bottom, left: r.left, right: r.right }
        }),
    )
    seen += rects.length
    for (const r of rects) {
      expect(r.bottom, `${r.id} at step ${step}`).toBeLessThanOrEqual(thumbTop + 1)
      // never on top of the character (drawn around the centre of the screen)
      const cz = {
        x0: vp.width / 2 - CHARACTER_ZONE.halfWidth,
        x1: vp.width / 2 + CHARACTER_ZONE.halfWidth,
        y0: vp.height * CHARACTER_ZONE.top,
        y1: vp.height * CHARACTER_ZONE.bottom,
      }
      const covers = r.left < cz.x1 && r.right > cz.x0 && r.top < cz.y1 && r.bottom > cz.y0
      expect(covers, `${r.id} covers the character at step ${step}`).toBe(false)
    }
    for (let i = 0; i < rects.length; i++)
      for (let j = 0; j < i; j++) {
        const a = rects[i]
        const b = rects[j]
        const overlap = a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
        expect(overlap, `${a.id} overlaps ${b.id} at step ${step}`).toBe(false)
      }
  }
  expect(seen, 'some pills were shown while turning').toBeGreaterThan(0)
})

// ---------- Show the way (mission batch 1) ----------

type G = {
  walking: boolean
  fps: number
  player: { x: number; z: number }
  mission: {
    stage: string | null
    follow: string | null
    why: string | null
    gap: number
    left: number | null
    late: boolean
    thanks: number
    handed: number
    heat: number | null
    near: boolean
    treats: number
    clear: number
  }
}
const gstate = (page: Page) => page.evaluate(() => window.__sq!.state() as unknown) as Promise<G>
const follower = (page: Page) => page.evaluate(() => window.__sq!.guide())

test('Show the way: the person follows you and the countdown runs', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'one is enough per run: the GPU-less runner is slow')
  test.setTimeout(300_000)
  const errors = watchErrors(page)
  await load(page, 'low', '&clock=11:00&weather=clear')
  await page.evaluate(() => window.__sq!.jump(870, -12))
  await page.waitForTimeout(1500)
  await walkToMarker(page, info, 'streetcar', 60_000)
  await expect(page.getByTestId('mission-card')).toContainText('Late for the streetcar')
  await page.getByTestId('mission-start').click()
  await expect(page.getByTestId('objective')).toContainText('Westbound stop · Spadina')
  await expect(page.getByTestId('countdown')).toBeVisible()
  await expect(page.getByTestId('follow')).toContainText('With you')
  const before = await follower(page)
  // a few steps west along Queen: they come too
  await page.evaluate(() => window.__sq!.walkTo(852, -12))
  await expect.poll(async () => (await follower(page)).x, { timeout: 120_000 }).toBeLessThan(before.x - 5)
  expect((await gstate(page)).mission.left).toBeLessThan(100)
  await page.getByTestId('which-way').click()
  await page.getByRole('button', { name: 'Stop Late for the streetcar' }).click()
  await expect(page.getByTestId('objective')).toBeHidden()
  expect(errors).toEqual([])
})

/** Walk somewhere (across the PATH's stairs if need be), again whenever the walk stops short, until the mission's done. */
async function walkThemTo(page: Page, level: string, x: number, z: number, budgetMs: number) {
  await walkUntil(page, level, x, z, budgetMs, (s) => s.mission.stage === 'done')
}

/**
 * Walk somewhere (across the PATH's stairs if need be), again whenever the walk stops short, until `done` says so.
 * Pinned beside a streetcar that has stopped for you (see Known limits), it hops 40 m on, as the heist test does at
 * Bathurst (anyone walking with you comes along).
 */
async function walkUntil(page: Page, level: string, x: number, z: number, budgetMs: number, done: (s: G) => boolean) {
  let last = { x: 0, z: 0 }
  let still = 0
  await expect
    .poll(
      async () => {
        const s = await gstate(page)
        if (done(s)) return true
        const on = s.mission.stage !== null && s.mission.stage !== 'done'
        still = Math.hypot(s.player.x - last.x, s.player.z - last.z) < 0.5 ? still + 1 : 0
        last = s.player
        if (on && still >= 4) {
          const d = Math.hypot(x - s.player.x, z - s.player.z)
          const k = Math.min(1, 40 / d)
          console.log('WALK pinned: hop on', JSON.stringify(s.player))
          await page.evaluate(([l, px, pz]) => window.__sq!.jump(px as number, pz as number, l as never), [level, s.player.x + (x - s.player.x) * k, s.player.z + (z - s.player.z) * k])
          still = 0
        } else if (on && !s.walking) await page.evaluate(([l, x, z]) => window.__sq!.goTo(l as never, x as number, z as number), [level, x, z])
        console.log('WALK', JSON.stringify({ fps: s.fps, at: s.player, walking: s.walking, ...s.mission, them: s.mission.stage === 'guide' ? await follower(page) : undefined }))
        return false
      },
      { timeout: budgetMs, intervals: [2000] },
    )
    .toBe(true)
}

const isWeekendInToronto = () => /Sat|Sun/.test(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', weekday: 'short' }).format(Date.now()))

const WALKS = [
  { id: 'streetcar', title: 'Late for the streetcar', query: '&clock=11:00&weather=clear', at: [870, -12], to: ['street', 668, -14], thanks: 25 },
  { id: 'courthouse', title: 'The courthouse gate', query: '&clock=11:00&weather=clear', at: [1085, -14], to: ['street', 1505, -24], thanks: 15 },
  { id: 'walk-home', title: 'Walk them home', query: '&clock=22:00&weather=clear', at: [1444, -31], to: ['street', 732, -58], thanks: 20 },
  { id: 'path-visitor', title: 'Lost in the PATH', query: '&clock=11:00&weather=clear', at: [1780, 316, 'path'], to: ['pathLower', 1839, 677], thanks: 15 },
  { id: 'wrong-exit', title: 'Wrong exit', query: '&clock=10:00&weather=clear', at: [1524, 389, 'path'], to: ['path', 1788.3, 460.9], thanks: 15 },
] as const

for (const w of WALKS) {
  test(`Show the way end to end: ${w.title}`, async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop', 'one walk each is enough per run')
    // hundreds of metres at 1/30 speed would take hours on GitHub's GPU-less runner: these run locally (npm run smoke)
    test.skip(!!process.env.CI, 'the full walks run locally; CI covers the follower and the unit tests cover the rest')
    test.skip(w.id === 'wrong-exit' && isWeekendInToronto(), 'out on weekdays only')
    test.setTimeout(600_000)
    const errors = watchErrors(page)
    await load(page, 'low', w.query)
    await page.evaluate(([x, z, level]) => window.__sq!.jump(x as number, z as number, level as never), [w.at[0], w.at[1], w.at[2]])
    await page.waitForTimeout(1500)
    await walkToMarker(page, info, w.id, 60_000)
    await page.getByTestId('mission-start').click()
    await expect(page.getByTestId('follow')).toBeVisible()
    await walkThemTo(page, w.to[0], w.to[1], w.to[2], 480_000)
    await expect(page.getByTestId('done-card')).toContainText(`+${w.thanks} Thanks`)
    await expect(page.getByTestId('thanks')).toContainText(String(w.thanks))
    expect(errors).toEqual([])
  })
}

test('Show the way end to end: Stay dry, underground the whole way', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'one walk each is enough per run')
  test.skip(!!process.env.CI, 'the full walks run locally; CI covers the follower and the unit tests cover the rest')
  test.setTimeout(600_000)
  const errors = watchErrors(page)
  await load(page, 'low', '&clock=11:00&weather=rain')
  await page.evaluate(() => window.__sq!.jump(1436, 8))
  await page.waitForTimeout(1500)
  await walkToMarker(page, info, 'stay-dry', 60_000)
  await page.getByTestId('mission-start').click()
  // there's no line to draw past a train ride: the way comes in words
  await page.getByTestId('which-way').click()
  await expect(page.getByText('Line 1 south one stop to St Andrew')).toBeVisible()
  // out along Queen in the rain: they won't come
  await page.evaluate(() => window.__sq!.walkTo(1400, 10))
  await expect(page.getByTestId('follow')).toContainText('Not out in this', { timeout: 120_000 })
  // back to them, and down into Osgoode station together
  await page.evaluate(() => window.__sq!.walkTo(1433, 5))
  await expect(page.getByTestId('follow')).toContainText('With you', { timeout: 120_000 })
  await page.getByTestId('act-enter-station').click()
  await expect.poll(async () => (await follower(page)).level, { timeout: 30_000 }).toBe('osgoode')
  // the ride south to St Andrew (the train's arrival puts you on its platform, as here)
  await page.evaluate(() => window.__sq!.jump(1507.1, 400.8, 'standrew'))
  await expect.poll(async () => (await follower(page)).level, { timeout: 30_000 }).toBe('standrew')
  await page.evaluate(() => window.__sq!.walkTo(1507.1, 404))
  await page.getByTestId('act-station-up').click({ timeout: 60_000 })
  await expect.poll(async () => (await follower(page)).level, { timeout: 30_000 }).toBe('path')
  await walkThemTo(page, 'path', 1837.5, 589.5, 480_000)
  await expect(page.getByTestId('done-card')).toContainText('+20 Thanks')
  expect(errors).toEqual([])
})

// ---------- Line 1 at Union and King (P1-4 4b) ----------

test('Line 1 at King: up from the platform into the PATH, and out at King St E', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'one is enough per run: the GPU-less runner is slow')
  test.setTimeout(300_000)
  const errors = watchErrors(page)
  await load(page)
  // off the train at King, by the platform's north stairs
  await page.evaluate(() => window.__sq!.jump(2088, 322, 'king'))
  await expect(page.getByTestId('ride')).toContainText('King · Line 1', { timeout: 30_000 })
  await page.getByTestId('act-station-up').click({ timeout: 60_000 })
  await expect(page.getByRole('button', { name: 'Down to King · Line 1' })).toBeVisible({ timeout: 30_000 })
  // the PATH's list has all three of its stations
  await page.getByTestId('act-where-to').click()
  for (const id of ['king', 'union', 'standrew']) await expect(page.getByTestId(`place-${id}`)).toBeVisible()
  await page.getByRole('button', { name: /Exit · King St E/ }).first().click()
  await page.getByRole('button', { name: 'Up to King St E' }).click({ timeout: 180_000 })
  await expect(page.getByRole('button', { name: 'Down to the PATH' })).toBeVisible({ timeout: 30_000 })
  expect(errors).toEqual([])
})

// ---------- Delivery and Find it (mission batch 2) ----------

test('Delivery: carry it and hand it over', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'one is enough per run: the GPU-less runner is slow')
  test.setTimeout(300_000)
  const errors = watchErrors(page)
  await load(page, 'low', '&clock=11:00&weather=rain')
  await page.evaluate(() => window.__sq!.jump(4, -24))
  await page.waitForTimeout(1500)
  await walkToMarker(page, info, 'umbrellas', 60_000)
  await expect(page.getByTestId('mission-card')).toContainText('Umbrella run')
  await page.getByTestId('mission-start').click()
  await expect(page.getByTestId('carry-count')).toContainText('3 of 3 to hand out')
  // the nearest of the three: the Queen stop west of Bathurst
  await walkUntil(page, 'street', -16.75, 10.75, 180_000, (s) => s.mission.handed === 1)
  await expect(page.getByTestId('carry-count')).toContainText('2 of 3 to hand out')
  await page.getByRole('button', { name: 'Stop Umbrella run' }).click()
  await expect(page.getByTestId('objective')).toBeHidden()
  expect(errors).toEqual([])
})

type Leg = readonly [string, number, number] | readonly ['jump', string, number, number]

const ERRANDS: { id: string; title: string; query: string; at: readonly [number, number, string?]; legs: Leg[]; find?: readonly [string, number, number] }[] = [
  {
    id: 'umbrellas',
    title: 'Umbrella run',
    query: '&clock=11:00&weather=rain',
    at: [4, -24],
    legs: [
      ['street', -16.75, 10.75],
      ['street', 6, 20],
      ['street', 26.25, -8.25],
    ],
  },
  // up on the street to the door at Adelaide, then down into the PATH (as its "Down to the PATH" button does)
  { id: 'lunch', title: 'Lunch order', query: '&clock=12:00&weather=clear', at: [1462, 16], legs: [['street', 1773.25, 242.25], ['jump', 'path', 1776, 262], ['path', 1765.5, 297.5]] },
  { id: 'keys', title: 'Left-behind keys', query: '&clock=11:00&weather=clear', at: [-10, -14], legs: [['street', 1424, -12]] },
  { id: 'bouquet', title: 'Closing-time bouquet', query: '&clock=18:00&weather=clear', at: [1088, 14], legs: [['street', 1811, 540], ['jump', 'path', 1814, 536], ['path', 1832.5, 593.5]] },
  { id: 'busker', title: 'Hot drinks for a busker', query: '&clock=11:00&weather=snow', at: [1729, 392, 'path'], legs: [['pathLower', 1839, 677]] },
  { id: 'mitten', title: 'A lost mitten', query: '&clock=11:00&weather=snow', at: [378, -8], find: ['street', 300.25, 10.75], legs: [['street', 374.25, -7.25]] },
  { id: 'phone', title: 'A dropped phone', query: '&clock=10:00&weather=clear', at: [1794, 460, 'path'], find: ['path', 1725, 401], legs: [['path', 1790.5, 457.5]] },
  { id: 'dog-tag', title: "The dog's tag", query: '&clock=11:00&weather=clear', at: [12, 26], find: ['street', 90, 44], legs: [['street', 12, 30]] },
]

for (const e of ERRANDS) {
  test(`Deliver and find end to end: ${e.title}`, async ({ page }, info) => {
    test.skip(info.project.name !== 'desktop', 'one walk each is enough per run')
    test.skip(!!process.env.CI, 'the full walks run locally; CI covers a hand-over and the unit tests cover the rest')
    test.skip(e.id === 'phone' && isWeekendInToronto(), 'out on weekdays only')
    test.setTimeout(900_000)
    const errors = watchErrors(page)
    await load(page, 'low', e.query)
    await page.evaluate(([x, z, level]) => window.__sq!.jump(x as number, z as number, level as never), [e.at[0], e.at[1], e.at[2]])
    await page.waitForTimeout(1500)
    await walkToMarker(page, info, e.id, 60_000)
    await page.getByTestId('mission-start').click()
    if (e.find) {
      const [level, x, z] = e.find
      await expect(page.getByTestId('heat')).toBeVisible()
      await walkUntil(page, level, x, z, 300_000, (s) => s.mission.near)
      await expect(page.getByTestId('heat')).toContainText('Hot')
      await page.getByTestId('pick-up').click()
      await expect(page.getByTestId('carry-count')).toContainText('Carrying')
    }
    for (const leg of e.legs) {
      if (leg[0] === 'jump') {
        // down into the PATH by the door's own button, as a player would (the jump only if it isn't offered here)
        const [, level, x, z] = leg as readonly ['jump', string, number, number]
        const door = page.locator('[data-testid^="act-path-down-"]').first()
        if (await door.waitFor({ state: 'visible', timeout: 10_000 }).then(() => true, () => false)) await door.click()
        else await page.evaluate(([l, x, z]) => window.__sq!.jump(x as number, z as number, l as never), [level, x, z])
        await page.waitForTimeout(1000)
        expect((await gstate(page)).mission.stage).toBe('deliver')
        continue
      }
      const [level, x, z] = leg as readonly [string, number, number]
      const before = (await gstate(page)).mission.handed
      // a hand-over, or (on the way to a PATH door) just getting there
      await walkUntil(page, level, x, z, 600_000, (s) => s.mission.stage === 'done' || s.mission.handed > before || Math.hypot(s.player.x - x, s.player.z - z) < 4)
    }
    await expect(page.getByTestId('done-card')).toContainText('Thanks')
    expect(errors).toEqual([])
  })
}

// ---------- Chase and ride, and the two hand-made ones (mission batch 3) ----------

/** Toss treats up at the cat until she's down: from the pad's keyboard toss (T), which aims at her. */
async function flickTreats(page: Page) {
  const pad = page.getByTestId('flick')
  await expect(pad).toBeVisible({ timeout: 60_000 })
  for (let i = 0; i < 8 && (await gstate(page)).mission.stage === 'coax' && (await gstate(page)).mission.treats < 3; i++) {
    await pad.focus()
    await page.keyboard.press('t')
    await page.waitForTimeout(900)
  }
}

test('Save the cat: treats flicked up bring her down off the porch roof', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'one is enough per run: the GPU-less runner is slow')
  test.setTimeout(300_000)
  const errors = watchErrors(page)
  await load(page, 'low', '&clock=21:00&weather=clear')
  await page.evaluate(() => window.__sq!.jump(88, -92))
  await page.waitForTimeout(1500)
  await walkToMarker(page, info, 'cat', 60_000)
  await expect(page.getByTestId('mission-card')).toContainText('Save the cat')
  await page.getByTestId('mission-start').click()
  await walkUntil(page, 'street', 86.6, -86.5, 120_000, (s) => Math.hypot(s.player.x - 86.6, s.player.z + 86.5) < 1.5)
  await flickTreats(page)
  await expect.poll(async () => (await gstate(page)).mission.stage, { timeout: 60_000 }).toBe('done')
  await expect(page.getByTestId('done-card')).toContainText('+25 Thanks')
  expect(errors).toEqual([])
})

// ---------- Nathan Phillips Square (P1-4 4c) ----------

test('Feed the pigeons: in from Queen to the bench by the pool, crumbs tossed away until it stays clear', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'one is enough per run: the GPU-less runner is slow')
  test.setTimeout(300_000)
  const errors = watchErrors(page)
  await load(page, 'low', '&clock=12:30&weather=clear')
  // Queen's north sidewalk, then a walk north into the square (the camera comes along behind, facing the pool)
  await page.evaluate(() => window.__sq!.jump(1753.6, -26))
  await page.waitForTimeout(1500)
  await walkToMarker(page, info, 'pigeons', 60_000)
  await expect(page.getByTestId('mission-card')).toContainText('Feed the pigeons')
  await page.getByTestId('mission-start').click()
  const pad = page.getByTestId('crumbs')
  await expect(pad).toBeVisible({ timeout: 60_000 })
  // the keyboard's tosses: off to the right (away from the bench, short of the pool), then straight on if need be
  // (the pad goes once the senior sits, which can happen between the check and the toss)
  for (let i = 0; i < 16 && (await gstate(page)).mission.stage === 'feed'; i++) {
    if (!(await pad.isVisible())) break
    await pad.focus({ timeout: 5_000 }).catch(() => {})
    await page.keyboard.press(i % 4 === 3 ? 't' : 'ArrowRight')
    await page.waitForTimeout(2500)
  }
  await expect.poll(async () => (await gstate(page)).mission.stage, { timeout: 60_000 }).toBe('done')
  await expect(page.getByTestId('done-card')).toContainText('+15 Thanks')
  expect(errors).toEqual([])
})

/** Hold the hold pad down until the mission's done. */
async function holdUntilDone(page: Page) {
  const pad = page.getByTestId('hold')
  await expect(pad).toBeVisible({ timeout: 60_000 })
  await pad.hover()
  await page.mouse.down()
  await expect.poll(async () => (await gstate(page)).mission.stage, { timeout: 120_000 }).toBe('done')
  await page.mouse.up()
}

test.describe('Batch 3 end to end', () => {
  test.beforeEach(async ({}, info) => {
    test.skip(info.project.name !== 'desktop', 'one walk each is enough per run')
    test.skip(!!process.env.CI, 'the full walks run locally; CI covers the cat and the unit tests cover the rest')
    test.setTimeout(600_000)
  })

  test('Off the leash: stop close by, crouch, and the puppy comes back', async ({ page }, info) => {
    const errors = watchErrors(page)
    await load(page, 'low', '&clock=12:00&weather=clear')
    await page.evaluate(() => window.__sq!.jump(626, -15))
    await page.waitForTimeout(1500)
    await walkToMarker(page, info, 'off-leash', 60_000)
    await page.getByTestId('mission-start').click()
    // go after it, but stop ten metres short each time, until it's willing to come
    await expect
      .poll(
        async () => {
          const s = await gstate(page)
          if (s.mission.stage === 'chase' && !s.walking) {
            const c = await page.evaluate(() => window.__sq!.raccoon())
            await page.evaluate(([x, z]) => window.__sq!.walkTo(x - 10, z), [c.x, c.z])
          }
          return s.mission.stage
        },
        { timeout: 300_000, intervals: [2500] },
      )
      .toBe('hold')
    await holdUntilDone(page)
    await expect(page.getByTestId('done-card')).toContainText('+20 Thanks')
    expect(errors).toEqual([])
  })

  test('Bagel thief: tree to tree across the Osgoode Hall lawn, then hold still under it', async ({ page }, info) => {
    const errors = watchErrors(page)
    await load(page, 'low', '&clock=11:00&weather=clear')
    await page.evaluate(() => window.__sq!.jump(1505, -22))
    await page.waitForTimeout(1500)
    await walkToMarker(page, info, 'bagel-thief', 60_000)
    await page.getByTestId('mission-start').click()
    await expect
      .poll(
        async () => {
          const s = await gstate(page)
          if (s.mission.stage === 'chase' && !s.walking) {
            const c = await page.evaluate(() => window.__sq!.raccoon())
            await page.evaluate(([x, z]) => window.__sq!.walkTo(x, z), [c.x, c.z])
          }
          return s.mission.stage
        },
        { timeout: 300_000, intervals: [2000] },
      )
      .toBe('hold')
    await holdUntilDone(page)
    await expect(page.getByTestId('done-card')).toContainText('+20 Thanks')
    expect(errors).toEqual([])
  })

  test('Return the bike: the full dock turns it away, the one with space takes it', async ({ page }, info) => {
    const errors = watchErrors(page)
    await load(page, 'low', '&clock=11:00&weather=clear')
    await page.evaluate(() => window.__sq!.jump(1080, -20))
    await page.waitForTimeout(1500)
    await walkToMarker(page, info, 'bike-return', 60_000)
    await page.getByTestId('mission-start').click()
    await walkUntil(page, 'street', 1076.75, -28, 120_000, (s) => Math.hypot(s.player.x - 1076.75, s.player.z + 28) < 2.5)
    await page.getByTestId('act-dock').click()
    await expect(page.getByText('This dock is full')).toBeVisible()
    await walkUntil(page, 'street', 618.75, -71, 480_000, (s) => Math.hypot(s.player.x - 618.75, s.player.z + 71) < 2.5)
    await page.getByTestId('act-dock').click()
    await expect(page.getByTestId('done-card')).toContainText('+20 Thanks')
    expect(errors).toEqual([])
  })

  test('Shovel for a stranger: drag the stop clear of snow', async ({ page }, info) => {
    const errors = watchErrors(page)
    await load(page, 'low', '&clock=11:00&weather=snow')
    await page.evaluate(() => window.__sq!.jump(358, -6))
    await page.waitForTimeout(1500)
    await walkToMarker(page, info, 'shovel', 60_000)
    await page.getByTestId('mission-start').click()
    await walkUntil(page, 'street', 364, -10, 120_000, (s) => Math.hypot(s.player.x - 364, s.player.z + 10) < 1.5)
    await expect(page.getByTestId('scrape')).toBeVisible({ timeout: 30_000 })
    const vp = page.viewportSize()!
    for (let pass = 0; pass < 24 && (await gstate(page)).mission.stage === 'scrape'; pass++) {
      const y = vp.height * (0.36 + pass * 0.025)
      await page.mouse.move(10, y)
      await page.mouse.down()
      await page.mouse.move(vp.width - 10, y, { steps: 12 })
      await page.mouse.up()
    }
    await expect.poll(async () => (await gstate(page)).mission.stage, { timeout: 30_000 }).toBe('done')
    expect(errors).toEqual([])
  })
})
