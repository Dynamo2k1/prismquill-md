# Contributing

Thanks for improving PrismQuill MD.

## Development setup

1. Install Node.js 22 or newer.
2. Run `npm ci`.
3. Start the Vite and Electron development processes with `npm run dev`.
4. Run `npm run check` before opening a pull request.

Keep filesystem operations in the Electron main process and expose only the narrow operation needed through `electron/preload.cjs`. Treat rendered Markdown and link targets as untrusted input. Changes to the open file and folder boundaries should include focused tests or a clear manual validation procedure.

Use small commits with imperative messages, such as `fix: preserve edits when opening a second path`.
