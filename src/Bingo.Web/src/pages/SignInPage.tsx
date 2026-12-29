import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../api'
import type { DirectoryEntry } from '../api'
import { useApp } from '../appState'
import { BackIcon, CheckIcon } from '../components/icons'

const MIN_SEARCH = 2

export default function SignInPage() {
  const { signedIn } = useApp()
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<{ term: string; items: DirectoryEntry[]; failed: boolean } | null>(null)
  const [picked, setPicked] = useState<DirectoryEntry | null>(null)
  const [pin, setPin] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // Names are only fetched once part of one is typed, so the page never lists the whole ward.
  const term = query.trim()
  const current = term.length >= MIN_SEARCH && found?.term === term ? found : null
  const matches = current && !current.failed ? current.items : null

  useEffect(() => {
    if (term.length < MIN_SEARCH) return
    let cancelled = false
    const timer = setTimeout(() => {
      api.directory(term)
        .then((items) => { if (!cancelled) setFound({ term, items, failed: false }) })
        // A failed search is not "no such name": say so, or people are told they are not on the list.
        .catch(() => { if (!cancelled) setFound({ term, items: [], failed: true }) })
    }, 300)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [term])

  async function submit(event: FormEvent) {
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

  return (
    <div className="phone-page">
      <nav className="top-bar">
        <Link className="top-link" to="/"><BackIcon />Ward Bingo</Link>
      </nav>

      <form className="form signin" onSubmit={submit}>
        <h1>Find your card</h1>

        <div className="field">
          <label htmlFor="who">Your name or household</label>
          <input
            id="who"
            className="input"
            type="text"
            autoComplete="off"
            placeholder="Start typing a last name"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setPicked(null)
              setError(null)
            }}
          />
          {matches && matches.length > 0 && (
            <div className="matches">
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
                    <span className="match-name">{match.name}</span>
                    {match.kind === 'household' && <span className="tag">Household</span>}
                    {on && <CheckIcon size={18} />}
                  </button>
                )
              })}
            </div>
          )}
          {current?.failed && (
            <p className="form-error" role="alert">The name search didn't answer. Wait a moment, then type another letter to try again.</p>
          )}
          {matches && matches.length === 0 && (
            <p className="muted small">No card under that name. Check the spelling. Someone in your household can also add you from the household card.</p>
          )}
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
    </div>
  )
}
