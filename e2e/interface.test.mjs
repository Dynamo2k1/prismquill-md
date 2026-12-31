import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import net from 'node:net'
import path from 'node:path'
import { createRequire } from 'node:module'
import { afterEach, test } from 'node:test'
import { createWorkspace, editMode, eventually, openFile } from './app.mjs'

let workspace
async function start(files, ...targets) {
  workspace = await createWorkspace(files)
  return workspace.launch(...(targets.length > 0 ? targets : [workspace.library]))
}
afterEach(async () => { await workspace?.dispose(); workspace = null })

const focusedName = (page) => page.evaluate(() => document.activeElement?.dataset.name ?? document.activeElement?.getAttribute('aria-label'))

test('settings apply at once and survive a restart', async () => {
  const { app, page } = await start({ 'README.md': '# Home\n' })
  const settings = path.join(await app.evaluate(({ app: electron }) => electron.getPath('userData')), 'settings.json')
  await page.keyboard.press('Control+,')
  await page.getByRole('combobox', { name: 'Theme' }).selectOption('light')
  await page.getByRole('combobox', { name: 'Reading font' }).selectOption('serif')
  await page.getByRole('combobox', { name: 'Page width' }).selectOption('narrow')
  await page.getByRole('combobox', { name: 'Editor text size' }).selectOption('20')
  const check = async (target) => assert.deepEqual(await target.evaluate(() => {
    const body = getComputedStyle(document.querySelector('.markdown-body'))
    return [document.documentElement.dataset.theme, body.maxWidth, body.fontFamily.includes('Georgia'), getComputedStyle(document.querySelector('.cm-editor')).fontSize]
  }), ['light', '680px', true, '20px'])
  await check(page)
  await page.keyboard.press('Escape')
  await page.locator('.settings-sheet').waitFor({ state: 'detached' })
  await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].setBounds({ x: 40, y: 40, width: 1000, height: 700 }) })
  await app.close()
  const again = await workspace.launch()
  await again.page.locator('.markdown-body h1').waitFor().catch(async (error) => {
    throw new Error(`${error.message}\nWindow: ${await again.page.locator('body').innerText()}\nSettings: ${await fs.readFile(settings, 'utf8').catch(String)}`)
  })
  await check(again.page)
  const size = await again.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getNormalBounds().width)
  assert.ok(Math.abs(size - 1000) < 4, `the window size is remembered (${size})`)
})

test('custom.css changes the look', async () => {
  const { app, page } = await start({ 'README.md': '# Home\n' })
  const folder = await app.evaluate(({ app: electron }) => electron.getPath('userData'))
  await fs.writeFile(`${folder}/custom.css`, '.markdown-body h1 { color: rgb(1, 2, 3); }')
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await eventually(() => page.evaluate(() => getComputedStyle(document.querySelector('.markdown-body h1')).color === 'rgb(1, 2, 3)'), 'the style applies')
})

test('the explorer, tabs and dialogs work from the keyboard', async () => {
  const { page } = await start({ 'README.md': '# Home\n', 'alpha.md': 'a\n', 'docs/beta.md': 'b\n', 'docs/gamma.md': 'g\n' })
  await page.locator('.tree-row').first().waitFor()
  assert.equal(await page.locator('.file-tree [role="treeitem"][tabindex="0"]').count(), 1, 'the tree is one stop for Tab')
  await page.locator('.root-row').focus()
  await page.keyboard.press('ArrowDown')
  assert.equal(await focusedName(page), 'docs')
  await page.keyboard.press('ArrowLeft')
  assert.equal(await page.locator('[data-name="beta.md"]').count(), 0, 'left closes a folder')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  assert.equal(await focusedName(page), 'beta.md')
  await page.keyboard.press('ArrowLeft')
  assert.equal(await focusedName(page), 'docs', 'left goes to the parent')
  await page.keyboard.type('al')
  assert.equal(await focusedName(page), 'alpha.md', 'typing finds a name')
  await page.keyboard.press('Enter')
  await page.locator('.tab.active', { hasText: 'alpha.md' }).waitFor()
  await openFile(page, 'gamma.md')
  await page.locator('.tab.active').focus()
  await page.keyboard.press('ArrowLeft')
  await page.locator('.tab.active', { hasText: 'alpha.md' }).waitFor()
  await page.locator('.mode-switch [aria-checked="true"]').focus()
  await page.keyboard.press('Control+,')
  await page.locator('.settings-sheet').waitFor()
  for (let index = 0; index < 14; index += 1) {
    await page.keyboard.press('Tab')
    assert.ok(await page.evaluate(() => Boolean(document.activeElement?.closest('.settings-sheet'))), 'Tab stays in the dialog')
  }
  await page.keyboard.press('Escape')
  await eventually(() => page.evaluate(() => Boolean(document.activeElement?.closest('.mode-switch'))), 'focus returns')
})

test('allowing internet images covers only the document they were allowed in', async () => {
  let connections = 0
  const server = net.createServer((socket) => { connections += 1; socket.on('error', () => undefined); socket.destroy() })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const image = (name) => `https://127.0.0.1:${server.address().port}/${name}.png`
    const { page } = await start({
      'README.md': `![One](${image('one')})\n`,
      'other.md': `![Two](${image('two')})\n\n\`\`\`mermaid\nflowchart TD\n  A@{ img: "${image('diagram')}", label: "Photo", h: 60 }\n\`\`\`\n`,
    })
    await page.locator('.remote-image').waitFor()
    assert.equal(connections, 0)
    await page.getByRole('button', { name: 'Show here' }).click()
    await eventually(() => connections > 0, 'the allowed image is requested')
    await openFile(page, 'other.md')
    await page.locator('.mermaid-block svg').waitFor({ timeout: 20_000 })
    const before = connections
    await page.waitForTimeout(500)
    assert.equal(await page.locator('.remote-image').count(), 1)
    assert.equal(await page.locator('.mermaid-block image').count(), 0)
    await page.evaluate((url) => { new Image().src = url }, image('sneaky'))
    await page.waitForTimeout(400)
    assert.equal(connections, before, 'the other document loads nothing')
  } finally { server.close() }
})

test('there are no known accessibility violations', async () => {
  const { app, page } = await start({ 'README.md': `# Home\n\n#tag [[a]] [[missing]]\n\n> [!NOTE]\n> Text with [a link](a.md) and \`code\`.\n\n> [!TIP]\n> x\n\n> [!IMPORTANT]\n> x\n\n> [!WARNING]\n> x\n\n> [!CAUTION]\n> x\n\n- [ ] task\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n\`\`\`js\nconst a = 1 // comment\n\`\`\`\n\n    ${'indented code '.repeat(20)}\n`, 'a.md': '# A\n' })
  await page.evaluate(await fs.readFile(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8'))
  // While a dialog is open, only the dialog counts: what is behind it is blurred and out of reach.
  const scan = async (label, area = 'body') => {
    await page.waitForTimeout(400)
    const problems = await page.evaluate(async (selector) => {
      const result = await window.axe.run(selector, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] })
      return result.violations.map(({ id, nodes }) => `${id}: ${nodes.slice(0, 3).map((node) => node.target.join(' ')).join(' | ')}`)
    }, area)
    return problems.map((problem) => `${label} — ${problem}`)
  }
  const found = []
  for (const theme of ['dark', 'light']) {
    await page.keyboard.press('Control+,')
    await page.getByRole('combobox', { name: 'Theme' }).selectOption(theme)
    found.push(...await scan(`${theme} settings`, '.palette-backdrop'))
    await page.keyboard.press('Escape')
    await page.locator('.mode-switch [aria-label="Split"]').click()
    // Narrow windows hide labels and make code scroll.
    for (const width of [1400, 1000]) {
      await app.evaluate(({ BrowserWindow }, size) => { BrowserWindow.getAllWindows()[0].setBounds({ x: 0, y: 0, width: size, height: 750 }) }, width)
      found.push(...await scan(`${theme} split ${width}`))
    }
  }
  await page.keyboard.press('Control+p')
  found.push(...await scan('quick open', '.palette-backdrop'))
  assert.deepEqual(found, [])
})

test('the editor offers a menu for text', async () => {
  const { app, page } = await start({ 'README.md': 'Some text\n' })
  await app.evaluate(({ Menu }) => {
    const build = Menu.buildFromTemplate
    Menu.buildFromTemplate = (template) => { const menu = build(template); menu.popup = () => { globalThis.shown = template.map((item) => item.role ?? item.label ?? item.type) }; return menu }
  })
  await editMode(page)
  await page.locator('.cm-content').click({ button: 'right' })
  await eventually(() => app.evaluate(() => globalThis.shown?.includes('paste')), 'the menu has Paste')
})
