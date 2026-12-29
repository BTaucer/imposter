import { useEffect } from "react"

/** Keeps the screen on while `active`; browsers drop the lock when the tab is hidden. */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !navigator.wakeLock) return
    let lock: WakeLockSentinel | null = null
    let ended = false
    const acquire = async () => {
      if (document.visibilityState !== "visible") return
      try {
        const next = await navigator.wakeLock.request("screen")
        if (ended) void next.release()
        else lock = next
      } catch {
        // Low battery or not allowed: the screen just dims as usual.
      }
    }
    void acquire()
    document.addEventListener("visibilitychange", acquire)
    return () => {
      ended = true
      document.removeEventListener("visibilitychange", acquire)
      void lock?.release()
    }
  }, [active])
}
