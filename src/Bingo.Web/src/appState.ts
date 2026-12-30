import { createContext, useContext } from 'react'
import type { CardDefinition, Household, ProgressChange, Session } from './api'

export interface AppState {
  card: CardDefinition
  /** null when nobody is signed in. */
  session: Session | null
  household: Household | null
  error: string | null
  signedIn: (session: Session) => Promise<void>
  signOut: () => Promise<void>
  /** Pass 'household' for a goal the household does together. */
  setProgress: (who: number | 'household', goalId: string, change: ProgressChange) => Promise<void>
  /** Adds one to a counter with a few words about it. Rejects, with nothing added, if it does not save. */
  addMessage: (personId: number, goalId: string, text: string, showName: boolean, key: string) => Promise<void>
  /** Takes back the words; the act they were about stays counted. */
  removeMessage: (personId: number, messageId: number) => Promise<void>
  addMember: (firstName: string, lastName: string, pin: string) => Promise<void>
  clearError: () => void
}

export const Context = createContext<AppState | null>(null)

export function useApp(): AppState {
  const state = useContext(Context)
  if (!state) throw new Error('useApp must be used inside AppProvider')
  return state
}
