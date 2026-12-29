import { type CSSProperties, type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from "react"
import { Icon, UP } from "@/components/icons"
import { Pawn } from "@/components/pawn"

/** How far the cover slides up, as a share of its height. Matches `.secret` in the CSS. */
const OPEN = 0.58
/** Finger travel in px: less is a tap, more than SWIPE opens or closes the cover. */
const TAP = 8
const SWIPE = 40

/** `secret` is the word or the hint; null for an impostor in a game without hints. */
type Props = { name: string; color: number; imposter: boolean; secret: string | null }

/** A player's role under a cover that slides up. It starts covered; key it to cover it again. */
export function SecretCard({ name, color, imposter, secret }: Props) {
  const shown = secret ?? "Uklopi se"
  const longest = Math.max(6, ...shown.split(/\s/).map((part) => part.length))

  const [open, setOpen] = useState(false)
  const cover = useRef<HTMLDivElement>(null)
  const drag = useRef<{ startY: number; moved: number; onPull: boolean } | null>(null)

  // Without this Chrome also treats the drag as a scroll, and while that scroll slows
  // down it swallows the next tap, so "Dalje" did nothing. React's own touch listeners
  // are passive and cannot prevent it.
  useEffect(() => {
    const el = cover.current
    const noScroll = (e: TouchEvent) => e.preventDefault()
    el?.addEventListener("touchmove", noScroll, { passive: false })
    return () => el?.removeEventListener("touchmove", noScroll)
  }, [])

  const settle = (next: boolean) => {
    if (next && !open) navigator.vibrate?.(12)
    setOpen(next)
    if (cover.current) cover.current.style.transform = next ? `translateY(-${OPEN * 100}%)` : ""
  }

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button || drag.current) return
    drag.current = { startY: e.clientY, moved: 0, onPull: (e.target as Element).closest(".pull") !== null }
    e.currentTarget.setPointerCapture(e.pointerId)
    e.currentTarget.classList.add("drag")
  }
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return
    drag.current.moved = e.clientY - drag.current.startY
    const full = e.currentTarget.offsetHeight * OPEN
    const y = Math.max(-full * 1.04, Math.min(0, (open ? -full : 0) + drag.current.moved))
    e.currentTarget.style.transform = `translateY(${y}px)`
  }
  const release = (e: PointerEvent<HTMLDivElement>, cancelled = false) => {
    if (!drag.current) return
    const { moved, onPull } = drag.current
    drag.current = null
    e.currentTarget.classList.remove("drag")
    if (cancelled) settle(open)
    else if (Math.abs(moved) < TAP) settle(onPull ? !open : open)
    else settle(open ? moved < SWIPE : moved < -SWIPE)
  }
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "ArrowUp") settle(true)
    if (e.key === "ArrowDown") settle(false)
  }

  return (
    <div className="stage">
      <div className="secret" inert={!open}>
        <div className="mid w">
          <h2>{imposter ? "Ti si uljez" : "Ti si civil"}</h2>
          <p>{!imposter ? "Riječ je" : secret !== null ? "Hint je" : "U ovoj igri nema hinta"}</p>
          <div className="d word" style={{ "--len": longest } as CSSProperties}>{shown}</div>
        </div>
      </div>
      <div
        ref={cover}
        className={`cover ${open ? "open" : ""}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={release}
        onPointerCancel={(e) => release(e, true)}
      >
        <Pawn color={color} />
        <h1>{name}</h1>
        {/* detail 0 is a click from the keyboard or a screen reader; pointers are handled above */}
        <button className="pull" onKeyDown={onKeyDown} onClick={(e) => e.detail === 0 && settle(!open)}>
          <Icon size={34}>{UP}</Icon>
          <span>{open ? "Povuci dolje za skrivanje" : "Povuci gore i vidi svoju ulogu"}</span>
        </button>
      </div>
    </div>
  )
}
