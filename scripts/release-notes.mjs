// Prints the changelog of one version, for the release page. Usage: node scripts/release-notes.mjs 0.2.0
import fs from 'node:fs'
import path from 'node:path'

const version = process.argv[2]
const changelog = fs.readFileSync(path.resolve(import.meta.dirname, '..', 'CHANGELOG.md'), 'utf8')
const section = changelog.split(/^## /m).slice(1).find((part) => part.split(/\s/, 1)[0] === version)
if (!section) throw new Error(`CHANGELOG.md has no section for ${version}.`)
console.log(`${section.slice(section.indexOf('\n')).trim()}

### Installing

- **Windows:** run the \`.exe\`. The app is not code-signed yet, so choose **More info → Run anyway** if Windows asks.
- **Ubuntu and Debian:** \`sudo apt install ./PrismQuill-MD-${version}-amd64.deb\`
- **Other Linux:** make the \`.AppImage\` executable and start it.

\`SHA256SUMS.txt\` holds the checksums of all files.`)
