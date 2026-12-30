import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { api } from '../api'
import type { PublicMessage } from '../api'
import { useApp } from '../appState'
import { BackIcon, CloseIcon } from '../components/icons'
import { createLanternScene } from '../lanterns/scene'
import type { LanternScene } from '../lanterns/scene'

/** A night sky of lanterns, each carrying what someone wrote about an act of service. */
export default function LanternsPage() {
  const { goalId } = useParams()
  const { card, session } = useApp()
  const goal = card.goals.find((g) => g.id === goalId && g.messages)
  const [messages, setMessages] = useState<PublicMessage[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [asList, setAsList] = useState(false)
  /** Set when this browser cannot draw the sky, so the list is all there is. */
  const [noSky, setNoSky] = useState(false)
  const id = goal?.id

  useEffect(() => {
    if (!id) return
    let canceled = false
    // The lanterns are drawn once, so the lettering has to be loaded before they are.
    const lettering = Promise.all([document.fonts.load('700 40px Lato'), document.fonts.load('400 40px Lato')]).catch(() => undefined)
    Promise.all([api.messages(id), lettering])
      .then(([found]) => { if (!canceled) setMessages(found) })
      .catch(() => { if (!canceled) setFailed(true) })
    return () => { canceled = true }
  }, [id])

  const skyFailed = useCallback(() => setNoSky(true), [])

  if (!goal) return <Navigate to="/" replace />

  const list = asList || noSky
  const some = messages !== null && messages.length > 0
  const cardLink = session ? (session.kind === 'person' ? '/card' : '/household') : '/signin'

  return (
    <main className={`lanterns${list ? ' lanterns-as-list' : ''}`}>
      <div className="lanterns-top">
        <Link className="sky-button" to="/"><BackIcon />Back</Link>
        {some && !noSky && (
          <button type="button" className="sky-button" onClick={() => setAsList(!asList)}>{asList ? 'Show lanterns' : 'Show as a list'}</button>
        )}
      </div>

      {some && !list && <Sky title={goal.title} messages={messages} onFail={skyFailed} />}

      {some && list && (
        <div className="lantern-list">
          <h1>{goal.title}</h1>
          <ul>
            {messages.map((message, index) => (
              <li key={index}>
                <p>{message.text}</p>
                <p className="lantern-by">{message.name ?? 'Anonymous'}</p>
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
  )
}

function Sky({ title, messages, onFail }: { title: string; messages: PublicMessage[]; onFail: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const scene = useRef<LanternScene | null>(null)
  const [reading, setReading] = useState<number | null>(null)
  const last = messages.length - 1

  const read = useCallback((index: number | null) => {
    if (index !== null && (index < 0 || index > last)) return
    setReading(index)
    scene.current?.focus(index)
  }, [last])

  // From out among the lanterns, reading starts with the one the view has reached.
  const step = useCallback((by: 1 | -1) => read(reading === null ? (scene.current?.nearest() ?? 0) : reading + by), [read, reading])

  // The scene is built once and keeps going, so it reaches the latest of these through a ref.
  const latest = useRef({ read, step })
  useEffect(() => {
    latest.current = { read, step }
  }, [read, step])

  useEffect(() => {
    if (!canvas.current) return
    try {
      scene.current = createLanternScene({
        canvas: canvas.current,
        messages,
        still: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
        onPick: (index) => latest.current.read(index),
        onStep: (by) => latest.current.step(by),
        onLost: onFail,
      })
    } catch {
      onFail()
    }
    return () => {
      scene.current?.dispose()
      scene.current = null
    }
  }, [messages, onFail])

  useEffect(() => {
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
  }, [read, step, reading])

  const message = reading === null ? null : messages[reading]

  return (
    <>
      <canvas ref={canvas} className="lantern-sky" aria-hidden="true" />
      <p className="visually-hidden" aria-live="polite">{message && `${message.text} ${message.name ?? 'Anonymous'}`}</p>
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
