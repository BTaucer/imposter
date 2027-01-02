import type { Dispatch } from "react"
import { BACK, CLOSE, Icon } from "@/components/icons"
import { Pawn } from "@/components/pawn"
import { CategoryPicker, Stepper } from "@/components/settings"
import {
  type Alias, type AliasAction, MAX_MEMBERS, MAX_TEAMS, MIN_MEMBERS, MIN_TEAMS, SECONDS, memberName, teamName,
} from "@/lib/alias"
import type { Category } from "@/lib/api"
import { defaultName } from "@/lib/game"
import { ALIAS_NAME } from "@/lib/games"
import { AliasRulesButton } from "./rules"

type Props = {
  game: Alias
  dispatch: Dispatch<AliasAction>
  categories: Category[] | null
  categoriesFailed: boolean
  onRetryCategories: () => void
  selected: number[]
  error: string
  busy: boolean
  onBack: () => void
  onPlay: () => void
}

/** A team: its name, labelled as such so that nobody takes it for a player, and then its players. */
function TeamCard({ game, index, dispatch }: { game: Alias; index: number; dispatch: Dispatch<AliasAction> }) {
  const team = game.teams[index]
  const name = teamName(game.teams, index)
  const nameId = `team-${team.color}`
  return (
    <div className="blk team" role="group" aria-label={name}>
      <label className="tlabel" htmlFor={nameId}>Ime ekipe</label>
      <div className="thead">
        <Pawn color={team.color} />
        <input
          id={nameId}
          className="tname"
          value={team.name}
          placeholder={`Ekipa ${index + 1}`}
          aria-label={`Ime ekipe ${index + 1}`}
          maxLength={18}
          autoComplete="off"
          autoCapitalize="words"
          onChange={(e) => dispatch({ type: "renameTeam", team: index, name: e.target.value })}
        />
        {game.teams.length > MIN_TEAMS && (
          <button className="rm" aria-label={`Ukloni ekipu: ${name}`} onClick={() => dispatch({ type: "removeTeam", team: index })}>
            <Icon size={20}>{CLOSE}</Icon>
          </button>
        )}
      </div>
      <p className="tlabel">Igrači</p>
      <ul className="names">
        {team.members.map((member, i) => (
          <li key={i}>
            <input
              value={member}
              placeholder={defaultName(i)}
              aria-label={`${name}, ${defaultName(i)}`}
              maxLength={14}
              autoComplete="off"
              autoCapitalize="words"
              onChange={(e) => dispatch({ type: "renameMember", team: index, member: i, name: e.target.value })}
            />
            {team.members.length > MIN_MEMBERS && (
              <button className="rm" aria-label={`Ukloni: ${memberName(team, i)}`} onClick={() => dispatch({ type: "removeMember", team: index, member: i })}>
                <Icon size={20}>{CLOSE}</Icon>
              </button>
            )}
          </li>
        ))}
      </ul>
      {team.members.length < MAX_MEMBERS && <button className="add" onClick={() => dispatch({ type: "addMember", team: index })}>Dodaj igrača</button>}
    </div>
  )
}

export function AliasSetup({ game, dispatch, categories, categoriesFailed, onRetryCategories, selected, error, busy, onBack, onPlay }: Props) {
  return (
    <section className="s">
      <header className="w wide top">
        <button className="ic" aria-label="Natrag" onClick={onBack}><Icon>{BACK}</Icon></button>
        <h1>{ALIAS_NAME}</h1>
      </header>
      <div className="scr">
        <div className="w wide cols">
          <div>
            {game.teams.map((team, i) => <TeamCard key={team.color} game={game} index={i} dispatch={dispatch} />)}
            {game.teams.length < MAX_TEAMS && <button className="add" onClick={() => dispatch({ type: "addTeam" })}>Dodaj ekipu</button>}
            <div className="blk">
              <div className="row">
                <div><h2>Trajanje poteza</h2><p>U sekundama.</p></div>
                <Stepper label="Trajanje poteza" value={game.seconds} {...SECONDS} onChange={(seconds) => dispatch({ type: "setSeconds", seconds })} />
              </div>
              <div className="row">
                <div><h2>Zabranjene riječi</h2><p>Uz svaku riječ pet koje se ne smiju reći.</p></div>
                <button
                  className="sw"
                  role="switch"
                  aria-checked={game.forbidden}
                  aria-label="Zabranjene riječi"
                  disabled={busy}
                  onClick={() => dispatch({ type: "setForbidden", forbidden: !game.forbidden })}
                />
              </div>
            </div>
            <AliasRulesButton forbidden={game.forbidden} />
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
