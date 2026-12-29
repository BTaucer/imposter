import { useState } from "react"
import { createPortal } from "react-dom"
import { useTapGuard } from "@/lib/tap-guard"
import { Modal } from "./modal"

/** Ends a round without points, for example because of a bad word. Asks first. */
export function SkipButton({ busy, onSkip }: { busy?: boolean; onSkip: () => void }) {
  const [asking, setAsking] = useState(false)
  const guarded = useTapGuard()
  const close = () => setAsking(false)
  return (
    <>
      <button className="txt" disabled={busy} onClick={guarded(() => setAsking(true))}>Preskoči rundu</button>
      {/* Outside the screen's footer, whose styles would reach into the dialog. */}
      {asking && createPortal(
        <Modal title="Preskočiti rundu?" onClose={close}>
          <p>Nitko ne dobiva bodove, a riječ i uljezi se otkrivaju svima.</p>
          <button className="btn" disabled={busy} onClick={onSkip}>Preskoči rundu</button>
          <button className="txt" onClick={close}>Odustani</button>
        </Modal>,
        document.body,
      )}
    </>
  )
}
