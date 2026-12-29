import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { api, ApiError } from './api'
import type { CardDefinition, Household, Session } from './api'
import { Context } from './appState'
import type { AppState } from './appState'

export function AppProvider({ children }: { children: ReactNode }) {
  const [card, setCard] = useState<CardDefinition | null>(null)
  const [session, setSession] = useState<Session | null>(null)
  const [household, setHousehold] = useState<Household | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const [cardResult, sessionResult] = await Promise.all([api.card(), api.session()])
        const householdResult = sessionResult ? await api.household() : null
        if (cancelled) return
        setCard(cardResult)
        setSession(sessionResult)
        setHousehold(householdResult)
      } catch {
        if (!cancelled) setLoadError(true)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [])

  // A 401 on a change means the session ended somewhere else: drop it so the page sends them to sign in.
  const guard = useCallback(async (action: () => Promise<Household>) => {
    try {
      setHousehold(await action())
      setError(null)
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        setSession(null)
        setHousehold(null)
      } else {
        setError(e instanceof Error ? e.message : 'Something went wrong. Try again.')
        throw e
      }
    }
  }, [])

  const value = useMemo<AppState | null>(() => {
    if (!card) return null
    return {
      card,
      session,
      household,
      error,
      signedIn: async (next) => {
        const nextHousehold = await api.household()
        setSession(next)
        setHousehold(nextHousehold)
      },
      signOut: async () => {
        await api.signOut().catch(() => undefined)
        setSession(null)
        setHousehold(null)
      },
      setProgress: (personId, goalId, change) => guard(() => api.setProgress(personId, goalId, change)),
      addMember: (firstName, pin) => guard(() => api.addMember(firstName, pin)),
      clearError: () => setError(null),
    }
  }, [card, session, household, error, guard])

  if (loading) return <p className="page-status">Loading…</p>
  if (loadError || !value) {
    return (
      <p className="page-status" role="alert">
        The bingo card couldn't load. Check your connection and refresh the page.
      </p>
    )
  }
  return <Context.Provider value={value}>{children}</Context.Provider>
}
