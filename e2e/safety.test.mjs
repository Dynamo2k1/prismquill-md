import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { afterEach, test } from 'node:test'
import { createWorkspace, editMode, eventually, openFile } from './app.mjs'

let workspace
async function start(files, ...targets) {
  workspace = await createWorkspace(files)
  return workspace.launch(...(targets.length > 0 ? targets : [workspace.library]))
}
afterEach(async () => { await workspace?.dispose(); workspace = null })

const editorText = (page) => page.locator('.cm-content').innerText()
const saved = (page) => page.locator('.statusbar .saved-state').waitFor()

test('editing a CRLF file changes only the edited line', async () => {
  const { page } = await start({ 'README.md': '\ufeff# One\r\n\r\nTwo\r\nThree\r\n' })
  await editMode(page)
  await page.keyboard.press('Control+End')
  await page.keyboard.type('Four')
  await page.keyboard.press('Control+s')
  await saved(page)
  assert.equal(await workspace.read('README.md'), '\ufeff# One\r\n\r\nTwo\r\nThree\r\nFour')
})

test('unsaved edits come back after a crash', async () => {
  const { app, page } = await start({ 'README.md': 'Start\n' })
  await editMode(page)
  await page.keyboard.type('precious ')
  await page.waitForTimeout(1600)
  const closed = app.waitForEvent('close')
  app.process().kill('SIGKILL')
  await closed
  assert.equal(await workspace.read('README.md'), 'Start\n')
  const again = await workspace.launch()
  await eventually(async () => (await editorText(again.page)).includes('precious'), 'draft is restored')
  await again.page.locator('.statusbar .dirty-state').waitFor()
})

test('closing with unsaved edits asks, and each answer does what it says', async () => {
  const { app, page } = await start({ 'README.md': 'Start\n' })
  const answer = (choice) => app.evaluate(({ dialog }, value) => {
    dialog.showMessageBoxSync = (_window, options) => { globalThis.asked = options.message; return value }
  }, choice)
  const close = () => app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].close() })
  await editMode(page)
  await page.keyboard.type('mine ')
  await answer(2)
  await close()
  await eventually(() => app.evaluate(() => Boolean(globalThis.asked)), 'the prompt appears')
  assert.equal(await page.locator('.statusbar .dirty-state').count(), 1, 'cancel keeps the window and the edits')
  await answer(0)
  const closed = app.waitForEvent('close')
  await close()
  await closed
  assert.equal(await workspace.read('README.md'), 'mine Start\n')

  const second = await workspace.launch()
  await editMode(second.page)
  await second.page.keyboard.type('throwaway ')
  await second.page.waitForTimeout(1500)
  await second.app.evaluate(({ dialog }) => { dialog.showMessageBoxSync = () => 1 })
  const ended = second.app.waitForEvent('close')
  await second.app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].close() })
  await ended
  assert.equal(await workspace.read('README.md'), 'mine Start\n')
  const third = await workspace.launch()
  await saved(third.page)
  assert.ok(!(await editorText(third.page)).includes('throwaway'), 'discarded edits stay discarded')
})

test('renaming right after typing with autosave keeps the edit in the renamed file', async () => {
  const { page } = await start({ 'README.md': '# Home\n', 'a.md': 'Text\n' })
  await page.locator('.status-toggle').click()
  await openFile(page, 'a.md')
  await editMode(page)
  await page.keyboard.type('edit ')
  await page.locator('.tree-file', { hasText: 'a.md' }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Rename…' }).click()
  await page.locator('.dialog input').fill('b.md')
  await page.keyboard.press('Enter')
  await page.locator('.tab.active .tab-name', { hasText: 'b.md' }).waitFor()
  await eventually(async () => await workspace.read('b.md') === 'edit Text\n', 'the renamed file has the edit')
  await page.waitForTimeout(1300)
  await assert.rejects(fs.stat(workspace.file('a.md')), 'the old name is not recreated')
})
