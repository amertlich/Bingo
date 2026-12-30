import { useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../api'
import type { Session } from '../api'

interface Props {
  /** What was typed into the name search, used to fill in the name fields. */
  typedName: string
  onCreated: (session: Session) => Promise<void>
}

/** "Last, First" or "First Last" split into the two fields. A guess the person can correct. */
function splitName(typed: string): [string, string] {
  const text = typed.trim()
  if (text.includes(',')) {
    const [last, ...first] = text.split(',')
    return [first.join(' ').trim(), last.trim()]
  }
  const words = text.split(/\s+/)
  return words.length < 2 ? [text, ''] : [words.slice(0, -1).join(' '), words[words.length - 1]]
}

const digits = (text: string) => text.replace(/\D/g, '')

/**
 * For someone the ward list missed entirely: with the creation code they set up a household,
 * themselves as its first person, and a PIN for each.
 */
export default function CreateHousehold({ typedName, onCreated }: Props) {
  const [guessedFirst, guessedLast] = splitName(typedName)
  const [creationCode, setCreationCode] = useState('')
  const [householdName, setHouseholdName] = useState('')
  const [firstName, setFirstName] = useState(guessedFirst)
  const [lastName, setLastName] = useState(guessedLast)
  const [householdPin, setHouseholdPin] = useState('')
  const [pin, setPin] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!/^\d{6}$/.test(creationCode)) return setError('The creation code is six digits.')
    if (!householdName.trim()) return setError('Enter a name for the household.')
    if (!firstName.trim() || !lastName.trim()) return setError('Enter your first and last name.')
    if (!/^\d{4}$/.test(householdPin) || !/^\d{4}$/.test(pin)) return setError('Each PIN is four digits.')

    setBusy(true)
    try {
      await onCreated(await api.createHousehold({ creationCode, householdName: householdName.trim(), householdPin, firstName: firstName.trim(), lastName: lastName.trim(), pin }))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The household could not be created. Try again.')
      setBusy(false)
    }
  }

  const clear = () => setError(null)

  return (
    <form className="form panel create-household" onSubmit={submit}>
      <h2>Create a new household</h2>
      <p className="muted small">You need the six-digit creation code to do this. You'll be the first person in the household, and you can add the others from the household card.</p>

      <label className="field">
        <span>Creation code</span>
        <input className="input input-pin input-code" inputMode="numeric" autoComplete="off" maxLength={6} placeholder="000000" value={creationCode} onChange={(e) => { setCreationCode(digits(e.target.value)); clear() }} />
      </label>
      <label className="field">
        <span>Household name</span>
        <input className="input" type="text" autoComplete="off" maxLength={100} placeholder={guessedLast ? `${guessedLast} household` : 'Your household'} value={householdName} onChange={(e) => { setHouseholdName(e.target.value); clear() }} />
      </label>
      <label className="field">
        <span>Your first name</span>
        <input className="input" type="text" autoComplete="given-name" maxLength={50} value={firstName} onChange={(e) => { setFirstName(e.target.value); clear() }} />
      </label>
      <label className="field">
        <span>Your last name</span>
        <input className="input" type="text" autoComplete="family-name" maxLength={50} value={lastName} onChange={(e) => { setLastName(e.target.value); clear() }} />
      </label>
      <label className="field">
        <span>A PIN for the household card</span>
        <input className="input input-pin" inputMode="numeric" autoComplete="off" maxLength={4} placeholder="0000" value={householdPin} onChange={(e) => { setHouseholdPin(digits(e.target.value)); clear() }} />
      </label>
      <label className="field">
        <span>A PIN for your own card</span>
        <input className="input input-pin" inputMode="numeric" autoComplete="off" maxLength={4} placeholder="0000" value={pin} onChange={(e) => { setPin(digits(e.target.value)); clear() }} />
      </label>

      {error && <p className="form-error" role="alert">{error}</p>}
      <button type="submit" className="button button-primary button-large" disabled={busy}>Create household</button>
    </form>
  )
}
