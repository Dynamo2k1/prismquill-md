import assert from 'node:assert/strict'
import http from 'node:http'
import { afterEach, test } from 'node:test'
import { createWorkspace, editMode, eventually, openFile } from './app.mjs'

let workspace
async function start(files, ...targets) {
  workspace = await createWorkspace(files)
  return workspace.launch(...(targets.length > 0 ? targets : [workspace.library]))
}
afterEach(async () => { await workspace?.dispose(); workspace = null })

const mode = (page, name) => page.locator(`.mode-switch [aria-label="${name}"]`).click()
const longText = Array.from({ length: 150 }, (_, index) => `## Part ${index + 1}\n\nText of part ${index + 1}.\n`).join('\n')

/** The heading nearest the top of the preview. */
const topHeading = (page) => page.evaluate(() => {
  const top = document.querySelector('.preview-pane').getBoundingClientRect().top
  const headings = [...document.querySelectorAll('.markdown-body h2')]
  const nearest = headings.reduce((best, item) => Math.abs(item.getBoundingClientRect().top - top) < Math.abs(best.getBoundingClientRect().top - top) ? item : best)
  return Number(/Part (\d+)/.exec(nearest.textContent)[1])
})

test('typing in Split updates the preview in place', async () => {
  const { page } = await start({ 'README.md': '# Title\n\nFirst\n\n```mermaid\ngraph TD; A-->B\n```\n' })
  await mode(page, 'Split')
  await page.locator('.mermaid-block svg').waitFor({ timeout: 20_000 })
  await page.evaluate(() => {
    document.querySelector('.markdown-body h1').kept = true
    document.querySelector('.mermaid-block svg').kept = true
  })
  await page.locator('.cm-content').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.type('Added at the end')
  await page.locator('.markdown-body p', { hasText: 'Added at the end' }).waitFor()
  assert.equal(await page.evaluate(() => document.querySelector('.markdown-body h1').kept), true, 'unchanged content is not rebuilt')
  assert.equal(await page.evaluate(() => document.querySelector('.mermaid-block svg').kept), true, 'the diagram is not redrawn')
})

test('Ctrl+F finds text in the preview, also across bold', async () => {
  const { page } = await start({ 'README.md': 'One **wo**rd here\n\nanother word\n\nend\n' })
  await page.locator('.markdown-body p').first().waitFor()
  await page.keyboard.press('Control+f')
  await page.locator('.find-bar input').fill('word')
  await page.locator('.find-count', { hasText: '1 of 2' }).waitFor()
  await page.keyboard.press('Enter')
  await page.locator('.find-count', { hasText: '2 of 2' }).waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.find-bar').waitFor({ state: 'detached' })
})

test('switching between modes keeps the reading position', async () => {
  const { page } = await start({ 'README.md': longText })
  await page.locator('.markdown-body h2').first().waitFor()
  await page.evaluate(() => document.querySelectorAll('.markdown-body h2')[79].scrollIntoView({ block: 'start' }))
  await page.waitForTimeout(400)
  const before = await topHeading(page)
  await mode(page, 'Edit')
  await page.waitForTimeout(600)
  assert.ok(before > 70, `the preview was scrolled, at part ${before}`)
  await page.locator('.cm-line', { hasText: `Part ${before}` }).first().waitFor()
  await mode(page, 'Preview')
  await page.waitForTimeout(600)
  const after = await topHeading(page)
  assert.ok(Math.abs(after - before) <= 1, `part ${before} became part ${after}`)
})

test('links open neighbouring documents, and Back returns', async () => {
  const { page } = await start({ 'README.md': '[guide](docs/guide) [folder](docs) [links](#links)\n\n# Links\n', 'docs/guide.md': '# Guide\n', 'docs/README.md': '# Docs\n' })
  await page.locator('.markdown-body a', { hasText: 'guide' }).click()
  await page.locator('.tab.active', { hasText: 'guide.md' }).waitFor()
  await page.keyboard.press('Alt+ArrowLeft')
  await page.locator('.markdown-body a', { hasText: 'folder' }).click()
  await page.locator('.markdown-body h1', { hasText: 'Docs' }).waitFor()
  await page.keyboard.press('Alt+ArrowLeft')
  await page.locator('.markdown-body h1#links').waitFor()
})

test('documents cannot reach the network or use permissions', async () => {
  let requests = 0
  const server = http.createServer((_request, response) => { requests += 1; response.end() })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const address = `http://127.0.0.1:${server.address().port}/x.png`
    const { page } = await start({ 'README.md': `![Badge](https://example.invalid/a.png) ![Plain](${address})\n` })
    await page.locator('.remote-image', { hasText: 'Badge' }).waitFor()
    await page.locator('.image-notice').waitFor()
    await page.evaluate((url) => { new Image().src = url; return fetch(url).catch(() => null) }, address)
    await page.waitForTimeout(300)
    assert.equal(requests, 0)
    assert.equal(await page.evaluate(() => navigator.permissions.query({ name: 'geolocation' }).then((result) => result.state)), 'denied')
  } finally { server.close() }
})

test('PDF export has bookmarks and no links into temporary folders', async () => {
  const { app, page } = await start({ 'README.md': `# Top\n\n[other](other.md) [web](https://example.com/)\n\n\`\`\`\n${'line\n'.repeat(90)}\`\`\`\n`, 'other.md': 'x\n' })
  const target = workspace.file('out.pdf')
  await app.evaluate(({ dialog, shell }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath })
    shell.showItemInFolder = () => undefined
  }, target)
  await page.locator('.markdown-body h1').waitFor()
  await page.keyboard.press('Control+Shift+p')
  await page.locator('.palette-input input').fill('>Export as PDF')
  await page.keyboard.press('Enter')
  const { readFile } = await import('node:fs/promises')
  let pdf = ''
  await eventually(async () => { pdf = await readFile(target, 'latin1'); return pdf.includes('%%EOF') }, 'the PDF is written', 20_000)
  assert.ok(pdf.includes('/Outlines'), 'headings become bookmarks')
  assert.ok(!pdf.includes('prismquill-export'), 'no temporary paths')
  assert.ok(pdf.includes('https://example.com/'), 'web links stay')
})

test('back and forward remember where typing happened in several files', async () => {
  const { page } = await start({ 'README.md': '# Home\n', 'a.md': longText })
  await openFile(page, 'a.md')
  await editMode(page)
  await page.keyboard.type('x')
  await openFile(page, 'README.md')
  await openFile(page, 'a.md')
  assert.ok((await page.locator('.cm-content').innerText()).startsWith('x## Part 1'))
})
