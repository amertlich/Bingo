import type { GoalProgress, ProgressChange } from '../api'
import { CheckIcon } from './icons'

export function Checklist({ items, ticked, onToggle }: { items: string[]; ticked: string[]; onToggle: (item: string, done: boolean) => void }) {
  return (
    <div className="checklist">
      {items.map((item) => {
        const on = ticked.includes(item)
        return (
          <button key={item} type="button" className={`check-item${on ? ' is-on' : ''}`} aria-pressed={on} onClick={() => onToggle(item, !on)}>
            <span className="box" aria-hidden="true">{on && <CheckIcon size={14} />}</span>
            <span>{item}</span>
          </button>
        )
      })}
    </div>
  )
}

export function DoneStamp({ text }: { text: string }) {
  return (
    <div className="stamp">
      <span className="stamp-label"><span className="stamp-dot"><CheckIcon /></span>{text}</span>
    </div>
  )
}

/** A running count with add and remove buttons, for one person or for a whole household. */
export function Counter({ progress, caption, onChange }: { progress: GoalProgress; caption: string; onChange: (change: ProgressChange) => void }) {
  return (
    <div className="counter">
      <div>
        <div className="big-number">{progress.count}</div>
        <div className="muted small">{caption}</div>
      </div>
      <div className="counter-buttons">
        <button type="button" className="round-button" aria-label="Remove one" disabled={progress.count === 0} onClick={() => onChange({ delta: -1 })}>−</button>
        <button type="button" className="button button-primary" onClick={() => onChange({ delta: 1 })}>Add one</button>
      </div>
    </div>
  )
}

/** Shown in place of the controls once a space's last day has passed. */
export function ClosedNote({ done }: { done: boolean }) {
  return done ? <DoneStamp text="Done. This space has closed." /> : <p className="status">This space has closed.</p>
}
