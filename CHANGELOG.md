# Changelog

## 0.3.0 (2027-01-01)

### New
- Export as Word, with real formulas and diagrams as pictures; needs the free program Pandoc
- Tables line up while you type: move with `Tab` and `Enter`, and add, delete, align and sort from the table button
- Daily notes with `Ctrl+Shift+D`, and templates for new files
- Fold headings, lists and code in the editor

### Fixed
- After undoing an edit while it was being saved, the next save was ignored and a tab could close without asking
- On a slow computer, the first words typed in a new file could land above its title
- Typing in very long documents is faster

## 0.2.0 (2027-01-01)

### Your words are safe
- Unsaved edits come back after a crash, and closing the window asks what to do with them
- Saving keeps encoding, byte order mark and line endings, and replaces the file in one step
- Renaming, deleting and changes from outside no longer lose or misplace edits
- Undo, cursor and reading position survive tab switches and reloads

### See what changed
- Changes made by other programs are marked in the preview and the editor
- Local version history with compare and restore

### Connected notes
- Wikilinks, embedded pictures, tags, and a list of the documents that link here
- Suggestions for notes, paths and tags while typing
- Links are updated when a file or folder is renamed

### Reading and writing
- Replace in all files, with a preview and undo
- Find in the preview, back and forward, and the same place kept between Edit, Split and Preview
- Settings for theme, fonts, page width, spacing and your own CSS; optional spell check
- Highlights, image sizes, hidden comments, and heading links that match GitHub
- PDF export with bookmarks
- Multiple cursors, and full keyboard use of the explorer, tabs and dialogs

### Privacy and security
- Images from the internet are blocked until allowed, per document
- Documents have no other network access and no system permissions
- Electron 45 and updated libraries
- The app is about 220 MB smaller once installed, and cannot be started as a plain Node.js program
- Releases come with checksums

## 0.1.0

First version.
