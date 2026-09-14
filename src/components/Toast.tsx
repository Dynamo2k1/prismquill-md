import { AlertCircle, CheckCircle2, X } from 'lucide-react'

export type ToastMessage = { id: number; kind: 'success' | 'error'; text: string }

export function Toast({ toast, onClose }: { toast: ToastMessage; onClose: () => void }) {
  return (
    <div className={`toast ${toast.kind}`} role="status">
      {toast.kind === 'success' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />}
      <span>{toast.text}</span>
      <button onClick={onClose} aria-label="Dismiss"><X size={15} /></button>
    </div>
  )
}
