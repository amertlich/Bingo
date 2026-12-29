export function bingoText(count: number) {
  return count === 0 ? 'no bingo yet' : count === 1 ? '1 bingo' : `${count} bingos`
}
