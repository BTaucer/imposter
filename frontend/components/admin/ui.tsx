"use client"

import { ChevronLeft, ChevronRight, LoaderCircle, Search, TriangleAlert, X } from "lucide-react"
import Link from "next/link"
import { type ReactNode, useEffect, useId, useRef, useState } from "react"
import { Modal } from "@/components/modal"
import { PAGE_SIZE, pageCount, pageItems } from "@/lib/admin"
import { plural } from "@/lib/plural"
import { useFilters } from "./hooks"

export function PageHead({ title, lead, actions }: { title: string; lead?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="a-head">
      <div>
        <h1>{title}</h1>
        {lead && <p className="a-lead">{lead}</p>}
      </div>
      {actions && <div className="a-actions">{actions}</div>}
    </header>
  )
}

export const Loading = ({ label = "Učitavam…" }: { label?: string }) => (
  <p className="a-state" role="status">
    <LoaderCircle className="a-spin" size={20} aria-hidden /> {label}
  </p>
)

export function ErrorBox({ error, onRetry }: { error: Error; onRetry?: () => void }) {
  return (
    <div className="a-state a-error" role="alert">
      <TriangleAlert size={20} aria-hidden />
      <span>{error.message}</span>
      {onRetry && <button className="a-btn" onClick={onRetry}>Pokušaj ponovno</button>}
    </div>
  )
}

export const Empty = ({ children }: { children: ReactNode }) => <p className="a-state a-empty">{children}</p>

/** Loading, error and data in one: children are drawn only once there is data. */
export function View<T>({ loaded, children }: { loaded: { data: T | undefined; error: Error | null; loading: boolean; reload: () => void }; children: (data: T) => ReactNode }) {
  if (loaded.error) return <ErrorBox error={loaded.error} onRetry={loaded.reload} />
  if (loaded.data === undefined) return <Loading />
  return (
    <div className={loaded.loading ? "a-stale" : undefined} aria-busy={loaded.loading}>
      {children(loaded.data)}
    </div>
  )
}

/** A search box that applies itself a moment after typing stops. */
export function SearchBox({ value, onChange, label }: { value: string; onChange: (q: string) => void; label: string }) {
  const [text, setText] = useState(value)
  const last = useRef(value)
  useEffect(() => {
    if (value !== last.current) setText(value)
    last.current = value
  }, [value])
  useEffect(() => {
    if (text === value) return
    const timer = setTimeout(() => ((last.current = text), onChange(text.trim())), 350)
    return () => clearTimeout(timer)
  }, [text, value, onChange])
  return (
    <label className="a-search">
      <Search size={18} aria-hidden />
      <input type="search" placeholder={label} aria-label={label} value={text} onChange={(e) => setText(e.target.value)} />
      {text && (
        <button type="button" aria-label="Očisti pretragu" onClick={() => ((last.current = ""), setText(""), onChange(""))}>
          <X size={16} />
        </button>
      )}
    </label>
  )
}

type Option = { value: string; label: string }

/** A labelled select for a filter in the address; "" is "all". */
export function FilterSelect({ name, label, options, all = "Sve" }: { name: string; label: string; options: Option[]; all?: string }) {
  const filters = useFilters()
  const id = useId()
  return (
    <div className="a-field">
      <label htmlFor={id}>{label}</label>
      <select id={id} className="a-input" value={filters.get(name)} onChange={(e) => filters.set({ [name]: e.target.value })}>
        <option value="">{all}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </div>
  )
}

/** The search box of a list, kept in `?q=`. */
export function FilterSearch({ label }: { label: string }) {
  const filters = useFilters()
  return <SearchBox label={label} value={filters.get("q")} onChange={(q) => filters.set({ q })} />
}

export function Filters({ children, onClear }: { children: ReactNode; onClear?: () => void }) {
  return (
    <div className="a-filters" role="search">
      {children}
      {onClear && <button className="a-btn a-ghost" onClick={onClear}>Poništi filtre</button>}
    </div>
  )
}

/** "12 riječi · stranica 2 od 3", with links to the pages; hidden when all fit on one. */
export function Pager({ count, noun }: { count: number; noun: [string, string, string] }) {
  const filters = useFilters()
  const total = pageCount(count, PAGE_SIZE)
  const page = Math.min(filters.page, total)
  return (
    <nav className="a-pager" aria-label="Stranice">
      <span className="a-count">
        {count} {plural(count, ...noun)}
        {total > 1 && ` · stranica ${page} od ${total}`}
      </span>
      {total > 1 && (
        <span className="a-pages">
          <PageLink page={page - 1} disabled={page <= 1} label="Prethodna stranica"><ChevronLeft size={18} /></PageLink>
          {pageItems(page, total).map((item, i) =>
            item === "…" ? (
              <span key={`gap${i}`} className="a-gap">…</span>
            ) : (
              <PageLink key={item} page={item} current={item === page}>{item}</PageLink>
            ),
          )}
          <PageLink page={page + 1} disabled={page >= total} label="Sljedeća stranica"><ChevronRight size={18} /></PageLink>
        </span>
      )}
    </nav>
  )
}

function PageLink({ page, current, disabled, label, children }: { page: number; current?: boolean; disabled?: boolean; label?: string; children: ReactNode }) {
  const filters = useFilters()
  if (disabled) return <span className="a-page" aria-disabled="true" aria-label={label}>{children}</span>
  return (
    <Link className="a-page" href={filters.href({ page })} scroll={false} aria-current={current ? "page" : undefined} aria-label={label ?? `Stranica ${page}`}>
      {children}
    </Link>
  )
}

export function Switch({ checked, onChange, label, disabled, showLabel }: { checked: boolean; onChange: (on: boolean) => void; label: string; disabled?: boolean; showLabel?: boolean }) {
  return (
    <label className={`a-switch${disabled ? " off" : ""}`} title={label}>
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} aria-label={showLabel ? undefined : label} />
      <span className="a-track" aria-hidden />
      {showLabel && <span>{label}</span>}
    </label>
  )
}

export function Badge({ tone = "plain", children }: { tone?: "plain" | "ok" | "warn" | "bad" | "accent"; children: ReactNode }) {
  return <span className={`a-badge ${tone}`}>{children}</span>
}

/** A dialog that asks before something that cannot be undone; shows the server's refusal inside. */
export function Confirm({ title, children, action, danger = true, onConfirm, onClose }: {
  title: string
  children: ReactNode
  action: string
  danger?: boolean
  onConfirm: () => Promise<unknown>
  onClose: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const confirm = async () => {
    setBusy(true)
    setError("")
    try {
      await onConfirm()
      onClose()
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }
  return (
    <Modal title={title} onClose={() => !busy && onClose()}>
      <div className="a-dialog">
        <div className="a-dialog-text">{children}</div>
        {error && <p className="a-msg bad" role="alert">{error}</p>}
        <div className="a-dialog-actions">
          <button className="a-btn a-ghost" onClick={onClose} disabled={busy}>Odustani</button>
          <button className={`a-btn ${danger ? "a-danger" : "a-primary"}`} onClick={confirm} disabled={busy} autoFocus>
            {busy ? "Samo trenutak…" : action}
          </button>
        </div>
      </div>
    </Modal>
  )
}

/** A dialog with a form; `onSubmit` throwing keeps it open with the message. */
export function FormDialog({ title, submit, onSubmit, onClose, children }: {
  title: string
  submit: string
  onSubmit: () => Promise<unknown>
  onClose: () => void
  children: ReactNode
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  return (
    <Modal title={title} onClose={() => !busy && onClose()}>
      <form
        className="a-dialog"
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          setError("")
          try {
            await onSubmit()
            onClose()
          } catch (err) {
            setError((err as Error).message)
            setBusy(false)
          }
        }}
      >
        {children}
        {error && <p className="a-msg bad" role="alert">{error}</p>}
        <div className="a-dialog-actions">
          <button type="button" className="a-btn a-ghost" onClick={onClose} disabled={busy}>Odustani</button>
          <button type="submit" className="a-btn a-primary" disabled={busy}>{busy ? "Spremam…" : submit}</button>
        </div>
      </form>
    </Modal>
  )
}

/** A text that turns into a field on click; Enter or leaving saves, Escape gives up. */
export function InlineText({ value, label, onSave, className }: { value: string; label: string; onSave: (text: string) => void; className?: string }) {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState(value)
  if (!editing) {
    return (
      <button type="button" className={`a-inline ${className ?? ""}`} onClick={() => (setText(value), setEditing(true))} title={`Uredi: ${label}`} aria-label={`${label}: ${value}. Uredi`}>
        {value}
      </button>
    )
  }
  const finish = (save: boolean) => {
    setEditing(false)
    const clean = text.trim()
    if (save && clean && clean !== value) onSave(clean)
  }
  return (
    <input
      className={`a-input a-inline-input ${className ?? ""}`}
      aria-label={label}
      value={text}
      autoFocus
      onChange={(e) => setText(e.target.value)}
      onBlur={() => finish(true)}
      onKeyDown={(e) => {
        if (e.key === "Enter") finish(true)
        if (e.key === "Escape") finish(false)
      }}
    />
  )
}

export function Stat({ label, value, note, href }: { label: string; value: ReactNode; note?: ReactNode; href?: string }) {
  const body = (
    <>
      <span className="a-stat-label">{label}</span>
      <span className="a-stat-value">{value}</span>
      {note && <span className="a-stat-note">{note}</span>}
    </>
  )
  return href ? <Link className="a-stat a-link-card" href={href}>{body}</Link> : <div className="a-stat">{body}</div>
}

/** Who someone is: name and e-mail, or a dash for nobody. */
export const PersonLabel = ({ person }: { person: { name: string; email: string } | null }) =>
  person ? (
    <span className="a-person">
      <b>{person.name || person.email}</b>
      {person.name && <small>{person.email}</small>}
    </span>
  ) : (
    <span className="a-mute">–</span>
  )
