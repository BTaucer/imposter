/** The games on the home screen. Adding one is an entry here, its component, and how `components/game.tsx` opens it. */
import { MAX_PLAYERS, MIN_PLAYERS } from "./game"
import { RULES_PATH } from "./site"
import { MIN_MEMBERS, MIN_TEAMS } from "./teams"

/** The names of the games, not of the site. Renaming one is a change of its line. */
export const IMPOSTER_NAME = "Uljez"
export const GUESS_NAME = "Pogađaj"
export const TRIO_NAME = "Sveta Trojka"

/** What a button on a game's card opens: Uljez on one phone, an online room, Pogađaj or Sveta Trojka. */
export type Opening = "local" | "online" | "guess" | "trio"

export type GameInfo = {
  id: string
  name: string
  tagline: string
  players: string
  /** One button for each way to play, the first the main one. */
  ways: { opens: Opening; label: string }[]
  /** The page with the rules; without one, the game shows them in a dialog of its own. */
  rulesPath: string | null
}

const inTeams = `Od ${MIN_TEAMS * MIN_MEMBERS} igrača, u ekipama`

export const GAMES: GameInfo[] = [
  {
    id: "imposter",
    name: IMPOSTER_NAME,
    tagline: "Svi znaju tajnu riječ, a uljez samo glumi.",
    players: `${MIN_PLAYERS} do ${MAX_PLAYERS} igrača`,
    ways: [{ opens: "local", label: "Jedan mobitel" }, { opens: "online", label: "Online" }],
    rulesPath: RULES_PATH,
  },
  {
    id: "guess",
    name: GUESS_NAME,
    tagline: "Objasni riječ svojoj ekipi prije nego što istekne vrijeme.",
    players: inTeams,
    ways: [{ opens: "guess", label: "Igraj" }],
    rulesPath: null,
  },
  {
    id: "trio",
    name: TRIO_NAME,
    tagline: "Tri riječi u potezu: objasni, nacrtaj ili pokaži. Kapetani se klade.",
    players: inTeams,
    ways: [{ opens: "trio", label: "Igraj" }],
    rulesPath: null,
  },
]
