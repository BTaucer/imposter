import { PointsSettings } from "@/components/settings"
import { type TeamGameProps, type TeamGameRules, useTeamGame } from "@/components/teams/game"
import { FinalScreen, ReadyScreen, ReviewScreen, TurnScreen } from "@/components/teams/play"
import { TeamSetup } from "@/components/teams/setup"
import { api } from "@/lib/api"
import { GUESS_NAME } from "@/lib/games"
import { type GuessPoints, SPEC, isDefault } from "@/lib/game-settings"
import { type Guess, type GuessAction, guessReducer, guessSettings, loadGuess, saveGuess } from "@/lib/guess"
import { DECK_BATCH, LOW_DECK, circle, memberName, onTurn, turnPoints } from "@/lib/teams"
import { GuessRulesButton } from "./rules"

const RULES: TeamGameRules<Guess, GuessAction> = {
  reducer: guessReducer,
  load: loadGuess,
  save: saveGuess,
  left: (game) => game.deck.length,
  low: LOW_DECK,
  // The cards say what they were drawn with, so that a late answer to an earlier setting is dropped.
  draw: async (categories, { forbidden }) => ({ type: "addCards", cards: await api.drawCards(categories, DECK_BATCH, forbidden), forbidden }),
  record: (key, game) => ({ key, game: "guess", settings: guessSettings(game) }),
}

const OUTCOME_ROWS: [keyof GuessPoints, string, string][] = [
  ["hit", "Pogođena riječ", "Kad ekipa pogodi riječ."],
  ["forbidden", "Zabranjena riječ", "Kad onaj koji objašnjava izgovori zabranjenu riječ."],
  ["skip", "Preskočena riječ", "I riječ na kojoj istekne vrijeme."],
]

/** Pogađaj on one phone. Rendered only in the browser, so the saved game can be read at once. */
export function GuessGame(props: TeamGameProps) {
  const { game, dispatch, setupDispatch, selected, supply, play, askToQuit, quitControls } = useTeamGame(RULES, props)
  const { screen, turn } = game
  const rules = <GuessRulesButton forbidden={game.forbidden} points={game.points} />

  const current = () => {
    if (screen === "ready") {
      const { team, member } = onTurn(game)
      return (
        <ReadyScreen key={game.turns} game={game} dispatch={dispatch} {...supply} onFinish={askToQuit} rules={rules}
          lines={[`${circle(game)}. krug · Objašnjava: ${memberName(game.teams[team], member)}`]}>
          <p className="blk notice">{game.forbidden ? "Uzmi mobitel i sakrij ga od svoje ekipe. Protivnici gledaju s tobom." : "Uzmi mobitel i sakrij ga od svoje ekipe."}</p>
        </ReadyScreen>
      )
    }
    if (screen === "turn" && turn) return <TurnScreen game={game} turn={turn} dispatch={dispatch} {...supply} points={game.points} />
    if (screen === "review" && turn) {
      return <ReviewScreen game={game} turn={turn} dispatch={dispatch} total={turnPoints(turn, game.points)} worth={(outcome) => game.points[outcome]} />
    }
    if (screen === "final") return <FinalScreen game={game} dispatch={dispatch} />
    return (
      <TeamSetup
        title={GUESS_NAME}
        game={game}
        dispatch={setupDispatch}
        categories={props.categories}
        categoriesFailed={props.categoriesFailed}
        onRetryCategories={props.onLoadCategories}
        selected={selected}
        error={supply.error}
        busy={supply.busy}
        onBack={props.onClose}
        onPlay={play}
        rules={rules}
        seconds={SPEC.guess.seconds}
        scoring={
          <PointsSettings
            rows={OUTCOME_ROWS.filter(([id]) => id !== "forbidden" || game.forbidden).map(([id, label, note]) => ({
              id, label, note, range: SPEC.guess.points[id], value: game.points[id],
              onChange: (value) => setupDispatch({ type: "setPoints", points: { [id]: value } }),
            }))}
            custom={!isDefault("guess", game.points, ["points"])}
            onReset={() => setupDispatch({ type: "resetPoints" })}
          />
        }
        settings={
          <div className="row">
            <div><h2>Zabranjene riječi</h2><p>Uz svaku riječ pet koje se ne smiju reći.</p></div>
            <button
              className="sw"
              role="switch"
              aria-checked={game.forbidden}
              aria-label="Zabranjene riječi"
              disabled={supply.busy}
              onClick={() => setupDispatch({ type: "setForbidden", forbidden: !game.forbidden })}
            />
          </div>
        }
      />
    )
  }

  return (
    <>
      {current()}
      {quitControls}
    </>
  )
}
