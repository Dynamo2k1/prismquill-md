let settled: Promise<void> = Promise.resolve()

/** Tells the main process whether the document on screen may load images from the internet. */
export function permitRemoteImages(allowed: boolean) {
  settled = window.prismquill.allowRemoteImages(allowed)
  return settled
}

/** Resolves once the last permission is in force, so a document never loads under the previous one's. */
export function remoteImagesSettled() {
  return settled.catch(() => undefined)
}

/** Removes images from the internet from a rendered diagram and tells how many there were. */
export function stripRemoteImages(root: Element) {
  let count = 0
  for (const image of root.querySelectorAll('image, img, feImage')) {
    const source = image.getAttribute('src') ?? image.getAttribute('href') ?? image.getAttribute('xlink:href') ?? ''
    if (/^data:/i.test(source.trim()) || !source.trim()) continue
    image.remove()
    count += 1
  }
  return count
}
