import { afterEach, expect, it, vi } from "vitest"
import { recall } from "./online-memory"

afterEach(() => vi.unstubAllGlobals())

it("reads an open Pogađaj kept under its old name once, as the new key", () => {
  const stored = new Map([["imposter-alias", "1"]])
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
    removeItem: (key: string) => stored.delete(key),
  })
  expect(recall("imposter-guess")).toBe("1")
  expect([...stored.keys()]).toEqual(["imposter-guess"])
  expect(recall("imposter-trio")).toBeNull()
})
