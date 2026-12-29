import { type Dispatch, useEffect, useRef, useState } from "react"
import { SkipButton } from "@/components/skip"
import { type Action, type Game, type Round, elapsedMs, remainingMs } from "@/lib/game"
import { useWakeLock } from "@/lib/wake-lock"

export function Clock({ seconds }: { seconds: number }) {
  return <div className="n" role="timer">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</div>
}

export function DiscussScreen({ game, round, dispatch }: { game: Game; round: Round; dispatch: Dispatch<Action> }) {
  const running = round.runningSince !== null
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!running) return
    const id = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(id)
  }, [running])
  useWakeLock(running)

  const left = remainingMs(game, round, now)
  const timeUp = left === 0
  // Rounded up, so that 0:00 shows only once the time is really up.
  const seconds = left === null ? Math.floor(elapsedMs(round, now) / 1000) : Math.ceil(left / 1000)

  // Only when the time runs out here, not on coming back to a discussion already over.
  const wasUp = useRef(timeUp)
  useEffect(() => {
    if (timeUp && !wasUp.current) navigator.vibrate?.([200, 100, 200])
    wasUp.current = timeUp
  }, [timeUp])

  const toggle = () => {
    const at = Date.now()
    setNow(at)
    dispatch({ type: running ? "pauseClock" : "discuss", now: at })
  }
  return (
    <section className="s time">
      <div className="mid">
        <Clock seconds={seconds} />
        {timeUp
          ? <h2 role="alert">Vrijeme je isteklo!</h2>
          : <button className="pz" onClick={toggle}>{running ? "Pauza" : "Nastavi"}</button>}
      </div>
      <div className="w foot">
        <button className="btn inv" onClick={() => dispatch({ type: "vote", now: Date.now() })}>Glasaj</button>
        <SkipButton onSkip={() => dispatch({ type: "skip", now: Date.now() })} />
      </div>
    </section>
  )
}
