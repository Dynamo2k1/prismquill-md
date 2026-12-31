import { remoteImagesSettled, stripRemoteImages } from './remoteImages'

type MermaidApi = typeof import('mermaid').default

let mermaidPromise: Promise<MermaidApi> | null = null
let queue: Promise<unknown> = Promise.resolve()
let counter = 0
const cache = new Map<string, string>()

function loadMermaid() {
  mermaidPromise ??= import('mermaid').then((module) => module.default)
  return mermaidPromise
}

/** Runs renders one at a time: Mermaid keeps global state and its config is per-call here. */
function serialized<T>(task: () => Promise<T>): Promise<T> {
  const next = queue.then(task, task)
  queue = next.catch(() => undefined)
  return next
}

async function renderDiagram(code: string, dark: boolean): Promise<string> {
  const key = `${dark ? 'dark' : 'light'}\n${code}`
  const cached = cache.get(key)
  if (cached) return cached
  const mermaid = await loadMermaid()
  return serialized(async () => {
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: dark ? 'dark' : 'default',
      fontFamily: 'Inter Variable, Inter, ui-sans-serif, system-ui, sans-serif',
      suppressErrorRendering: true,
      // SVG text labels survive sanitizing and export; HTML labels need <foreignObject>.
      flowchart: { htmlLabels: false },
      htmlLabels: false,
    })
    const id = `prismquill-mermaid-${++counter}`
    try {
      const { svg } = await mermaid.render(id, code)
      if (cache.size > 200) cache.clear()
      cache.set(key, svg)
      return svg
    } finally {
      document.getElementById(id)?.remove()
      document.getElementById(`d${id}`)?.remove()
    }
  })
}

/** Replaces each `.mermaid-src` block inside root with its diagram; returns how many internet images were left out. */
export async function renderMermaidBlocks(root: HTMLElement, dark: boolean, remoteImages: boolean, cancelled: () => boolean) {
  let blocked = 0
  await remoteImagesSettled()
  if (cancelled()) return blocked
  const blocks = Array.from(root.querySelectorAll<HTMLElement>('.mermaid-block'))
  for (const block of blocks) {
    const source = block.querySelector('.mermaid-src')
    const code = source?.textContent ?? block.dataset.code ?? ''
    if (!code.trim()) continue
    const version = `${dark ? 'dark' : 'light'} ${remoteImages}\n${code}`
    if (block.dataset.rendered === version) { blocked += Number(block.dataset.blockedImages ?? 0); continue }
    block.dataset.code = code
    try {
      // A diagram whose picture cannot load fails as a whole, so leave blocked pictures out before drawing.
      let pictures = 0
      const allowedCode = remoteImages ? code : code.replace(/\bimg:\s*(["'])\s*(?:https?:)?\/\/.*?\1\s*,?/gi, () => { pictures += 1; return '' })
      const svg = await renderDiagram(allowedCode, dark)
      if (cancelled()) return blocked
      const diagram = document.createElement('template')
      diagram.innerHTML = svg
      const removed = pictures + (remoteImages ? 0 : stripRemoteImages(diagram.content as unknown as Element))
      block.replaceChildren(diagram.content)
      block.dataset.blockedImages = String(removed)
      blocked += removed
      block.dataset.rendered = version
      block.classList.remove('mermaid-error')
    } catch (error) {
      if (cancelled()) return blocked
      block.dataset.rendered = version
      block.classList.add('mermaid-error')
      const message = document.createElement('div')
      message.className = 'mermaid-error-message'
      message.textContent = `Diagram error: ${error instanceof Error ? error.message.split('\n')[0] : 'could not render this diagram.'}`
      const pre = document.createElement('pre')
      pre.textContent = code
      block.replaceChildren(message, pre)
    }
  }
  return blocked
}
