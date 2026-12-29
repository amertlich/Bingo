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
