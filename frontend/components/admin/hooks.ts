"use client"

import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { type Dispatch, type SetStateAction, createContext, useCallback, useContext, useEffect, useRef, useState } from "react"
import { pageParam, patchQuery } from "@/lib/admin"
import type { User } from "@/lib/api"
import type { GameId, Meta } from "@/lib/manage-api"

const GAME_NAMES: Record<GameId, string> = { imposter: "Uljez", guess: "Pogađaj", trio: "Sveta Trojka" }
export const GAME_IDS: GameId[] = ["imposter", "guess", "trio"]

type Admin = {
  user: User
  meta: Meta | null
  /** Shows a short message at the bottom of the screen. */
  notify: (message: string, kind?: "ok" | "error") => void
  /** Pending hints and forbidden words, for the badges of the menu. */
  pending: { hints: number; forbidden: number }
  refreshPending: () => void
}

export const AdminContext = createContext<Admin | null>(null)

export function useAdmin(): Admin & { gameName: (id: GameId) => string } {
  const admin = useContext(AdminContext)
  if (!admin) throw new Error("useAdmin outside AdminShell")
  const gameName = (id: GameId) => admin.meta?.games.find((g) => g.id === id)?.name ?? GAME_NAMES[id]
  return { ...admin, gameName }
}

export type Loaded<T> = {
  data: T | undefined
  error: Error | null
  loading: boolean
  reload: () => void
  setData: Dispatch<SetStateAction<T | undefined>>
}

/** Loads on mount and whenever `key` changes; an answer to an older key is dropped. */
export function useLoad<T>(load: () => Promise<T>, key: string): Loaded<T> {
  const [data, setData] = useState<T>()
  const [error, setError] = useState<Error | null>(null)
  const [loading, setLoading] = useState(true)
  const [tick, setTick] = useState(0)
  const latest = useRef(load)
  latest.current = load

  useEffect(() => {
    let current = true
    setLoading(true)
    setError(null)
    latest.current().then(
      (value) => current && (setData(value), setLoading(false)),
      (e: Error) => current && (setError(e), setLoading(false)),
    )
    return () => {
      current = false
    }
  }, [key, tick])

  const reload = useCallback(() => setTick((t) => t + 1), [])
  return { data, error, loading, reload, setData }
}

/** Filters kept in the address, so that every view can be linked and survives a reload. */
export function useFilters() {
  const params = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const get = (key: string) => params.get(key) ?? ""
  const href = (patch: Record<string, string | number | null>) => pathname + patchQuery(params, patch)
  const set = (patch: Record<string, string | number | null>) => router.replace(href(patch), { scroll: false })
  return { get, set, href, page: pageParam(params.get("page")), key: params.toString() }
}

/** Runs a change that is already shown; on failure puts back what was there and says why. */
export function useOptimistic() {
  const { notify } = useAdmin()
  return async (request: Promise<unknown>, rollback: () => void, done?: string) => {
    try {
      await request
      if (done) notify(done)
      return true
    } catch (e) {
      rollback()
      notify((e as Error).message, "error")
      return false
    }
  }
}
