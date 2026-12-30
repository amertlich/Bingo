import { useState } from 'react'
import type { FormEvent } from 'react'
import type { Goal, Household, Member } from '../api'
import { useApp } from '../appState'
import ActLog from '../components/ActLog'
import BingoGrid from '../components/BingoGrid'
import { Checklist, ClosedNote, Counter } from '../components/goalParts'
import { CheckIcon } from '../components/icons'
import PinSheet from '../components/PinSheet'
import Sheet from '../components/Sheet'
import SignedInHeader from '../components/SignedInHeader'
import { bingoText, longDate } from '../text'

const MAX_CHIPS = 3

/** Most of a household shares a last name, so a person's chip is the first letter of their first name. */
const letter = (member: Member) => member.firstName.charAt(0).toUpperCase()

/** The card a household shares: a space is filled as soon as one member finishes it. */
export default function HouseholdPage() {
  const { card, session, household, setProgress } = useApp()
  const [openGoalId, setOpenGoalId] = useState<string | null>(null)
  const [sheet, setSheet] = useState<'pin' | 'add' | null>(null)

  if (!household) return <p className="page-status">Loading…</p>

  const openGoal = card.goals.find((g) => g.id === openGoalId)
  const byId = new Map(household.members.map((m) => [m.id, m]))
  const named = (ids: number[]) => ids.map((id) => byId.get(id)!).filter(Boolean)
  const shared = (goal: Goal) => goal.scope === 'household'
  const goalDone = (goal: Goal) => (shared(goal) ? household.shared[goal.id].done : household.finishedBy[goal.id].length > 0)

  return (
    <div className="phone-page">
      <SignedInHeader />

      <header className="card-head">
        <h1>{household.name}</h1>
        <p className="muted"><strong>{household.doneCount}</strong> {household.doneCount === 1 ? 'space' : 'spaces'} done · <strong>{bingoText(household.bingoLines.length)}</strong></p>
        <ul className="member-key">
          {household.members.map((member) => (
            <li key={member.id}><span className="chip" aria-hidden="true">{letter(member)}</span>{member.firstName}</li>
          ))}
        </ul>
      </header>

      <BingoGrid
        card={card}
        cells={household.cells.map((c) => c.goalId)}
        lines={household.bingoLines}
        cell={(goal, index) => {
          const cell = household.cells[index]
          const done = named(cell.finishedBy)
          const shown = done.length > MAX_CHIPS ? done.slice(0, MAX_CHIPS - 1) : done
          const best = goal.kind === 'checklist' && !cell.done ? Math.max(0, ...household.members.map((m) => m.progress[goal.id].count)) : 0
          // A shared goal has no one person to credit, so it shows the household's count.
          const sharedCount = shared(goal) && goal.kind === 'counter' ? household.shared[goal.id].count : 0
          return {
            className: cell.done ? 'is-done' : '',
            ariaLabel: `${goal.title}, ${cell.done ? (done.length > 0 ? `done by ${listNames(done)}` : 'done') : 'not done yet'}`,
            footer: (
              <>
                <span className="chips">
                  {shown.map((member) => <span key={member.id} className="chip chip-small">{letter(member)}</span>)}
                  {done.length > shown.length && <span className="chip chip-small">+{done.length - shown.length}</span>}
                  {best > 0 && <span>{best}/{goal.items?.length ?? 0}</span>}
                  {sharedCount > 0 && <span>{sharedCount}</span>}
                </span>
              </>
            ),
            onClick: () => setOpenGoalId(goal.id),
          }
        }}
      />

      <div className="card-foot">
        <p className="muted small">A letter shows who has finished a space. One person is enough to fill it for the household.</p>
        <div className="button-row">
          <button type="button" className="button button-outline" onClick={() => setSheet('add')}>Add a person</button>
          {/* The household PIN can only be changed by someone who signed in with it. */}
          {session?.kind === 'household' && (
            <button type="button" className="button button-outline" onClick={() => setSheet('pin')}>Change household PIN</button>
          )}
        </div>
      </div>

      {openGoal && (
        <Sheet title={openGoal.title} description={openGoal.description} onClose={() => setOpenGoalId(null)}>
          <HouseholdStatus goal={openGoal} done={goalDone(openGoal)} finishers={named(household.finishedBy[openGoal.id])} />
          <HouseholdControls
            goal={openGoal}
            household={household}
            startWith={session?.personId ?? null}
            onChange={(who, body) => void setProgress(who, openGoal.id, body).catch(() => undefined)}
          />
        </Sheet>
      )}
      {sheet === 'pin' && <PinSheet household onClose={() => setSheet(null)} />}
      {sheet === 'add' && <AddPersonSheet lastName={household.members[0]?.lastName ?? ''} onClose={() => setSheet(null)} />}
    </div>
  )
}

interface ControlsProps {
  goal: Goal
  household: Household
  /** Whose checklist to show first: the person who is signed in, if any. */
  startWith: number | null
  onChange: (who: number | 'household', body: { item?: string; done?: boolean; delta?: number }) => void
}

function HouseholdStatus({ goal, done, finishers }: { goal: Goal; done: boolean; finishers: Member[] }) {
  if (goal.status !== 'open') return null
  if (!done) {
    return <p className="status">{goal.scope === 'household' ? 'Not done yet.' : 'Not done yet. One person finishing it counts for everyone.'}</p>
  }
  return <p className="status status-done">{finishers.length > 0 ? `Done for the household: ${listNames(finishers)}` : 'Done for the household'}</p>
}

function HouseholdControls({ goal, household, startWith, onChange }: ControlsProps) {
  const [whoId, setWhoId] = useState(startWith ?? household.members[0]?.id)
  const members = household.members

  if (goal.status === 'upcoming') return <p className="status">This space opens on {goal.opens ? longDate(goal.opens) : 'a later date'}.</p>
  if (goal.status === 'closed') {
    return <ClosedNote done={goal.scope === 'household' ? household.shared[goal.id].done : household.finishedBy[goal.id].length > 0} />
  }

  // Something the family does together has one tally, so there is nobody to pick.
  if (goal.scope === 'household') {
    const progress = household.shared[goal.id]
    if (goal.kind === 'counter') return <Counter progress={progress} caption="logged for your household" onChange={(body) => onChange('household', body)} />
    if (goal.kind === 'checklist') {
      return <Checklist items={goal.items ?? []} ticked={progress.items} onToggle={(item, done) => onChange('household', { item, done })} />
    }
    return (
      <button type="button" className="button button-primary button-large" onClick={() => onChange('household', { done: !progress.done })}>
        {progress.done ? 'Undo' : 'Mark as done'}
      </button>
    )
  }

  if (goal.kind === 'checklist') {
    const items = goal.items ?? []
    const who = members.find((m) => m.id === whoId) ?? members[0]
    if (!who) return null
    return (
      <>
        <div className="tabs" role="group" aria-label="Whose reading">
          {members.map((member) => (
            <button key={member.id} type="button" className={`tab${member.id === who.id ? ' is-on' : ''}`} aria-pressed={member.id === who.id} onClick={() => setWhoId(member.id)}>
              <span>{member.firstName}</span>
              <span className="tab-count">{member.progress[goal.id].count}/{items.length}</span>
            </button>
          ))}
        </div>
        <Checklist items={items} ticked={who.progress[goal.id].items} onToggle={(item, done) => onChange(who.id, { item, done })} />
      </>
    )
  }

  // Each act can carry a message, so one person's are logged at a time.
  if (goal.messages) {
    const who = members.find((m) => m.id === whoId) ?? members[0]
    if (!who) return null
    return (
      <>
        <div className="tabs" role="group" aria-label="Who did it">
          {members.map((member) => (
            <button key={member.id} type="button" className={`tab${member.id === who.id ? ' is-on' : ''}`} aria-pressed={member.id === who.id} onClick={() => setWhoId(member.id)}>
              <span>{member.firstName}</span>
              <span className="tab-count">{member.progress[goal.id].count}</span>
            </button>
          ))}
        </div>
        {/* Keyed by person, so words typed for one are never saved for another. */}
        <ActLog key={who.id} goal={goal} member={who} caption={`logged for ${who.firstName}`} onChange={(body) => onChange(who.id, body)} />
        <p className="muted small">Household total: <strong>{members.reduce((sum, m) => sum + m.progress[goal.id].count, 0)}</strong></p>
      </>
    )
  }

  if (goal.kind === 'counter') {
    const total = members.reduce((sum, m) => sum + m.progress[goal.id].count, 0)
    return (
      <>
        <div className="rows">
          {members.map((member) => {
            const count = member.progress[goal.id].count
            return (
              <div key={member.id} className="row row-counter">
                <span className="chip" aria-hidden="true">{letter(member)}</span>
                <span className="row-name">{member.firstName}</span>
                <button type="button" className="round-button" aria-label={`Remove one for ${member.firstName}`} disabled={count === 0} onClick={() => onChange(member.id, { delta: -1 })}>−</button>
                <span className="row-count">{count}</span>
                <button type="button" className="round-button round-button-filled" aria-label={`Add one for ${member.firstName}`} onClick={() => onChange(member.id, { delta: 1 })}>+</button>
              </div>
            )
          })}
        </div>
        <p className="muted small">Household total: <strong>{total}</strong></p>
      </>
    )
  }

  return (
    <div className="rows">
      {members.map((member) => {
        const on = member.progress[goal.id].done
        return (
          <button key={member.id} type="button" className={`row row-check${on ? ' is-on' : ''}`} aria-pressed={on} onClick={() => onChange(member.id, { done: !on })}>
            <span className="chip" aria-hidden="true">{letter(member)}</span>
            <span className="row-name">{member.firstName}</span>
            <span className="box" aria-hidden="true">{on && <CheckIcon size={14} />}</span>
          </button>
        )
      })}
    </div>
  )
}

/** `lastName` is the household's usual one, offered as a start; the person may have a different one. */
function AddPersonSheet({ lastName: usualLastName, onClose }: { lastName: string; onClose: () => void }) {
  const { addMember } = useApp()
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState(usualLastName)
  const [pin, setPin] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    // They will find their card by typing both names, so both are asked for here.
    if (!firstName.trim() || !lastName.trim()) {
      setError('Enter their first and last name.')
      return
    }
    if (!/^\d{4}$/.test(pin)) {
      setError('A PIN is four digits.')
      return
    }
    setBusy(true)
    try {
      await addMember(firstName.trim(), lastName.trim(), pin)
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'They could not be added. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet
      title="Add someone to the household"
      description="For anyone the ward list missed. They get their own card and PIN, and what they finish counts for the household."
      onClose={onClose}
    >
      <form className="form" onSubmit={submit}>
        <label className="field">
          <span>First name</span>
          <input className="input" type="text" autoComplete="off" maxLength={50} value={firstName} onChange={(e) => { setFirstName(e.target.value); setError(null) }} />
        </label>
        <label className="field">
          <span>Last name</span>
          <input className="input" type="text" autoComplete="off" maxLength={50} value={lastName} onChange={(e) => { setLastName(e.target.value); setError(null) }} />
        </label>
        <label className="field">
          <span>PIN for their own card</span>
          <input className="input input-pin" inputMode="numeric" autoComplete="off" maxLength={4} placeholder="0000" value={pin} onChange={(e) => { setPin(e.target.value.replace(/\D/g, '')); setError(null) }} />
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button type="submit" className="button button-primary button-large" disabled={busy}>Add to household</button>
      </form>
    </Sheet>
  )
}

function listNames(members: Member[]) {
  const names = members.map((m) => m.firstName)
  return names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}
