import { Component, type ReactNode } from 'react'
import { AlertTriangle } from 'lucide-react'

type Props = { children: ReactNode; onReset?: () => void }
type State = { error: Error | null }

/** Keeps a rendering failure in one document from blanking the whole window. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <main className="no-document" role="alert">
        <AlertTriangle size={32} strokeWidth={1.5} />
        <h2>This document could not be displayed</h2>
        <p>{this.state.error.message}</p>
        <button className="ghost-button" onClick={() => { this.setState({ error: null }); this.props.onReset?.() }}>Try again</button>
      </main>
    )
  }
}
