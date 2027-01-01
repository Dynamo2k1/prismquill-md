import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // Loaded from disk by Electron, so a large main chunk costs no network time.
    chunkSizeWarningLimit: 1200,
  },
  test: {
    include: ['src/**/*.test.{ts,tsx}', 'electron/**/*.test.mjs'],
    environment: 'jsdom',
    // The contrast test reads the colours from the stylesheet.
    css: true,
    // Only for tests that hang; a busy computer can make good ones take longer than the usual 5 seconds.
    testTimeout: 30_000,
    setupFiles: './src/test/setup.ts',
  },
})
