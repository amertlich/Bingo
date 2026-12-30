import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { api } from '../api'
import type { PublicMessage, PublicMessages } from '../api'
import { useApp } from '../appState'
import { BackIcon, CloseIcon } from '../components/icons'
import TakedownSheet from '../components/TakedownSheet'
import { hangingOrder } from '../lanterns/order'
import { createLanternScene } from '../lanterns/scene'
import type { LanternScene } from '../lanterns/scene'
import { savedTemple, saveTemple } from '../lanterns/templeChoice'

/** Taps this close together, in milliseconds, belong to one run. */
const RAPID = 400
/** This many quick taps on one message offer to take it down. Nothing on the page says so. */
const SECRET_TAPS = 7
/** A sky dropped by the browser twice within this many milliseconds will not hold, so the list is shown. */
const DROPPED_AGAIN = 30000

/** A night sky of lanterns, each carrying what someone wrote about an act of service. */
export default function LanternsPage() {
  const { goalId } = useParams()
  const { card, session } = useApp()
  const goal = card.goals.find((g) => g.id === goalId && g.messages)
  /** The messages in the order their lanterns hang. */
  const [found, setFound] = useState<PublicMessages | null>(null)
  const [removing, setRemoving] = useState<PublicMessage | null>(null)
  /** Where the sky opens. After a message is taken down, that is where it was. */
  const [start, setStart] = useState(0)
  const [failed, setFailed] = useState(false)
  const [asList, setAsList] = useState(false)
  /** Set when this browser cannot draw the sky, so the list is all there is. */
  const [noSky, setNoSky] = useState(false)
  /** Whether to draw the temple; null until this device has been timed. */
  const [temple, setTemple] = useState(savedTemple)
  const id = goal?.id

  useEffect(() => {
    if (!id) return
    let canceled = false
    // The lanterns are drawn once, so the lettering has to be loaded before they are.
    const lettering = Promise.all([document.fonts.load('700 40px Lato'), document.fonts.load('400 40px Lato')]).catch(() => undefined)
    Promise.all([api.messages(id), lettering])
      .then(([answer]) => { if (!canceled) setFound({ ...answer, messages: hangingOrder(id, answer.messages) }) })
      .catch(() => { if (!canceled) setFailed(true) })
    return () => { canceled = true }
  }, [id])

  // Without a code set there is nothing to ask for, so the taps do nothing.
  const secret = useCallback((message: PublicMessage) => { if (card.canCreateHouseholds) setRemoving(message) }, [card.canCreateHouseholds])
  const listTaps = useRef({ id: -1, count: 0, at: 0 })
  const templeSettled = useCallback((show: boolean) => {
    setTemple(show)
    saveTemple(show, false)
  }, [])

  // A sky that never drew never will, but one that was dropped can be tried again from the list.
  const drops = useRef(0)
  const [drop, setDrop] = useState(0)
  const skyFailed = useCallback(() => (drops.current ? setAsList(true) : setNoSky(true)), [])
  const skyDropped = useCallback((at: number, blamed: boolean) => {
    const now = performance.now()
    const again = drops.current > 0 && now - drops.current < DROPPED_AGAIN
    drops.current = now
    setStart(at)
    setDrop(now)
    if (blamed) templeSettled(false)
    else if (again) setAsList(true)
  }, [templeSettled])

  function toggleTemple() {
    setTemple(!temple)
    saveTemple(!temple, true)
  }

  if (!goal) return <Navigate to="/" replace />

  function tapInList(message: PublicMessage, at: number) {
    const run = listTaps.current
    const again = run.id === message.id && at - run.at < RAPID
    listTaps.current = { id: message.id, count: again ? run.count + 1 : 1, at }
    if (listTaps.current.count === SECRET_TAPS) secret(message)
  }

  function takenDown(message: PublicMessage) {
    if (!found) return
    setStart(found.messages.indexOf(message))
    setFound({ ...found, messages: found.messages.filter((m) => m.id !== message.id) })
    setRemoving(null)
  }

  const messages = found?.messages ?? null
  const showNames = found?.showsNames ?? false
  const list = asList || noSky
  const some = messages !== null && messages.length > 0
  const cardLink = session ? (session.kind === 'person' ? '/card' : '/household') : '/signin'

  return (
    <>
      <main className={`lanterns${list ? ' lanterns-as-list' : ''}`}>
        <div className="lanterns-top">
          <Link className="sky-button" to="/"><BackIcon />Back</Link>
          {some && !noSky && (
            <div className="lanterns-views">
              <button type="button" className="sky-button" onClick={() => setAsList(!asList)}>{asList ? 'Show lanterns' : 'Show as a list'}</button>
              {/* Until the device has been timed there is no telling which of the two this should say. */}
              {!asList && temple !== null && (
                <button type="button" className="sky-button" onClick={toggleTemple}>{temple ? 'Hide temple' : 'Show temple'}</button>
              )}
            </div>
          )}
        </div>

        {some && !list && (
          // Taking one down makes a new sky, opened at the same spot, and so does the browser dropping it.
          <Sky key={`${messages.length} ${drop}`} title={goal.title} messages={messages} showNames={showNames} start={start} temple={temple} onTemple={templeSettled} paused={removing !== null} onSecret={secret} onFail={skyFailed} onDropped={skyDropped} />
        )}

        {some && list && (
          <div className="lantern-list">
            <h1>{goal.title}</h1>
            <ul>
              {/* However the lanterns hang, a list is easier to follow newest first. */}
              {[...messages].sort((a, b) => b.id - a.id).map((message) => (
                <li key={message.id} onClick={(e) => tapInList(message, e.timeStamp)}>
                  <p>{message.text}</p>
                  {showNames && <p className="lantern-by">{message.name ?? 'Anonymous'}</p>}
                </li>
              ))}
            </ul>
          </div>
        )}

        {!some && (
          <div className="lanterns-empty">
            <h1>{goal.title}</h1>
            {failed ? (
              <p role="alert">The lanterns couldn't load. Check your connection and refresh the page.</p>
            ) : messages === null ? (
              <p>Loading…</p>
            ) : (
              <>
                <p>No lanterns yet. Add an act of service with a few words about it, and yours will be the first.</p>
                <Link className="button button-on-photo" to={cardLink}>Open my card</Link>
              </>
            )}
          </div>
        )}
      </main>
      {removing && <TakedownSheet message={removing} onDone={() => takenDown(removing)} onClose={() => setRemoving(null)} />}
    </>
  )
}

interface SkyProps {
  title: string
  messages: PublicMessage[]
  showNames: boolean
  start: number
  /** Null to have the device timed; "onTemple" then says what was settled. */
  temple: boolean | null
  onTemple: (show: boolean) => void
  /** While a sheet is open over the sky, the keyboard belongs to it. */
  paused: boolean
  /** Seven quick taps on one lantern. */
  onSecret: (message: PublicMessage) => void
  /** This browser could not draw it at all. */
  onFail: () => void
  /** The browser stopped drawing it, at this lantern, and perhaps because of the temple. */
  onDropped: (at: number, blamed: boolean) => void
}

function Sky({ title, messages, showNames, start, temple, onTemple, paused, onSecret, onFail, onDropped }: SkyProps) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const scene = useRef<LanternScene | null>(null)
  const [reading, setReading] = useState<number | null>(null)
  // The scene is told what to begin with, and about any change after that, without being rebuilt.
  const [templeAtFirst] = useState(temple)
  const last = messages.length - 1

  const read = useCallback((index: number | null) => {
    if (index !== null && (index < 0 || index > last)) return
    setReading(index)
    scene.current?.focus(index)
  }, [last])

  // From out among the lanterns, reading starts with the one the view has reached.
  const step = useCallback((by: 1 | -1) => read(reading === null ? (scene.current?.nearest() ?? 0) : reading + by), [read, reading])

  // Quick taps count as one run on the lantern the first of them landed on, wherever it has moved to
  // since: the first tap sets the view gliding. So a tap that would put a lantern back waits a moment,
  // to see whether another follows.
  const taps = useRef({ index: -1, count: 0, at: 0, back: 0 })
  const tap = useCallback((index: number | null, now: number) => {
    const run = taps.current
    clearTimeout(run.back)
    if (run.count > 0 && now - run.at < RAPID) {
      run.count += 1
      run.at = now
      if (run.count === SECRET_TAPS) {
        run.count = 0
        onSecret(messages[run.index])
      }
      return
    }
    run.count = 0
    if (index === null) return read(null)
    taps.current = { index, count: 1, at: now, back: index === reading ? window.setTimeout(() => read(null), RAPID) : 0 }
    if (index !== reading) read(index)
  }, [read, reading, messages, onSecret])
  useEffect(() => () => clearTimeout(taps.current.back), [])

  // The scene is built once and keeps going, so it reaches the latest of these through a ref.
  const latest = useRef({ tap, step })
  useEffect(() => {
    latest.current = { tap, step }
  }, [tap, step])

  useEffect(() => {
    if (!canvas.current) return
    try {
      scene.current = createLanternScene({
        canvas: canvas.current,
        messages,
        showNames,
        start,
        still: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
        onPick: (index, at) => latest.current.tap(index, at),
        onStep: (by) => latest.current.step(by),
        onLost: onDropped,
        temple: templeAtFirst,
        onTemple,
      })
    } catch (e) {
      console.error('The lanterns could not be drawn, so the list is shown.', e)
      onFail()
    }
    return () => {
      scene.current?.dispose()
      scene.current = null
    }
  }, [messages, showNames, start, onFail, onDropped, templeAtFirst, onTemple])

  useEffect(() => {
    if (temple !== null) scene.current?.setTemple(temple)
  }, [temple])

  useEffect(() => {
    if (paused) return
    function key(event: KeyboardEvent) {
      if (event.altKey || event.ctrlKey || event.metaKey) return
      if (event.key === 'ArrowRight') step(1)
      else if (event.key === 'ArrowLeft') step(-1)
      else if (event.key === 'ArrowUp' && reading === null) scene.current?.travel(1)
      else if (event.key === 'ArrowDown' && reading === null) scene.current?.travel(-1)
      else if (event.key === 'Escape') read(null)
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [read, step, reading, paused])

  const message = reading === null ? null : messages[reading]

  return (
    <>
      <canvas ref={canvas} className="lantern-sky" aria-hidden="true" />
      <p className="visually-hidden" aria-live="polite">{message && (showNames ? `${message.text} ${message.name ?? 'Anonymous'}` : message.text)}</p>
      <div className="lanterns-bottom">
        {reading === null && (
          <div className="lanterns-hint">
            <h1>{title}</h1>
            <p>Tap a lantern to read it. Drag down to float farther in.</p>
          </div>
        )}
        <div className="lanterns-steps">
          {reading === null ? (
            <button type="button" className="sky-button" onClick={() => step(1)}>Read the nearest</button>
          ) : (
            <>
              <button type="button" className="sky-button" disabled={reading === 0} onClick={() => step(-1)}>Previous</button>
              <button type="button" className="sky-button sky-button-round" aria-label="Back to all the lanterns" onClick={() => read(null)}><CloseIcon /></button>
              <button type="button" className="sky-button" disabled={reading === last} onClick={() => step(1)}>Next</button>
            </>
          )}
        </div>
      </div>
    </>
  )
}
