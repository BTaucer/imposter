/** What the online game, and which game is open, is remembered on this phone. Nothing secret: no words, roles or votes. */
type Key = "imposter-name" | "imposter-invite" | "imposter-online" | "imposter-guess" | "imposter-trio"

/** The name stays for good; the rest only for this tab, through signing in and reloads. */
const store = (key: Key) => (key === "imposter-name" ? localStorage : sessionStorage)

/** Where a key was kept under an earlier name of its game; read once, as the new key, and removed. */
const OLD_KEYS: Partial<Record<Key, string>> = { "imposter-guess": "imposter-alias" }

export function recall(key: Key): string | null {
  try {
    const old = OLD_KEYS[key]
    const moved = old ? store(key).getItem(old) : null
    if (old && moved !== null) {
      store(key).removeItem(old)
      store(key).setItem(key, moved)
    }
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
