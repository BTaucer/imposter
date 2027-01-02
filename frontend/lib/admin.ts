// Pure helpers of the admin: query strings, pages, chart scales. Tested in admin.test.ts.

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
