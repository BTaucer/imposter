/**
 * What each game is played with: the defaults and the allowed values, from docs/game-settings.json. The Docker build
 * sees only the frontend, so `./game-settings.json` is a copy of it; a test keeps the two the same. See docs/game-settings.md.
 */
import SPEC from "./game-settings.json"

export { SPEC }

export type GameId = "imposter" | "guess" | "trio"
/** The points of each reason in docs/scoring.md. */
export type ImposterPoints = { hit: number; first: number; allCaught: number; civilOut: number; hidden: number; word: number }
/** `timer` is the minutes of each discussion, or null for no time limit. */
export type ImposterSettings = { imposters: number; hints: boolean; timer: number | null; points: ImposterPoints }
export type GuessPoints = { hit: number; forbidden: number; skip: number }
export type GuessSettings = { seconds: number; forbidden: boolean; points: GuessPoints }
/** `words` pays the 1st, 2nd and 3rd word; `bonus` all three; a bet is at most `maxStake`, and no more than the team has. */
export type TrioCoins = { start: number; words: number[]; bonus: number; maxStake: number }
export type TrioSettings = { seconds: number; betting: boolean; coins: TrioCoins }
export type SettingsOf = { imposter: ImposterSettings; guess: GuessSettings; trio: TrioSettings }

/** An allowed integer: `min`..`max`, a multiple of `step` from `min` when given. */
export type Range = { min: number; max: number; step?: number }
type Leaf = { default: unknown } & Partial<Range>
type Node = Leaf | { [key: string]: Node }

const isLeaf = (node: Node): node is Leaf => "default" in node

/** The nearest allowed value; anything not a number is the lowest. */
export function clamp(range: Range, value: number): number {
  const { min, max, step = 1 } = range
  const n = Number.isFinite(value) ? value : min
  const snapped = min + Math.round((n - min) / step) * step
  return Math.max(min, Math.min(max - ((max - min) % step), snapped))
}

function fill(node: Node, value: unknown): unknown {
  if (!isLeaf(node)) {
    const given = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
    return Object.fromEntries(Object.entries(node).map(([key, child]) => [key, fill(child, given[key])]))
  }
  const fallback = node.default
  const range = node as Range
  if (typeof fallback === "boolean") return typeof value === "boolean" ? value : fallback
  if (Array.isArray(fallback)) {
    const list = Array.isArray(value) && value.length === fallback.length ? value : fallback
    return list.map((v, i) => (typeof v === "number" ? clamp(range, v) : fallback[i]))
  }
  // A number that may be null, as the timer: null is allowed only when it is the default.
  if (value === null && fallback === null) return null
  if (typeof value === "number" && Number.isFinite(value)) return clamp(range, value)
  return fallback
}

/** The settings with every missing or wrong value replaced: a wrong type by the default, a number out of range by the nearest allowed. */
export const complete = <G extends GameId>(game: G, partial?: unknown): SettingsOf[G] => fill(SPEC[game] as unknown as Node, partial) as SettingsOf[G]

/** The defaults, a new object each time. */
export const reset = <G extends GameId>(game: G): SettingsOf[G] => complete(game)

export const DEFAULTS: { readonly [G in GameId]: SettingsOf[G] } = { imposter: reset("imposter"), guess: reset("guess"), trio: reset("trio") }

const same = (a: unknown, b: unknown): boolean =>
  a && b && typeof a === "object" && typeof b === "object"
    ? Object.keys({ ...a, ...b }).every((k) => same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
    : a === b

/** Whether these settings, or a part of them (`path` into the game's settings, e.g. ["points"]), are the defaults. */
export function isDefault(game: GameId, value: unknown, path: string[] = []): boolean {
  const fallback = path.reduce<unknown>((at, key) => (at as Record<string, unknown>)?.[key], DEFAULTS[game])
  return same(value, fallback)
}
