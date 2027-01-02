// Pure helpers of the admin: query strings, pages, chart scales. Tested in admin.test.ts.

import type { GameId, SettingsOf } from "./manage-api"
import { DEFAULTS } from "./game-settings"
import { plural } from "./plural"

export type QueryValue = string | number | boolean | null | undefined
export type Query = Record<string, QueryValue>

/** `?a=1&b=x`, without the empty values; "" when nothing is left. */
export function toQuery(query: Query): string {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === "") continue
    params.set(key, String(value))
  }
  const text = params.toString()
  return text ? `?${text}` : ""
}

/**
 * The address's query after a change of filters: `null` or "" removes a key. Any change
 * other than of the page itself goes back to the first page.
 */
export function patchQuery(current: string | URLSearchParams, patch: Record<string, string | number | null>): string {
  const params = new URLSearchParams(current)
  for (const [key, value] of Object.entries(patch)) {
    if (value === null || value === "") params.delete(key)
    else params.set(key, String(value))
  }
  if (!("page" in patch)) params.delete("page")
  if (params.get("page") === "1") params.delete("page")
  const text = params.toString()
  return text ? `?${text}` : ""
}

export const PAGE_SIZE = 50

export const pageCount = (count: number, size = PAGE_SIZE) => Math.max(1, Math.ceil(count / size))

/** A page number from the address: a whole number of at least 1. */
export const pageParam = (value: string | null) => {
  const page = Number(value)
  return Number.isInteger(page) && page >= 1 ? page : 1
}

/** Page links to show: the first, the last and two around the current one, with gaps as "…". */
export function pageItems(current: number, total: number): (number | "…")[] {
  const wanted = new Set([1, total, current - 1, current, current + 1].filter((p) => p >= 1 && p <= total))
  const pages = [...wanted].sort((a, b) => a - b)
  const items: (number | "…")[] = []
  pages.forEach((page, i) => {
    if (i > 0 && page - pages[i - 1] === 2) items.push(page - 1)
    else if (i > 0 && page - pages[i - 1] > 2) items.push("…")
    items.push(page)
  })
  return items
}

/** The top of an axis: the smallest 1, 2, 2.5 or 5 × 10ⁿ at or above `value`; 1 for nothing. */
export function niceMax(value: number): number {
  if (!(value > 0)) return 1
  const power = 10 ** Math.floor(Math.log10(value))
  for (const step of [1, 2, 2.5, 5, 10]) {
    if (step * power >= value) return step * power
  }
  return 10 * power
}

/** Evenly spaced whole ticks from 0 to `max`: four steps when they are whole, else five, three, two or one. */
export function ticks(max: number): number[] {
  const steps = [4, 5, 3, 2].find((n) => Number.isInteger(max / n)) ?? 1
  return Array.from({ length: steps + 1 }, (_, i) => (max / steps) * i)
}

export type Segment<K extends string> = { key: K; from: number; to: number }

/** Stacks the values of one day bottom up, in the order of `keys`; zero values take no segment. */
export function stack<K extends string>(values: Record<K, number>, keys: readonly K[]): Segment<K>[] {
  let at = 0
  const out: Segment<K>[] = []
  for (const key of keys) {
    const value = values[key] ?? 0
    if (value > 0) out.push({ key, from: at, to: at + value })
    at += value
  }
  return out
}

export const sum = (values: Record<string, number>) => Object.values(values).reduce((a, b) => a + b, 0)

/** Words pasted one per line: trimmed, without empty lines and repeats (ignoring case). */
export function pastedLines(text: string): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim().replace(/\s+/g, " ")
    const key = line.toLocaleLowerCase("hr")
    if (!line || seen.has(key)) continue
    seen.add(key)
    out.push(line)
  }
  return out
}

/** A list with the item at `index` moved one place up (-1) or down (+1); unchanged at the ends. */
export function move<T>(items: T[], index: number, by: -1 | 1): T[] {
  const to = index + by
  if (index < 0 || to < 0 || to >= items.length) return items
  const out = [...items]
  ;[out[index], out[to]] = [out[to], out[index]]
  return out
}

/** A list with the item at `from` taken out and put at `to`. */
export function moveTo<T>(items: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) return items
  const out = [...items]
  const [item] = out.splice(from, 1)
  out.splice(to, 0, item)
  return out
}

/** A share as a whole percent, "–" when there is nothing to share. */
export const percent = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)} %` : "–")

const DATE = new Intl.DateTimeFormat("hr-HR", { day: "numeric", month: "numeric", year: "numeric" })
const DATE_TIME = new Intl.DateTimeFormat("hr-HR", { day: "numeric", month: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" })
const DAY = new Intl.DateTimeFormat("hr-HR", { day: "numeric", month: "numeric" })

export const formatDate = (iso: string | null) => (iso ? DATE.format(new Date(iso)) : "–")
export const formatDateTime = (iso: string | null) => (iso ? DATE_TIME.format(new Date(iso)) : "–")
/** A `YYYY-MM-DD` date as a short day, read as a calendar date, not a moment. */
export const formatDay = (date: string) => {
  const [y, m, d] = date.split("-").map(Number)
  return DAY.format(new Date(y, m - 1, d))
}

/** Coins a word of a Sveta Trojka card is worth, by its place. */
export const TRIO_COINS = [1, 2, 3] as const

/** Why three chosen words cannot make a card yet, or null when they can. */
export function trioCardProblem(words: ({ id: number } | null)[]): string | null {
  if (words.length !== 3 || words.some((w) => w === null)) return "Odaberi tri riječi."
  if (new Set(words.map((w) => w!.id)).size !== 3) return "Riječi moraju biti različite."
  return null
}

// ---------- Settings of a game ----------

/**
 * The defaults of docs/game-settings.json (a copy: the frontend's image is built from frontend/ alone, so the
 * file cannot be imported). admin.test.ts checks the copy against the file.
 */
/** The defaults, from the same file the games and the server use. */
export const SETTING_DEFAULTS = DEFAULTS as SettingsOf // the three word values always come as three

export type SettingRow = { label: string; value: string; default: string; changed: boolean }
export type SettingGroup = { title: string; rows: SettingRow[] }

type Show = (value: never) => string
type Field<T> = [label: string, get: (settings: T) => unknown, show: Show]

const yesNo = (on: boolean) => (on ? "da" : "ne")
const signed = (n: number) => (n > 0 ? `+${n}` : String(n))
const minutes = (m: number | null) => (m === null ? "bez ograničenja" : `${m} min`)
const seconds = (s: number) => `${s} s`

/**
 * A snapshot over the defaults. A stored one is complete, but an old or odd one still shows: what is missing
 * (undefined) reads as its default, while `null` stays (the timer's "no limit").
 */
function withDefaults<T>(defaults: T, value: unknown): T {
  if (value === undefined) return defaults
  const plain = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v)
  if (!plain(defaults)) return value as T
  if (!plain(value)) return defaults
  const out: Record<string, unknown> = { ...defaults }
  for (const [key, v] of Object.entries(value)) out[key] = withDefaults(out[key], v)
  return out as T
}

const SPEC: { [G in GameId]: [title: string, fields: Field<SettingsOf[G]>[]][] } = {
  imposter: [
    [
      "Igra",
      [
        ["Broj uljeza", (s) => s.imposters, String],
        ["Tragovi uljezu", (s) => s.hints, yesNo],
        ["Vrijeme rasprave", (s) => s.timer, minutes],
      ],
    ],
    [
      "Bodovi",
      [
        ["Civil: glas za uljeza", (s) => s.points.hit, signed],
        ["Civil: uljez već u prvom glasanju", (s) => s.points.first, signed],
        ["Civili: svi uljezi uhvaćeni", (s) => s.points.allCaught, signed],
        ["Uljez: izbačen civil, a on ostaje", (s) => s.points.civilOut, signed],
        ["Uljez: neotkriven do kraja", (s) => s.points.hidden, signed],
        ["Uljez: uhvaćen, ali pogodi riječ", (s) => s.points.word, signed],
      ],
    ],
  ],
  guess: [
    [
      "Igra",
      [
        ["Trajanje poteza", (s) => s.seconds, seconds],
        ["Zabranjene riječi", (s) => s.forbidden, yesNo],
      ],
    ],
    [
      "Bodovi",
      [
        ["Pogođena riječ", (s) => s.points.hit, signed],
        ["Izgovorena zabranjena riječ", (s) => s.points.forbidden, signed],
        ["Preskočena riječ", (s) => s.points.skip, signed],
      ],
    ],
  ],
  trio: [
    [
      "Igra",
      [
        ["Trajanje poteza", (s) => s.seconds, seconds],
        ["Klađenje", (s) => s.betting, yesNo],
      ],
    ],
    [
      "Novčići",
      [
        ["Na početku", (s) => s.coins.start, String],
        ["1. riječ", (s) => s.coins.words[0], String],
        ["2. riječ", (s) => s.coins.words[1], String],
        ["3. riječ", (s) => s.coins.words[2], String],
        ["Bonus za sve tri", (s) => s.coins.bonus, String],
        ["Najveći ulog", (s) => s.coins.maxStake, String],
      ],
    ],
  ],
}

/** The settings of a game as labelled rows in groups, each marked when it differs from the default. */
export function settingGroups<G extends GameId>(game: G, settings: unknown): SettingGroup[] {
  const defaults = SETTING_DEFAULTS[game]
  const actual = withDefaults(defaults, settings ?? undefined)
  return (SPEC[game] as [string, Field<SettingsOf[G]>[]][]).map(([title, fields]) => ({
    title,
    rows: fields.map(([label, get, show]) => {
      const text = show as (v: unknown) => string
      const value = text(get(actual))
      const fallback = text(get(defaults))
      return { label, value, default: fallback, changed: value !== fallback }
    }),
  }))
}

/** The settings of a game in one short line, for a list. */
export function settingsSummary(game: GameId, settings: unknown): string {
  const parts: string[] = []
  if (game === "imposter") {
    const s = withDefaults(SETTING_DEFAULTS.imposter, settings ?? undefined)
    parts.push(`${s.imposters} ${plural(s.imposters, "uljez", "uljeza", "uljeza")}`, s.hints ? "s tragovima" : "bez tragova", s.timer === null ? "bez vremena" : `${s.timer} min`)
  } else if (game === "guess") {
    const s = withDefaults(SETTING_DEFAULTS.guess, settings ?? undefined)
    parts.push(`${s.seconds} s`, s.forbidden ? "zabranjene riječi" : "bez zabranjenih")
  } else {
    const s = withDefaults(SETTING_DEFAULTS.trio, settings ?? undefined)
    parts.push(`${s.seconds} s`, s.betting ? "klađenje" : "bez klađenja")
  }
  const [, scoring] = settingGroups(game, settings)
  if (scoring.rows.some((r) => r.changed)) parts.push(game === "trio" ? "drugi novčići" : "drugi bodovi")
  return parts.join(" · ")
}
