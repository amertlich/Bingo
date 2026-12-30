import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { api, ApiError } from './api'
import type { CardDefinition, Household, Session } from './api'
import { Context } from './appState'
import type { AppState } from './appState'

/** Returns a function that runs tasks one after another, each starting when the one before settles. */
function createQueue() {
  let tail: Promise<unknown> = Promise.resolve()
  return (task: () => Promise<void>) => {
    const run = tail.then(task)
    tail = run.catch(() => undefined)
    return run
  }
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [card, setCard] = useState<CardDefinition | null>(null)
  const [session, setSession] = useState<Session | null>(null)
  const [household, setHousehold] = useState<Household | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let canceled = false
    async function load() {
      try {
        const [cardResult, sessionResult] = await Promise.all([api.card(), api.session()])
        const householdResult = sessionResult ? await api.household() : null
        if (canceled) return
        setCard(cardResult)
        setSession(sessionResult)
        setHousehold(householdResult)
      } catch {
        if (!canceled) setLoadError(true)
      } finally {
        if (!canceled) setLoading(false)
      }
    }
    void load()
    return () => {
      canceled = true
    }
  }, [])

  // Changes are sent one at a time, in the order they were tapped. Each answer is the whole
  // household, so answers arriving out of order would briefly show an older card.
  const [enqueue] = useState(createQueue)

  // A 401 on a change means the session ended somewhere else: drop it so the page sends them to sign in.
  const guard = useCallback((action: () => Promise<Household>) => {
    return enqueue(async () => {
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
    })
  }, [enqueue])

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
      setProgress: (who, goalId, change) =>
        guard(() => (who === 'household' ? api.setHouseholdProgress(goalId, change) : api.setProgress(who, goalId, change))),
      addMember: (firstName, lastName, pin) => guard(() => api.addMember(firstName, lastName, pin)),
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
