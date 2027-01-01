import { Bold, Code, Heading1, Heading2, Heading3, Italic, Link, List, ListChecks, ListOrdered, Minus, Quote, SquareCode, Strikethrough, Table } from 'lucide-react'
import { useState } from 'react'
import { createPortal } from 'react-dom'
import type { FormatCommand } from '../lib/editorCommands'
import { TABLE_COMMANDS, type TableCommand } from '../lib/tables'
import { ContextMenu } from './ContextMenu'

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
    { command: 'table', label: 'Table: add one, or change the one with the cursor', icon: Table },
    { command: 'rule', label: 'Horizontal rule', icon: Minus },
  ],
]

type Props = {
  onFormat: (command: FormatCommand) => void
  inTable: () => boolean
  onTable: (command: TableCommand) => void
}

export function FormatBar({ onFormat, inTable, onTable }: Props) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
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
              onClick={(event) => {
                if (command !== 'table' || !inTable()) { onFormat(command); return }
                const { left, bottom } = event.currentTarget.getBoundingClientRect()
                setMenu({ x: left, y: bottom + 4 })
              }}
            >
              <Icon size={15} />
            </button>
          ))}
        </div>
      ))}
      {menu && createPortal(
        <ContextMenu {...menu} onClose={() => setMenu(null)} items={TABLE_COMMANDS.map((entry) => entry ? { label: entry[1], danger: entry[0].startsWith('delete'), onSelect: () => onTable(entry[0]) } : { kind: 'separator' })} />,
        document.body,
      )}
    </div>
  )
}
