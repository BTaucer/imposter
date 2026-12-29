import { type MouseEvent, useEffect, useRef } from "react"

/** A button ignores taps this soon after it appears, so a double tap does not skip a player. */
export const DOUBLE_TAP_MS = 250

/** Wraps the click handler of a button that may appear under a finger. */
export function useTapGuard() {
  const shownAt = useRef(0)
  useEffect(() => {
    shownAt.current = performance.now()
  }, [])
  return (action: () => void) => (e: MouseEvent) => {
    if (e.timeStamp - shownAt.current > DOUBLE_TAP_MS) action()
  }
}
