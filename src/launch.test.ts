// The launch pages stay true to the code: the privacy page names everything the game stores on the device and every
// outside service it contacts, the sitemap lists the public pages, and the 404 page leads back into the game.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = fileURLToPath(new URL('..', import.meta.url))
const read = (p: string) => readFileSync(join(root, p), 'utf8')

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    if (statSync(p).isDirectory()) return sources(p)
    return /\.tsx?$/.test(f) && !/\.test\.ts$/.test(f) ? [readFileSync(p, 'utf8')] : []
  })
}
const code = sources(join(root, 'src')).join('\n')
const privacy = read('public/privacy.html')

describe('launch pages', () => {
  it('the privacy page names every key the game keeps in local storage', () => {
    // 'sq.settings.v1' and `sq.hint.${id}` alike: the fixed part of each key
    const keys = [...new Set([...code.matchAll(/['`](sq\.[a-z]+\.(?:v\d+)?)/gi)].map((m) => m[1]))]
    expect(keys.length).toBeGreaterThanOrEqual(4)
    for (const k of keys) expect(privacy, k).toContain(k)
    // and nothing stored outside that prefix
    expect(code).not.toMatch(/localStorage\.setItem\(\s*['"`](?!sq\.)/)
    expect(code).not.toMatch(/document\.cookie|indexedDB|sessionStorage/)
  })

  it('the privacy page names every outside service the game contacts', () => {
    // links shown to the player (the weather licence) aren't contacted by the game itself
    const linkOnly = new Set(['eccc-msc.github.io'])
    const hosts = [...new Set([...code.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)].map((m) => m[1]))].filter((h) => !linkOnly.has(h))
    expect(hosts).toContain('api.weather.gc.ca')
    for (const h of hosts) expect(privacy, h).toContain(h)
    // analytics is on, and the page says so
    expect(read('src/main.tsx')).toMatch(/@vercel\/analytics/)
    expect(privacy).toContain('Vercel Web Analytics')
  })

  it('the sitemap lists the home page and the privacy page', () => {
    const sitemap = read('public/sitemap.xml')
    expect(sitemap).toContain('<loc>https://game.livesoft.ca/sidequest-toronto/</loc>')
    expect(sitemap).toContain('<loc>https://game.livesoft.ca/sidequest-toronto/play/</loc>')
    expect(sitemap).toContain('<loc>https://game.livesoft.ca/sidequest-toronto/play/privacy.html</loc>')
  })

  it('the 404 page is kept out of search and leads back into the game', () => {
    const nf = read('public/404.html')
    expect(nf).toMatch(/<meta name="robots" content="noindex"/)
    expect(nf).toMatch(/<a class="go" href="\/">Back to the game<\/a>/)
    // served at any depth: every local link and icon is absolute
    expect(nf).not.toMatch(/(href|src)="\.\//)
  })
})
