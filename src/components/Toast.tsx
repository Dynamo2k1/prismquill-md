import { AlertCircle, CheckCircle2, X } from 'lucide-react'

export type ToastMessage = { id: number; kind: 'success' | 'error'; text: string }

export function Toast({ toast, onClose }: { toast: ToastMessage; onClose: () => void }) {
  return (
    <div className={`toast ${toast.kind}`} role={toast.kind === 'error' ? 'alert' : 'status'}>
      {toast.kind === 'success' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
      <span>{toast.text}</span>
      <button onClick={onClose} aria-label="Dismiss"><X size={14} /></button>
    </div>
  )
}
