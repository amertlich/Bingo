import { Link, NavLink } from 'react-router-dom'
import { useApp } from '../appState'
import { BackIcon } from './icons'

/** Top of both signed-in pages: back to the ward totals, sign out, and the switch between the two cards. */
export default function SignedInHeader() {
  const { session, signOut } = useApp()

  return (
    <>
      <nav className="top-bar">
        <Link className="top-link" to="/"><BackIcon />Ward totals</Link>
        <button type="button" className="top-link top-link-accent" onClick={() => void signOut()}>Sign out</button>
      </nav>
      {/* A household PIN has no personal card, so there is nothing to switch to. */}
      {session?.kind === 'person' && (
        <div className="switch" role="group" aria-label="Which card">
          <NavLink to="/card">My card</NavLink>
          <NavLink to="/household">Household</NavLink>
        </div>
      )}
    </>
  )
}
