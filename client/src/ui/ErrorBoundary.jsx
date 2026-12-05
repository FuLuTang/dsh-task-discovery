// Keeps a render error in one part from reaching DSH's slot boundary. That boundary retires a
// crashed entry from its slot for the rest of the registration (SlotCore.reportEntryError →
// abdicated), i.e. in every conversation until the plugin reloads. Ours contains the error to
// this mount: one item, one card, or this one dock; it logs a warning and renders the fallback.

import { Component } from 'react'

export class ErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { failed: false }
  }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error) {
    console.warn(`[dsh-task-discovery] ${this.props.label ?? 'component'} failed to render; hidden in this view only`, error)
  }

  componentDidUpdate(prev) {
    // A new key-worthy input (e.g. another item) gets a fresh attempt.
    if (this.state.failed && prev.resetKey !== this.props.resetKey) this.setState({ failed: false })
  }

  /** Try rendering the children again (a "Retry" button in the fallback). */
  retry = () => { this.setState({ failed: false }) }

  render() {
    if (!this.state.failed) return this.props.children
    const { fallback } = this.props
    // A function fallback receives retry().
    return typeof fallback === 'function' ? fallback(this.retry) : (fallback ?? null)
  }
}
