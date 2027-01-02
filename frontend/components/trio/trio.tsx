import { Crown, type LucideIcon, MessageCircle, Pencil, PersonStanding } from "lucide-react"
import type { Dispatch } from "react"
import { type PointRow, PointsSettings, Stepper } from "@/components/settings"
import { type TeamGameProps, type TeamGameRules, useTeamGame } from "@/components/teams/game"
import { COINS_UNIT, FinalScreen, OUTCOMES, ReadyScreen, ReviewScreen, TurnBar, signed, useTurnClock } from "@/components/teams/play"
import { type Marker, TeamSetup } from "@/components/teams/setup"
import { api } from "@/lib/api"
import { SPEC, type TrioCoins, isDefault } from "@/lib/game-settings"
import { TRIO_NAME } from "@/lib/games"
import { plural } from "@/lib/plural"
import { type Turn, circle, memberName, onTurn, teamName } from "@/lib/teams"
import { type Trio, type TrioAction, betResults, hitsOf, loadTrio, methods, saveTrio, trioReducer, trioSettings } from "@/lib/trio"
import { METHOD_NAMES, type Method, WORDS, maxStake, wordsCoins } from "@/lib/trio-rules"
import { useTapGuard } from "@/lib/tap-guard"
import { TrioRulesButton } from "./rules"

/** Cards are fetched a few at a time, one a turn, and more when no more than two wait. */
const BATCH = 5
const RULES: TeamGameRules<Trio, TrioAction> = {
  reducer: trioReducer,
  load: loadTrio,
  save: saveTrio,
  left: (game) => game.cards.length,
  low: 3,
  draw: async (categories) => ({ type: "addTrioCards", cards: await api.drawTrioCards(categories, BATCH) }),
  unit: COINS_UNIT,
  record: (key, game) => ({ key, game: "trio", settings: trioSettings(game) }),
}

const ORDINALS = ["Prva", "Druga", "Treća"]

/** What the game pays, as the setup changes it; the stake only with bets on. */
function coinRows(game: Trio, dispatch: Dispatch<TrioAction>): PointRow[] {
  const { coins } = game
  const set = (patch: Partial<TrioCoins>) => dispatch({ type: "setCoins", coins: patch })
  const { words, ...range } = SPEC.trio.coins
  return [
    { id: "start", label: "Početni novčići", note: "Svaka ekipa počinje s toliko.", range: range.start, value: coins.start, onChange: (start) => set({ start }) },
    ...coins.words.map((value, i): PointRow => ({
      id: `word-${i}`,
      label: `${ORDINALS[i]} riječ`,
      note: `Kad ekipa pogodi ${ORDINALS[i].toLowerCase()} riječ poteza.`,
      range: words,
      value,
      onChange: (v) => set({ words: coins.words.map((w, j) => (j === i ? v : w)) }),
    })),
    { id: "bonus", label: "Sve tri riječi", note: "Povrh toga, kad ekipa pogodi sve tri.", range: range.bonus, value: coins.bonus, onChange: (bonus) => set({ bonus }) },
    ...(game.betting
      ? [{ id: "maxStake", label: "Najveći ulog", note: "Najviše što kapetan smije uložiti, a nikad više nego što ekipa ima.", range: range.maxStake, value: coins.maxStake, onChange: (maxStake: number) => set({ maxStake }) }]
      : []),
  ]
}

const METHOD_ICONS: Record<Method, LucideIcon> = { explain: MessageCircle, draw: Pencil, act: PersonStanding }

const words = (n: number) => `${n} ${plural(n, "riječ", "riječi", "riječi")}`

function MethodLabel({ method }: { method: Method }) {
  const MethodIcon = METHOD_ICONS[method]
  return <span className="method"><MethodIcon size={20} strokeWidth={2.4} aria-hidden="true" />{METHOD_NAMES[method]}</span>
}

const captainOf = (game: Trio, team: number) => {
  const { captain } = game.teams[team]
  return captain === null ? "" : memberName(game.teams[team], captain)
}

function Captain({ game, team }: { game: Trio; team: number }) {
  return <small><Crown size={14} aria-hidden="true" /> {captainOf(game, team)}</small>
}

/** Before a turn, the captains of the other teams may bet how many words it will guess. */
function Bets({ game, dispatch }: { game: Trio; dispatch: Dispatch<TrioAction> }) {
  const { team: playing } = onTurn(game)
  return (
    <div className="blk bets">
      <h2>Oklade</h2>
      <p>{`Kapetani ostalih ekipa: koliko će riječi ${teamName(game.teams, playing)} pogoditi?`}</p>
      <ul>
        {game.teams.map((team, i) => {
          if (i === playing) return null
          const name = teamName(game.teams, i)
          const bet = game.bets[i] ?? null
          const most = maxStake(team.points, game.coins)
          return (
            <li key={team.color}>
              <div className="row">
                <div><b>{name}</b><Captain game={game} team={i} /></div>
                {bet ? (
                  <button className="txt" onClick={() => dispatch({ type: "bet", team: i, bet: null })}>Bez oklade</button>
                ) : (
                  <button className="btn inv" disabled={!most} onClick={() => dispatch({ type: "bet", team: i, bet: { guess: 2, stake: 1 } })}>
                    {most ? "Okladi se" : "Nema novčića"}
                  </button>
                )}
              </div>
              {bet && (
                <div className="stakes">
                  <div><span>Pogodit će</span><Stepper label={`Pogodit će: ${name}`} value={bet.guess} min={0} max={WORDS} onChange={(guess) => dispatch({ type: "bet", team: i, bet: { ...bet, guess } })} /></div>
                  <div><span>Ulog</span><Stepper label={`Ulog: ${name}`} value={bet.stake} min={1} max={most} onChange={(stake) => dispatch({ type: "bet", team: i, bet: { ...bet, stake } })} /></div>
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/** The captains, as the game has them; shown before the first turn, when some may have been picked by the game. */
function Captains({ game }: { game: Trio }) {
  return (
    <div className="blk bets">
      <h2>Kapetani</h2>
      <ul>
        {game.teams.map((team, i) => (
          <li key={team.color}><div className="row"><b>{teamName(game.teams, i)}</b><Captain game={game} team={i} /></div></li>
        ))}
      </ul>
    </div>
  )
}

/** The three words at once, each with its method, in the order they are given. A tap marks one guessed, or not again. */
function TurnScreen({ game, turn, dispatch }: { game: Trio; turn: Turn; dispatch: Dispatch<TrioAction> }) {
  const { running, left } = useTurnClock(game, turn, dispatch)
  const guarded = useTapGuard()
  const how = methods(game)
  return (
    <section className="s time tturn">
      <TurnBar running={running} left={left} score={wordsCoins(hitsOf(turn), game.coins)} dispatch={dispatch} unit={COINS_UNIT} />
      {!running ? (
        <div className="mid"><h2>Pauza</h2></div>
      ) : (
        <>
          <div className="scr">
            <ol className="w trio">
              {turn.played.map(({ card, outcome }, index) => (
                <li key={card.id}>
                  <button className={outcome} aria-pressed={outcome === "hit"} onClick={() => dispatch({ type: "correct", index, outcome: outcome === "hit" ? "skip" : "hit" })}>
                    <MethodLabel method={how[index]} />
                    <b>{card.text}</b>
                    <small>{outcome === "hit" ? "Pogođeno" : `${index + 1}. riječ · ${signed(game.coins.words[index] ?? 0)}`}</small>
                  </button>
                </li>
              ))}
            </ol>
          </div>
          <div className="w foot"><button className="btn ok" onClick={guarded(() => dispatch({ type: "endTurn", now: Date.now() }))}>Gotovo</button></div>
        </>
      )}
    </section>
  )
}

/** Sveta Trojka on one phone. Rendered only in the browser, so the saved game can be read at once. */
export function TrioGame(props: TeamGameProps) {
  const { game, dispatch, setupDispatch, selected, supply, play, askToQuit, quitControls } = useTeamGame(RULES, props)
  const { screen, turn } = game
  const rules = <TrioRulesButton betting={game.betting} coins={game.coins} />

  const marker: Marker = {
    isMarked: (team, member) => game.teams[team].captain === member,
    button: (team, member) => (
      <button
        className="crown"
        aria-pressed={game.teams[team].captain === member}
        aria-label={`Kapetan: ${memberName(game.teams[team], member)}`}
        onClick={() => setupDispatch({ type: "setCaptain", team, member })}
      >
        <Crown size={22} strokeWidth={2.2} aria-hidden="true" />
      </button>
    ),
  }

  const current = () => {
    if (screen === "ready") {
      const { team, member } = onTurn(game)
      const how = methods(game)
      return (
        <ReadyScreen
          key={game.turns}
          game={game}
          dispatch={dispatch}
          unit={COINS_UNIT}
          {...supply}
          onFinish={askToQuit}
          rules={rules}
          empty={!game.cards.length}
          badge={<p className="methods">{how.map((m, i) => <MethodLabel key={i} method={m} />)}</p>}
          lines={[`${circle(game)}. krug · Na redu: ${memberName(game.teams[team], member)}`, `Kapetan: ${captainOf(game, team)}`]}
        >
          <p className="blk notice">{`${how.length ? "Tri riječi, ovim redom." : ""}${how.includes("draw") ? " Pripremi papir i olovku." : ""} Uzmi mobitel i sakrij ga od svoje ekipe.`}</p>
          {game.betting ? <Bets game={game} dispatch={dispatch} /> : game.turns === 0 && <Captains game={game} />}
        </ReadyScreen>
      )
    }
    if (screen === "turn" && turn) return <TurnScreen game={game} turn={turn} dispatch={dispatch} />
    if (screen === "review" && turn) {
      const how = methods(game)
      const guessed = hitsOf(turn).filter(Boolean).length
      const bets = betResults(game, turn)
      return (
        <ReviewScreen
          game={game}
          turn={turn}
          dispatch={dispatch}
          unit={COINS_UNIT}
          total={wordsCoins(hitsOf(turn), game.coins)}
          worth={(outcome, i) => (outcome === "hit" ? game.coins.words[i] ?? 0 : 0)}
          describe={(outcome, i) => `${METHOD_NAMES[how[i]]} · ${OUTCOMES[outcome]}`}
        >
          {guessed === WORDS && game.coins.bonus > 0 && <p className="blk notice">{`Sve tri! Bonus od ${game.coins.bonus} ${COINS_UNIT.count!(game.coins.bonus)} je već uračunat.`}</p>}
          {bets.length > 0 && (
            <div className="blk bets">
              <h2>Oklade</h2>
              <p>{`Pogođeno: ${words(guessed)}`}</p>
              <ul>
                {bets.map(({ team, bet, coins }) => (
                  <li key={team}>
                    <div className="row">
                      <div><b>{teamName(game.teams, team)}</b><small>{`${words(bet.guess)} · ulog ${bet.stake} ${COINS_UNIT.count!(bet.stake)}`}</small></div>
                      <i>{signed(coins)}</i>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </ReviewScreen>
      )
    }
    if (screen === "final") return <FinalScreen game={game} dispatch={dispatch} unit={COINS_UNIT} />
    return (
      <TeamSetup
        title={TRIO_NAME}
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
        marker={marker}
        rules={rules}
        seconds={SPEC.trio.seconds}
        scoring={
          <PointsSettings
            rows={coinRows(game, setupDispatch)}
            custom={!isDefault("trio", game.coins, ["coins"])}
            onReset={() => setupDispatch({ type: "resetCoins" })}
          />
        }
        settings={
          <>
            <div className="row">
              <div><h2>Oklade</h2><p>Prije svakog poteza kapetani ostalih ekipa klade se u novčiće.</p></div>
              <button
                className="sw"
                role="switch"
                aria-checked={game.betting}
                aria-label="Oklade"
                onClick={() => setupDispatch({ type: "setBetting", betting: !game.betting })}
              />
            </div>
            <p className="note">Kruna označava kapetana ekipe. Ako ga ne označite, bira ga igra.</p>
          </>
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
