import { useState } from "react"
import { Modal } from "./modal"
import { ScoreTables } from "./score-tables"

/** "Kako se boduje": the scoring rules in a dialog. */
export function RulesButton() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button className="txt" onClick={() => setOpen(true)}>Kako se boduje</button>
      {open && (
        <Modal title="Kako se boduje" onClose={() => setOpen(false)}>
          <ScoreTables />
          <button className="btn" onClick={() => setOpen(false)}>U redu</button>
        </Modal>
      )}
    </>
  )
}
