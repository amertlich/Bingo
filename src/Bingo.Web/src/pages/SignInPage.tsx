import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../api'
import type { DirectoryEntry } from '../api'
import { useApp } from '../appState'
import CreateHousehold from '../components/CreateHousehold'
import { BackIcon, CheckIcon } from '../components/icons'

type Search =
  | { state: 'idle' }
  | { state: 'looking' }
  | { state: 'failed' }
  | { state: 'done'; matches: DirectoryEntry[] }

/** A first and a last name: at least two words with a letter in each. */
const isFullName = (text: string) => text.trim().split(/\s+/).filter((word) => /\p{L}/u.test(word)).length >= 2

export default function SignInPage() {
  const { card, signedIn } = useApp()
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const [creating, setCreating] = useState(false)
  const [search, setSearch] = useState<Search>({ state: 'idle' })
  const [searchError, setSearchError] = useState<string | null>(null)
  const [picked, setPicked] = useState<DirectoryEntry | null>(null)
  const [pin, setPin] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // Names are only looked up once a full name is typed and submitted, so the page never lists
  // people the visitor did not already know.
  async function find(event: FormEvent) {
    event.preventDefault()
    if (!isFullName(name)) {
      setSearchError('Enter your first and last name.')
      return
    }
    setSearchError(null)
    setSearch({ state: 'looking' })
    try {
      const matches = await api.directory(name.trim())
      setSearch({ state: 'done', matches })
      // With one person found there is nothing to choose, so they are picked already.
      const people = matches.filter((m) => m.kind === 'person')
      setPicked(people.length === 1 ? people[0] : null)
    } catch {
      // A failed search is not "no such name": say so, or people are told they are not on the list.
      setSearch({ state: 'failed' })
    }
  }

  async function open(event: FormEvent) {
    event.preventDefault()
    if (!picked) {
      setError('Choose your name or household first.')
      return
    }
    if (!/^\d{4}$/.test(pin)) {
      setError('Enter your four-digit PIN.')
      return
    }
    setBusy(true)
    try {
      const session = await api.signIn(picked.kind, picked.id, pin)
      await signedIn(session)
      navigate(session.kind === 'person' ? '/card' : '/household', { replace: true })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.')
      setPin('')
    } finally {
      setBusy(false)
    }
  }

  const matches = search.state === 'done' ? search.matches : []

  return (
    <div className="phone-page">
      <nav className="top-bar">
        <Link className="top-link" to="/"><BackIcon />Ward Bingo</Link>
      </nav>

      <div className="signin">
        <h1>Find your card</h1>

        <form className="form" onSubmit={find}>
          <div className="field">
            <label htmlFor="who">Your first and last name</label>
            <input
              id="who"
              className="input"
              type="text"
              autoComplete="name"
              autoCapitalize="words"
              placeholder="First and last name"
              value={name}
              onChange={(e) => {
                setName(e.target.value)
                setCreating(false)
                setSearch({ state: 'idle' })
                setSearchError(null)
                setPicked(null)
                setError(null)
              }}
            />
          </div>
          {searchError && <p className="form-error" role="alert">{searchError}</p>}
          {search.state === 'failed' && (
            <p className="form-error" role="alert">The name search didn't answer. Wait a moment and try again.</p>
          )}
          {search.state !== 'done' && (
            <button type="submit" className="button button-primary button-large" disabled={search.state === 'looking'}>
              {search.state === 'looking' ? 'Looking…' : 'Find my card'}
            </button>
          )}
        </form>

        {search.state === 'done' && matches.length === 0 && (
          <>
            <p className="status" role="status">
              We couldn't find that name. Check the spelling, and try the name the ward has for you (Katherine, not
              Kate). Someone in your household can also add you from the household card.
            </p>
            {card.canCreateHouseholds && !creating && (
              <button type="button" className="button button-outline button-wide" onClick={() => setCreating(true)}>
                Create a new household
              </button>
            )}
            {creating && (
              <CreateHousehold
                typedName={name}
                onCreated={async (session) => {
                  await signedIn(session)
                  navigate('/card', { replace: true })
                }}
              />
            )}
          </>
        )}

        {matches.length > 0 && (
          <form className="form" onSubmit={open}>
            <div className="matches" role="group" aria-label="Which card">
              {matches.map((match) => {
                const on = picked?.kind === match.kind && picked.id === match.id
                return (
                  <button
                    key={`${match.kind}-${match.id}`}
                    type="button"
                    className={`match${on ? ' is-picked' : ''}`}
                    aria-pressed={on}
                    onClick={() => {
                      setPicked(match)
                      setError(null)
                    }}
                  >
                    <span className="match-name">
                      {match.name}
                      {match.detail && <span className="match-detail">{match.detail}</span>}
                    </span>
                    {match.kind === 'household' && <span className="tag">Household</span>}
                    {on && <CheckIcon size={18} />}
                  </button>
                )
              })}
            </div>

            <div className="field">
              <label htmlFor="pin">PIN</label>
              <input
                id="pin"
                className="input input-pin"
                inputMode="numeric"
                autoComplete="off"
                maxLength={4}
                placeholder="0000"
                value={pin}
                onChange={(e) => {
                  setPin(e.target.value.replace(/\D/g, ''))
                  setError(null)
                }}
              />
              <p className="muted small">Each person and each household has its own PIN.</p>
            </div>

            {error && <p className="form-error" role="alert">{error}</p>}

            <button type="submit" className="button button-primary button-large" disabled={busy}>
              {picked?.kind === 'household' ? 'Open household card' : 'Open my card'}
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
