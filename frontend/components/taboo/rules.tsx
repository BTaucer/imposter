import { useState } from "react"
import { createPortal } from "react-dom"
import { Modal } from "@/components/modal"

/** "Kako se igra Taboo" in a dialog. */
export function TabooRulesButton() {
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  return (
    <>
      <button className="txt" onClick={() => setOpen(true)}>Kako se igra Taboo</button>
      {/* Outside the screen, whose styles would reach into the dialog. */}
      {open && createPortal(
        <Modal title="Kako se igra Taboo" onClose={close}>
          <ul className="trules">
            <li>Jedan igrač objašnjava riječ, a njegova ekipa pogađa.</li>
            <li>Ne smije reći samu riječ, pet zabranjenih riječi ni riječi istog korijena.</li>
            <li>Protivnici gledaju u mobitel. Kad čuju zabranjenu riječ, pritišću Taboo.</li>
            <li>Pogođena riječ donosi 1 bod, a Taboo oduzima 1 bod. Preskočena riječ i ona na kojoj istekne vrijeme donose 0.</li>
            <li>Nakon poteza možete ispraviti ishod svake riječi, a između poteza i bodove ekipa.</li>
            <li>Igrate koliko krugova želite. Kad završite igru, pobjeđuje ekipa s najviše bodova.</li>
          </ul>
          <button className="btn" onClick={close}>U redu</button>
        </Modal>,
        document.body,
      )}
    </>
  )
}
