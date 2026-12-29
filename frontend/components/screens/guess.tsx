import { type Dispatch, useState } from "react"
import { Pawn } from "@/components/pawn"
import { type Action, type Game, type Round, playerName } from "@/lib/game"
import { useTapGuard } from "@/lib/tap-guard"

type Props = { game: Game; round: Round; dispatch: Dispatch<Action> }

/** The only impostor, caught, says the word aloud before it is shown. */
export function GuessScreen({ game, round, dispatch }: Props) {
  const [revealed, setRevealed] = useState(false)
  const seat = round.imposters[0]
  return (
    <section className="s res accent">
      <div className="scr">
        <div className="mid w" role="status">
          <Pawn color={game.players[seat].color} mask className="pop" />
          <h1>{`${playerName(game.players, seat)}, koja je riječ?`}</h1>
          <p>{revealed ? "Riječ je" : "Reci naglas."}</p>
          {revealed && <h1>{round.word.text}</h1>}
        </div>
      </div>
      {/* Separate footers, so that each one's buttons get their own double tap guard. */}
      {revealed ? (
        <Verdict onGuess={(guessed) => dispatch({ type: "guess", guessed })} />
      ) : (
        <Reveal onReveal={() => setRevealed(true)} />
      )}
    </section>
  )
}

function Reveal({ onReveal }: { onReveal: () => void }) {
  const guarded = useTapGuard()
  return (
    <div className="w foot">
      <button className="btn inv" onClick={guarded(onReveal)}>Otkrij riječ</button>
    </div>
  )
}

function Verdict({ onGuess }: { onGuess: (guessed: boolean) => void }) {
  const guarded = useTapGuard()
  return (
    <div className="w foot">
      <button className="btn inv" onClick={guarded(() => onGuess(true))}>Pogođeno</button>
      <button className="txt" onClick={guarded(() => onGuess(false))}>Nije pogođeno</button>
    </div>
  )
}
