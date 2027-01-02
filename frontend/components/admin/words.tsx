"use client"

import { ListPlus, Plus } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useId, useState } from "react"
import { PAGE_SIZE, pastedLines } from "@/lib/admin"
import { type AdminCategory, type WordRow, manage } from "@/lib/manage-api"
import { plural } from "@/lib/plural"
import { useAdmin, useFilters, useLoad, useOptimistic } from "./hooks"
import { Badge, Empty, FilterSearch, FilterSelect, Filters, FormDialog, PageHead, Pager, Switch, View } from "./ui"

/** Enough Initial forbidden words for a card of Pogađaj. */
export const FORBIDDEN_NEEDED = 5

export const useCategories = () => useLoad(manage.categories, "categories")

export const categoryOptions = (categories: AdminCategory[] | undefined) =>
  (categories ?? []).map((c) => ({ value: String(c.id), label: c.name }))

const FILTERS = ["q", "category", "active", "missing", "suggested"]

export function Words() {
  const filters = useFilters()
  const { gameName } = useAdmin()
  const categories = useCategories()
  const words = useLoad(
    () =>
      manage.words({
        q: filters.get("q"),
        category: filters.get("category"),
        active: filters.get("active"),
        missing: filters.get("missing"),
        suggested: filters.get("suggested"),
        page: filters.page,
        page_size: PAGE_SIZE,
      }),
    filters.key,
  )
  const [adding, setAdding] = useState<"one" | "many" | null>(null)
  const optimistic = useOptimistic()
  const filtered = FILTERS.some((f) => filters.get(f))

  const toggle = (w: WordRow, active: boolean) => {
    const put = (value: boolean) =>
      words.setData((p) => p && { ...p, results: p.results.map((x) => (x.id === w.id ? { ...x, active: value } : x)) })
    put(active)
    optimistic(manage.updateWord(w.id, { active }), () => put(!active))
  }

  return (
    <>
      <PageHead
        title="Riječi"
        lead="Zajedničke za sve igre. Tragovi su za Uljeza, zabranjene riječi za Pogađaj."
        actions={
          <>
            <button className="a-btn" onClick={() => setAdding("many")}><ListPlus size={18} /> Dodaj više</button>
            <button className="a-btn a-primary" onClick={() => setAdding("one")}><Plus size={18} /> Nova riječ</button>
          </>
        }
      />
      <Filters onClear={filtered ? () => filters.set(Object.fromEntries(FILTERS.map((f) => [f, null]))) : undefined}>
        <FilterSearch label="Traži riječ, trag ili zabranjenu riječ" />
        <FilterSelect name="category" label="Kategorija" all="Sve kategorije" options={categoryOptions(categories.data)} />
        <FilterSelect name="active" label="Stanje" options={[{ value: "true", label: "Aktivne" }, { value: "false", label: "Isključene" }]} />
        <FilterSelect
          name="missing"
          label="Nedostaje"
          all="Ništa"
          options={[
            { value: "hint", label: `Trag (${gameName("imposter")})` },
            { value: "forbidden", label: `Zabranjene (${gameName("guess")})` },
          ]}
        />
        <FilterSelect
          name="suggested"
          label="Prijedlozi čekaju"
          all="Svejedno"
          options={[{ value: "hint", label: "Tragovi" }, { value: "forbidden", label: "Zabranjene riječi" }]}
        />
      </Filters>
      <View loaded={words}>
        {(page) =>
          page.results.length === 0 ? (
            <Empty>{filtered ? "Nijedna riječ ne odgovara filtrima." : "Još nema riječi."}</Empty>
          ) : (
            <>
              <table className="a-table">
                <thead>
                  <tr>
                    <th>Riječ</th>
                    <th>Kategorija</th>
                    <th>Tragovi</th>
                    <th>Zabranjene</th>
                    <th className="num">Izvlačenja</th>
                    <th>Aktivna</th>
                  </tr>
                </thead>
                <tbody>
                  {page.results.map((w) => (
                    <tr key={w.id} className={w.active ? undefined : "inactive"}>
                      <td className="a-title-cell">
                        <Link href={`/admin/rijeci/${w.id}`}>{w.text}</Link>
                      </td>
                      <td data-label="Kategorija">{w.category.name}</td>
                      <td data-label="Tragovi">
                        <Counts initial={w.hints.initial} suggested={w.hints.suggested} need={1} />
                      </td>
                      <td data-label="Zabranjene">
                        <Counts initial={w.forbidden.initial} suggested={w.forbidden.suggested} need={FORBIDDEN_NEEDED} />
                      </td>
                      <td data-label="Izvlačenja" className="num">{w.draws}</td>
                      <td data-label="Aktivna">
                        <Switch checked={w.active} label={`Aktivna: ${w.text}`} onChange={(on) => toggle(w, on)} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <Pager count={page.count} noun={["riječ", "riječi", "riječi"]} />
            </>
          )
        }
      </View>
      {adding === "one" && <NewWord categories={categories.data ?? []} onClose={() => setAdding(null)} />}
      {adding === "many" && <BulkWords categories={categories.data ?? []} onClose={() => setAdding(null)} onDone={words.reload} />}
    </>
  )
}

/** "3 +2": the ones in the game, and the suggested ones waiting; warns below what a game needs. */
function Counts({ initial, suggested, need }: { initial: number; suggested: number; need: number }) {
  return (
    <span className="a-counts">
      <Badge tone={initial >= need ? "ok" : "warn"}>{initial}</Badge>
      {suggested > 0 && <Badge tone="accent">+{suggested} čeka</Badge>}
    </span>
  )
}

function CategoryField({ id, categories, value, onChange }: { id: string; categories: AdminCategory[]; value: string; onChange: (v: string) => void }) {
  return (
    <div className="a-field">
      <label htmlFor={id}>Kategorija</label>
      <select id={id} className="a-input" required value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="" disabled>Odaberi kategoriju</option>
        {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
    </div>
  )
}

function NewWord({ categories, onClose }: { categories: AdminCategory[]; onClose: () => void }) {
  const filters = useFilters()
  const router = useRouter()
  const id = useId()
  const [category, setCategory] = useState(filters.get("category"))
  const [text, setText] = useState("")
  return (
    <FormDialog
      title="Nova riječ"
      submit="Dodaj i otvori"
      onClose={onClose}
      onSubmit={async () => {
        const word = await manage.createWord({ category: Number(category), text: text.trim(), active: true })
        router.push(`/admin/rijeci/${word.id}`)
      }}
    >
      <CategoryField id={`${id}c`} categories={categories} value={category} onChange={setCategory} />
      <div className="a-field">
        <label htmlFor={`${id}t`}>Riječ</label>
        <input id={`${id}t`} className="a-input" required value={text} onChange={(e) => setText(e.target.value)} autoFocus />
      </div>
      <p className="a-mute a-small">Tragove i zabranjene riječi dodaješ na stranici riječi.</p>
    </FormDialog>
  )
}

function BulkWords({ categories, onClose, onDone }: { categories: AdminCategory[]; onClose: () => void; onDone: () => void }) {
  const filters = useFilters()
  const { notify } = useAdmin()
  const id = useId()
  const [category, setCategory] = useState(filters.get("category"))
  const [text, setText] = useState("")
  const lines = pastedLines(text)
  return (
    <FormDialog
      title="Dodaj više riječi"
      submit={`Dodaj ${lines.length} ${plural(lines.length, "riječ", "riječi", "riječi")}`}
      onClose={onClose}
      onSubmit={async () => {
        if (lines.length === 0) throw new Error("Upiši barem jednu riječ.")
        const result = await manage.bulkWords(Number(category), lines)
        onDone()
        const skipped = result.skipped.length
        notify(
          `Dodano ${result.created} ${plural(result.created, "riječ", "riječi", "riječi")}.` +
            (skipped ? ` Preskočeno ${skipped} (već postoje): ${result.skipped.slice(0, 5).join(", ")}${skipped > 5 ? "…" : ""}` : ""),
        )
      }}
    >
      <CategoryField id={`${id}c`} categories={categories} value={category} onChange={setCategory} />
      <div className="a-field">
        <label htmlFor={`${id}t`}>Riječi, jedna po retku</label>
        <textarea id={`${id}t`} className="a-input" rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder={"mačka\npas\nkornjača"} autoFocus />
      </div>
      <p className="a-mute a-small">Prazni retci i ponavljanja se preskaču, kao i riječi koje kategorija već ima. Nove riječi su odmah aktivne.</p>
    </FormDialog>
  )
}
