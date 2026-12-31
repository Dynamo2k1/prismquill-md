import fs from 'node:fs/promises'
import os from 'node:os'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { createRequire } from 'node:module'
import { _electron } from 'playwright-core'

const root = path.resolve(import.meta.dirname, '..')
const executablePath = createRequire(import.meta.url)('electron')

/** Ends the app at once, as a crash or power cut would. Its child processes would go on writing otherwise. */
export function kill(child) {
  if (child.exitCode !== null || child.signalCode !== null) return
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'])
  // Playwright starts the app as the leader of its own process group.
  else { try { process.kill(-child.pid, 'SIGKILL') } catch { child.kill('SIGKILL') } }
}

/** A throwaway library and profile; nothing touches the real app's data. */
export async function createWorkspace(files) {
  const directory = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'prismquill-e2e-')))
  const library = path.join(directory, 'library')
  await fs.mkdir(library)
  for (const [name, content] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(library, name)), { recursive: true })
    await fs.writeFile(path.join(library, name), content)
  }
  const running = new Set()
  return {
    library,
    file: (name) => path.join(library, name),
    read: (name) => fs.readFile(path.join(library, name), 'utf8'),
    write: (name, content) => fs.writeFile(path.join(library, name), content),
    async launch(...targets) {
      const args = [root, `--user-data-dir=${path.join(directory, 'profile')}`, ...targets]
      if (process.platform === 'linux') args.unshift('--ozone-platform=x11')
      if (process.env.CI && process.platform === 'linux') args.unshift('--no-sandbox')
      const app = await _electron.launch({ executablePath, args, cwd: library, timeout: 30_000 })
      running.add(app.process())
      const page = await app.firstWindow()
      page.setDefaultTimeout(8000)
      await page.waitForSelector('.app-shell')
      return { app, page }
    },
    async dispose() {
      for (const child of running) kill(child)
      await fs.rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
    },
  }
}

export async function openFile(page, name) {
  await page.keyboard.press('Control+p')
  await page.locator('.palette-input input').fill(name)
  await page.keyboard.press('Enter')
  await page.locator('.tab.active .tab-name', { hasText: name }).waitFor()
}

export async function editMode(page) {
  await page.locator('.mode-switch [aria-label="Edit"]').click()
  await page.locator('.cm-content').click()
  await page.keyboard.press('Control+Home')
}

/** Answers every native confirm() and records what was asked. */
export function answerDialogs(page, accept) {
  const asked = []
  page.on('dialog', async (dialog) => {
    if (dialog.type() === 'beforeunload') return
    asked.push(dialog.message())
    await (accept ? dialog.accept() : dialog.dismiss())
  })
  return asked
}

export async function eventually(check, message, timeout = 6000) {
  const end = Date.now() + timeout
  let last
  for (;;) {
    try { if (await check()) return } catch (error) { last = error }
    if (Date.now() > end) throw new Error(`Timed out: ${message}${last ? ` (${last.message})` : ''}`)
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
}
