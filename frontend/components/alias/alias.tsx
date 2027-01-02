import { useCallback, useEffect, useReducer, useRef, useState } from "react"
import { CLOSE, Icon } from "@/components/icons"
import { Modal } from "@/components/modal"
import { DECK_BATCH, LOW_DECK, aliasReducer, isCircleDone, loadAlias, nameProblem, saveAlias } from "@/lib/alias"
import { ApiError, type Category, api } from "@/lib/api"
import { selectedCategories } from "@/lib/game"
import { AliasFinalScreen, ReadyScreen, ReviewScreen, TurnScreen } from "./play"
import { AliasSetup } from "./setup"

type Props = {
  categories: Category[] | null
  categoriesFailed: boolean
  onLoadCategories: () => void
  /** Asks who is signed in, after the server has refused. */
  onForbidden: () => void
  /** Back to the home screen. */
  onClose: () => void
}

/** A random number for the order of play. */
const newSeed = () => crypto.getRandomValues(new Uint32Array(1))[0]

/** Alias on one phone. Rendered only in the browser, so the saved game can be read at once. */
export function AliasGame({ categories, categoriesFailed, onLoadCategories, onForbidden, onClose }: Props) {
  const [game, dispatch] = useReducer(aliasReducer, null, loadAlias)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const drawing = useRef(false)
  /** Set while the quit dialog is open; `resume` tells whether the clock was running. */
  const [quitting, setQuitting] = useState<{ resume: boolean } | null>(null)
  const { screen, turn } = game
  const selected = selectedCategories(game.categories, categories ?? [])

  useEffect(() => saveAlias(game), [game])

  // Daily limits change with every card, so ask again on each visit to the setup.
  useEffect(() => {
    if (screen === "setup" || !categories) onLoadCategories()
  }, [screen])

  /** Fetches more cards; tells whether it worked. */
  const draw = useCallback(async (from: number[], forbidden: boolean) => {
    if (drawing.current) return false
    drawing.current = true
    setBusy(true)
    setError("")
    try {
      dispatch({ type: "addCards", cards: await api.drawCards(from, DECK_BATCH, forbidden), forbidden })
      return true
    } catch (e) {
      if (e instanceof ApiError && e.status === 403) onForbidden()
      setError((e as Error).message)
      return false
    } finally {
      drawing.current = false
      setBusy(false)
    }
  }, [onForbidden])

  // Topped up before the cards run out. After a failure the next played card tries again.
  const low = (screen === "ready" || screen === "turn") && game.deck.length < LOW_DECK
  useEffect(() => {
    if (low && selected.length) void draw(selected, game.forbidden)
  }, [low, game.deck.length, screen, categories])

  const play = async () => {
    const problem = nameProblem(game.teams)
    if (problem) return setError(problem)
    if (!selected.length) return setError("Za igru odaberi barem jednu kategoriju.")
    if (game.deck.length || (await draw(selected, game.forbidden))) dispatch({ type: "startGame", seed: newSeed() })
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
    setQuitting(null)
    setError("")
    dispatch({ type: "finish" })
  }

  const supply = {
    error,
    busy,
    onRetry: () => {
      if (selected.length) void draw(selected, game.forbidden)
      else if (!categories) onLoadCategories()
      else setError("Odabrane kategorije više nisu dostupne. Završi igru i odaberi druge.")
    },
  }
  const current = () => {
    if (screen === "ready") return <ReadyScreen key={game.turns} game={game} dispatch={dispatch} {...supply} onFinish={askToQuit} />
    if (screen === "turn" && turn) return <TurnScreen game={game} turn={turn} dispatch={dispatch} {...supply} />
    if (screen === "review" && turn) return <ReviewScreen game={game} turn={turn} dispatch={dispatch} />
    if (screen === "final") return <AliasFinalScreen game={game} dispatch={dispatch} />
    return (
      <AliasSetup
        game={game}
        dispatch={(action) => {
          setError("")
          dispatch(action)
        }}
        categories={categories}
        categoriesFailed={categoriesFailed}
        onRetryCategories={onLoadCategories}
        selected={selected}
        error={error}
        busy={busy}
        onBack={onClose}
        onPlay={play}
      />
    )
  }

  return (
    <>
      {current()}
      {(screen === "ready" || screen === "turn" || screen === "review") && (
        <button className="x on-accent" aria-label="Završi igru" onClick={askToQuit}><Icon>{CLOSE}</Icon></button>
      )}
      {quitting && (
        <Modal title="Završiti igru?" onClose={keepPlaying}>
          <p>{turn ? "Bodovi iz ovog poteza se ne računaju." : !isCircleDone(game) ? "Krug nije gotov, pa nisu sve ekipe odigrale jednako poteza." : game.turns ? "Prikazuje se konačan poredak." : "Vraćaš se na postavke."}</p>
          <button className="btn" onClick={quit}>Završi igru</button>
          <button className="txt" onClick={keepPlaying}>Nastavi igrati</button>
        </Modal>
      )}
    </>
  )
}
