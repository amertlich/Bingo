export type GoalKind = 'check' | 'checklist' | 'counter'

export interface Goal {
  id: string
  label: string
  title: string
  description: string
  kind: GoalKind
  items: string[] | null
  completeWhen: string | null
  /** How many checklist items finish the space, when it is neither one nor all of them. */
  completeAt: number | null
  wardTarget: number | null
  /** "household" for a goal the family does together: one tally for everyone, not one per person. */
  scope: string | null
  /** First and last day the goal can be marked, as "2027-02-25". Either can be missing. */
  opens: string | null
  closes: string | null
  /** The goal that takes this one's place, after it closes, on cards that did not finish it. */
  replacedBy: string | null
  /** Goals sharing a label here are summed into one figure on the home page. */
  total: string | null
  /** People can write a few words about each one they add, which the ward reads on lanterns. */
  messages: boolean
  status: 'upcoming' | 'open' | 'closed'
}

/** One of the 25 cells as a particular card shows it. */
export interface Cell {
  goalId: string | null
  done: boolean
  /** Member ids, on a household card. */
  finishedBy: number[]
}

/** A grid cell is a goal id, "free", or null for a space that is not decided yet. */
export interface CardDefinition {
  year: number
  /** The ward's theme for the year. When set, the free space in the middle of the card says it. */
  theme: string | null
  grid: (string | null)[]
  goals: Goal[]
  /** Whether there is a creation code, which sets up households for people not on the ward list and takes down messages. */
  canCreateHouseholds: boolean
}

export interface NewHousehold {
  creationCode: string
  householdName: string
  householdPin: string
  firstName: string
  lastName: string
  pin: string
}

export interface GoalProgress {
  done: boolean
  count: number
  items: string[]
}

/** What someone wrote about one act, as their own household sees it. */
export interface Message {
  id: number
  goalId: string
  text: string
  showName: boolean
}

/** A message as the ward sees it. The name is null when its writer stayed anonymous, or when names are not shown. */
export interface PublicMessage {
  id: number
  text: string
  name: string | null
}

export interface PublicMessages {
  /** False for someone who is not signed in: they are not told who wrote anything, or that anyone chose not to say. */
  showsNames: boolean
  messages: PublicMessage[]
}

export interface Member {
  id: number
  firstName: string
  lastName: string
  /** How a message is signed when the writer includes their name: "Marta J." */
  signature: string
  progress: Record<string, GoalProgress>
  cells: Cell[]
  doneCount: number
  bingoLines: number[][]
  /** Newest first. */
  messages: Message[]
}

export interface Household {
  id: number
  name: string
  members: Member[]
  /** Goal id to the ids of the members who finished it. */
  finishedBy: Record<string, number[]>
  /** Progress on the goals the household does together. */
  shared: Record<string, GoalProgress>
  cells: Cell[]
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
  householdsTakingPart: number
  spacesFinished: number
  bingos: number
  /** For each of the 25 cells, how many households have filled it. */
  cellHouseholdsDone: number[]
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
  /** For a person, the household they belong to. */
  detail: string | null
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
  /** Creates the household and its first person, and signs in as that person. */
  createHousehold: (household: NewHousehold) => request<Session>('POST', '/households', household),
  signOut: () => request<void>('DELETE', '/session'),
  changePin: (currentPin: string, pin: string) => request<void>('PUT', '/pin', { currentPin, pin }),
  household: () => request<Household>('GET', '/household'),
  setProgress: (personId: number, goalId: string, change: ProgressChange) =>
    request<Household>('PUT', `/people/${personId}/progress/${encodeURIComponent(goalId)}`, change),
  setHouseholdProgress: (goalId: string, change: ProgressChange) =>
    request<Household>('PUT', `/household/progress/${encodeURIComponent(goalId)}`, change),
  messages: (goalId: string) => request<PublicMessages>('GET', `/goals/${encodeURIComponent(goalId)}/messages`),
  /** Deletes any household's message, for someone who has the creation code. */
  takeDownMessage: (messageId: number, code: string) => request<void>('POST', `/messages/${messageId}/takedown`, { code }),
  /** Adds one to the count along with the words about it. */
  addMessage: (personId: number, goalId: string, text: string, showName: boolean, key: string) =>
    request<Household>('POST', `/people/${personId}/messages/${encodeURIComponent(goalId)}`, { text, showName, key }),
  removeMessage: (personId: number, messageId: number) =>
    request<Household>('DELETE', `/people/${personId}/messages/${messageId}`),
  addMember: (firstName: string, lastName: string, pin: string) =>
    request<Household>('POST', '/household/members', { firstName, lastName, pin }),
}
