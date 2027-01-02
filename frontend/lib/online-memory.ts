/** What the online game, and which game is open, is remembered on this phone. Nothing secret: no words, roles or votes. */
type Key = "imposter-name" | "imposter-invite" | "imposter-online" | "imposter-alias"

/** The name stays for good; the rest only for this tab, through signing in and reloads. */
const store = (key: Key) => (key === "imposter-name" ? localStorage : sessionStorage)

export function recall(key: Key): string | null {
  try {
    return store(key).getItem(key)
  } catch {
    return null
  }
}

export function remember(key: Key, value: string | null): void {
  try {
    if (value === null) store(key).removeItem(key)
    else store(key).setItem(key, value)
  } catch {
    // Private mode or full storage: it just isn't remembered.
  }
}
