"use client"

import { Check, Trash2 } from "lucide-react"
import Link from "next/link"
import { useState } from "react"
import { PAGE_SIZE, formatDateTime } from "@/lib/admin"
import { type ClueKind, type QueuedClue, manage } from "@/lib/manage-api"
import { plural } from "@/lib/plural"
import { useAdmin, useFilters, useLoad, useOptimistic } from "./hooks"
import { Confirm, Empty, FilterSearch, FilterSelect, Filters, InlineText, PageHead, Pager, View } from "./ui"
import { categoryOptions, useCategories } from "./words"

const NOUNS: Record<ClueKind, [string, string, string]> = {
  hints: ["trag", "traga", "tragova"],
  forbidden: ["zabranjena riječ", "zabranjene riječi", "zabranjenih riječi"],
}

/** Suggested hints or forbidden words, to take into the game a few at a time. */
export function ClueQueue({ kind, title, lead }: { kind: ClueKind; title: string; lead: string }) {
  const filters = useFilters()
  const { notify, refreshPending } = useAdmin()
  const optimistic = useOptimistic()
  const categories = useCategories()
  const status = filters.get("status") === "initial" ? "initial" : "suggested"
  const clues = useLoad(
    () => manage.clues(kind, { status, q: filters.get("q"), category: filters.get("category"), page: filters.page, page_size: PAGE_SIZE }),
    `${kind}${filters.key}`,
  )
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [deleting, setDeleting] = useState<QueuedClue[] | null>(null)
  const [busy, setBusy] = useState(false)
  const rows = clues.data?.results ?? []
  const picked = rows.filter((c) => selected.has(c.id))
  const noun = NOUNS[kind]

  const drop = (ids: number[]) => {
    clues.setData((p) => p && { ...p, count: p.count - ids.length, results: p.results.filter((c) => !ids.includes(c.id)) })
    setSelected((s) => new Set([...s].filter((id) => !ids.includes(id))))
  }

  const use = async (items: QueuedClue[]) => {
    setBusy(true)
    try {
      const { updated } = await manage.useClues(kind, items.map((c) => c.id))
      if (status === "suggested") drop(items.map((c) => c.id))
      else clues.reload()
      notify(`U igri: ${updated} ${plural(updated, ...noun)}.`)
      refreshPending()
    } catch (e) {
      notify((e as Error).message, "error")
    }
    setBusy(false)
  }

  const rename = (clue: QueuedClue, text: string) => {
    const put = (value: string) =>
      clues.setData((p) => p && { ...p, results: p.results.map((c) => (c.id === clue.id ? { ...c, text: value } : c)) })
    put(text)
    optimistic(manage.updateClue(kind, clue.id, { text }), () => put(clue.text))
  }

  const toggleAll = (on: boolean) => setSelected(on ? new Set(rows.map((c) => c.id)) : new Set())

  return (
    <>
      <PageHead title={title} lead={lead} />
      <Filters>
        <FilterSearch label="Traži" />
        <FilterSelect name="category" label="Kategorija" all="Sve kategorije" options={categoryOptions(categories.data)} />
        <div className="a-field">
          <span className="a-field-label" id={`${kind}-status`}>Prikaz</span>
          <div className="a-seg" role="group" aria-labelledby={`${kind}-status`}>
            <button aria-pressed={status === "suggested"} onClick={() => filters.set({ status: null })}>Na čekanju</button>
            <button aria-pressed={status === "initial"} onClick={() => filters.set({ status: "initial" })}>U igri</button>
          </div>
        </div>
      </Filters>
      {status === "suggested" && rows.length > 0 && (
        <div className={`a-bulk${picked.length ? " on" : ""}`} role="region" aria-label="Odabrano">
          <label className="a-check">
            <input type="checkbox" checked={picked.length === rows.length} ref={(el) => { if (el) el.indeterminate = picked.length > 0 && picked.length < rows.length }} onChange={(e) => toggleAll(e.target.checked)} />
            <span>{picked.length ? `Odabrano ${picked.length}` : "Odaberi sve"}</span>
          </label>
          <button className="a-btn a-primary" disabled={!picked.length || busy} onClick={() => use(picked)}>
            <Check size={18} /> Koristi u igri
          </button>
          <button className="a-btn a-ghost a-danger-text" disabled={!picked.length || busy} onClick={() => setDeleting(picked)}>
            <Trash2 size={18} /> Obriši
          </button>
        </div>
      )}
      <View loaded={clues}>
        {(page) =>
          page.results.length === 0 ? (
            <Empty>{status === "suggested" ? "Ništa ne čeka. Sve je pregledano." : "Ništa ne odgovara filtrima."}</Empty>
          ) : (
            <>
              <table className="a-table a-selectable">
                <thead>
                  <tr>
                    {status === "suggested" && <th className="a-check-cell"><span className="a-sr">Odabir</span></th>}
                    <th>{kind === "hints" ? "Trag" : "Zabranjena riječ"}</th>
                    <th>Riječ</th>
                    <th>Kategorija</th>
                    <th>Predloženo</th>
                    <th><span className="a-sr">Radnje</span></th>
                  </tr>
                </thead>
                <tbody>
                  {page.results.map((c) => (
                    <tr key={c.id} className={selected.has(c.id) ? "picked" : undefined}>
                      {status === "suggested" && (
                        <td className="a-check-cell">
                          <input
                            type="checkbox"
                            aria-label={`Odaberi: ${c.text}`}
                            checked={selected.has(c.id)}
                            onChange={(e) => setSelected((s) => {
                              const next = new Set(s)
                              if (e.target.checked) next.add(c.id)
                              else next.delete(c.id)
                              return next
                            })}
                          />
                        </td>
                      )}
                      <td className="a-title-cell">
                        <InlineText value={c.text} label={kind === "hints" ? "Trag" : "Zabranjena riječ"} onSave={(t) => rename(c, t)} />
                      </td>
                      <td data-label="Riječ"><Link href={`/admin/rijeci/${c.word.id}`}>{c.word.text}</Link></td>
                      <td data-label="Kategorija">{c.category.name}</td>
                      <td data-label="Predloženo">{formatDateTime(c.created_at)}</td>
                      <td className="a-actions-cell">
                        {status === "suggested" && (
                          <button className="a-btn a-small-btn" disabled={busy} onClick={() => use([c])}><Check size={16} /> Koristi</button>
                        )}
                        <button className="a-icon-btn a-danger-text" aria-label={`Obriši: ${c.text}`} onClick={() => setDeleting([c])}><Trash2 size={16} /></button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <Pager count={page.count} noun={noun} />
            </>
          )
        }
      </View>
      {deleting && (
        <Confirm
          title={deleting.length === 1 ? `Obrisati „${deleting[0].text}”?` : `Obrisati ${deleting.length} ${plural(deleting.length, ...noun)}?`}
          action="Obriši"
          onClose={() => setDeleting(null)}
          onConfirm={async () => {
            const done: number[] = []
            try {
              for (const c of deleting) {
                await manage.deleteClue(kind, c.id)
                done.push(c.id)
              }
            } finally {
              drop(done)
              refreshPending()
            }
          }}
        >
          <p>{deleting.map((c) => c.text).join(", ")}</p>
        </Confirm>
      )}
    </>
  )
}
