import { useEffect, type KeyboardEvent, type RefObject } from 'react'

const FOCUSABLE = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]'

/** Keeps Tab inside an open dialog, and returns the focus to where it was when the dialog closes. */
export function useDialogFocus(dialog: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    const element = dialog.current
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Tab' || !element) return
      const items = Array.from(element.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((item) => item.tabIndex >= 0 && item.offsetParent !== null)
      const first = items[0]
      const last = items.at(-1)
      if (!first || !last) { event.preventDefault(); return }
      const inside = element.contains(document.activeElement)
      if (event.shiftKey ? !inside || document.activeElement === first || document.activeElement === element : !inside || document.activeElement === last) {
        event.preventDefault()
        ;(event.shiftKey ? last : first).focus()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      // Another part of the app may have taken the focus on purpose, such as a file that was just opened.
      if (before?.isConnected && (document.activeElement === document.body || document.activeElement === null)) before.focus()
    }
  }, [dialog])
}

/** Left and right arrows (and Home/End) move through tabs or radio buttons and choose the one reached. */
export function chooseWithArrows(event: KeyboardEvent<HTMLElement>, selector: string) {
  const target = event.target as HTMLElement
  if (!target.matches(selector) || event.ctrlKey || event.altKey || event.metaKey) return
  const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(selector))
  const index = items.indexOf(target)
  const next = { ArrowRight: index + 1, ArrowDown: index + 1, ArrowLeft: index - 1, ArrowUp: index - 1, Home: 0, End: items.length - 1 }[event.key]
  if (next === undefined) return
  event.preventDefault()
  const item = items[(next + items.length) % items.length]
  item.focus()
  item.click()
}

let typed = ''
let typedAt = 0

/** File-manager keys for a tree: arrows, Home, End, Enter, Space, and typing the start of a name. */
export function treeKeyDown(event: KeyboardEvent<HTMLElement>) {
  const target = event.target as HTMLElement
  if (target.getAttribute('role') !== 'treeitem' || event.ctrlKey || event.altKey || event.metaKey) return
  const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="treeitem"]'))
  const index = items.indexOf(target)
  const level = Number(target.getAttribute('aria-level') ?? 1)
  const expanded = target.getAttribute('aria-expanded')
  let next: HTMLElement | undefined
  if (event.key === 'ArrowDown') next = items[index + 1]
  else if (event.key === 'ArrowUp') next = items[index - 1]
  else if (event.key === 'Home') next = items[0]
  else if (event.key === 'End') next = items.at(-1)
  else if (event.key === 'ArrowRight') {
    if (expanded === 'false') target.click()
    else if (expanded === 'true') next = items[index + 1]
  } else if (event.key === 'ArrowLeft') {
    if (expanded === 'true') target.click()
    else next = items.slice(0, index).reverse().find((item) => Number(item.getAttribute('aria-level') ?? 1) < level)
  } else if (event.key === ' ') target.click()
  else if (event.key.length === 1) {
    const now = Date.now()
    typed = now - typedAt < 700 ? typed + event.key.toLowerCase() : event.key.toLowerCase()
    typedAt = now
    const from = typed.length > 1 ? index : index + 1
    next = [...items.slice(from), ...items.slice(0, from)].find((item) => (item.dataset.name ?? '').toLowerCase().startsWith(typed))
  } else return
  event.preventDefault()
  next?.focus()
}

/** A tree is one stop for Tab: the row used last, else the selected one, else the first. */
export function useTreeTabStop(tree: RefObject<HTMLElement | null>, enabled = true) {
  useEffect(() => {
    const element = tree.current
    if (!element || !enabled) return
    let current: HTMLElement | null = null
    const update = () => {
      const stop = current?.isConnected ? current : element.querySelector<HTMLElement>('[role="treeitem"][aria-selected="true"]') ?? element.querySelector<HTMLElement>('[role="treeitem"]')
      for (const item of element.querySelectorAll<HTMLElement>('[role="treeitem"]')) item.tabIndex = item === stop ? 0 : -1
    }
    const onFocus = (event: FocusEvent) => {
      const row = (event.target as HTMLElement).closest<HTMLElement>('[role="treeitem"]')
      if (row) { current = row; update() }
    }
    update()
    const observer = new MutationObserver(update)
    observer.observe(element, { childList: true, subtree: true })
    element.addEventListener('focusin', onFocus)
    return () => { observer.disconnect(); element.removeEventListener('focusin', onFocus) }
  }, [enabled, tree])
}
