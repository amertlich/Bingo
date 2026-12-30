import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { api, ApiError } from './api'
import type { CardDefinition, GoalKind, GoalProgress, Household, ProgressChange, Session } from './api'
import { Context } from './appState'
import type { AppState } from './appState'

/**
 * Runs tasks one after another, each starting when the one before settles, and says whether any
 * are still to finish.
 */
function createQueue() {
  let tail: Promise<unknown> = Promise.resolve()
  let waiting = 0
  return {
    add: (task: () => Promise<void>) => {
      waiting += 1
      const run = tail.then(task).finally(() => {
        waiting -= 1
      })
      tail = run.catch(() => undefined)
      return run
    },
    /** True when the task now running is the last one. */
    last: () => waiting === 1,
  }
}

/** Keeps what unsaved changes are measured against, outside what React renders from. */
function createUnsaved() {
  let base: Household | null = null
  let signIn = 0
  return {
    base: () => base,
    set: (household: Household | null) => {
      base = household
    },
    /** Remembers the household before the first unsaved change, and leaves it alone after that. */
    keep: (household: Household) => {
      base ??= household
    },
    signIn: () => signIn,
    newSignIn: () => {
      signIn += 1
      base = null
    },
  }
}

/**
 * The household as it will look once a tap is saved, so the page can show it straight away. Only what
 * the tap itself says is changed here: bingo lines and the done count wait for the server's answer.
 */
function withChange(household: Household, who: number | 'household', goalId: string, kind: GoalKind, change: ProgressChange): Household {
  const apply = (all: Record<string, GoalProgress>): Record<string, GoalProgress> => {
    const was = all[goalId] ?? { done: false, count: 0, items: [] }
    let next = was
    if (kind === 'checklist' && change.item !== undefined) {
      const others = was.items.filter((item) => item !== change.item)
      next = { ...was, items: change.done ? [...others, change.item] : others }
    } else if (kind === 'counter' && change.delta) {
      next = { ...was, count: Math.max(0, was.count + change.delta) }
    } else if (kind === 'check' && change.done !== undefined) {
      next = { ...was, done: change.done, count: change.done ? 1 : 0 }
    }
    return { ...all, [goalId]: next }
  }
  // A plain "done" space is the one kind whose cell can be filled without asking the server.
  const fill = kind === 'check' && change.done !== undefined
  if (who === 'household') {
    return {
      ...household,
      shared: apply(household.shared),
      cells: fill ? household.cells.map((cell) => (cell.goalId === goalId ? { ...cell, done: change.done! } : cell)) : household.cells,
    }
  }
  return {
    ...household,
    members: household.members.map((member) =>
      member.id !== who
        ? member
        : {
            ...member,
            progress: apply(member.progress),
            cells: fill ? member.cells.map((cell) => (cell.goalId === goalId ? { ...cell, done: change.done! } : cell)) : member.cells,
          },
    ),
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
  const [queue] = useState(createQueue)

  // What the changes on screen are measured against. "base" is the household as the server last had
  // it while changes are unsaved, to go back to if they fail and it cannot be read again. "signIn"
  // counts sign-ins and sign-outs, so an answer meant for an earlier one is dropped.
  const [unsaved] = useState(createUnsaved)

  // The change is shown at once and saved behind it. A 401 means the session ended somewhere else:
  // drop it so the page sends them to sign in. Any other failure puts the card back as the server has it.
  const guard = useCallback((action: () => Promise<Household>, shownAs?: (household: Household) => Household) => {
    const signIn = unsaved.signIn()
    if (shownAs) {
      setHousehold((current) => {
        if (current) unsaved.keep(current)
        return current && shownAs(current)
      })
    }
    return queue.add(async () => {
      try {
        const saved = await action()
        if (signIn !== unsaved.signIn()) return
        // With more changes still to send, this answer is older than what the page shows.
        unsaved.set(queue.last() ? null : saved)
        if (queue.last()) setHousehold(saved)
      } catch (e) {
        if (signIn !== unsaved.signIn()) throw e
        if (e instanceof ApiError && e.status === 401) {
          unsaved.newSignIn()
          setSession(null)
          setHousehold(null)
        } else {
          if (shownAs) {
            setError(e instanceof Error ? e.message : "That didn't save. Try again.")
            const actual = await api.household().catch(() => null)
            if (signIn !== unsaved.signIn()) throw e
            if (actual) unsaved.set(actual)
            // Offline, it cannot be read again: go back to the last card the server is known to have.
            if (queue.last()) {
              const base = unsaved.base()
              if (base) setHousehold(base)
              unsaved.set(null)
            }
          }
          throw e
        }
      }
    })
  }, [queue, unsaved])

  // The message about a failed change goes away by itself.
  useEffect(() => {
    if (!error) return
    const timer = setTimeout(() => setError(null), 6000)
    return () => clearTimeout(timer)
  }, [error])

  const value = useMemo<AppState | null>(() => {
    if (!card) return null
    return {
      card,
      session,
      household,
      error,
      signedIn: async (next) => {
        const nextHousehold = await api.household()
        unsaved.newSignIn()
        setSession(next)
        setHousehold(nextHousehold)
      },
      signOut: async () => {
        await api.signOut().catch(() => undefined)
        unsaved.newSignIn()
        setSession(null)
        setHousehold(null)
      },
      setProgress: (who, goalId, change) => {
        const kind = card.goals.find((goal) => goal.id === goalId)?.kind
        return guard(
          () => (who === 'household' ? api.setHouseholdProgress(goalId, change) : api.setProgress(who, goalId, change)),
          kind && ((current) => withChange(current, who, goalId, kind, change)),
        )
      },
      addMessage: (personId, goalId, text, showName, key) => guard(() => api.addMessage(personId, goalId, text, showName, key)),
      // Someone else may have removed it, or taken it down, since this page was loaded. It is gone either way.
      removeMessage: (personId, messageId) => guard(() => api.removeMessage(personId, messageId).catch((e: unknown) => {
        if (e instanceof ApiError && e.status === 404) return api.household()
        throw e
      })),
      addMember: (firstName, lastName, pin) => guard(() => api.addMember(firstName, lastName, pin)),
      clearError: () => setError(null),
    }
  }, [card, session, household, error, guard, unsaved])

  if (loading) return <p className="page-status">Loading…</p>
  if (loadError || !value) {
    return (
      <p className="page-status" role="alert">
        The bingo card couldn't load. Check your connection and refresh the page.
      </p>
    )
  }
  return (
    <Context.Provider value={value}>
      {children}
      {error && <Toast key={error} text={error} />}
    </Context.Provider>
  )
}

/**
 * A short message along the bottom of the screen. It is shown as a popover so that it sits above an
 * open sheet, which a z-index cannot do; a browser without popovers shows it in place.
 */
function Toast({ text }: { text: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    try {
      ref.current?.showPopover?.()
    } catch {
      // Already showing.
    }
  }, [])
  return <div ref={ref} className="toast" role="alert" popover="manual">{text}</div>
}
