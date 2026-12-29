import type { ComponentProps } from "react"
import { useTapGuard } from "@/lib/tap-guard"

/** A button that ignores a tap meant for whatever was in its place a moment before. */
export function Tap({ onTap, ...props }: Omit<ComponentProps<"button">, "onClick"> & { onTap: () => void }) {
  const guarded = useTapGuard()
  return <button {...props} onClick={guarded(onTap)} />
}
