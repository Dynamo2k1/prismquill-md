# Security policy

## Reporting a vulnerability

Please open a private security advisory in the GitHub repository rather than a public issue. Include the affected version, a minimal reproduction, the impact, and any suggested mitigation.

## Trust boundary

PrismQuill reads and edits local Markdown selected by the user. Markdown content is untrusted. Raw HTML is disabled, generated HTML is sanitized, navigation is intercepted, and the renderer runs with Node.js disabled, context isolation enabled, and Chromium sandboxing enabled.

Filesystem access is limited to the currently open file or the canonical path of the current directory. Symlinks that resolve outside that boundary are rejected. The local image protocol accepts only supported image formats within the same boundary.

PrismQuill does not protect a file from other programs running with the same operating-system account. Review changes carefully before saving files from an untrusted source.
