import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { answerDialogs, createWorkspace, editMode, eventually, openFile } from './app.mjs'

let workspace
async function start(files) {
  workspace = await createWorkspace(files)
  return workspace.launch(workspace.library)
}
afterEach(async () => { await workspace?.dispose(); workspace = null })

const text = `# Plan\n\nIntro stays.\n\n${Array.from({ length: 60 }, (_, index) => `- item ${index + 1}`).join('\n')}\n\nClosing words.\n`

test('changes by another program are marked, can be compared, and undone', async () => {
  const { page } = await start({ 'README.md': text })
  await page.locator('.markdown-body h1').waitFor()
  await workspace.write('README.md', text.replace('Intro stays.', 'Intro was rewritten.').replace('- item 40', '- item forty'))
  await page.locator('.changes-bar', { hasText: '2 changes' }).waitFor()
  await page.locator('.changed-block').first().waitFor()
  assert.deepEqual(await page.locator('.changed-block').allInnerTexts(), ['Intro was rewritten.', 'item forty'])
  await page.getByRole('button', { name: 'Next change' }).click()
  await page.getByRole('button', { name: 'Next change' }).click()
  await page.locator('.changes-bar', { hasText: '2 of 2' }).waitFor()
  await eventually(() => page.locator('.changed-block', { hasText: 'forty' }).evaluate((element) => { const { top } = element.getBoundingClientRect(); return top > 80 && top < innerHeight }), 'the change scrolls into view')
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/changes.png` })

  await workspace.write('README.md', text.replace('Intro stays.', 'Intro was rewritten.'))
  await page.locator('.changes-bar', { hasText: '1 change ' }).waitFor()
  await page.locator('.mode-switch [aria-label="Split"]').click()
  await page.waitForTimeout(300)
  await page.getByRole('button', { name: 'Next change' }).click()
  await page.locator('.cm-changed-line', { hasText: 'rewritten' }).waitFor()

  await page.getByRole('button', { name: 'Compare' }).click()
  await page.locator('.diff-row.removed', { hasText: 'Intro stays.' }).waitFor()
  await page.locator('.diff-row.added', { hasText: 'Intro was rewritten.' }).waitFor()
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/compare.png` })
  await page.getByRole('button', { name: 'Restore this version' }).click()
  await page.locator('.history-sheet').waitFor({ state: 'detached' })
  await page.keyboard.press('Control+s')
  await eventually(async () => await workspace.read('README.md') === text, 'the earlier text is back')
  assert.equal(await page.locator('.changed-block, .changes-bar').count(), 0)
})

test('own saves are kept as versions but never marked, and survive a rename', async () => {
  const { app, page } = await start({ 'README.md': '# Home\n', 'a.md': 'first\n' })
  await openFile(page, 'a.md')
  await editMode(page)
  await page.keyboard.type('second ')
  await page.keyboard.press('Control+s')
  await eventually(async () => await workspace.read('a.md') === 'second first\n', 'saved')
  await page.waitForTimeout(700)
  assert.equal(await page.locator('.changes-bar').count(), 0)
  await page.locator('.tree-file', { hasText: 'a.md' }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Rename…' }).click()
  await page.locator('.dialog input').fill('b.md')
  await page.keyboard.press('Enter')
  await page.locator('.tab.active', { hasText: 'b.md' }).waitFor()
  await page.keyboard.press('Control+Shift+p')
  await page.locator('.palette-input input').fill('>Version history')
  await page.keyboard.press('Enter')
  await eventually(async () => await page.locator('.version').count() === 2, 'the original and the saved version')
  await page.locator('.version').nth(1).click()
  await page.locator('.diff-row.removed', { hasText: /first$/ }).waitFor()
  await app.close()
})

test('edits dropped for the version on disk can be found again', async () => {
  const { page } = await start({ 'README.md': 'Start\n' })
  answerDialogs(page, true)
  await editMode(page)
  await page.keyboard.type('my own words ')
  await workspace.write('README.md', 'Theirs\n')
  await page.getByRole('button', { name: 'Load disk version' }).click()
  await page.locator('.changes-bar').waitFor()
  await page.getByRole('button', { name: 'Compare' }).click()
  await page.locator('.version', { hasText: 'discarded' }).click()
  await page.locator('.diff-row.removed', { hasText: 'my own words' }).waitFor()
})
