"use client"

import {
  BarChart3,
  Dices,
  Gamepad2,
  History,
  House,
  KeyRound,
  Layers,
  LayoutGrid,
  ListChecks,
  LogOut,
  Menu,
  MessageSquareWarning,
  Radio,
  ShieldX,
  Sparkles,
  SpellCheck,
  ThumbsUp,
  UserRound,
  Users,
  X,
  type LucideIcon,
} from "lucide-react"
import Link from "next/link"
import { usePathname, useSearchParams } from "next/navigation"
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react"
import { GoogleLogo } from "@/components/icons"
import { LOGIN_URL, type User, api } from "@/lib/api"
import { type GameId, type Meta, manage } from "@/lib/manage-api"
import { AdminContext, useAdmin } from "./hooks"
import { Loading } from "./ui"

type Item = { href: string; label: string; icon: LucideIcon; badge?: "hints" | "forbidden"; exact?: boolean }
type Group = { title: string; game?: GameId; items: Item[] }

export const NAV: Group[] = [
  {
    title: "Pregled",
    items: [
      { href: "/admin", label: "Nadzorna ploča", icon: BarChart3, exact: true },
      { href: "/admin/igre", label: "Igre", icon: Gamepad2 },
    ],
  },
  {
    title: "Riječi",
    items: [
      { href: "/admin/kategorije", label: "Kategorije", icon: LayoutGrid },
      { href: "/admin/rijeci", label: "Riječi", icon: SpellCheck },
    ],
  },
  {
    title: "Uljez",
    game: "imposter",
    items: [
      { href: "/admin/uljez/tragovi", label: "Tragovi na čekanju", icon: Sparkles, badge: "hints" },
      { href: "/admin/uljez/ocjene", label: "Ocjene riječi", icon: ThumbsUp },
      { href: "/admin/igre?game=imposter", label: "Spremljene igre", icon: History },
      { href: "/admin/uljez/sobe", label: "Online sobe", icon: Radio },
    ],
  },
  {
    title: "Pogađaj",
    game: "guess",
    items: [
      { href: "/admin/pogadjaj/zabranjene", label: "Zabranjene na čekanju", icon: ListChecks, badge: "forbidden" },
      { href: "/admin/rijeci?missing=forbidden", label: "Riječi bez zabranjenih", icon: MessageSquareWarning },
      { href: "/admin/igre?game=guess", label: "Odigrane igre", icon: History },
    ],
  },
  {
    title: "Sveta Trojka",
    game: "trio",
    items: [
      { href: "/admin/sveta-trojka/kartice", label: "Kartice", icon: Layers },
      { href: "/admin/sveta-trojka", label: "Izvlačenja", icon: Dices, exact: true },
      { href: "/admin/igre?game=trio", label: "Odigrane igre", icon: History },
    ],
  },
  {
    title: "Korisnici",
    items: [
      { href: "/admin/korisnici", label: "Korisnici", icon: Users, exact: true },
      { href: "/admin/korisnici/sesije", label: "Sesije", icon: KeyRound },
    ],
  },
]

/** Whether a menu item is the page being shown; a link with a query wins over the same page without. */
function isCurrent(item: Item, pathname: string, search: URLSearchParams): boolean {
  const [path, query] = item.href.split("?")
  if (query) return pathname === path && [...new URLSearchParams(query)].every(([k, v]) => search.get(k) === v)
  if (item.exact) return pathname === path
  const shadowed = NAV.some((g) => g.items.some((i) => i !== item && i.href.includes("?") && isCurrent(i, pathname, search)))
  return !shadowed && (pathname === path || pathname.startsWith(`${path}/`))
}

type Auth = "loading" | "anonymous" | "denied" | "unreachable" | User
type Toast = { id: number; message: string; kind: "ok" | "error" }

/** The frame of every admin page: who may see it, the menu, the messages. */
export function AdminShell({ children }: { children: ReactNode }) {
  const [auth, setAuth] = useState<Auth>("loading")
  const [meta, setMeta] = useState<Meta | null>(null)
  const [toasts, setToasts] = useState<Toast[]>([])
  const [pending, setPending] = useState({ hints: 0, forbidden: 0 })
  const nextToast = useRef(0)

  const check = useCallback(() => {
    setAuth("loading")
    api.user().then(
      (user) => setAuth(!user ? "anonymous" : user.role === "admin" ? user : "denied"),
      () => setAuth("unreachable"),
    )
  }, [])
  useEffect(check, [check])

  const admin = typeof auth === "object"
  const refreshPending = useCallback(() => {
    const count = (kind: "hints" | "forbidden") =>
      manage.clues(kind, { status: "suggested", page_size: 1 }).then((p) => p.count, () => 0)
    Promise.all([count("hints"), count("forbidden")]).then(([hints, forbidden]) => setPending({ hints, forbidden }))
  }, [])
  useEffect(() => {
    if (!admin) return
    manage.meta().then(setMeta, () => setMeta(null))
    refreshPending()
  }, [admin, refreshPending])

  const notify = useCallback((message: string, kind: "ok" | "error" = "ok") => {
    const id = ++nextToast.current
    setToasts((all) => [...all.slice(-2), { id, message, kind }])
    setTimeout(() => setToasts((all) => all.filter((t) => t.id !== id)), kind === "error" ? 6000 : 3500)
  }, [])

  if (auth === "loading") return <div className="adm adm-center"><Loading label="Provjeravam prijavu…" /></div>
  if (typeof auth === "string") return <Gate reason={auth} onRetry={check} />

  return (
    <AdminContext.Provider value={{ user: auth, meta, notify, pending, refreshPending }}>
      <Frame>{children}</Frame>
      <div className="a-toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`a-toast ${t.kind}`} role={t.kind === "error" ? "alert" : "status"}>
            {t.message}
          </div>
        ))}
      </div>
    </AdminContext.Provider>
  )
}

function Frame({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const pathname = usePathname()
  const search = useSearchParams()
  const { user, pending, gameName } = useAdmin()
  const menu = useRef<HTMLElement>(null)

  // A new page closes the menu of the phone.
  useEffect(() => setOpen(false), [pathname, search])
  useEffect(() => {
    if (!open) return
    menu.current?.querySelector<HTMLElement>("a")?.focus()
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false)
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [open])

  const current = NAV.flatMap((g) => g.items).find((i) => isCurrent(i, pathname, search))

  return (
    <div className={`adm${open ? " menu-open" : ""}`}>
      <a className="a-skip" href="#a-main">Preskoči na sadržaj</a>
      <header className="a-bar">
        <button className="a-icon-btn" onClick={() => setOpen(true)} aria-label="Izbornik" aria-expanded={open} aria-controls="a-nav">
          <Menu size={22} />
        </button>
        <span className="a-bar-title">{current?.label ?? "Administracija"}</span>
      </header>
      <button className="a-scrim" tabIndex={-1} aria-hidden onClick={() => setOpen(false)} />
      <nav id="a-nav" ref={menu} className="a-nav" aria-label="Administracija">
        <div className="a-brand">
          <span className="d">Imposter</span>
          <small>Administracija</small>
          <button className="a-icon-btn a-close" onClick={() => setOpen(false)} aria-label="Zatvori izbornik">
            <X size={22} />
          </button>
        </div>
        <div className="a-groups">
          {NAV.map((group) => (
            <section key={group.title}>
              <h2>{group.game ? gameName(group.game) : group.title}</h2>
              <ul>
                {group.items.map((item) => {
                  const count = item.badge ? pending[item.badge] : 0
                  return (
                    <li key={item.href}>
                      <Link href={item.href} aria-current={item === current ? "page" : undefined}>
                        <item.icon size={18} aria-hidden />
                        <span>{item.label}</span>
                        {count > 0 && <span className="a-pill" aria-label={`${count} na čekanju`}>{count}</span>}
                      </Link>
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}
        </div>
        <div className="a-me">
          {user.avatar_url ? (
            // eslint-disable-next-line @next/next/no-img-element -- Google's CDN already serves it small
            <img src={user.avatar_url} alt="" width={32} height={32} referrerPolicy="no-referrer" />
          ) : (
            <UserRound size={20} aria-hidden />
          )}
          <span className="a-person">
            <b>{user.name || user.email}</b>
            <small>{user.email}</small>
          </span>
          <Link className="a-icon-btn" href="/" title="Natrag u igru" aria-label="Natrag u igru">
            <House size={18} />
          </Link>
          <button
            className="a-icon-btn"
            title="Odjavi se"
            aria-label="Odjavi se"
            onClick={() => api.logout().finally(() => window.location.assign("/"))}
          >
            <LogOut size={18} />
          </button>
        </div>
      </nav>
      <main id="a-main" className="a-main" tabIndex={-1}>
        {children}
      </main>
    </div>
  )
}

function Gate({ reason, onRetry }: { reason: "anonymous" | "denied" | "unreachable"; onRetry: () => void }) {
  return (
    <div className="adm adm-center">
      <div className="a-gate">
        <ShieldX size={44} aria-hidden />
        <h1>{reason === "unreachable" ? "Nema veze s poslužiteljem" : "Nemaš pristup"}</h1>
        <p>
          {reason === "anonymous" && "Administracija je samo za administratore. Prijavi se svojim Google računom."}
          {reason === "denied" && "Tvoj račun nije administratorski. Ako misliš da bi trebao biti, javi se administratoru."}
          {reason === "unreachable" && "Provjeri internet i pokušaj ponovno."}
        </p>
        {reason === "anonymous" && (
          <>
            {/* A plain link: signing in leaves the app; `next=admin` brings it back here. */}
            <a className="google" href={`${LOGIN_URL}?next=admin`}>
              <GoogleLogo />
              Nastavi s Googleom
            </a>
          </>
        )}
        {reason === "unreachable" && <button className="a-btn a-primary" onClick={onRetry}>Pokušaj ponovno</button>}
        <Link className="a-btn a-ghost" href="/">Natrag u igru</Link>
      </div>
    </div>
  )
}
