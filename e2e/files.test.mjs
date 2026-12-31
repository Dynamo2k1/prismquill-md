import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { afterEach, test } from 'node:test'
import { answerDialogs, createWorkspace, editMode, eventually, openFile } from './app.mjs'

let workspace
async function start(files, ...targets) {
  workspace = await createWorkspace(files)
  return workspace.launch(...(targets.length > 0 ? targets : [workspace.library]))
}
afterEach(async () => { await workspace?.dispose(); workspace = null })

const editorText = (page) => page.locator('.cm-content').innerText()
const saved = (page) => page.locator('.statusbar .saved-state').waitFor()

test('a file changed elsewhere reloads without moving the cursor, and asks when there are edits', async () => {
  const lines = Array.from({ length: 200 }, (_, index) => `Line ${index + 1}`)
  const { page } = await start({ 'README.md': lines.join('\n') })
  const asked = answerDialogs(page, false)
  await editMode(page)
  await page.keyboard.press('Control+End')
  await page.locator('.statusbar', { hasText: 'Ln 200' }).waitFor()
  await workspace.write('README.md', ['New first line', ...lines].join('\n'))
  await page.locator('.statusbar', { hasText: 'Ln 201' }).waitFor()
  await page.keyboard.type(' mine')
  await workspace.write('README.md', 'theirs')
  await page.locator('.changed-banner').waitFor()
  assert.ok((await editorText(page)).includes('mine'))
  assert.deepEqual(asked, [], 'nothing interrupts typing')
  await page.getByRole('button', { name: 'Keep my edits' }).click()
  await page.keyboard.press('Control+s')
  await eventually(async () => (await workspace.read('README.md')).endsWith('Line 200 mine'), 'kept edits are saved')
  assert.deepEqual(asked, [])
})

test('live updates keep working after another editor replaces the file', async () => {
  const { page } = await start({ 'solo.md': 'v1\n' }, 'solo.md')
  for (const version of ['v2', 'v3']) {
    await workspace.write('.solo.tmp', `${version}\n`)
    await fs.rename(workspace.file('.solo.tmp'), workspace.file('solo.md'))
    await page.locator('.markdown-body', { hasText: version }).waitFor()
  }
})

test('a deleted file keeps its unsaved text and can be saved again', async () => {
  const { page } = await start({ 'README.md': '# Home\n', 'a.md': 'Text\n' })
  const asked = answerDialogs(page, false)
  await openFile(page, 'a.md')
  await editMode(page)
  await page.keyboard.type('keep ')
  await fs.rm(workspace.file('a.md'))
  await page.locator('.changed-banner', { hasText: 'deleted' }).waitFor()
  await page.getByRole('button', { name: 'Close tab', exact: true }).click()
  assert.equal(asked.length, 1, 'closing asks before dropping edits')
  await page.getByRole('button', { name: /Keep editing/ }).click()
  await page.locator('.cm-content').click()
  await page.keyboard.press('Control+s')
  await eventually(async () => (await workspace.read('a.md')).includes('keep'), 'the file is recreated')
})

test('undo survives switching tabs', async () => {
  const { page } = await start({ 'README.md': 'Home\n', 'a.md': 'Text\n' })
  await editMode(page)
  await page.keyboard.type('typed ')
  await openFile(page, 'a.md')
  await openFile(page, 'README.md')
  await page.locator('.cm-content').click()
  await page.keyboard.press('Control+z')
  await saved(page)
  assert.equal((await editorText(page)).trim(), 'Home')
})

test('images beside a single file load, and several files open at once', async () => {
  const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
  const { page } = await start({ 'one.md': '![p](assets/p.png)\n', 'two words.md': 'Two\n', 'assets/p.png': pixel }, 'one.md', 'two words.md')
  await eventually(async () => await page.locator('.tab').count() === 2, 'both files open')
  await openFile(page, 'one.md')
  await eventually(() => page.locator('.markdown-body img').evaluate((image) => image.naturalWidth === 1), 'the image loads')
})

test('a new empty folder shows up in the explorer', async () => {
  const { page } = await start({ 'README.md': '# Home\n' })
  await page.locator('.root-row').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'New folder…' }).click()
  await page.locator('.dialog input').fill('Ideas')
  await page.keyboard.press('Enter')
  await page.locator('.tree-folder', { hasText: 'Ideas' }).waitFor()
})

for (const [name, leave] of [
  ['closing the window', ({ BrowserWindow }) => { setTimeout(() => BrowserWindow.getAllWindows()[0].close(), 20) }],
  ['Quit', ({ app }) => { setTimeout(() => app.quit(), 20) }],
]) {
  test(`${name} ends the app, also when there is nothing left to save`, async () => {
    const { app, page } = await start({ 'README.md': '# Home\n' })
    await page.locator('.markdown-body h1').waitFor()
    await page.waitForTimeout(2500)
    const exited = new Promise((resolve) => app.process().once('exit', () => resolve(true)))
    await app.evaluate(leave)
    assert.ok(await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 5000, false))]), 'no process stays behind')
  })
}

test('front matter is not highlighted as a heading', async () => {
  const { page } = await start({ 'README.md': '---\ntitle: x\n---\n\n# Real\n' })
  await page.locator('.mode-switch [aria-label="Edit"]').click()
  const size = (text) => page.locator('.cm-line', { hasText: text }).locator('span').last().evaluate((element) => parseFloat(getComputedStyle(element).fontSize))
  await page.locator('.cm-line', { hasText: 'Real' }).locator('span').last().waitFor()
  assert.ok(await size('Real') > await size('title'))
})
