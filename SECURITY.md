# Security policy

## Reporting a vulnerability

Please open a private security advisory in the GitHub repository rather than a public issue. Include the affected version, a minimal reproduction, the impact, and any suggested mitigation.

## Trust boundary

PrismQuill reads and edits local Markdown selected by the user. Markdown content is untrusted. Raw HTML is disabled, generated HTML is sanitized, navigation is intercepted, and the renderer runs with Node.js disabled, context isolation enabled, and Chromium sandboxing enabled.

Filesystem access is limited to the files and folders the user has opened: each open file's canonical path and everything beneath each open folder's canonical path. Symlinks that resolve outside those boundaries are rejected. The local image protocol accepts only supported image formats within the same boundaries, plus the folder that holds a file opened on its own, so its images can be shown. The list of open files and folders is saved in the application's settings and restored on the next launch, at the same trust level as the recent-items list; closing an item in the explorer removes it from that boundary.

The page showing a document has no network access, except for HTTPS images in the documents where the user allowed them, and choosing a spell check language downloads its dictionary from Google, and system permissions such as location, camera and notifications are refused. Only the app's own page can call the file operations.

Word export uses the separately installed program Pandoc. Pandoc reads the cleaned page in its sandbox, the app then removes everything but text and embedded pictures, and the Word file is written in the sandbox too wherever the installed Pandoc can do that, so a document cannot make it open files or addresses.

Up to 60 earlier versions of each edited or changed document are kept for 60 days in the application's data folder, readable by your account only. This can be turned off, and all versions deleted, in Settings.

Unsaved edits are backed up in the application's data folder so they survive a crash, and removed once they are saved or discarded.

PrismQuill does not protect a file from other programs running with the same operating-system account. Review changes carefully before saving files from an untrusted source.
