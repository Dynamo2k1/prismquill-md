---
title: Welcome to PrismQuill MD
tags: [tour, markdown, features]
---

# Welcome to PrismQuill MD ✨

This page is a tour of everything PrismQuill can render and do. It is a normal Markdown file, so you can edit it freely. Press **Ctrl+E** to switch between editing and reading, or pick **Split** in the toolbar to see both at once. :rocket:

> [!TIP]
> Press **Ctrl+Shift+P** to open the command palette. Every action in the app is listed there with its shortcut.

## Callouts

> [!NOTE]
> Callouts use GitHub's syntax: `> [!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]` and `[!CAUTION]`.

> [!WARNING] Custom titles work too
> Write the title on the same line as the marker.

## Math

Inline math such as $e^{i\pi} + 1 = 0$ sits inside a sentence, and display math gets its own block:

$$
\int_{-\infty}^{\infty} e^{-x^2}\,dx = \sqrt{\pi}
$$

## Diagrams

```mermaid
flowchart LR
  A[Write Markdown] --> B{Preview}
  B -->|Looks good| C[Export PDF]
  B -->|Needs work| A
```

```mermaid
sequenceDiagram
  participant You
  participant PrismQuill
  You->>PrismQuill: Edit a file in another app
  PrismQuill-->>You: Reloads it automatically
```

## Tasks you can tick in the preview

- [x] Open this tour
- [ ] Click a checkbox in the preview — the Markdown source updates
- [ ] Paste an image into the editor (it is saved to an `assets/` folder)
- [ ] Right-click a file in the explorer to rename or delete it

## Code

```ts
function greet(name: string) {
  return `Hello, ${name}!`
}
```

## Tables, footnotes and emoji

| Shortcut | Action |
| --- | --- |
| Ctrl+P | Quick open a file |
| Ctrl+Shift+F | Search inside every file |
| Ctrl+Shift+Enter | Focus mode |
| Ctrl+/ | Every keyboard shortcut |

PrismQuill keeps your files on your own disk.[^local] :sparkles:

[^local]: Nothing is uploaded anywhere; the app works fully offline.
