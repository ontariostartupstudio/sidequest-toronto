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
    if (m.type() === 'error' && !weatherFeed) errors.push(`console: ${m.text()}`)
  })
  return errors
}

/**
 * CI runners have no GPU, so shadows and street life make the scene crawl (about 1 fps). Gameplay checks run at
 * Graphics Low; the page-load check runs the default (High) so a broken high-quality scene still fails the gate.
 */
async function load(page: Page, graphics: 'low' | 'high' = 'low') {
  await page.goto(`/?graphics=${graphics}`)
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
  if (onScreen) await tapAt(page, p!.x, p!.y, touch)
  else if (touch) await page.getByTestId(`edge-${id}`).tap()
  else await page.getByTestId(`edge-${id}`).click()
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
  // the game's clock, not the chip: on a GPU-less runner a frame takes seconds and the chip can lag behind
  await page.evaluate(() => window.__sq!.setClock('22:00'))
  expect((await page.evaluate(() => window.__sq!.state() as { clock: string })).clock).toBe('10:00 pm')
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
