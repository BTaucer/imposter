import { SecretCard } from "@/components/secret-card"
import { type Game, type Round, imposterHint, playerName } from "@/lib/game"
import { useTapGuard } from "@/lib/tap-guard"

/** One player's turn. Rendered with `key={turn}`, so the next player starts covered. */
export function PassScreen({ game, round, onNext }: { game: Game; round: Round; onNext: () => void }) {
  const { turn } = round
  const isImposter = round.imposters.includes(turn)
  const secret = !isImposter ? round.word.text : game.hint ? imposterHint(round, turn)! : null
  const guarded = useTapGuard()

  return (
    <section className="s pass">
      <SecretCard name={playerName(game.players, turn)} color={game.players[turn].color} imposter={isImposter} secret={secret} />
      <div className="w foot">
        <button className="btn" onClick={guarded(onNext)}>{turn === game.players.length - 1 ? "Pokreni igru" : "Dalje"}</button>
      </div>
    </section>
  )
}
