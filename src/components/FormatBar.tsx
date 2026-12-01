import { Bold, Code, Heading1, Heading2, Heading3, Italic, Link, List, ListChecks, ListOrdered, Minus, Quote, SquareCode, Strikethrough, Table } from 'lucide-react'
import type { FormatCommand } from '../lib/editorCommands'

const GROUPS: Array<Array<{ command: FormatCommand; label: string; shortcut?: string; icon: typeof Bold }>> = [
  [
    { command: 'heading-1', label: 'Heading 1', shortcut: 'Ctrl+1', icon: Heading1 },
    { command: 'heading-2', label: 'Heading 2', shortcut: 'Ctrl+2', icon: Heading2 },
    { command: 'heading-3', label: 'Heading 3', shortcut: 'Ctrl+3', icon: Heading3 },
  ],
  [
    { command: 'bold', label: 'Bold', shortcut: 'Ctrl+B', icon: Bold },
    { command: 'italic', label: 'Italic', shortcut: 'Ctrl+I', icon: Italic },
    { command: 'strike', label: 'Strikethrough', shortcut: 'Ctrl+Shift+X', icon: Strikethrough },
    { command: 'code', label: 'Inline code', shortcut: 'Ctrl+`', icon: Code },
    { command: 'link', label: 'Link', shortcut: 'Ctrl+K', icon: Link },
  ],
  [
    { command: 'bullet-list', label: 'Bulleted list', shortcut: 'Ctrl+Shift+8', icon: List },
    { command: 'number-list', label: 'Numbered list', shortcut: 'Ctrl+Shift+7', icon: ListOrdered },
    { command: 'task-list', label: 'Task list', shortcut: 'Ctrl+Shift+9', icon: ListChecks },
    { command: 'quote', label: 'Quote', icon: Quote },
  ],
  [
    { command: 'code-block', label: 'Code block', icon: SquareCode },
    { command: 'table', label: 'Table', icon: Table },
    { command: 'rule', label: 'Horizontal rule', icon: Minus },
  ],
]

export function FormatBar({ onFormat }: { onFormat: (command: FormatCommand) => void }) {
  return (
    <div className="format-bar" role="toolbar" aria-label="Formatting">
      {GROUPS.map((group, index) => (
        <div className="format-group" key={index}>
          {group.map(({ command, label, shortcut, icon: Icon }) => (
            <button
              key={command}
              className="format-button"
              title={shortcut ? `${label} (${shortcut})` : label}
              aria-label={label}
              // Keep focus (and the selection) in the editor.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onFormat(command)}
            >
              <Icon size={15} />
            </button>
          ))}
        </div>
      ))}
    </div>
  )
}
