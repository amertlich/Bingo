export type GoalKind = 'check' | 'checklist' | 'counter'

export interface Goal {
  id: string
  label: string
  title: string
  description: string
  kind: GoalKind
  items: string[] | null
  completeWhen: string | null
  wardTarget: number | null
}

/** A grid cell is a goal id, "free", or null for a space that is not decided yet. */
export interface CardDefinition {
  year: number
  grid: (string | null)[]
  goals: Goal[]
}

export interface GoalProgress {
  done: boolean
  count: number
  items: string[]
}

export interface Member {
  id: number
  firstName: string
  lastName: string
  progress: Record<string, GoalProgress>
  doneCount: number
  bingoLines: number[][]
}

export interface Household {
  id: number
  name: string
  members: Member[]
  /** Goal id to the ids of the members who finished it. */
  finishedBy: Record<string, number[]>
  doneCount: number
  bingoLines: number[][]
}

export interface GoalStats {
  householdsDone: number
  peopleDone: number
  total: number
  items: Record<string, number> | null
}

export interface WardStats {
  totalHouseholds: number
  householdsTakingPart: number
  spacesFinished: number
  bingos: number
  goals: Record<string, GoalStats>
}

export interface Session {
  kind: 'person' | 'household'
  householdId: number
  personId: number | null
  displayName: string
}

export interface DirectoryEntry {
  kind: 'person' | 'household'
  id: number
  name: string
}

export interface ProgressChange {
  item?: string
  done?: boolean
  delta?: number
}

export class ApiError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'same-origin',
  })

  if (!response.ok) {
    let message = response.status === 429 ? 'Too many tries. Wait a minute and try again.' : 'Something went wrong. Try again.'
    try {
      const problem = (await response.json()) as { message?: string }
      if (problem.message) message = problem.message
    } catch {
      // No JSON body: keep the general message.
    }
    throw new ApiError(response.status, message)
  }

  return response.status === 204 ? (undefined as T) : ((await response.json()) as T)
}

export const api = {
  card: () => request<CardDefinition>('GET', '/card'),
  stats: () => request<WardStats>('GET', '/stats'),
  directory: (query: string) => request<DirectoryEntry[]>('GET', `/directory?q=${encodeURIComponent(query)}`),
  /** Resolves to null when nobody is signed in. */
  session: async () => (await request<Session | undefined>('GET', '/session')) ?? null,
  signIn: (kind: string, id: number, pin: string) => request<Session>('POST', '/session', { kind, id, pin }),
  signOut: () => request<void>('DELETE', '/session'),
  changePin: (currentPin: string, pin: string) => request<void>('PUT', '/pin', { currentPin, pin }),
  household: () => request<Household>('GET', '/household'),
  setProgress: (personId: number, goalId: string, change: ProgressChange) =>
    request<Household>('PUT', `/people/${personId}/progress/${encodeURIComponent(goalId)}`, change),
  addMember: (firstName: string, pin: string) => request<Household>('POST', '/household/members', { firstName, pin }),
}
