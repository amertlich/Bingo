import { useEffect, useRef } from 'react'
import type { MouseEvent, ReactNode } from 'react'
import type { CardDefinition, Goal } from '../api'
import { shortDate } from '../text'
import { fetchChoir } from './choir'
import { playSunburst } from './sunburst'

export interface GoalCell {
  /** Extra class for the cell: "is-done", "is-selected". */
  className?: string
  /** Inline tint, used by the ward card's heat map. */
  background?: string
  ariaLabel: string
  /** What sits under the label: a count, a check, initials. */
  footer?: ReactNode
  onClick: () => void
}

interface Props {
  card: CardDefinition
  /**
   * What each of the 25 cells holds for this card: a goal id, "free", or null for a space not yet
   * decided. It comes from the card being shown, because a closed space can hold its replacement.
   */
  cells: (string | null)[]
  /** Completed lines, as cell indexes; their cells get a ring. */
  lines?: number[][]
  cell: (goal: Goal, index: number) => GoalCell
}

const LETTERS = ['B', 'I', 'N', 'G', 'O']

/** Two taps on the middle square within this many milliseconds bring out the sunburst. */
const DOUBLE_TAP_MS = 400

/**
 * The middle square, which every card starts with. It carries the ward's theme for the year under
 * a small rising sun; without a theme it is a plain free space.
 */
function FreeSpace({ theme, ring, onDoubleTap }: { theme: string | null; ring: string; onDoubleTap: (square: HTMLElement) => void }) {
  // Counted from clicks, because phones do not reliably send a double click.
  const lastTap = useRef(-Infinity)
  const onClick = (event: MouseEvent<HTMLElement>) => {
    const double = event.timeStamp - lastTap.current < DOUBLE_TAP_MS
    lastTap.current = double ? -Infinity : event.timeStamp
    if (double) onDoubleTap(event.currentTarget)
    else fetchChoir().catch(() => undefined)
  }

  if (!theme) return <div className={`cell cell-free${ring}`} onClick={onClick}>Free space</div>
  return (
    <div className={`cell cell-free cell-theme${ring}`} aria-label={`Free space: ${theme}`} onClick={onClick}>
      <svg className="theme-sun" viewBox="0 0 48 26" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden="true">
        <path d="M13 24a11 11 0 0 1 22 0" fill="currentColor" stroke="none" />
        <path d="M24 3v5M9.2 9.2l3.5 3.5M38.8 9.2l-3.5 3.5M3 24h4M41 24h4" />
      </svg>
      <span>{theme}</span>
    </div>
  )
}

/** The 5x5 card. Each page decides what a goal cell shows and does. */
export default function BingoGrid({ card, cells, lines = [], cell }: Props) {
  const inLine = new Set(lines.flat())
  const goals = new Map(card.goals.map((g) => [g.id, g]))

  const letters = useRef<HTMLDivElement>(null)
  /** Stops the sunburst, while one is playing. */
  const stop = useRef<(() => void) | null>(null)
  useEffect(() => () => stop.current?.(), [])
  const shine = (square: HTMLElement) => {
    if (stop.current || !letters.current) return
    let ended = false
    const end = playSunburst(square, letters.current, () => {
      ended = true
      stop.current = null
    })
    // Without WebGL it has already ended.
    if (!ended) stop.current = end
  }

  return (
    <div className="bingo">
      <div ref={letters} className="bingo-letters" aria-hidden="true">
        {LETTERS.map((letter) => (
          <span key={letter} className="ball">{letter}</span>
        ))}
      </div>
      <div className="bingo-grid">
        {cells.map((id, index) => {
          const ring = inLine.has(index) ? ' in-line' : ''
          if (id === 'free') {
            return <FreeSpace key={index} theme={card.theme} ring={ring} onDoubleTap={shine} />
          }
          const goal = id ? goals.get(id) : undefined
          if (!goal) {
            return <div key={index} className="cell cell-open">Coming soon</div>
          }
          const view = cell(goal, index)
          return (
            <button
              key={index}
              type="button"
              className={`cell cell-goal ${view.className ?? ''}${goal.status === 'upcoming' ? ' is-upcoming' : ''}${ring}`}
              style={view.background ? { background: view.background } : undefined}
              aria-label={view.ariaLabel}
              onClick={view.onClick}
            >
              <span>{goal.label}</span>
              <span className="cell-footer">
                {goal.status === 'upcoming' && goal.opens ? <span className="cell-opens">Opens {shortDate(goal.opens)}</span> : view.footer}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
