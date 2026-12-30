import { Component } from 'react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { BackIcon } from './icons'

/**
 * Stands in for the lanterns when they cannot be opened. They are fetched separately, and that fails
 * without a connection, or when a new version of the site has replaced the files this page knows about.
 * Reloading fixes both, and without this the whole site would go blank.
 */
export default class LoadGuard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <main className="lanterns">
        <div className="lanterns-top">
          <Link className="sky-button" to="/"><BackIcon />Back</Link>
        </div>
        <div className="lanterns-empty">
          <h1>The lanterns couldn't open</h1>
          <p role="alert">Check your connection, then reload the page.</p>
          <button type="button" className="button button-on-photo" onClick={() => window.location.reload()}>Reload</button>
        </div>
      </main>
    )
  }
}
