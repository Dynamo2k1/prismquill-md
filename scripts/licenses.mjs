// Collects the licences of all libraries that are built into the app, for the installers.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const output = execFileSync('npm ls --omit=dev --all --parseable', { cwd: root, shell: true, encoding: 'utf8', maxBuffer: 64e6 })
const folders = [...new Set(output.split(/\r?\n/).filter((line) => line && path.resolve(line) !== root))]
const sections = new Map()
for (const folder of folders) {
  const { name, version, license } = JSON.parse(fs.readFileSync(path.join(folder, 'package.json'), 'utf8'))
  const files = fs.readdirSync(folder).filter((file) => /^(licen[cs]e|copying|notice)/i.test(file) && fs.statSync(path.join(folder, file)).isFile())
  const texts = files.map((file) => fs.readFileSync(path.join(folder, file), 'utf8').trim())
  sections.set(`${name} ${version}`, [`${name} ${version} (${typeof license === 'string' ? license : license?.type ?? 'see text'})`, ...texts].join('\n\n'))
}
if (sections.size === 0) throw new Error('No libraries found; run npm ci first.')
const text = [...sections.keys()].sort().map((key) => sections.get(key)).join(`\n\n${'-'.repeat(72)}\n\n`)
fs.writeFileSync(path.join(root, 'dist', 'THIRD-PARTY-LICENSES.txt'), `${text}\n`)
console.log(`Licences of ${sections.size} libraries written.`)
