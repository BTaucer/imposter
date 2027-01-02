import type { Dispatch, ReactNode } from "react"
import { BACK, CLOSE, Icon } from "@/components/icons"
import { Pawn } from "@/components/pawn"
import { CategoryPicker, Stepper } from "@/components/settings"
import type { Category } from "@/lib/api"
import { defaultName } from "@/lib/game"
import type { Range } from "@/lib/game-settings"
import { MAX_MEMBERS, MAX_TEAMS, MIN_MEMBERS, MIN_TEAMS, type Team, type TeamAction, type TeamGame, memberName, teamName } from "@/lib/teams"

/** A button before each member, that marks one of them; Sveta Trojka marks its captain so. */
export type Marker = { isMarked: (team: number, member: number) => boolean; button: (team: number, member: number) => ReactNode }

/** A team: its name, labelled as such so that nobody takes it for a player, and then its players. */
function TeamCard({ teams, index, dispatch, marker }: { teams: Team[]; index: number; dispatch: Dispatch<TeamAction>; marker?: Marker }) {
  const team = teams[index]
  const name = teamName(teams, index)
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
        {teams.length > MIN_TEAMS && (
          <button className="rm" aria-label={`Ukloni ekipu: ${name}`} onClick={() => dispatch({ type: "removeTeam", team: index })}>
            <Icon size={20}>{CLOSE}</Icon>
          </button>
        )}
      </div>
      <p className="tlabel">Igrači</p>
      <ul className="names">
        {team.members.map((member, i) => (
          <li key={i} className={marker?.isMarked(index, i) ? "marked" : undefined}>
            {marker?.button(index, i)}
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

type Props = {
  title: string
  game: TeamGame
  dispatch: Dispatch<TeamAction>
  categories: Category[] | null
  categoriesFailed: boolean
  onRetryCategories: () => void
  selected: number[]
  error: string
  busy: boolean
  onBack: () => void
  onPlay: () => void
  marker?: Marker
  /** The allowed lengths of a turn, in seconds. */
  seconds: Range
  /** Rows of the game's own settings, after the length of a turn. */
  settings?: ReactNode
  /** What the game pays, in a section of its own after the settings. */
  scoring?: ReactNode
  rules: ReactNode
}

/** The setup of a team game: teams, settings and categories. */
export function TeamSetup({ title, game, dispatch, categories, categoriesFailed, onRetryCategories, selected, error, busy, onBack, onPlay, marker, seconds, settings, scoring, rules }: Props) {
  return (
    <section className="s">
      <header className="w wide top">
        <button className="ic" aria-label="Natrag" onClick={onBack}><Icon>{BACK}</Icon></button>
        <h1>{title}</h1>
      </header>
      <div className="scr">
        <div className="w wide cols">
          <div>
            {game.teams.map((team, i) => <TeamCard key={team.color} teams={game.teams} index={i} dispatch={dispatch} marker={marker} />)}
            {game.teams.length < MAX_TEAMS && <button className="add" onClick={() => dispatch({ type: "addTeam" })}>Dodaj ekipu</button>}
            <div className="blk">
              <div className="row">
                <div><h2>Trajanje poteza</h2><p>U sekundama.</p></div>
                <Stepper label="Trajanje poteza" value={game.seconds} {...seconds} onChange={(s) => dispatch({ type: "setSeconds", seconds: s })} />
              </div>
              {settings}
            </div>
            {scoring}
            {rules}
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
