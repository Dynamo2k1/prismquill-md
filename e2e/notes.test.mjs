import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { afterEach, test } from 'node:test'
import { answerDialogs, createWorkspace, editMode, eventually, openFile } from './app.mjs'

let workspace
async function start(files) {
  workspace = await createWorkspace(files)
  return workspace.launch(workspace.library)
}
afterEach(async () => { await workspace?.dispose(); workspace = null })

test('wikilinks open notes, show who links here, and create missing ones', async () => {
  const { page } = await start({
    'README.md': '# Home\n\nSee [[Plan#Second part|the plan]] and [[New idea]].\n\nTopic: #work\n',
    'notes/Plan.md': `# Plan\n\n${'text\n\n'.repeat(60)}## Second part\n\nEnd #Work #home\n`,
    'other.md': 'Also [plan](notes/Plan.md)\n\n`[[Plan]]`\n',
  })
  const asked = answerDialogs(page, true)
  await page.locator('.wikilink.missing', { hasText: 'New idea' }).waitFor()
  await page.locator('.wikilink', { hasText: 'the plan' }).click()
  await page.locator('.tab.active', { hasText: 'Plan.md' }).waitFor()
  await eventually(() => page.locator('.markdown-body h2').evaluate((element) => element.getBoundingClientRect().top < innerHeight), 'the linked heading is in view')
  await eventually(async () => await page.locator('.backlink').count() === 2, 'two documents link here')
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/notes.png` })
  await page.locator('.backlink', { hasText: 'README' }).click()
  await page.locator('.tab.active', { hasText: 'README.md' }).waitFor()
  await page.locator('.wikilink.missing').click()
  await page.locator('.tab.active', { hasText: 'New idea.md' }).waitFor()
  assert.equal(asked.length, 1)
  await fs.stat(workspace.file('New idea.md'))
  await openFile(page, 'README.md')
  await page.locator('.wikilink').nth(1).waitFor()
  assert.equal(await page.locator('.wikilink.missing').count(), 0)
  await page.locator('.markdown-body a.tag').click()
  await page.locator('.search-summary', { hasText: '2 results' }).waitFor()
  await page.getByRole('button', { name: 'Clear search' }).click()
  await page.locator('.tag-list button', { hasText: '#work 2' }).waitFor()
})

test('renaming updates links everywhere, keeps unsaved text, and leaves code alone', async () => {
  const { page } = await start({
    'README.md': '# Home\r\n\r\n[[Plan]] and [p](notes/Plan.md#x) but `[[Plan]]`\r\n',
    'notes/Plan.md': '# Plan\n',
    'open.md': 'Here: [[Plan]]\n',
  })
  const asked = answerDialogs(page, true)
  await openFile(page, 'open.md')
  await editMode(page)
  await page.keyboard.type('unsaved ')
  await page.locator('.tree-file', { hasText: 'Plan.md' }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Rename…' }).click()
  await page.locator('.dialog input').fill('Road map.md')
  await page.keyboard.press('Enter')
  await page.locator('.toast', { hasText: 'Updated 3 links' }).waitFor()
  assert.match(asked[0], /3 links in 2 documents.*unsaved edits/)
  assert.equal(await workspace.read('README.md'), '# Home\r\n\r\n[[Road map]] and [p](notes/Road%20map.md#x) but `[[Plan]]`\r\n')
  assert.equal(await workspace.read('open.md'), 'unsaved Here: [[Road map]]\n')
  await page.locator('.cm-content', { hasText: 'unsaved Here: [[Road map]]' }).waitFor()
  await page.waitForTimeout(700)
  assert.equal(await page.locator('.changes-bar, .changed-banner').count(), 0, 'the app does not report its own change')
})

test('typing [[ suggests notes, and ]( suggests paths', async () => {
  const { page } = await start({ 'README.md': '\n', 'notes/My Plan.md': '# P\n', 'notes/a.md': '', 'z/a.md': '' })
  await editMode(page)
  await page.keyboard.type('[[pla', { delay: 30 })
  await page.locator('.cm-tooltip-autocomplete li', { hasText: 'My Plan' }).waitFor()
  await page.waitForTimeout(150)
  await page.keyboard.press('Enter')
  await page.keyboard.type(' [x](not', { delay: 30 })
  await page.locator('.cm-tooltip-autocomplete li', { hasText: 'notes/My%20Plan.md' }).waitFor()
  await page.keyboard.press('Escape')
  await page.keyboard.type(' ')
  await page.keyboard.press('Control+s')
  await eventually(async () => (await workspace.read('README.md')).startsWith('[[My Plan]] [x](not'), 'the link is completed')
})
