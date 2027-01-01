import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs/promises'
import { afterEach, test } from 'node:test'
import { createWorkspace, editMode, eventually } from './app.mjs'

let workspace
async function start(files) {
  workspace = await createWorkspace(files)
  return workspace.launch(workspace.library)
}
afterEach(async () => { await workspace?.dispose(); workspace = null })

async function exportWord(app, page) {
  const target = workspace.file('out.docx')
  await app.evaluate(({ dialog, shell }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath })
    dialog.showMessageBox = async (_window, options) => { globalThis.asked = options.message; return { response: 1 } }
    shell.openExternal = async () => undefined
  }, target)
  await page.locator('.markdown-body h1').waitFor()
  await page.keyboard.press('Control+Shift+p')
  await page.locator('.palette-input input').fill('>Export as Word')
  await page.keyboard.press('Enter')
  return target
}

const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

test('Word export keeps structure, formulas, pictures and diagrams', { skip: spawnSync('pandoc', ['--version']).status !== 0 && 'Pandoc is not installed' }, async () => {
  const { app, page } = await start({
    'README.md': '# Title\n\nSome **bold** and $x^2$.\n\n$$\n\\frac{a}{b}\n$$\n\n> [!TIP]\n> Good advice\n\n- [x] done\n- [ ] open\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n```js\nconst a = 1\n```\n\n![local](pixel.png) ![web](https://example.com/a.png) [next](other.md)\n\n```mermaid\nflowchart LR\n  A[Start] --> B[End]\n```\n',
    'other.md': 'x\n',
    'pixel.png': PIXEL,
  })
  const target = await exportWord(app, page)
  await page.locator('.toast', { hasText: /Exported|could not|Error|needs|failed|invalid/i }).waitFor({ timeout: 20_000 })
  assert.match(await page.locator('.toast').innerText(), /Exported out\.docx/)
  const text = execFileSync('pandoc', ['-f', 'docx', '-t', 'markdown', '--wrap=none', target], { encoding: 'utf8' })
  if (process.env.SHOTS) { await fs.copyFile(target, `${process.env.SHOTS}/out.docx`); await fs.writeFile(`${process.env.SHOTS}/out.txt`, text) }
  assert.match(text, /^# Title/m)
  assert.match(text, /\*\*bold\*\* and \$x\^\{?2\}?\$/)
  assert.match(text, /\$\$\\frac\{a\}\{b\}\$\$/)
  assert.match(text, /> \*\*Tip\*\*[\s\S]*Good advice/)
  assert.match(text, /\[x\] done|☒ done|☑ done/)
  assert.match(text, /A\s+B[\s\S]*1\s+2/)
  assert.match(text, /const a = 1/)
  assert.equal(text.match(/!\[/g)?.length, 2, 'the local picture and the diagram')
  assert.ok(!/Copy|prismquill:|other\.md/.test(text), text)
})

test('Word export explains that Pandoc is missing', async () => {
  const { app, page } = await start({ 'README.md': '# Title\n' })
  await app.evaluate(() => { process.env.PATH = ''; process.env.Path = '' })
  await exportWord(app, page)
  await eventually(() => app.evaluate(() => globalThis.asked === 'Word export needs Pandoc'), 'the app says what is missing')
})

test('headings fold in the editor, and jumping into one opens it', async () => {
  const { page } = await start({ 'README.md': '# One\n\nhidden text\n\n# Two\n\nmore\n' })
  await editMode(page)
  await page.keyboard.press('Control+Shift+BracketLeft')
  await page.locator('.cm-foldPlaceholder').waitFor()
  assert.equal(await page.locator('.cm-line', { hasText: 'hidden text' }).count(), 0)
  await page.keyboard.press('Control+p')
  await page.locator('.palette-input input').fill(':3')
  await page.keyboard.press('Enter')
  await page.locator('.cm-line', { hasText: 'hidden text' }).waitFor()
  await page.locator('.cm-gutters').hover()
  await page.locator('.cm-foldGutter [title="Fold line"]').first().click()
  await page.locator('.cm-foldPlaceholder').waitFor()
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/fold.png` })
})
