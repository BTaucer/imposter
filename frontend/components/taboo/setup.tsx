import type { Dispatch } from "react"
import { BACK, CLOSE, Icon } from "@/components/icons"
import { Pawn } from "@/components/pawn"
import { CategoryPicker, Stepper } from "@/components/settings"
import type { Category } from "@/lib/api"
import { defaultName } from "@/lib/game"
import {
  MAX_MEMBERS, MAX_TEAMS, MIN_MEMBERS, MIN_TEAMS, SECONDS, SKIPS, TARGET, type Taboo, type TabooAction, memberName, teamName,
} from "@/lib/taboo"
import { TabooRulesButton } from "./rules"

const SETTINGS = [
  { setting: "seconds", title: "Trajanje poteza", note: "U sekundama.", limits: SECONDS },
  { setting: "target", title: "Bodovi za pobjedu", note: "Krug se uvijek odigra do kraja.", limits: TARGET },
  { setting: "skips", title: "Preskakanja", note: "Koliko riječi ekipa smije preskočiti u potezu.", limits: SKIPS },
] as const

type Props = {
  game: Taboo
  dispatch: Dispatch<TabooAction>
  categories: Category[] | null
  categoriesFailed: boolean
  onRetryCategories: () => void
  selected: number[]
  error: string
  busy: boolean
  onBack: () => void
  onPlay: () => void
}

function TeamCard({ game, index, dispatch }: { game: Taboo; index: number; dispatch: Dispatch<TabooAction> }) {
  const team = game.teams[index]
  const name = teamName(game.teams, index)
  return (
    <div className="blk team" role="group" aria-label={name}>
      <ul className="names">
        <li>
          <Pawn color={team.color} />
          <input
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
        </li>
        {team.members.map((member, i) => (
          <li key={i} className="member">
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

export function TabooSetup({ game, dispatch, categories, categoriesFailed, onRetryCategories, selected, error, busy, onBack, onPlay }: Props) {
  return (
    <section className="s">
      <header className="w wide top">
        <button className="ic" aria-label="Natrag" onClick={onBack}><Icon>{BACK}</Icon></button>
        <h1>Taboo</h1>
      </header>
      <div className="scr">
        <div className="w wide cols">
          <div>
            {game.teams.map((team, i) => <TeamCard key={team.color} game={game} index={i} dispatch={dispatch} />)}
            {game.teams.length < MAX_TEAMS && <button className="add" onClick={() => dispatch({ type: "addTeam" })}>Dodaj ekipu</button>}
            <div className="blk">
              {SETTINGS.map(({ setting, title, note, limits }) => (
                <div className="row" key={setting}>
                  <div><h2>{title}</h2><p>{note}</p></div>
                  <Stepper label={title} value={game[setting]} {...limits} onChange={(value) => dispatch({ type: "set", setting, value })} />
                </div>
              ))}
            </div>
            <TabooRulesButton />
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
