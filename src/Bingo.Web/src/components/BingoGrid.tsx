import type { ReactNode } from 'react'
import type { CardDefinition, Goal } from '../api'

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
  /** Completed lines, as cell indexes; their cells get a ring. */
  lines?: number[][]
  cell: (goal: Goal) => GoalCell
}

const LETTERS = ['B', 'I', 'N', 'G', 'O']

/** The 5x5 card. Each page decides what a goal cell shows and does. */
export default function BingoGrid({ card, lines = [], cell }: Props) {
  const inLine = new Set(lines.flat())
  const goals = new Map(card.goals.map((g) => [g.id, g]))

  return (
    <div className="bingo">
      <div className="bingo-letters" aria-hidden="true">
        {LETTERS.map((letter) => (
          <span key={letter} className="ball">{letter}</span>
        ))}
      </div>
      <div className="bingo-grid">
        {card.grid.map((id, index) => {
          const ring = inLine.has(index) ? ' in-line' : ''
          if (id === 'free') {
            return <div key={index} className={`cell cell-free${ring}`}>Free space</div>
          }
          const goal = id ? goals.get(id) : undefined
          if (!goal) {
            return <div key={index} className="cell cell-open">Coming soon</div>
          }
          const view = cell(goal)
          return (
            <button
              key={index}
              type="button"
              className={`cell cell-goal ${view.className ?? ''}${ring}`}
              style={view.background ? { background: view.background } : undefined}
              aria-label={view.ariaLabel}
              onClick={view.onClick}
            >
              <span>{goal.label}</span>
              <span className="cell-footer">{view.footer}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
