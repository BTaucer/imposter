import { useState } from "react"
import { createPortal } from "react-dom"
import { Modal } from "@/components/modal"
import { DEFAULTS, type GuessPoints } from "@/lib/game-settings"
import { GUESS_NAME } from "@/lib/games"
import { plural } from "@/lib/plural"

const points = (n: number) => `${Math.abs(n)} ${plural(Math.abs(n), "bod", "boda", "bodova")}`

/** "Kako se igra Pogađaj" in a dialog. `forbidden` is the setting of the game; without one, both ways are told. `points` as the game has them. */
export function GuessRulesButton({ forbidden, points: worth = DEFAULTS.guess.points, className = "txt" }: { forbidden?: boolean; points?: GuessPoints; className?: string }) {
  const { hit, skip } = worth
  const lost = worth.forbidden
  const skipped = `Preskočena riječ i ona na kojoj istekne vrijeme ${skip ? `oduzimaju ${points(skip)}` : "donose 0"}.`
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  const title = `Kako se igra ${GUESS_NAME}`
  return (
    <>
      <button className={className} onClick={() => setOpen(true)}>{title}</button>
      {/* Outside the screen, whose styles would reach into the dialog. */}
      {open && createPortal(
        <Modal title={title} onClose={close}>
          <ul className="trules">
            <li>Jedan igrač objašnjava riječ, a njegova ekipa pogađa.</li>
            {forbidden ? (
              <>
                <li>Ne smije reći samu riječ, pet zabranjenih riječi ni riječi istog korijena.</li>
                <li>Protivnici gledaju u mobitel. Kad čuju zabranjenu riječ, pritišću Zabranjeno.</li>
                <li>{`Pogođena riječ donosi ${points(hit)}, a zabranjena ${lost ? `oduzima ${points(lost)}` : "ne oduzima ništa"}. ${skipped}`}</li>
              </>
            ) : (
              <>
                <li>Ne smije reći samu riječ ni riječi istog korijena.</li>
                <li>{`Pogođena riječ donosi ${points(hit)}. ${skipped}`}</li>
              </>
            )}
            {forbidden === undefined && (
              <li>{`U postavkama možete uključiti zabranjene riječi: uz svaku riječ dobivate pet riječi koje se ne smiju reći, a izgovorena zabranjena riječ oduzima ${points(lost)}.`}</li>
            )}
            <li>Ekipe igraju naizmjence, a koja počinje, odlučuje slučaj. Igrači u ekipi objašnjavaju slučajnim redom, i svatko dođe na red prije nego što itko objašnjava drugi put.</li>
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
