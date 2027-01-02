import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { SETTING_DEFAULTS, settingGroups, settingsSummary, TRIO_COINS, move, trioCardProblem, moveTo, niceMax, pageCount, pageItems, pageParam, pastedLines, patchQuery, percent, stack, ticks, toQuery } from "./admin"

describe("query strings", () => {
  it("leaves out empty values but keeps false and zero", () => {
    expect(toQuery({ q: "", category: null, page: undefined })).toBe("")
    expect(toQuery({ active: false, days: 0, q: "mačka" })).toBe("?active=false&days=0&q=ma%C4%8Dka")
  })

  it("goes back to the first page when a filter changes", () => {
    expect(patchQuery("?q=a&page=3", { q: "b" })).toBe("?q=b")
    expect(patchQuery("?q=a&page=3", { category: 2 })).toBe("?q=a&category=2")
    expect(patchQuery("?q=a", { page: 2 })).toBe("?q=a&page=2")
    expect(patchQuery("?q=a&page=2", { page: 1 })).toBe("?q=a")
    expect(patchQuery("?q=a", { q: null })).toBe("")
  })
})

describe("pages", () => {
  it("counts at least one page", () => {
    expect(pageCount(0)).toBe(1)
    expect(pageCount(50)).toBe(1)
    expect(pageCount(51)).toBe(2)
    expect(pageCount(10, 3)).toBe(4)
  })

  it("reads a page from the address", () => {
    expect(pageParam(null)).toBe(1)
    expect(pageParam("0")).toBe(1)
    expect(pageParam("2.5")).toBe(1)
    expect(pageParam("abc")).toBe(1)
    expect(pageParam("7")).toBe(7)
  })

  it("shows the ends and the neighbours, with gaps", () => {
    expect(pageItems(1, 1)).toEqual([1])
    expect(pageItems(1, 3)).toEqual([1, 2, 3])
    expect(pageItems(5, 10)).toEqual([1, "…", 4, 5, 6, "…", 10])
    // A gap of one page shows that page instead of "…".
    expect(pageItems(3, 10)).toEqual([1, 2, 3, 4, "…", 10])
    expect(pageItems(10, 10)).toEqual([1, "…", 9, 10])
  })
})

describe("chart scales", () => {
  it("rounds the top of the axis up to a nice number", () => {
    expect(niceMax(0)).toBe(1)
    expect(niceMax(1)).toBe(1)
    expect(niceMax(7)).toBe(10)
    expect(niceMax(13)).toBe(20)
    expect(niceMax(21)).toBe(25)
    expect(niceMax(420)).toBe(500)
    expect(niceMax(0.3)).toBeCloseTo(0.5)
  })

  it("puts whole ticks from zero to the top", () => {
    expect(ticks(20)).toEqual([0, 5, 10, 15, 20])
    expect(ticks(1)).toEqual([0, 1])
    expect(ticks(2)).toEqual([0, 1, 2])
    expect(ticks(25)).toEqual([0, 5, 10, 15, 20, 25])
    expect(ticks(10)).toEqual([0, 2, 4, 6, 8, 10])
  })

  it("stacks a day in a fixed order and skips zeros", () => {
    expect(stack({ imposter: 3, guess: 0, trio: 2 }, ["imposter", "guess", "trio"])).toEqual([
      { key: "imposter", from: 0, to: 3 },
      { key: "trio", from: 3, to: 5 },
    ])
  })
})

it("reads pasted words one per line", () => {
  expect(pastedLines(" Mačka \n\nmačka\r\nPas  lutalica\n  ")).toEqual(["Mačka", "Pas lutalica"])
})

it("moves items for ordering", () => {
  expect(move([1, 2, 3], 0, -1)).toEqual([1, 2, 3])
  expect(move([1, 2, 3], 0, 1)).toEqual([2, 1, 3])
  expect(move([1, 2, 3], 2, 1)).toEqual([1, 2, 3])
  expect(moveTo([1, 2, 3, 4], 0, 2)).toEqual([2, 3, 1, 4])
  expect(moveTo([1, 2, 3, 4], 3, 0)).toEqual([4, 1, 2, 3])
})

it("writes shares", () => {
  expect(percent(1, 3)).toBe("33 %")
  expect(percent(1, 0)).toBe("–")
})

it("accepts a Sveta Trojka card of three different words only", () => {
  expect(TRIO_COINS).toEqual([1, 2, 3])
  expect(trioCardProblem([{ id: 1 }, null, { id: 3 }])).toBe("Odaberi tri riječi.")
  expect(trioCardProblem([{ id: 1 }, { id: 2 }])).toBe("Odaberi tri riječi.")
  expect(trioCardProblem([{ id: 1 }, { id: 2 }, { id: 1 }])).toBe("Riječi moraju biti različite.")
  expect(trioCardProblem([{ id: 1 }, { id: 2 }, { id: 3 }])).toBeNull()
})

describe("settings of a game", () => {
  type Spec = { default?: unknown; [key: string]: unknown }
  const spec: Record<string, Spec> = JSON.parse(readFileSync(new URL("../../docs/game-settings.json", import.meta.url), "utf8"))
  const defaultsOf = (node: Spec): unknown =>
    "default" in node ? node.default : Object.fromEntries(Object.entries(node).map(([k, v]) => [k, defaultsOf(v as Spec)]))

  it("copies the defaults of docs/game-settings.json", () => {
    expect(SETTING_DEFAULTS).toEqual(defaultsOf(spec))
  })

  it("marks nothing for the defaults", () => {
    for (const game of ["imposter", "guess", "trio"] as const) {
      const rows = settingGroups(game, SETTING_DEFAULTS[game]).flatMap((g) => g.rows)
      expect(rows.length).toBeGreaterThan(0)
      expect(rows.filter((r) => r.changed)).toEqual([])
    }
  })

  it("shows the timer in minutes, or no limit", () => {
    const timer = (settings: unknown) => settingGroups("imposter", settings)[0].rows.find((r) => r.label === "Vrijeme rasprave")
    expect(timer({ ...SETTING_DEFAULTS.imposter, timer: null })).toMatchObject({ value: "bez ograničenja", changed: false })
    expect(timer({ ...SETTING_DEFAULTS.imposter, timer: 5 })).toMatchObject({ value: "5 min", default: "bez ograničenja", changed: true })
  })

  it("marks what differs, reading what is missing as the default", () => {
    const rows = settingGroups("trio", { coins: { words: [1, 2, 5] } }).flatMap((g) => g.rows)
    expect(rows.filter((r) => r.changed)).toEqual([{ label: "3. riječ", value: "5", default: "3", changed: true }])
    expect(settingGroups("guess", null).flatMap((g) => g.rows).find((r) => r.label === "Izgovorena zabranjena riječ")).toMatchObject({ value: "-1" })
  })

  it("sums the settings up in one line", () => {
    expect(settingsSummary("imposter", SETTING_DEFAULTS.imposter)).toBe("1 uljez · s tragovima · bez vremena")
    expect(settingsSummary("imposter", { ...SETTING_DEFAULTS.imposter, imposters: 2, hints: false, timer: 3, points: { ...SETTING_DEFAULTS.imposter.points, word: 0 } }))
      .toBe("2 uljeza · bez tragova · 3 min · drugi bodovi")
    expect(settingsSummary("guess", { ...SETTING_DEFAULTS.guess, forbidden: true })).toBe("60 s · zabranjene riječi")
    expect(settingsSummary("trio", { ...SETTING_DEFAULTS.trio, betting: false, coins: { ...SETTING_DEFAULTS.trio.coins, bonus: 5 } })).toBe("90 s · bez klađenja · drugi novčići")
  })
})
