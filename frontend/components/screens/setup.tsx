import type { Dispatch, KeyboardEvent } from "react"
import { BACK, CLOSE, Icon } from "@/components/icons"
import { Pawn } from "@/components/pawn"
import { RulesButton } from "@/components/rules"
import { CategoryPicker, ImposterSettings, PointsSettings, Stepper, TimeLimitSettings, imposterPointRows } from "@/components/settings"
import type { Category } from "@/lib/api"
import { type Action, type Game, MAX_PLAYERS, MIN_PLAYERS, defaultName, playerName, selectedCategories } from "@/lib/game"
import { isDefault } from "@/lib/game-settings"

type Props = {
  game: Game
  dispatch: Dispatch<Action>
  categories: Category[] | null
  categoriesFailed: boolean
  onRetryCategories: () => void
  error: string
  busy: boolean
  onPlay: () => void
}

export function SetupScreen({ game, dispatch, categories, categoriesFailed, onRetryCategories, error, busy, onPlay }: Props) {
  const selected = selectedCategories(game.categories, categories ?? [])
  const { players } = game

  const focusNext = (e: KeyboardEvent<HTMLInputElement>, i: number) => {
    if (e.key !== "Enter") return
    const next = document.getElementById(`player-${i + 1}`)
    if (next) next.focus()
    else e.currentTarget.blur()
  }

  return (
    <section className="s">
      <header className="w wide top">
        <button className="ic" aria-label="Natrag" onClick={() => dispatch({ type: "show", screen: "home" })}><Icon>{BACK}</Icon></button>
        <h1>Nova igra</h1>
      </header>
      <div className="scr">
        <div className="w wide cols">
          <div>
            <div className="blk">
              <div className="row">
                <h2>Igrači</h2>
                <Stepper
                  label="Igrači"
                  value={players.length}
                  min={MIN_PLAYERS}
                  max={MAX_PLAYERS}
                  onChange={(n) => dispatch(n > players.length ? { type: "addPlayer" } : { type: "removePlayer", index: players.length - 1 })}
                />
              </div>
              <ul className="names">
                {players.map((p, i) => (
                  <li key={p.color}>
                    <Pawn color={p.color} />
                    <input
                      id={`player-${i}`}
                      value={p.name}
                      placeholder={defaultName(i)}
                      aria-label={defaultName(i)}
                      maxLength={14}
                      autoComplete="off"
                      autoCapitalize="words"
                      enterKeyHint={i < players.length - 1 ? "next" : "done"}
                      onChange={(e) => dispatch({ type: "rename", index: i, name: e.target.value })}
                      onKeyDown={(e) => focusNext(e, i)}
                    />
                    {players.length > MIN_PLAYERS && (
                      <button className="rm" aria-label={`Ukloni: ${playerName(players, i)}`} onClick={() => dispatch({ type: "removePlayer", index: i })}>
                        <Icon size={20}>{CLOSE}</Icon>
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              {players.length < MAX_PLAYERS && <button className="add" onClick={() => dispatch({ type: "addPlayer" })}>Dodaj igrača</button>}
            </div>
            <ImposterSettings
              players={players.length}
              imposters={game.imposters}
              hint={game.hint}
              onImposters={(count) => dispatch({ type: "setImposters", count })}
              onHint={() => dispatch({ type: "toggleHint" })}
            />
            <TimeLimitSettings
              timed={game.timed}
              minutes={game.minutes}
              onTimed={() => dispatch({ type: "toggleTimed" })}
              onMinutes={(minutes) => dispatch({ type: "setMinutes", minutes })}
            />
            <PointsSettings
              rows={imposterPointRows(game.points, (reason, points) => dispatch({ type: "setPoints", reason, points }))}
              custom={!isDefault("imposter", game.points, ["points"])}
              onReset={() => dispatch({ type: "resetPoints" })}
            />
            <RulesButton />
          </div>
          <CategoryPicker
            categories={categories}
            failed={categoriesFailed}
            onRetry={onRetryCategories}
            selected={selected}
            onToggle={(id) => categories && dispatch({ type: "toggleCategory", id, available: categories })}
          />
        </div>
      </div>
      <div className="w foot">
        {error && <p className="err" role="alert">{error}</p>}
        <button className="btn" disabled={busy || !categories} onClick={onPlay}>Igraj</button>
      </div>
    </section>
  )
}
