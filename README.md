# PrismQuill MD

![PrismQuill MD](docs/prismquill-workspace.png)

**PrismQuill MD** is a local-first desktop Markdown library, reader, and editor. Keep any number of files and folders open side by side in the explorer, move between documents with tabs and a fuzzy Quick Open, and read them in a polished GitHub-style preview.

It combines that preview with a CodeMirror source editor, live split view, a document outline, syntax highlighting, dark and light themes, relative image support, and safe local file access.

## Features

- Keep multiple Markdown files and folders open together; they stay in the explorer until you close them
- Restore the open files, folders, and tabs on the next launch
- Switch documents with tabs; each tab keeps its own unsaved edits and undo history
- Browse in a single-click *preview tab* that is replaced as you move on; double-click or edit to keep it
- Jump to any file with fuzzy **Quick Open** (`Ctrl + P`)
- Navigate long documents from the **Outline** panel, which follows your scroll position
- Edit in CodeMirror with Markdown highlighting, search and replace, and per-line cursor status
- Switch between **Preview**, **Split**, and **Edit** modes
- Render tables, task lists, headings, blockquotes, images, and fenced code
- Highlight common programming languages and copy individual code blocks
- Follow relative links between documents inside the open folders
- Load relative local images through a restricted app protocol
- Detect external file changes before saving
- Start file dialogs in the folder you used last, and remember recent files and folders
- Toggle polished dark and light themes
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
| Quick Open | `Ctrl/Cmd + P` |
| Save / Save all | `Ctrl/Cmd + S` / `Ctrl/Cmd + Alt + S` |
| Close tab / Reopen closed tab | `Ctrl/Cmd + W` / `Ctrl/Cmd + Shift + T` |
| Next / previous tab | `Ctrl + Tab` / `Ctrl + Shift + Tab` |
| Toggle sidebar | `Ctrl/Cmd + B` |
| Toggle outline | `Ctrl/Cmd + Shift + L` |
| Toggle edit/preview | `Ctrl/Cmd + E` |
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
git tag v0.1.0
git push origin v0.1.0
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
- The preload bridge exposes a small, typed set of operations.
- Document reads, writes, relative links, and local images are confined to the files and folders you opened, after canonical-path checks.
- Only `http`, `https`, and `mailto` links may open outside the application.
- Saves compare modification times and ask before overwriting an externally changed file.

See [SECURITY.md](SECURITY.md) for reporting guidance and the practical trust boundary.

## Project structure

```text
electron/          Main process and isolated preload bridge
src/components/    React interface components
src/hooks/         Library and tab state
src/lib/           Markdown rendering, tree, fuzzy search, and outline utilities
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

This executes the unit tests, strict TypeScript build, production Vite build, and syntax checks for both Electron process files.

## License

[MIT](LICENSE)
