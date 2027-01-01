import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { answerDialogs, createWorkspace, editMode, eventually } from './app.mjs'

let workspace
afterEach(async () => { await workspace?.dispose(); workspace = null })

/** Opens a file whose saves are slow to report back, and undoes an edit while its save is running. */
async function undoDuringSave() {
  workspace = await createWorkspace({ 'README.md': 'start\n', 'other.md': 'other\n' })
  const { app, page } = await workspace.launch(workspace.library)
  await app.evaluate(({ ipcMain }) => {
    const save = ipcMain._invokeHandlers.get('document:save')
    ipcMain.removeHandler('document:save')
    ipcMain.handle('document:save', async (...args) => {
      const result = await save(...args)
      await new Promise((resolve) => setTimeout(resolve, 1200))
      return result
    })
  })
  await editMode(page)
  await page.keyboard.type('x')
  await page.keyboard.press('Control+s')
  await eventually(async () => await workspace.read('README.md') === 'xstart\n', 'the first save reached the file')
  await page.keyboard.press('Control+z')
  await page.locator('.cm-line', { hasText: /^start$/ }).waitFor()
  return page
}

test('a save asked for while another one runs is not lost after an undo', async () => {
  const page = await undoDuringSave()
  await page.locator('.statusbar .dirty-state').waitFor({ timeout: 900 })
  await page.keyboard.press('Control+s')
  await eventually(async () => await workspace.read('README.md') === 'start\n', 'the file holds what the editor shows')
  await page.locator('.statusbar .saved-state').waitFor()
})

test('closing a tab after an undo during a save asks first', async () => {
  const page = await undoDuringSave()
  const asked = answerDialogs(page, false)
  await page.keyboard.press('Control+w')
  await eventually(() => asked.length === 1, 'the app asks before it closes the tab')
  assert.match(asked[0], /Discard unsaved changes to README\.md/)
  assert.equal(await page.locator('.cm-line', { hasText: /^start$/ }).count(), 1)
})
