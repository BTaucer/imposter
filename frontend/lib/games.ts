/** The games on the home screen. Adding one is an entry here, its component, and how `components/game.tsx` opens it. */
import { MIN_MEMBERS, MIN_TEAMS } from "./alias"
import { MAX_PLAYERS, MIN_PLAYERS } from "./game"
import { RULES_PATH } from "./site"

/** The names of the games. Renaming one is a change of its line. */
export const IMPOSTER_NAME = "Imposter"
export const ALIAS_NAME = "Alias"

/** What a button on a game's card opens: Imposter on one phone, an online room, or Alias. */
export type Opening = "local" | "online" | "alias"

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
    id: "alias",
    name: ALIAS_NAME,
    tagline: "Objasni riječ svojoj ekipi prije nego što istekne vrijeme.",
    players: `Od ${MIN_TEAMS * MIN_MEMBERS} igrača, u ekipama`,
    ways: [{ opens: "alias", label: "Igraj" }],
    rulesPath: null,
  },
]
