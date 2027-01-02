"use client"

import { useCallback, useEffect, useReducer, useRef, useState } from "react"
import { ApiError, type Category, NETWORK_ERROR, api } from "@/lib/api"
import { type Action, duplicateName, imposterSettings, initialGame, isScored, newGameKey, pickImposters, playerName, reducer, selectedCategories } from "@/lib/game"
import type { Opening } from "@/lib/games"
import { forgetGuess } from "@/lib/guess"
import { flush, queueFinish, queueRound, setOwner } from "@/lib/outbox"
import { recall, remember } from "@/lib/online-memory"
import { cleanCode } from "@/lib/room"
import { loadGame, saveGame } from "@/lib/storage"
import { forgetTrio } from "@/lib/trio"
import { type Auth, SignInModal, signedInUser } from "./account"
import { GuessGame } from "./guess/guess"
import { CLOSE, Icon } from "./icons"
import { Modal } from "./modal"
import { OnlineGame } from "./online/online"
import { BoardScreen, FinalScreen } from "./screens/board"
import { DiscussScreen } from "./screens/discuss"
import { HomeScreen } from "./screens/home"
import { GuessScreen } from "./screens/guess"
import { PassScreen } from "./screens/pass"
import { SetupScreen } from "./screens/setup"
import { ResultScreen, VoteScreen } from "./screens/vote"
import { TrioGame } from "./trio/trio"

const IN_ROUND = ["pass", "discuss", "vote", "result", "guess"]
/** The team games, each opened over the rest like the online game, and remembered in this tab through signing in. */
type TeamGameId = "guess" | "trio"
type Open = "online" | TeamGameId
const TEAM_GAME_KEYS = { guess: "imposter-guess", trio: "imposter-trio" } as const
/** Keyed by the `?login=` value the backend redirects back with. */
const LOGIN_PROBLEMS: Record<string, string> = {
  failed: "Google prijava nije uspjela. Pokušaj ponovno.",
  cancelled: "Google prijava je otkazana.",
  unavailable: "Google prijava još nije podešena na ovom poslužitelju.",
}

export function Game() {
  const [game, rawDispatch] = useReducer(reducer, initialGame)
  const [restored, setRestored] = useState(false)
  const [auth, setAuth] = useState<Auth>("unknown")
  const signedIn = signedInUser(auth) !== null
  /** The question of who is signed in, while it is in flight. */
  const userRequest = useRef<Promise<Auth> | null>(null)
  /** Set while signing in is asked for; `retry` repeats what needed the server. */
  const [signIn, setSignIn] = useState<{ retry?: () => void } | null>(null)
  /** Set while a tap waits to hear who is signed in. */
  const [waiting, setWaiting] = useState(false)
  const asking = useRef(false)
  const [categories, setCategories] = useState<Category[] | null>(null)
  const [categoriesFailed, setCategoriesFailed] = useState(false)
  /** The category request in flight, so that only one runs at a time. */
  const categoriesRequest = useRef<Promise<Category[]> | null>(null)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const drawing = useRef(false)
  const [loginProblem, setLoginProblem] = useState("")
  /** The game open over the one-phone Uljez, which waits behind it, untouched. */
  const [open, setOpen] = useState<Open | null>(null)
  /** Set while the quit dialog is open; `resume` tells whether the clock was running. */
  const [quitting, setQuitting] = useState<{ resume: boolean } | null>(null)

  const dispatch = useCallback((action: Action) => {
    // Feedback arrives on its own and must not hide why the next round did not start.
    if (action.type !== "feedback") setError("")
    rawDispatch(action)
  }, [])

  // Only the server's own answer signs anyone out: losing the network changes nothing for a signed-in user.
  const askUser = useCallback(() => {
    userRequest.current ??= api
      .user()
      .then(
        (user) => {
          setOwner(user?.email ?? null)
          setAuth(user)
          return user
        },
        (): Auth => {
          setAuth((known) => (signedInUser(known) ? known : "unreachable"))
          return "unreachable"
        },
      )
      .finally(() => {
        userRequest.current = null
      })
    return userRequest.current
  }, [])

  const loadCategories = useCallback(() => {
    if (categoriesRequest.current) return categoriesRequest.current
    setCategoriesFailed(false)
    const request = api.categories()
    categoriesRequest.current = request
    // An answer to a request that signing out has since replaced is ignored.
    const settle = (apply: () => void) => {
      if (categoriesRequest.current !== request) return
      categoriesRequest.current = null
      apply()
    }
    request.then(
      (loaded) => settle(() => setCategories(loaded)),
      (e: ApiError) =>
        settle(() => {
          setCategoriesFailed(true)
          // The session may have ended.
          if (e.status === 403) void askUser()
        }),
    )
    return request
  }, [askUser])

  useEffect(() => {
    const saved = loadGame()
    if (saved) rawDispatch({ type: "restore", game: saved })
    setRestored(true)
    const params = new URLSearchParams(location.search)
    const problem = params.get("login")
    if (problem) setLoginProblem(LOGIN_PROBLEMS[problem] ?? LOGIN_PROBLEMS.failed)
    const invite = cleanCode(params.get("room") ?? "")
    if (invite.length === 4) remember("imposter-invite", invite)
    if (problem || params.has("room")) history.replaceState(null, "", "/")

    // An invitation, or a room this tab was in, opens the online game, after signing in if need be.
    if (recall("imposter-invite") || recall("imposter-online")) void openOnline()
    else if (recall("imposter-guess")) void openTeamGame("guess")
    else if (recall("imposter-trio")) void openTeamGame("trio")
    else {
      void askUser().then(async (user) => {
        if (!signedInUser(user)) return
        // Someone already in a room goes straight into it.
        const answer = await api.room().catch(() => undefined)
        if (answer?.room) setOpen("online")
      })
    }
  }, [askUser])

  useEffect(() => {
    if (restored) saveGame(game)
  }, [game, restored])

  // Rounds that could not be sent wait for a connection.
  useEffect(() => {
    const retry = () => void flush()
    retry()
    window.addEventListener("online", retry)
    return () => window.removeEventListener("online", retry)
  }, [])

  // A round is recorded at the moment it is scored; one restored from storage has been already.
  const unscored = useRef<string | null>(null)
  useEffect(() => {
    const { round, key } = game
    if (!round) return
    const { round_id, id } = round.word
    if (!isScored(round)) {
      unscored.current = round_id
      return
    }
    if (!round_id || !key || unscored.current !== round_id) return
    unscored.current = null
    queueRound({
      game: { key, players: game.players.map((_, i) => playerName(game.players, i)), settings: imposterSettings(game) },
      round: { key: round_id, number: game.rounds, word: id, imposters: round.imposters, ballots: round.ballots, guessed: round.guessed },
    })
  }, [game.round])

  /** Tells the server that the game is over, if it has any of its rounds. */
  const finishGame = () => {
    if (game.key && game.rounds) queueFinish(game.key)
  }

  // Fetched early, so that the setup screen normally opens with the cards in place.
  useEffect(() => {
    if (signedIn) void loadCategories()
  }, [signedIn, loadCategories])

  // Daily limits change with every round and at midnight, so ask again on each visit.
  useEffect(() => {
    if (signedIn && game.screen === "setup") void loadCategories()
  }, [game.screen])

  // Nobody is signed in: home takes over, and the game stays saved as it is, its clock stopped.
  useEffect(() => {
    if (auth !== null) return
    setCategories(null)
    categoriesRequest.current = null
    setQuitting(null)
    rawDispatch({ type: "pauseClock", now: Date.now() })
    if (open === "online") setSignIn({ retry: () => void openOnline() })
    else if (open === "guess" || open === "trio") setSignIn({ retry: () => void openTeamGame(open) })
    else if (game.screen !== "home") setSignIn({})
  }, [auth])

  /** Runs `next` for a signed-in user, and otherwise asks for signing in. */
  const whenSignedIn = async (next?: () => void) => {
    if (asking.current) return
    setSignIn(null)
    let who = auth
    if (who === "unknown" || who === "unreachable") {
      asking.current = true
      setWaiting(true)
      who = await askUser()
      asking.current = false
      setWaiting(false)
    }
    if (signedInUser(who)) next?.()
    else setSignIn({ retry: () => whenSignedIn(next) })
  }
  const openSetup = () => whenSignedIn(() => dispatch({ type: "show", screen: "setup" }))
  const openOnline = () => whenSignedIn(() => setOpen("online"))
  const openTeamGame = (id: TeamGameId) => {
    // Before signing in, which leaves the page and comes back.
    remember(TEAM_GAME_KEYS[id], "1")
    return whenSignedIn(() => setOpen(id))
  }
  /** What each button on the home screen opens. */
  const openings: Record<Opening, () => void> = {
    local: openSetup,
    online: openOnline,
    guess: () => openTeamGame("guess"),
    trio: () => openTeamGame("trio"),
  }
  const closeTeamGames = () => {
    remember("imposter-guess", null)
    remember("imposter-trio", null)
    setOpen((was) => (was === "guess" || was === "trio" ? null : was))
  }
  const closeOnline = () => {
    remember("imposter-online", null)
    remember("imposter-invite", null)
    setOpen((was) => (was === "online" ? null : was))
  }

  // On setup without cards because the server could not be asked who is signed in.
  const retryCategories = async () => {
    if (signedInUser(await askUser())) void loadCategories()
  }

  const startRound = async (newGame: boolean) => {
    if (drawing.current) return
    if (newGame) {
      const duplicate = duplicateName(game.players)
      if (duplicate) return setError(`Dva igrača zovu se ${duplicate}. Promijeni jedno ime.`)
      if (!categories || !selectedCategories(game.categories, categories).length) {
        return setError("Za igru odaberi barem jednu kategoriju.")
      }
    }
    drawing.current = true
    setBusy(true)
    setError("")
    try {
      // After a reload in the middle of a game the categories may still be on their way.
      let available = categories
      if (!available) {
        const who = signedIn ? auth : await askUser()
        if (who === "unreachable") return setError(NETWORK_ERROR)
        if (!who) return
        available = await loadCategories()
      }
      const selected = selectedCategories(game.categories, available)
      if (!selected.length) {
        return setError("Odabrane kategorije više nisu dostupne. Završi igru i odaberi druge.")
      }
      const word = await api.drawWord(selected)
      // A game left without finishing it ends when the next one starts.
      if (newGame) finishGame()
      const gameKey = newGame ? newGameKey() : undefined
      dispatch({ type: "startRound", word, imposters: pickImposters(game.players.length, game.imposters), newGame, gameKey })
    } catch (e) {
      // The session may have ended in the middle of a game.
      if (e instanceof ApiError && e.status === 403 && (await askUser()) === null) return
      setError((e as Error).message)
    } finally {
      drawing.current = false
      setBusy(false)
    }
  }

  const askToQuit = () => {
    setQuitting({ resume: game.screen === "discuss" && game.round?.runningSince != null })
    dispatch({ type: "pauseClock", now: Date.now() })
  }
  const keepPlaying = () => {
    if (quitting?.resume) dispatch({ type: "discuss", now: Date.now() })
    setQuitting(null)
  }
  const quit = () => {
    finishGame()
    setQuitting(null)
    dispatch({ type: "reset" })
  }

  // The next person who signs in must not see this game; the player names may stay.
  const loggedOut = () => {
    finishGame()
    closeOnline()
    closeTeamGames()
    forgetGuess()
    forgetTrio()
    setOwner(null)
    setAuth(null)
    dispatch({ type: "reset" })
    dispatch({ type: "show", screen: "home" })
  }

  const { round } = game
  const user = signedInUser(auth)
  const screen = () => {
    if (open === "online" && user) {
      return (
        <OnlineGame
          accountName={user.name}
          categories={categories}
          categoriesFailed={categoriesFailed}
          onLoadCategories={() => void loadCategories().catch(() => {})}
          onForbidden={askUser}
          onClose={closeOnline}
        />
      )
    }
    if ((open === "guess" || open === "trio") && user) {
      const TeamGame = open === "guess" ? GuessGame : TrioGame
      return (
        <TeamGame
          key={open}
          categories={categories}
          categoriesFailed={categoriesFailed}
          onLoadCategories={() => void loadCategories().catch(() => {})}
          onForbidden={askUser}
          onClose={closeTeamGames}
        />
      )
    }
    if (auth !== null) {
      if (game.screen === "setup") {
        return (
          <SetupScreen
            game={game}
            dispatch={dispatch}
            categories={categories}
            categoriesFailed={categoriesFailed || (auth === "unreachable" && !categories)}
            onRetryCategories={retryCategories}
            error={error}
            busy={busy}
            onPlay={() => startRound(true)}
          />
        )
      }
      if (game.screen === "final") return <FinalScreen game={game} dispatch={dispatch} />
      if (round) {
        switch (game.screen) {
          case "pass":
            return <PassScreen key={round.turn} game={game} round={round} onNext={() => dispatch({ type: "nextTurn", now: Date.now() })} />
          case "discuss":
            return <DiscussScreen game={game} round={round} dispatch={dispatch} />
          case "vote":
            return <VoteScreen game={game} round={round} dispatch={dispatch} />
          case "result":
            return <ResultScreen game={game} round={round} dispatch={dispatch} />
          case "guess":
            return <GuessScreen game={game} round={round} dispatch={dispatch} />
          case "board":
            return (
              <BoardScreen
                game={game}
                round={round}
                dispatch={dispatch}
                error={error}
                busy={busy}
                onNextRound={() => startRound(false)}
                onFinish={() => {
                  finishGame()
                  // With every round skipped there is no standing to show.
                  dispatch(game.rounds ? { type: "show", screen: "final" } : { type: "reset" })
                }}
              />
            )
        }
      }
    }
    return (
      <HomeScreen
        auth={auth}
        waiting={waiting}
        onOpen={(opening) => void openings[opening]()}
        onSignIn={() => whenSignedIn()}
        onLogout={loggedOut}
      />
    )
  }

  return (
    <main id="app">
      {screen()}
      {!open && auth !== null && round && IN_ROUND.includes(game.screen) && (
        <button className={`x on-${game.screen}`} aria-label="Napusti igru" onClick={askToQuit}><Icon>{CLOSE}</Icon></button>
      )}
      {quitting && (
        <Modal title="Napustiti igru?" onClose={keepPlaying}>
          <p>Runda završava i svi se bodovi brišu.</p>
          <button className="btn" onClick={quit}>Napusti igru</button>
          <button className="txt" onClick={keepPlaying}>Nastavi igrati</button>
        </Modal>
      )}
      {/* After the message about a failed sign-in, not on top of it. */}
      {signIn && !loginProblem && !signedIn && (
        <SignInModal
          unreachable={auth === "unreachable"}
          invited={recall("imposter-invite") !== null}
          onRetry={() => signIn.retry?.()}
          onClose={() => {
            setSignIn(null)
            closeOnline()
            closeTeamGames()
          }}
        />
      )}
      {loginProblem && (
        <Modal title="Prijava nije uspjela" onClose={() => setLoginProblem("")}>
          <p>{loginProblem}</p>
          <button className="btn" onClick={() => setLoginProblem("")}>U redu</button>
        </Modal>
      )}
    </main>
  )
}
