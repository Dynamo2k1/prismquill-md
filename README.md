# PrismQuill MD

![PrismQuill MD](docs/prismquill-workspace.png)

**PrismQuill MD** is a local-first desktop Markdown library, reader, and editor. Watch your documents change, see exactly what changed, and never lose a word: when an AI assistant, a script, or a sync tool edits an open file, PrismQuill marks the changes and keeps the earlier version. Keep any number of files and folders open side by side in the explorer, move between documents with tabs and a fuzzy Quick Open, and read them in a polished GitHub-style preview.

It combines that preview with a CodeMirror source editor, live split view, a document outline, syntax highlighting, dark and light themes, relative image support, and safe local file access.

## Features

- Keep multiple Markdown files and folders open together; single files you no longer have open are pruned automatically once the library holds 50 entries
- Restore the open files, folders, and tabs on the next launch
- Switch documents with tabs; each tab keeps its own unsaved edits and undo history
- Browse in a single-click *preview tab* that is replaced as you move on; double-click or edit to keep it
- Jump to any file with fuzzy **Quick Open** (`Ctrl + P`)
- Navigate long documents from the **Outline** panel, which follows your scroll position
- Edit in CodeMirror with Markdown highlighting, search and replace, and per-line cursor status
- Switch between **Preview**, **Split**, and **Edit** modes without losing your place
- **Find in the preview** (`Ctrl + F`), and go **back and forward** through followed links (`Alt + ←` / `Alt + →`)
- Drop Markdown files or folders on the window to open them
- Render tables, task lists, headings, blockquotes, images, and fenced code
- Render **Mermaid diagrams**, **KaTeX math** (`$inline$`, `$$block$$`, and fenced `math`), GitHub **callouts** (`> [!NOTE]`, `[!TIP]`, `[!WARNING]`, …), footnotes, `==highlights==`, `:emoji:` shortcodes, image sizes (`![Map|300](map.png)`), and YAML front matter as a metadata card
- Tick task checkboxes in the preview to update the Markdown source
- Keep the editor and preview aligned line by line in **Split** mode, in both scroll directions
- **Search the text of every file** in the library (`Ctrl + Shift + F`), with match case, whole word, and regular expressions
- Create, rename, and delete files and folders from the explorer's right-click menu (deleting moves to the system trash)
- **See what another program changed**: when an AI assistant, a script, or a sync tool edits an open file, it reloads in place, the changed parts are marked, and you can step through them or compare before and after
- **Connect notes** with `[[wikilinks]]`: suggestions while you type, a *Linked from* list under the outline, and a click creates a missing note
- **Rename without breaking links**: links in other documents are updated when you rename a file or folder, after asking
- Collect documents with `#tags` or front matter `tags`; the search panel lists them all
- **Daily notes** (`Ctrl+Shift+D`) and **templates**: put Markdown files in a `Templates` folder and pick one for a new file. `{{title}}`, `{{date}}`, `{{date:dddd, D MMMM}}`, `{{time}}`, `{{yesterday}}`, `{{tomorrow}}` and `{{cursor}}` are filled in; a template named `Daily` is used for daily notes
- **Tables** that line themselves up: `Tab` moves to the next cell, `Enter` to the next row, and the table button adds, deletes, aligns and sorts columns and rows
- **Fold** headings, lists and code with the arrows beside the line numbers
- **Export to Word** with real headings, tables and formulas (needs the free program [Pandoc](https://pandoc.org/installing.html))
- **Replace in all files** with a preview of every change, files you can leave out, and one-click undo
- **Go back in time** with local version history (Command palette → *Version history*); kept only on your computer, and you can turn it off
- **Keep your unsaved edits** when the file changes underneath you; a banner asks which version to use, and the other one stays in the history
- **Recover unsaved edits** after a crash, and save files in one step so they are never left half-written
- **Leave files as they are**: encoding, byte order mark, and line endings are kept, so only the lines you edit change
- Turn on **autosave** from the status bar
- Format with shortcuts or the format bar (bold, italic, links, headings, lists, tasks, code, tables); lists continue on Enter
- Paste a URL over selected text to make a link; paste or drop an image to save it into an `assets/` folder next to the document
- **Export** any document as a standalone HTML file or a paginated PDF with bookmarks, with diagrams, math, and images embedded
- Run any action from the **command palette** (`Ctrl + Shift + P`); type `:` in Quick Open to go to a line
- Write without distractions in **focus mode** (`Ctrl + Shift + Enter`), and adjust the reading text size
- Take the built-in feature tour from the welcome screen or the command palette
- Highlight common programming languages and copy individual code blocks
- Follow relative links between documents inside the open folders, with the same heading anchors as GitHub
- Images from the internet stay **blocked until you allow them**, so opening a file tells nobody
- Load relative local images through a restricted app protocol
- Detect external file changes before saving
- Start file dialogs in the folder you used last, and remember recent files and folders
- Choose the theme (or follow the system), reading font, page width, line spacing and editor text size in **Settings** (`Ctrl + ,`), or add your own `custom.css`
- Check spelling in 50+ languages; it is off until you choose one, which downloads that dictionary once
- Use everything from the keyboard: arrow keys and type-to-find in the explorer, arrows in tabs and modes
- Launch from the desktop menu, or open a path directly from the command line

## Download

Ready-made installers are on the [Releases page](https://github.com/Dynamo2k1/prismquill-md/releases/latest):

| Platform | File | How to install |
| --- | --- | --- |
| Windows 10/11 | `PrismQuill-MD-Setup-<version>-x64.exe` | Run it and follow the installer. If SmartScreen appears, choose **More info → Run anyway** (the app is not code-signed). |
| Ubuntu / Debian | `PrismQuill-MD-<version>-amd64.deb` | `sudo apt install ./PrismQuill-MD-*.deb` |
| Other Linux | `PrismQuill-MD-<version>-x86_64.AppImage` | `chmod +x PrismQuill-MD-*.AppImage`, then run it |

Every installer adds PrismQuill MD with its icon to the Start menu or applications menu and registers it for `.md` files.

## Install from source (Linux)

PrismQuill requires Node.js 22.12 or newer and Git.

```bash
git clone https://github.com/Dynamo2k1/prismquill-md.git
cd prismquill-md
./install.sh
```

The installer downloads dependencies, builds the app, and adds **PrismQuill MD** with its icon to your applications menu and to the file manager's **Open With** list for Markdown files. On Ubuntu 24.04 and newer it also offers to install a small AppArmor profile (with `sudo`) that Electron's security sandbox needs there.

To make PrismQuill the default application for Markdown files:

```bash
xdg-mime default prismquill-md.desktop text/markdown
```

The launcher points at the folder you cloned into, so re-run `./install.sh` if you move it. To update, run `git pull` and launch again (the interface rebuilds automatically); run `./install.sh` again if dependencies changed. Remove the launcher with `./install.sh --uninstall`. Launcher build output is logged to `~/.local/state/prismquill-md/launcher.log`.

## Run from source

On any platform:

```bash
npm ci
npm run build
npm start
```

Open a file or folder directly:

```bash
npm start -- ~/notes/README.md
npm start -- ~/notes
```

From this checkout, the included launcher also accepts either kind of path and builds the interface when needed:

```bash
./bin/prismquill-md ~/notes
```

For development with live reload:

```bash
npm run dev
```

## Keyboard shortcuts

| Action | Shortcut |
| --- | --- |
| Open Markdown file | `Ctrl/Cmd + O` |
| Open folder | `Ctrl/Cmd + Shift + O` |
| Quick Open / Command palette | `Ctrl/Cmd + P` / `Ctrl/Cmd + Shift + P` |
| Search in all files | `Ctrl/Cmd + Shift + F` |
| New Markdown file | `Ctrl/Cmd + N` |
| Save / Save all | `Ctrl/Cmd + S` / `Ctrl/Cmd + Alt + S` |
| Close tab / Reopen closed tab | `Ctrl/Cmd + W` / `Ctrl/Cmd + Shift + T` |
| Next / previous tab | `Ctrl + Tab` / `Ctrl + Shift + Tab` |
| Toggle sidebar | `Ctrl/Cmd + \` (or `Ctrl/Cmd + B` outside the editor) |
| Toggle outline | `Ctrl/Cmd + Shift + L` |
| Toggle edit/preview | `Ctrl/Cmd + E` |
| Focus mode | `Ctrl/Cmd + Shift + Enter` (`Esc` to leave) |
| Settings | `Ctrl/Cmd + ,` |
| All shortcuts | `Ctrl/Cmd + /` |
| Bold / italic / link | `Ctrl/Cmd + B` / `Ctrl/Cmd + I` / `Ctrl/Cmd + K` (in the editor) |
| Strikethrough / inline code | `Ctrl/Cmd + Shift + X` / ``Ctrl/Cmd + ` `` |
| Heading 1–6 | `Ctrl/Cmd + 1` … `Ctrl/Cmd + 6` |
| Numbered / bulleted / task list | `Ctrl/Cmd + Shift + 7` / `8` / `9` |
| Back / forward | `Alt + ←` / `Alt + →` |
| Find in the preview | `Ctrl/Cmd + F` |
| Find / replace in the editor | `Ctrl/Cmd + F` / `Ctrl/Cmd + H` |
| Refresh library | `F5` |

## Build installable packages

Generated packages are written to `bin/`, which Git ignores; publish them through a GitHub Release instead of committing them.

| Command | Output |
| --- | --- |
| `npm run package:linux` | AppImage and `.deb` |
| `npm run package:appimage` | AppImage only |
| `npm run package:win` | Windows NSIS installer (`.exe`); on Linux this needs [Wine](https://www.winehq.org/) |
| `npm run package` | Installers for the current platform |

If the system does not provide FUSE 2, use the AppImage's extraction mode or the unpacked executable produced beside it:

```bash
./bin/PrismQuill-MD-*.AppImage --appimage-extract-and-run
./bin/linux-unpacked/prismquill-md
```

## Publish a release

The [Release workflow](.github/workflows/release.yml) builds the Windows installer on Windows and the Linux packages on Linux, then attaches all of them to a GitHub Release. Update `version` in `package.json` if needed, then push a matching tag:

```bash
git tag v0.2.0
git push origin v0.2.0
```

Follow the build under the repository's **Actions** tab; the release appears under **Releases** when it finishes. Running the workflow manually from the Actions tab builds the installers as downloadable artifacts without publishing a release.

## Website

The download page in [`site/`](site/) is a static page that links to the latest GitHub Release. To deploy it on [Vercel](https://vercel.com):

1. Sign in with GitHub, choose **Add New → Project**, and import this repository.
2. Set **Root Directory** to `site`, **Framework Preset** to **Other**, and leave the build command and output directory empty.
3. Select **Deploy**. Later pushes to `main` redeploy automatically.

Or from the command line: `npx vercel site` for a preview, then `npx vercel site --prod`.

## Security model

Markdown can come from untrusted sources, so PrismQuill treats it as data:

- Raw HTML is disabled and rendered output is sanitized.
- The renderer has no Node.js access.
- Electron context isolation, Chromium sandboxing, and web security stay enabled.
- Documents get no network access and no system permissions; only images you allowed may load from the internet.
- The preload bridge exposes a small, typed set of operations.
- Document reads, writes, relative links, and local images are confined to the files and folders you opened, after canonical-path checks.
- Only `http`, `https`, and `mailto` links may open outside the application.
- Saves compare modification times and ask before overwriting an externally changed file.
- Mermaid runs with `securityLevel: 'strict'`; exported HTML carries a Content-Security-Policy that blocks scripts.
- Creating, renaming, deleting, and pasting images are limited to the open folders, and deletion uses the system trash.

See [SECURITY.md](SECURITY.md) for reporting guidance and the practical trust boundary.

## Project structure

```text
electron/          Main process, isolated preload bridge, and the feature tour
src/components/    React interface components
src/hooks/         Library and tab state
src/lib/           Markdown rendering, Mermaid, export, editor commands, tree, fuzzy search, and outline utilities
src/styles.css     Application and Markdown presentation
build-resources/   Application icon source and generated PNG
bin/               Portable launcher for this checkout
scripts/           Desktop launcher installer
site/              Static download website (deployed on Vercel)
install.sh         One-step install from source on Linux
```

## Validation

Run the complete local check:

```bash
npm run check
```

This executes the unit tests, strict TypeScript build, production Vite build, and syntax checks for both Electron process files. After a build, `npm run test:e2e` drives the real app with throwaway files and a throwaway profile.

## License

[MIT](LICENSE)
