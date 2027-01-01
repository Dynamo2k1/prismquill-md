import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { createWorkspace, eventually, openFile } from './app.mjs'

let workspace
async function start(files) {
  workspace = await createWorkspace(files)
  return workspace.launch(workspace.library)
}
afterEach(async () => { await workspace?.dispose(); workspace = null })
const today = (page) => page.evaluate(() => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((part) => String(part).padStart(2, '0')).join('-') })

test('a new file can start from a template', async () => {
  const { page } = await start({ 'README.md': '# Home\n', 'Templates/Meeting.md': '# {{title}}\n\nOn {{date}}\n\n- {{cursor}}\n\nEnd\n' })
  await page.keyboard.press('Control+n')
  await page.getByRole('textbox', { name: 'File name' }).fill('Kickoff')
  await page.getByRole('combobox', { name: 'Start from' }).selectOption({ label: 'Meeting' })
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/template.png` })
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Create' }).click({ timeout: 1000 }).catch(() => {})
  await page.locator('.tab.active', { hasText: 'Kickoff.md' }).waitFor()
  await page.locator('.cm-focused').waitFor()
  await page.keyboard.type('first point')
  await page.keyboard.press('Control+s')
  const date = await today(page)
  await eventually(async () => await workspace.read('Kickoff.md') === `# Kickoff\n\nOn ${date}\n\n- first point\n\nEnd\n`, 'the template is filled in and the cursor is in place')
})

test('the daily note is created once and then opened again', async () => {
  const { page } = await start({ 'README.md': '# Home\n' })
  await page.keyboard.press('Control+Shift+D')
  const date = await today(page)
  await page.locator('.tab.active', { hasText: date }).waitFor()
  await page.locator('.cm-focused').waitFor()
  await page.keyboard.type('woke up')
  await page.keyboard.press('Control+s')
  await eventually(async () => (await workspace.read(`Daily/${date}.md`)).includes('woke up'), 'the note is saved')
  assert.match(await workspace.read(`Daily/${date}.md`), /^# \S.*\n\nwoke up$/, 'writing starts below the title')
  const text = await workspace.read(`Daily/${date}.md`)
  await openFile(page, 'README.md')
  await page.keyboard.press('Control+Shift+D')
  await page.locator('.tab.active', { hasText: date }).waitFor()
  assert.equal(await workspace.read(`Daily/${date}.md`), text)
})
