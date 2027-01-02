"use client"

import { ArrowDown, ArrowUp, Drama, MessageCircle, Pencil, Plus, Trash2, X, type LucideIcon } from "lucide-react"
import { useEffect, useId, useState } from "react"
import { PAGE_SIZE, TRIO_COINS, trioCardProblem } from "@/lib/admin"
import { type TrioCard, type TrioMethod, type WordRow, manage } from "@/lib/manage-api"
import { plural } from "@/lib/plural"
import { useAdmin, useFilters, useLoad, useOptimistic } from "./hooks"
import { Badge, Confirm, Empty, FilterSearch, FilterSelect, Filters, FormDialog, PageHead, Pager, Switch, View } from "./ui"
import { categoryOptions, useCategories } from "./words"

const METHODS: TrioMethod[] = ["explain", "draw", "act"]
const METHOD_NAMES: Record<TrioMethod, string> = { explain: "Objasni", draw: "Nacrtaj", act: "Pokaži" }
const METHOD_ICONS: Record<TrioMethod, LucideIcon> = { explain: MessageCircle, draw: Pencil, act: Drama }

function useMethodName() {
  const { meta } = useAdmin()
  return (m: TrioMethod) => meta?.methods?.find((x) => x.value === m)?.label ?? METHOD_NAMES[m]
}

const coins = (n: number) => `${n} ${plural(n, "novčić", "novčića", "novčića")}`

/** The three words of a card in order, each with how it is given away and what it is worth. */
function CardWords({ card }: { card: TrioCard }) {
  const methodName = useMethodName()
  return (
    <ol className="a-trio">
      {card.words.map((w, i) => {
        const Icon = METHOD_ICONS[w.method]
        return (
          <li key={w.id}>
            <span className="a-coin" title={coins(TRIO_COINS[i])} aria-label={coins(TRIO_COINS[i])}>{TRIO_COINS[i]}</span>
            <Icon size={16} aria-hidden className="a-method" />
            <span className="a-sr">{methodName(w.method)}:</span>
            <b>{w.text}</b>
          </li>
        )
      })}
    </ol>
  )
}

const FILTERS = ["q", "category", "active"]

export function TrioCards() {
  const filters = useFilters()
  const { notify, gameName } = useAdmin()
  const optimistic = useOptimistic()
  const categories = useCategories()
  const cards = useLoad(
    () => manage.trioCards({ q: filters.get("q"), category: filters.get("category"), active: filters.get("active"), page: filters.page, page_size: PAGE_SIZE }),
    filters.key,
  )
  const [editing, setEditing] = useState<TrioCard | "new" | null>(null)
  const [deleting, setDeleting] = useState<TrioCard | null>(null)
  const filtered = FILTERS.some((f) => filters.get(f))

  const put = (card: TrioCard) => cards.setData((p) => p && { ...p, results: p.results.map((c) => (c.id === card.id ? card : c)) })
  const toggle = (card: TrioCard, active: boolean) => {
    put({ ...card, active })
    optimistic(manage.updateTrioCard(card.id, { active }), () => put(card))
  }

  return (
    <>
      <PageHead
        title="Kartice"
        lead={`Kartice igre ${gameName("trio")}: tri riječi iste kategorije, od najlakše (1 novčić) do najteže (3 novčića). Izvlači se samo kartica kojoj su aktivne sve riječi.`}
        actions={<button className="a-btn a-primary" onClick={() => setEditing("new")}><Plus size={18} /> Nova kartica</button>}
      />
      <Filters onClear={filtered ? () => filters.set(Object.fromEntries(FILTERS.map((f) => [f, null]))) : undefined}>
        <FilterSearch label="Traži riječ na kartici" />
        <FilterSelect name="category" label="Kategorija" all="Sve kategorije" options={categoryOptions(categories.data)} />
        <FilterSelect name="active" label="Stanje" options={[{ value: "true", label: "Aktivne" }, { value: "false", label: "Isključene" }]} />
      </Filters>
      <View loaded={cards}>
        {(page) =>
          page.results.length === 0 ? (
            <Empty>{filtered ? "Nijedna kartica ne odgovara filtrima." : "Još nema kartica. Dodaj prvu."}</Empty>
          ) : (
            <>
              <table className="a-table">
                <thead>
                  <tr>
                    <th>Riječi</th>
                    <th>Kategorija</th>
                    <th className="num">Izvlačenja</th>
                    <th>Aktivna</th>
                    <th><span className="a-sr">Radnje</span></th>
                  </tr>
                </thead>
                <tbody>
                  {page.results.map((c) => (
                    <tr key={c.id} className={c.active ? undefined : "inactive"}>
                      <td className="a-title-cell"><CardWords card={c} /></td>
                      <td data-label="Kategorija">{c.category.name}</td>
                      <td data-label="Izvlačenja" className="num">{c.draws}</td>
                      <td data-label="Aktivna">
                        <Switch checked={c.active} label={`Aktivna: ${c.words.map((w) => w.text).join(", ")}`} onChange={(on) => toggle(c, on)} />
                      </td>
                      <td className="a-actions-cell">
                        <button className="a-icon-btn" aria-label={`Uredi karticu: ${c.words.map((w) => w.text).join(", ")}`} onClick={() => setEditing(c)}><Pencil size={16} /></button>
                        <button className="a-icon-btn a-danger-text" aria-label={`Obriši karticu: ${c.words.map((w) => w.text).join(", ")}`} onClick={() => setDeleting(c)}><Trash2 size={16} /></button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <Pager count={page.count} noun={["kartica", "kartice", "kartica"]} />
            </>
          )
        }
      </View>
      {editing && (
        <CardDialog
          card={editing === "new" ? null : editing}
          categories={categoryOptions(categories.data)}
          onClose={() => setEditing(null)}
          onSaved={(card, created) => {
            if (created) cards.reload()
            else put(card)
            notify(created ? "Kartica je dodana." : "Kartica je spremljena.")
          }}
        />
      )}
      {deleting && (
        <Confirm
          title="Obrisati karticu?"
          action="Obriši karticu"
          onClose={() => setDeleting(null)}
          onConfirm={async () => {
            await manage.deleteTrioCard(deleting.id)
            cards.setData((p) => p && { ...p, count: p.count - 1, results: p.results.filter((c) => c.id !== deleting.id) })
            notify("Kartica je obrisana.")
          }}
        >
          <CardWords card={deleting} />
          <p>Riječi ostaju; briše se samo kartica. Da je samo skloniš iz igre, isključi je.</p>
        </Confirm>
      )}
    </>
  )
}

type Picked = { id: number; text: string }
type Slot = { word: Picked | null; method: TrioMethod }

function CardDialog({ card, categories, onClose, onSaved }: {
  card: TrioCard | null
  categories: { value: string; label: string }[]
  onClose: () => void
  onSaved: (card: TrioCard, created: boolean) => void
}) {
  const filters = useFilters()
  const methodName = useMethodName()
  const id = useId()
  const [category, setCategory] = useState(card ? String(card.category.id) : filters.get("category"))
  const [active, setActive] = useState(card?.active ?? true)
  const [slots, setSlots] = useState<Slot[]>(
    card ? card.words.map((w) => ({ word: { id: w.id, text: w.text }, method: w.method })) : METHODS.map((method) => ({ word: null, method })),
  )
  const setSlot = (i: number, patch: Partial<Slot>) => setSlots((all) => all.map((s, j) => (j === i ? { ...s, ...patch } : s)))
  const swap = (i: number, j: number) =>
    setSlots((all) => {
      const next = [...all]
      ;[next[i], next[j]] = [next[j], next[i]]
      return next
    })

  return (
    <FormDialog
      title={card ? "Uredi karticu" : "Nova kartica"}
      submit={card ? "Spremi" : "Dodaj"}
      onClose={onClose}
      onSubmit={async () => {
        if (!category) throw new Error("Odaberi kategoriju.")
        const problem = trioCardProblem(slots.map((s) => s.word))
        if (problem) throw new Error(problem)
        const input = { category: Number(category), active, words: slots.map((s) => ({ word: s.word!.id, method: s.method })) }
        onSaved(card ? await manage.updateTrioCard(card.id, input) : await manage.createTrioCard(input), !card)
      }}
    >
      <div className="a-field">
        <label htmlFor={`${id}c`}>Kategorija</label>
        <select
          id={`${id}c`}
          className="a-input"
          required
          value={category}
          onChange={(e) => {
            setCategory(e.target.value)
            // Words belong to their category: another category needs other words.
            setSlots((all) => all.map((s) => ({ ...s, word: null })))
          }}
        >
          <option value="" disabled>Odaberi kategoriju</option>
          {categories.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
        </select>
      </div>
      <fieldset className="a-field">
        <legend>Riječi, od najlakše do najteže</legend>
        <ol className="a-slots">
          {slots.map((slot, i) => {
            const Icon = METHOD_ICONS[slot.method]
            const others = slots.filter((_, j) => j !== i).flatMap((s) => (s.word ? [s.word.id] : []))
            return (
              <li key={i}>
                <span className="a-coin" title={coins(TRIO_COINS[i])}>{TRIO_COINS[i]}</span>
                <WordPicker
                  label={`Riječ ${i + 1} (${coins(TRIO_COINS[i])})`}
                  category={category}
                  value={slot.word}
                  exclude={others}
                  onChange={(word) => setSlot(i, { word })}
                />
                <span className="a-slot-method">
                  <Icon size={18} aria-hidden className="a-method" />
                  <select
                    className="a-input a-compact"
                    aria-label={`Način za riječ ${i + 1}`}
                    value={slot.method}
                    onChange={(e) => setSlot(i, { method: e.target.value as TrioMethod })}
                  >
                    {METHODS.map((m) => <option key={m} value={m}>{methodName(m)}</option>)}
                  </select>
                </span>
                <span className="a-slot-move">
                  <button type="button" className="a-icon-btn" aria-label={`Pomakni riječ ${i + 1} gore`} disabled={i === 0} onClick={() => swap(i, i - 1)}><ArrowUp size={16} /></button>
                  <button type="button" className="a-icon-btn" aria-label={`Pomakni riječ ${i + 1} dolje`} disabled={i === slots.length - 1} onClick={() => swap(i, i + 1)}><ArrowDown size={16} /></button>
                </span>
              </li>
            )
          })}
        </ol>
      </fieldset>
      <Switch checked={active} onChange={setActive} label="Aktivna (izvlači se u igri)" showLabel />
    </FormDialog>
  )
}

/** A word of one category, picked by typing a part of it; the arrows and Enter choose from the suggestions. */
function WordPicker({ label, category, value, exclude, onChange }: {
  label: string
  category: string
  value: Picked | null
  exclude: number[]
  onChange: (word: Picked | null) => void
}) {
  const id = useId()
  const [text, setText] = useState("")
  const [open, setOpen] = useState(false)
  const [options, setOptions] = useState<WordRow[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [at, setAt] = useState(0)

  useEffect(() => {
    if (!open || !category || value) return
    let current = true
    setLoading(true)
    const timer = setTimeout(() => {
      manage.words({ category, q: text.trim(), page_size: 8 }).then(
        (page) => current && (setOptions(page.results), setError(""), setAt(0), setLoading(false)),
        (e: Error) => current && (setError(e.message), setLoading(false)),
      )
    }, 250)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [open, category, text, value])

  if (value) {
    return (
      <span className="a-picked">
        <b>{value.text}</b>
        <button type="button" className="a-icon-btn" aria-label={`Ukloni: ${value.text}`} onClick={() => (onChange(null), setText(""))}>
          <X size={16} />
        </button>
      </span>
    )
  }

  const shown = options.filter((o) => !exclude.includes(o.id))
  const choose = (w: WordRow) => {
    onChange({ id: w.id, text: w.text })
    setOpen(false)
    setText("")
  }

  return (
    <span className="a-picker">
      <input
        className="a-input"
        role="combobox"
        aria-label={label}
        aria-expanded={open && shown.length > 0}
        aria-controls={`${id}l`}
        aria-autocomplete="list"
        aria-activedescendant={open && shown[at] ? `${id}o${shown[at].id}` : undefined}
        placeholder={category ? "Upiši riječ…" : "Prvo odaberi kategoriju"}
        disabled={!category}
        value={text}
        onChange={(e) => (setText(e.target.value), setOpen(true))}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") (e.preventDefault(), setOpen(true), setAt((a) => Math.min(a + 1, shown.length - 1)))
          else if (e.key === "ArrowUp") (e.preventDefault(), setAt((a) => Math.max(a - 1, 0)))
          else if (e.key === "Enter" && open && shown[at]) (e.preventDefault(), choose(shown[at]))
          else if (e.key === "Escape" && open) (e.preventDefault(), e.stopPropagation(), setOpen(false))
        }}
      />
      {open && category && (
        <ul id={`${id}l`} role="listbox" className="a-options" aria-label={label}>
          {error ? (
            <li className="a-option-note bad">{error}</li>
          ) : loading && shown.length === 0 ? (
            <li className="a-option-note">Tražim…</li>
          ) : shown.length === 0 ? (
            <li className="a-option-note">Nema takve riječi u kategoriji.</li>
          ) : (
            shown.map((w, i) => (
              <li
                key={w.id}
                id={`${id}o${w.id}`}
                role="option"
                aria-selected={i === at}
                className={i === at ? "at" : undefined}
                onMouseDown={(e) => (e.preventDefault(), choose(w))}
                onMouseEnter={() => setAt(i)}
              >
                {w.text}
                {!w.active && <Badge>isključena</Badge>}
              </li>
            ))
          )}
        </ul>
      )}
    </span>
  )
}
