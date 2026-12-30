import { useState } from 'react'
import type { Goal, Member } from '../api'
import { useApp } from '../appState'
import ActLog from '../components/ActLog'
import BingoGrid from '../components/BingoGrid'
import { Checklist, ClosedNote, Counter, DoneStamp } from '../components/goalParts'
import { CheckIcon } from '../components/icons'
import PinSheet from '../components/PinSheet'
import Sheet from '../components/Sheet'
import SignedInHeader from '../components/SignedInHeader'
import { bingoText, longDate } from '../text'

/** One person's own card. */
export default function CardPage() {
  const { card, session, household, setProgress } = useApp()
  const [openGoalId, setOpenGoalId] = useState<string | null>(null)
  const [pinOpen, setPinOpen] = useState(false)

  const me = household?.members.find((m) => m.id === session?.personId)
  if (!me) return <p className="page-status">Loading…</p>

  const openGoal = card.goals.find((g) => g.id === openGoalId)
  // A goal the household does together is logged for the household, whoever taps it.
  const change = (goal: Goal, body: Parameters<typeof setProgress>[2]) => {
    void setProgress(goal.scope === 'household' ? 'household' : me.id, goal.id, body).catch(() => undefined)
  }

  return (
    <div className="phone-page">
      <SignedInHeader />

      <header className="card-head">
        <h1>{me.firstName} {me.lastName}</h1>
        <p className="muted"><strong>{me.doneCount}</strong> {me.doneCount === 1 ? 'space' : 'spaces'} done · <strong>{bingoText(me.bingoLines.length)}</strong></p>
      </header>

      <BingoGrid
        card={card}
        cells={me.cells.map((c) => c.goalId)}
        lines={me.bingoLines}
        cell={(goal, index) => {
          const progress = me.progress[goal.id]
          const done = me.cells[index].done
          return {
            className: done ? 'is-done' : '',
            ariaLabel: `${goal.title}, ${done ? 'done' : 'not done yet'}`,
            footer: (
              <>
                <span>{progressText(goal, progress.count)}</span>
                {done && <CheckIcon />}
              </>
            ),
            onClick: () => setOpenGoalId(goal.id),
          }
        }}
      />

      <div className="card-foot">
        <p className="muted small">Tap a space to see what it asks and mark your progress.</p>
        <button type="button" className="button button-outline" onClick={() => setPinOpen(true)}>Change PIN</button>
      </div>

      {openGoal && (
        <Sheet title={openGoal.title} description={openGoal.description} onClose={() => setOpenGoalId(null)}>
          <GoalControls goal={openGoal} member={me} onChange={(body) => change(openGoal, body)} />
        </Sheet>
      )}
      {pinOpen && <PinSheet household={false} onClose={() => setPinOpen(false)} />}
    </div>
  )
}

function GoalControls({ goal, member, onChange }: { goal: Goal; member: Member; onChange: (body: { item?: string; done?: boolean; delta?: number }) => void }) {
  const progress = member.progress[goal.id]

  if (goal.status === 'upcoming') return <p className="status">This space opens on {goal.opens ? longDate(goal.opens) : 'a later date'}.</p>
  if (goal.status === 'closed') return <ClosedNote done={progress.done} />

  if (goal.kind === 'checklist') {
    const items = goal.items ?? []
    return (
      <>
        <p className="sheet-progress">{progress.count} of {items.length} finished</p>
        <Checklist items={items} ticked={progress.items} onToggle={(item, done) => onChange({ item, done })} />
        {progress.done && <DoneStamp text="This space is done" />}
      </>
    )
  }

  if (goal.messages) {
    return (
      <>
        <ActLog goal={goal} member={member} caption="logged on your card" onChange={onChange} />
        {progress.done && <DoneStamp text="This space is done" />}
      </>
    )
  }

  if (goal.kind === 'counter') {
    return (
      <>
        <Counter progress={progress} caption={goal.scope === 'household' ? 'logged for your household' : 'logged on your card'} onChange={onChange} />
        {progress.done && <DoneStamp text="This space is done" />}
      </>
    )
  }

  return progress.done ? (
    <div className="stamp stamp-row">
      <span className="stamp-label"><span className="stamp-dot"><CheckIcon /></span>Done</span>
      <button type="button" className="button button-outline" onClick={() => onChange({ done: false })}>Undo</button>
    </div>
  ) : (
    <button type="button" className="button button-primary button-large" onClick={() => onChange({ done: true })}>Mark as done</button>
  )
}

/** The small figure on a cell: books so far, or acts logged. Plain checks show only the tick. */
function progressText(goal: Goal, count: number) {
  if (count === 0) return ''
  if (goal.kind === 'checklist') return `${count}/${goal.items?.length ?? 0}`
  if (goal.kind === 'counter') return String(count)
  return ''
}
