import { useId, useState } from 'react'
import type { FormEvent } from 'react'
import { ApiError } from '../api'
import type { Goal, Member, ProgressChange } from '../api'
import { useApp } from '../appState'
import { shortName } from '../text'

/** The server holds messages to the same length. */
const MAX_LENGTH = 200

/** Marks one message, so the server can tell trying it again from writing another. */
const newKey = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('')

interface Props {
  goal: Goal
  member: Member
  caption: string
  onChange: (change: ProgressChange) => void
}

/**
 * A running count where each one added can carry a few words about it. The words are optional: with
 * none, adding one is a single tap, as on any other counter.
 */
export default function ActLog({ goal, member, caption, onChange }: Props) {
  const { addMessage, removeMessage } = useApp()
  const [text, setText] = useState('')
  const [showName, setShowName] = useState(false)
  const [key, setKey] = useState(newKey)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const hintId = useId()

  const count = member.progress[goal.id].count
  const messages = member.messages.filter((m) => m.goalId === goal.id)
  // Every message is about something counted, so the count stops at the number of messages.
  const held = count > 0 && count <= messages.length

  async function run(action: () => Promise<void>, unanswered: string) {
    setBusy(true)
    setError(null)
    try {
      await action()
    } catch (e) {
      // Without an answer from the server, the browser's own wording says nothing useful.
      setError(e instanceof ApiError ? e.message : unanswered)
    } finally {
      setBusy(false)
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const words = text.trim()
    if (!words) {
      onChange({ delta: 1 })
      return
    }
    void run(async () => {
      await addMessage(member.id, goal.id, words, showName, key)
      setText('')
      setKey(newKey())
      // Showing a name is a choice made for each message, never carried over from the last.
      setShowName(false)
    }, "There was no answer, so this may not have saved. Check your connection and try again. It won't be counted twice.")
  }

  return (
    <>
      <div className="counter">
        <div>
          <div className="big-number">{count}</div>
          <div className="muted small">{caption}</div>
        </div>
        <button type="button" className="round-button" aria-label="Remove one" disabled={busy || count <= messages.length} onClick={() => onChange({ delta: -1 })}>−</button>
      </div>
      {held && <p className="muted small">Each of these has a message. To take one off, remove its message first.</p>}

      <form className="form act-form" onSubmit={submit}>
        <label className="field">
          <span>What was done? <span className="optional">Optional</span></span>
          <textarea
            className="input input-message"
            rows={3}
            maxLength={MAX_LENGTH}
            aria-describedby={hintId}
            value={text}
            disabled={busy}
            onChange={(e) => { setText(e.target.value); setKey(newKey()); setError(null) }}
          />
        </label>
        <p id={hintId} className="muted small">
          Your message goes on a lantern that anyone who visits this site can read. Please leave out the names and
          private details of people you helped.
          {text.length >= MAX_LENGTH - 40 && ` ${MAX_LENGTH - text.length} characters left.`}
        </p>
        <label className="name-choice">
          <input type="checkbox" checked={showName} disabled={busy} onChange={(e) => { setShowName(e.target.checked); setKey(newKey()) }} />
          <span>
            Include the name {shortName(member.firstName, member.lastName)}
            <span className="muted small">Only people who are signed in will see it. Otherwise the message is anonymous to everyone outside your household.</span>
          </span>
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button type="submit" className="button button-primary button-large" disabled={busy}>
          {text.trim() ? 'Add one with this message' : 'Add one'}
        </button>
      </form>

      {messages.length > 0 && (
        <section className="own-messages">
          <h3>Messages on lanterns</h3>
          <ul>
            {messages.map((message) => (
              <li key={message.id}>
                <span>
                  {message.text}
                  <span className="muted small">{message.showName ? shortName(member.firstName, member.lastName) : 'Anonymous'}</span>
                </span>
                <button type="button" className="top-link top-link-accent" aria-label={`Remove message: ${message.text}`} disabled={busy} onClick={() => void run(() => removeMessage(member.id, message.id), "That didn't save. Check your connection and try again.")}>Remove</button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}
