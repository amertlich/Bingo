import { useState } from 'react'
import type { FormEvent } from 'react'
import { api, ApiError } from '../api'
import type { PublicMessage } from '../api'
import Sheet from './Sheet'

/** Deletes one message, whoever wrote it, for someone who knows the creation code. */
export default function TakedownSheet({ message, onDone, onClose }: { message: PublicMessage; onDone: () => void; onClose: () => void }) {
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [openedAt] = useState(() => performance.now())

  // The sheet opens under a tapping finger. The end of the last tap, or one tap too many, lands
  // outside it and would close it again, so it cannot be closed for a moment.
  const close = () => {
    if (performance.now() - openedAt > 700) onClose()
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!/^\d{6}$/.test(code)) return setError('The creation code is six digits.')
    setBusy(true)
    try {
      await api.takeDownMessage(message.id, code)
      onDone()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "The message wasn't deleted. Check your connection and try again.")
      setBusy(false)
    }
  }

  return (
    <Sheet title="Delete this message?" description="It goes away for everyone and can't be brought back. The act of service stays counted." onClose={close}>
      <p className="takedown-text">{message.text}</p>
      <form className="form" onSubmit={submit}>
        <label className="field">
          <span>Creation code</span>
          <input className="input input-pin input-code" inputMode="numeric" autoComplete="off" maxLength={6} placeholder="000000" value={code} onChange={(e) => { setCode(e.target.value.replace(/\D/g, '')); setError(null) }} />
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button type="submit" className="button button-danger button-large" disabled={busy}>Delete message</button>
      </form>
    </Sheet>
  )
}
