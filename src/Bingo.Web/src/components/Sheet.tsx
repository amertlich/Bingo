import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { useApp } from '../appState'
import { CloseIcon } from './icons'

interface Props {
  title: string
  description?: string
  onClose: () => void
  children: ReactNode
}

/**
 * The panel that slides up when a space is tapped. A native dialog, so focus stays inside it
 * and Escape closes it.
 *
 * The parent decides whether the sheet exists; this component only opens the dialog while it is
 * mounted. It listens for "cancel" (Escape) and not "close": closing the dialog on unmount fires
 * a close event, and in development React mounts every component twice, so a close listener
 * would shut each sheet the moment it opened.
 */
export default function Sheet({ title, description, onClose, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const { error } = useApp()

  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal()
    return () => dialog?.close()
  }, [])

  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onClick={(event) => {
        // A click on the dialog element itself is a click on the backdrop.
        if (event.target === ref.current) onClose()
      }}
    >
      <div className="sheet-body">
        <span className="sheet-handle" aria-hidden="true" />
        <div className="sheet-head">
          <h2>{title}</h2>
          <button type="button" className="icon-button" aria-label="Close" onClick={onClose}>
            <CloseIcon />
          </button>
        </div>
        {description && <p className="sheet-description">{description}</p>}
        {children}
        {/* The message on screen sits outside this dialog, where a screen reader cannot reach it while the sheet is open. */}
        {error && <p className="visually-hidden" role="alert">{error}</p>}
      </div>
    </dialog>
  )
}
