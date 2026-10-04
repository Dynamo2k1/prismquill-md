# Security policy

## Reporting a vulnerability

Please open a private security advisory in the GitHub repository rather than a public issue. Include the affected version, a minimal reproduction, the impact, and any suggested mitigation.

## Trust boundary

PrismQuill reads and edits local Markdown selected by the user. Markdown content is untrusted. Raw HTML is disabled, generated HTML is sanitized, navigation is intercepted, and the renderer runs with Node.js disabled, context isolation enabled, and Chromium sandboxing enabled.

Filesystem access is limited to the files and folders the user has opened: each open file's canonical path and everything beneath each open folder's canonical path. Symlinks that resolve outside those boundaries are rejected. The local image protocol accepts only supported image formats within the same boundaries. The list of open files and folders is saved in the application's settings and restored on the next launch, at the same trust level as the recent-items list; closing an item in the explorer removes it from that boundary.

PrismQuill does not protect a file from other programs running with the same operating-system account. Review changes carefully before saving files from an untrusted source.
