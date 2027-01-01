import { afterEach, test } from 'node:test'
import { createWorkspace, editMode, eventually } from './app.mjs'

let workspace
afterEach(async () => { await workspace?.dispose(); workspace = null })

test('tables can be written and changed from the keyboard and the toolbar', async () => {
  workspace = await createWorkspace({ 'README.md': '\n' })
  const { page } = await workspace.launch(workspace.library)
  const saved = async (text) => {
    await page.keyboard.press('Control+s')
    await eventually(async () => await workspace.read('README.md') === text, `the file holds ${JSON.stringify(text)}`).catch(async (error) => {
      throw new Error(`${error.message}, but it holds ${JSON.stringify(await workspace.read('README.md'))}`)
    })
  }
  await editMode(page)
  const button = page.getByRole('button', { name: /^Table/ })
  await button.click()
  for (const key of ['Shift+Tab', 'Name', 'Tab', 'Size', 'Tab', 'pear', 'Tab', '10', 'Tab', 'apple', 'Tab', '9']) {
    if (/Tab/.test(key)) await page.keyboard.press(key)
    else await page.keyboard.type(key)
  }
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.keyboard.type('after')
  await saved('| Name  | Size |\n| ----- | ---- |\n| pear  | 10   |\n| apple | 9    |\n\nafter\n\n')

  await page.locator('.cm-line', { hasText: '10' }).getByText('10').click()
  await button.click()
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/table.png` })
  await page.getByRole('menuitem', { name: 'Sort rows A to Z' }).click()
  await button.click()
  await page.getByRole('menuitem', { name: 'Align column right' }).click()
  await saved('| Name  | Size |\n| ----- | ---: |\n| apple |    9 |\n| pear  |   10 |\n\nafter\n\n')
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+z')
  await saved('| Name  | Size |\n| ----- | ---- |\n| pear  | 10   |\n| apple | 9    |\n\nafter\n\n')
})
