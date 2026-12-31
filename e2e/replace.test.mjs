import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { answerDialogs, createWorkspace, editMode, eventually, openFile } from './app.mjs'

let workspace
afterEach(async () => { await workspace?.dispose(); workspace = null })

test('replacing in files shows a preview, asks, keeps line endings and can be undone', async () => {
  const before = { 'README.md': '# Home\n\ncolour one\n', 'a.md': 'Colour and colour\r\nend\r\n', 'keep.md': 'colour stays\n', 'later.md': 'colour later\n' }
  workspace = await createWorkspace(before)
  const { page } = await workspace.launch(workspace.library)
  const asked = answerDialogs(page, true)
  await openFile(page, 'README.md')
  await editMode(page)
  await page.keyboard.type('unsaved ')
  await page.keyboard.press('Control+Shift+F')
  await page.keyboard.type('colour')
  await page.getByRole('button', { name: 'Replace in files' }).click()
  await page.getByLabel('Replace with').fill('$1 color')
  await eventually(async () => await page.locator('.search-hit ins', { hasText: '$1 color' }).count() === 4, 'every line shows its new text')
  await page.getByRole('button', { name: 'Leave keep.md out' }).click()
  await page.locator('.search-hit', { hasText: 'and colour' }).locator('.count-badge', { hasText: '+1' }).waitFor()
  await page.locator('.search-summary', { hasText: '3 results in 3 files' }).waitFor()
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/replace.png` })
  await page.getByRole('button', { name: 'Replace all…' }).click()
  await page.locator('.replace-done', { hasText: 'Replaced 4 in 3 files' }).waitFor()
  assert.match(asked[0], /4 matches in 3 files.*unsaved edits/)
  assert.equal(await workspace.read('a.md'), '$1 color and $1 color\r\nend\r\n')
  assert.equal(await workspace.read('keep.md'), before['keep.md'])
  const readme = await workspace.read('README.md')
  assert.ok(readme.includes('unsaved ') && readme.includes('$1 color one'))
  await page.locator('.cm-content', { hasText: '$1 color one' }).waitFor()

  await workspace.write('later.md', 'someone else wrote this\n')
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await page.locator('.replace-done', { hasText: 'Undid 3 in 2 files. Left alone because they changed: later.md' }).waitFor()
  assert.equal(await workspace.read('a.md'), before['a.md'])
  assert.equal(await workspace.read('later.md'), 'someone else wrote this\n')
  assert.ok((await workspace.read('README.md')).includes('unsaved '), 'undo keeps edits made before the replace')
})
