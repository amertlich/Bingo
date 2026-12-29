import { useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../api'
import Sheet from './Sheet'

interface Props {
  /** True when the household PIN is being changed rather than a person's own. */
  household: boolean
  onClose: () => void
}

export default function PinSheet({ household, onClose }: Props) {
  const [currentPin, setCurrentPin] = useState('')
  const [pin, setPin] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!/^\d{4}$/.test(currentPin) || !/^\d{4}$/.test(pin)) {
      setError('A PIN is four digits.')
      return
    }
    setBusy(true)
    try {
      await api.changePin(currentPin, pin)
      setSaved(true)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The PIN could not be saved. Try again.')
    } finally {
      setBusy(false)
    }
  }

  if (saved) {
    return (
      <Sheet title="PIN changed" description="Use the new PIN the next time you sign in. Any other device that was signed in with the old PIN has been signed out." onClose={onClose}>
        <button type="button" className="button button-primary" onClick={onClose}>Done</button>
      </Sheet>
    )
  }

  return (
    <Sheet
      title={household ? 'Change the household PIN' : 'Change your PIN'}
      description={
        household
          ? 'Pick four digits the household will remember. Each person keeps their own PIN for their own card.'
          : 'Pick four digits you will remember. You will use the new PIN the next time you open your card.'
      }
      onClose={onClose}
    >
      <form className="form" onSubmit={save}>
        <label className="field">
          <span>{household ? 'Current household PIN' : 'Current PIN'}</span>
          <input
            className="input input-pin"
            inputMode="numeric"
            autoComplete="off"
            maxLength={4}
            placeholder="0000"
            value={currentPin}
            onChange={(e) => {
              setCurrentPin(e.target.value.replace(/\D/g, ''))
              setError(null)
            }}
          />
        </label>
        <label className="field">
          <span>{household ? 'New household PIN' : 'New PIN'}</span>
          <input
            className="input input-pin"
            inputMode="numeric"
            autoComplete="off"
            maxLength={4}
            placeholder="0000"
            value={pin}
            onChange={(e) => {
              setPin(e.target.value.replace(/\D/g, ''))
              setError(null)
            }}
          />
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button type="submit" className="button button-primary" disabled={busy}>Save PIN</button>
      </form>
    </Sheet>
  )
}
