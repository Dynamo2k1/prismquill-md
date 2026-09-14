import type { PrismQuillApi } from './types'

declare global {
  interface Window {
    prismquill: PrismQuillApi
  }
}

export {}
