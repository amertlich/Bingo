import type { PublicMessage } from '../api'

const key = (goalId: string) => `bingo.lanterns.${goalId}`

/**
 * The order the lanterns hang in. When there are messages this device has not shown before, they come
 * newest first, as the server sends them. Once the latest has been shown, each visit mixes them up,
 * so people come across ones they have not read.
 */
export function hangingOrder(goalId: string, newestFirst: PublicMessage[]): PublicMessage[] {
  if (newestFirst.length === 0) return newestFirst
  const newest = newestFirst[0].id
  try {
    // Ids only go up, so taking the latest message down does not make the one before it new again.
    if (newest > Number(localStorage.getItem(key(goalId)) ?? 0)) {
      localStorage.setItem(key(goalId), String(newest))
      return newestFirst
    }
  } catch {
    // Without storage there is no telling what has been shown, so the newest go first.
    return newestFirst
  }
  const mixed = [...newestFirst]
  for (let i = mixed.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [mixed[i], mixed[j]] = [mixed[j], mixed[i]]
  }
  return mixed
}
