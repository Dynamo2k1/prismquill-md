import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import { useDialogFocus } from '../lib/focus'

export type MenuItem =
  | { kind?: 'item'; label: string; icon?: React.ReactNode; danger?: boolean; disabled?: boolean; onSelect: () => void }
  | { kind: 'separator' }

type Props = {
  x: number
  y: number
  items: MenuItem[]
  onClose: () => void
}

export function ContextMenu({ x, y, items, onClose }: Props) {
  const menu = useRef<HTMLDivElement>(null)
  useDialogFocus(menu)
  const [position, setPosition] = useState({ left: x, top: y })

  useLayoutEffect(() => {
    const element = menu.current
    if (!element) return
    const { width, height } = element.getBoundingClientRect()
    setPosition({
      left: Math.max(4, Math.min(x, window.innerWidth - width - 4)),
      top: Math.max(4, Math.min(y, window.innerHeight - height - 4)),
    })
    element.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
  }, [x, y])

  useEffect(() => {
    const close = () => onClose()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); onClose() }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        const buttons = Array.from(menu.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])
        const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
        buttons[(index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length]?.focus()
      }
    }
    window.addEventListener('blur', close)
    window.addEventListener('resize', close)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('blur', close)
      window.removeEventListener('resize', close)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [onClose])

  return (
    <div className="menu-backdrop" onMouseDown={onClose} onContextMenu={(event) => { event.preventDefault(); onClose() }}>
      <div className="context-menu" role="menu" ref={menu} style={position} onMouseDown={(event) => event.stopPropagation()}>
        {items.map((item, index) => item.kind === 'separator'
          ? <div key={index} className="menu-separator" role="separator" />
          : (
            <button
              key={item.label}
              role="menuitem"
              className={item.danger ? 'danger' : ''}
              disabled={item.disabled}
              onClick={() => { onClose(); item.onSelect() }}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
      </div>
    </div>
  )
}
