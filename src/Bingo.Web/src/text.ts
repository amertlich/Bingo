/** "Marta Jensen" as "Marta J.", the way the server signs a message with a name on it. */
export function shortName(firstName: string, lastName: string) {
  const [initial] = lastName
  return initial ? `${firstName} ${initial}.` : firstName
}

export function bingoText(count: number) {
  return count === 0 ? 'no bingo yet' : count === 1 ? '1 bingo' : `${count} bingos`
}

/** "2027-02-25" as "Feb 25". Built from the parts so the browser's time zone cannot shift the day. */
export function shortDate(isoDate: string) {
  const [year, month, day] = isoDate.split('-').map(Number)
  return new Date(year, month - 1, day).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

/** "2027-02-25" as "February 25". */
export function longDate(isoDate: string) {
  const [year, month, day] = isoDate.split('-').map(Number)
  return new Date(year, month - 1, day).toLocaleDateString('en-US', { month: 'long', day: 'numeric' })
}
