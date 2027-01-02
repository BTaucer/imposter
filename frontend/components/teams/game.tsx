import { useCallback, useEffect, useReducer, useRef, useState } from "react"
import { CLOSE, Icon } from "@/components/icons"
import { Modal } from "@/components/modal"
import { ApiError, type Category, type GameRecord } from "@/lib/api"
import { newGameKey, selectedCategories } from "@/lib/game"
import { queueFinish, queueGame } from "@/lib/outbox"
import { type TeamAction, type TeamGame, isCircleDone, nameProblem } from "@/lib/teams"
import { POINTS_UNIT, type Unit } from "./play"

/** What every team game gets from the page around it. */
export type TeamGameProps = {
  categories: Category[] | null
  categoriesFailed: boolean
  onLoadCategories: () => void
  /** Asks who is signed in, after the server has refused. */
  onForbidden: () => void
  /** Back to the home screen. */
  onClose: () => void
}

/** `onRetry` asks for more cards. */
export type Supply = { error: string; busy: boolean; onRetry: () => void }

/** What makes one team game: its rules and where it is kept, and its cards: how many wait, when more are fetched and how. */
export type TeamGameRules<G, A> = {
  reducer: (game: G, action: A | TeamAction) => G
  load: () => G
  save: (game: G) => void
  /** The cards waiting to be played. */
  left: (game: G) => number
  /** More are fetched when fewer than this wait, so that a turn does not wait for the network. */
  low: number
  /** Fetches cards of these categories for the game as it is, and tells how to add them. */
  draw: (categories: number[], game: G) => Promise<A | TeamAction>
  /** How the game names its score; points unless said otherwise. */
  unit?: Unit
  /** What the server records of a game starting with `key`: which game it is and its settings. */
  record: (key: string, game: G) => GameRecord
}

/** A random number for the order of play. */
const newSeed = () => crypto.getRandomValues(new Uint32Array(1))[0]

/**
 * A team game on one phone: its state, saved as it changes, the cards drawn before they run out, and quitting.
 * Rendered only in the browser, so the saved game can be read at once.
 */
export function useTeamGame<G extends TeamGame, A>(rules: TeamGameRules<G, A>, { categories, onLoadCategories, onForbidden }: TeamGameProps) {
  const { reducer, load, save, left } = rules
  const [game, dispatch] = useReducer(reducer, null, load)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const drawing = useRef(false)
  /** Set while the quit dialog is open; `resume` tells whether the clock was running. */
  const [quitting, setQuitting] = useState<{ resume: boolean } | null>(null)
  const { screen, turn } = game
  const selected = selectedCategories(game.categories, categories ?? [])

  useEffect(() => save(game), [game])

  // Daily limits change with every card, so ask again on each visit to the setup.
  useEffect(() => {
    if (screen === "setup" || !categories) onLoadCategories()
  }, [screen])

  /** Fetches more cards; tells whether it worked. */
  const draw = useCallback(async (from: number[], now: G) => {
    if (drawing.current) return false
    drawing.current = true
    setBusy(true)
    setError("")
    try {
      dispatch(await rules.draw(from, now))
      return true
    } catch (e) {
      if (e instanceof ApiError && e.status === 403) onForbidden()
      setError((e as Error).message)
      return false
    } finally {
      drawing.current = false
      setBusy(false)
    }
  }, [onForbidden, rules])

  // Topped up before the cards run out. After a failure the next played card tries again.
  const low = (screen === "ready" || screen === "turn") && left(game) < rules.low
  useEffect(() => {
    if (low && selected.length) void draw(selected, game)
  }, [low, left(game), screen, categories])

  const play = async () => {
    const problem = nameProblem(game.teams)
    if (problem) return setError(problem)
    if (!selected.length) return setError("Za igru odaberi barem jednu kategoriju.")
    if (!left(game) && !(await draw(selected, game))) return
    const key = newGameKey()
    dispatch({ type: "startGame", seed: newSeed(), key })
    queueGame(rules.record(key, game))
  }

  const askToQuit = () => {
    setQuitting({ resume: turn?.runningSince != null })
    dispatch({ type: "pause", now: Date.now() })
  }
  const keepPlaying = () => {
    if (quitting?.resume) dispatch({ type: "resume", now: Date.now() })
    setQuitting(null)
  }
  const quit = () => {
    if (game.key) queueFinish(game.key)
    setQuitting(null)
    setError("")
    dispatch({ type: "finish" })
  }

  const supply: Supply = {
    error,
    busy,
    onRetry: () => {
      if (selected.length) void draw(selected, game)
      else if (!categories) onLoadCategories()
      else setError("Odabrane kategorije više nisu dostupne. Završi igru i odaberi druge.")
    },
  }
  /** For the setup, whose changes clear the last error. */
  const setupDispatch = (action: A | TeamAction) => {
    setError("")
    dispatch(action)
  }

  /** The close button over a game in play, and the dialog it opens. */
  const quitControls = (
    <>
      {(screen === "ready" || screen === "turn" || screen === "review") && (
        <button className="x on-accent" aria-label="Završi igru" onClick={askToQuit}><Icon>{CLOSE}</Icon></button>
      )}
      {quitting && (
        <Modal title="Završiti igru?" onClose={keepPlaying}>
          <p>{turn ? (rules.unit ?? POINTS_UNIT).lost : !isCircleDone(game) ? "Krug nije gotov, pa nisu sve ekipe odigrale jednako poteza." : game.turns ? "Prikazuje se konačan poredak." : "Vraćaš se na postavke."}</p>
          <button className="btn" onClick={quit}>Završi igru</button>
          <button className="txt" onClick={keepPlaying}>Nastavi igrati</button>
        </Modal>
      )}
    </>
  )

  return { game, dispatch, setupDispatch, selected, supply, play, askToQuit, quitControls }
}
