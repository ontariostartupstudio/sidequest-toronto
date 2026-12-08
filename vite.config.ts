/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// base './' keeps asset paths relative so the same build runs inside Capacitor later.
export default defineConfig({
  base: './',
  plugins: [react()],
  build: { target: 'es2022', chunkSizeWarningLimit: 2500 },
  // the map tests build the whole nav grid; GitHub's runners are several times slower than a laptop
  test: { include: ['src/**/*.test.ts'], testTimeout: 30_000 },
})
