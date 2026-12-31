// Starts a packaged app and checks that it opens, renders and searches a document.
// Usage: node scripts/smoke-test.mjs <program> [arguments…]
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright-core'

const [program, ...extra] = process.argv.slice(2)
const directory = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'prismquill-smoke-')))
const library = path.join(directory, 'library')
await fs.mkdir(library)
await fs.writeFile(path.join(library, 'README.md'), '# Packaged\n\nneedle $x^2$\n\n```mermaid\nflowchart LR\n  A --> B\n```\n')
const child = spawn(program, [...extra, '--remote-debugging-port=0', `--user-data-dir=${path.join(directory, 'profile')}`, library], { stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32' })
let log = ''
let browser
try {
  const address = await new Promise((resolve, reject) => {
    setTimeout(() => reject(new Error('The app did not start in time.')), 60_000).unref()
    child.once('error', reject)
    child.once('exit', (code) => reject(new Error(`The app ended with code ${code}.`)))
    child.stdout.on('data', (data) => { log += data })
    child.stderr.on('data', (data) => {
      log += data
      const match = /DevTools listening on (ws:\S+)/.exec(log)
      if (match) resolve(match[1])
    })
  })
  browser = await chromium.connectOverCDP(address)
  const context = browser.contexts()[0]
  const page = context.pages()[0] ?? await context.waitForEvent('page')
  page.setDefaultTimeout(20_000)
  await page.locator('.markdown-body h1', { hasText: 'Packaged' }).waitFor()
  await page.locator('.markdown-body .katex').first().waitFor()
  await page.locator('.mermaid-block svg').waitFor()
  await page.keyboard.press('Control+Shift+F')
  await page.keyboard.type('needle')
  await page.locator('.search-hit', { hasText: 'needle' }).waitFor()
  assert.equal(await page.evaluate(() => typeof window.require), 'undefined')
  console.log('The packaged app starts, renders and searches.')
} catch (error) {
  console.error(log)
  throw error
} finally {
  await browser?.close().catch(() => {})
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'])
  else { try { process.kill(-child.pid, 'SIGKILL') } catch { /* Already gone. */ } }
  await fs.rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => {})
}
process.exit(0)
