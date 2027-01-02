import { useState } from "react"
import { createPortal } from "react-dom"
import { Modal } from "@/components/modal"
import { TRIO_NAME } from "@/lib/games"
import { ALL_BONUS, MAX_STAKE, START_COINS, WORDS, WORD_COINS } from "@/lib/trio-rules"

/** "Kako se igra Sveta Trojka" in a dialog. `betting` is the setting of the game; without one, bets are told as a choice. */
export function TrioRulesButton({ betting, className = "txt" }: { betting?: boolean; className?: string }) {
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  const title = `Kako se igra ${TRIO_NAME}`
  return (
    <>
      <button className={className} onClick={() => setOpen(true)}>{title}</button>
      {/* Outside the screen, whose styles would reach into the dialog. */}
      {open && createPortal(
        <Modal title={title} onClose={close}>
          <ul className="trules">
            <li>Potez traje dok ne istekne vrijeme. Jedan igrač dobije tri riječi, svaku sa svojim načinom: Objasni (riječima), Nacrtaj (na papiru, bez slova i brojeva) ili Pokaži (pantomimom, bez riječi i zvukova). Prije poteza vidi se kojim načinima, pa možete pripremiti papir i olovku.</li>
            <li>Riječi se rade redom, od najlakše: prva, druga pa treća. Ne smije se reći sama riječ ni riječi istog korijena.</li>
            <li>Kad istekne vrijeme ili pritisnete Gotovo, označite koje ste riječi pogodili.</li>
            <li>{`Svaka ekipa počinje s ${START_COINS} novčića. Pogođena prva riječ donosi ${WORD_COINS[0]} novčić, druga ${WORD_COINS[1]}, treća ${WORD_COINS[2]}, a sve tri još ${ALL_BONUS} povrh toga, ukupno ${WORD_COINS.reduce((a, b) => a + b, ALL_BONUS)}.`}</li>
            <li>Svaka ekipa ima kapetana. Označite ga krunom u postavkama; ako ga ne označite, bira ga igra na početku.</li>
            {betting !== false && (
              <li>{`${betting === undefined ? "Ako su uključene oklade, prije" : "Prije"} svakog poteza kapetan svake druge ekipe može se kladiti koliko će riječi, od 0 do ${WORDS}, ekipa na potezu pogoditi. Ulaže do ${MAX_STAKE} novčića, a najviše koliko ekipa ima. Tko pogodi, dobiva ulog; tko promaši, gubi ga.`}</li>
            )}
            <li>Ekipe igraju naizmjence, a koja počinje, odlučuje slučaj. Igrači u ekipi dolaze na red slučajnim redom, i svatko dođe na red prije nego što itko drugi put.</li>
            <li>Nakon poteza možete ispraviti koje su riječi pogođene, a između poteza i novčiće ekipa.</li>
            <li>Igrate koliko krugova želite. Kad završite igru, pobjeđuje ekipa s najviše novčića.</li>
          </ul>
          <button className="btn" onClick={close}>U redu</button>
        </Modal>,
        document.body,
      )}
    </>
  )
}
