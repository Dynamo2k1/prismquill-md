# PrismQuill MD

![PrismQuill MD](docs/prismquill-workspace.png)

**PrismQuill MD** is a local-first desktop Markdown library, reader, and editor. Open one document for focused reading, or open a whole folder and move through every `.md` and `.markdown` file from a searchable tree.

It combines a GitHub-style preview with an uncluttered source editor, live split view, syntax highlighting, dark and light themes, relative image support, and safe local file access.

## Features

- Open a single Markdown file or an entire directory
- Browse nested folders from a collapsible sidebar
- Filter large Markdown libraries by file name or path
- Switch between **Preview**, **Split**, and **Edit** modes
- Render tables, task lists, headings, blockquotes, images, and fenced code
- Highlight common programming languages and copy individual code blocks
- Follow relative links between documents inside the current workspace
- Load relative local images through a restricted app protocol
- Detect external file changes before saving
- Remember recent files and folders
- Show word, character, and line counts
- Toggle polished dark and light themes
- Open a path directly from the command line

## Quick start

PrismQuill requires Node.js 22.12 or newer.

```bash
git clone https://github.com/Dynamo2k1/prismquill-md.git
cd prismquill-md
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
| Save | `Ctrl/Cmd + S` |
| Toggle sidebar | `Ctrl/Cmd + B` |
| Toggle edit/preview | `Ctrl/Cmd + E` |
| Insert two spaces in the editor | `Tab` |

## Build installable packages

Create a portable Linux AppImage directly in `bin/`:

```bash
npm run package:appimage
./bin/*.AppImage
```

If the system does not provide FUSE 2, use the AppImage's extraction mode or the unpacked executable produced beside it:

```bash
./bin/PrismQuill-MD-*.AppImage --appimage-extract-and-run
./bin/linux-unpacked/prismquill-md
```

To create both an AppImage and Debian package, run:

```bash
npm run package
```

Generated packages are written to `bin/`. They are intentionally ignored by Git because release binaries should be attached to a GitHub Release instead of stored in the source history. The small `bin/prismquill-md` source-checkout launcher remains tracked. Electron Builder may require system packaging tools for the selected targets.

## Security model

Markdown can come from untrusted sources, so PrismQuill treats it as data:

- Raw HTML is disabled and rendered output is sanitized.
- The renderer has no Node.js access.
- Electron context isolation, Chromium sandboxing, and web security stay enabled.
- The preload bridge exposes a small, typed set of operations.
- Document reads, writes, relative links, and local images are confined to the open workspace after canonical-path checks.
- Only `http`, `https`, and `mailto` links may open outside the application.
- Saves compare modification times and ask before overwriting an externally changed file.

See [SECURITY.md](SECURITY.md) for reporting guidance and the practical trust boundary.

## Project structure

```text
electron/          Main process and isolated preload bridge
src/components/    React interface components
src/lib/           Markdown rendering and tree utilities
src/styles.css     Application and Markdown presentation
build-resources/   Application icon source and generated PNG
bin/               Portable launcher for this checkout
```

## Validation

Run the complete local check:

```bash
npm run check
```

This executes the unit tests, strict TypeScript build, production Vite build, and syntax checks for both Electron process files.

## License

[MIT](LICENSE)
