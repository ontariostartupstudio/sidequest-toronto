/// <reference types="vitest/config" />
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

/**
 * `vite preview` answers like Vercel does, so the smoke tests can check the same things locally: `/privacy` serves
 * `privacy.html` (vercel.json's cleanUrls), and an unknown path gets `404.html` with a 404 status.
 */
function previewLikeVercel(): Plugin {
  return {
    name: 'preview-like-vercel',
    configurePreviewServer(server) {
      const dist = resolve(server.config.root, server.config.build.outDir)
      return () =>
        server.middlewares.use((req, res, next) => {
          const path = decodeURIComponent((req.url ?? '/').split('?')[0])
          const file = join(dist, path)
          if (path.endsWith('/') || (existsSync(file) && statSync(file).isFile())) return next()
          res.statusCode = 404
          res.setHeader('Content-Type', 'text/html; charset=utf-8')
          res.end(readFileSync(join(dist, '404.html')))
        })
    },
  }
}

// base './' keeps asset paths relative so the same build runs inside Capacitor later.
// appType 'mpa': no catch-all to index.html, so unknown paths are 404s here too (as on Vercel).
export default defineConfig({
  base: './',
  appType: 'mpa',
  plugins: [react(), previewLikeVercel()],
  build: { target: 'es2022', chunkSizeWarningLimit: 2500 },
  // the map tests build the whole nav grid; GitHub's runners are several times slower than a laptop
  test: { include: ['src/**/*.test.ts'], testTimeout: 30_000 },
})
