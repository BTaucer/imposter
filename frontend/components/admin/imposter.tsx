"use client"

import { DoorClosed, ThumbsDown, ThumbsUp, Trash2 } from "lucide-react"
import Link from "next/link"
import { useState } from "react"
import { PAGE_SIZE, formatDateTime, settingsSummary } from "@/lib/admin"
import { type AdminRoom, type Feedback, type RoomStatus, manage } from "@/lib/manage-api"
import { useAdmin, useFilters, useLoad } from "./hooks"
import { Badge, Confirm, Empty, FilterSearch, FilterSelect, Filters, PageHead, Pager, PersonLabel, View } from "./ui"
import { categoryOptions, useCategories } from "./words"

// The pages of Uljez: ratings of words, online rooms. Its stored games are in games.tsx, with the others.

export function FeedbackList() {
  const filters = useFilters()
  const { notify } = useAdmin()
  const categories = useCategories()
  const feedback = useLoad(
    () => manage.feedback({ rating: filters.get("rating"), category: filters.get("category"), q: filters.get("q"), page: filters.page, page_size: PAGE_SIZE }),
    filters.key,
  )
  const [deleting, setDeleting] = useState<Feedback | null>(null)
  return (
    <>
      <PageHead title="Ocjene riječi" lead="Što igrači misle o riječi koju su dobili u Uljezu." />
      <Filters>
        <FilterSearch label="Traži riječ ili komentar" />
        <FilterSelect name="rating" label="Ocjena" options={[{ value: "up", label: "Sviđa se" }, { value: "down", label: "Ne sviđa se" }]} />
        <FilterSelect name="category" label="Kategorija" all="Sve kategorije" options={categoryOptions(categories.data)} />
      </Filters>
      <View loaded={feedback}>
        {(page) =>
          page.results.length === 0 ? (
            <Empty>Nema ocjena.</Empty>
          ) : (
            <>
              <table className="a-table">
                <thead>
                  <tr>
                    <th>Riječ</th>
                    <th>Ocjena</th>
                    <th>Komentar</th>
                    <th>Kategorija</th>
                    <th>Igrač</th>
                    <th>Kada</th>
                    <th><span className="a-sr">Radnje</span></th>
                  </tr>
                </thead>
                <tbody>
                  {page.results.map((f) => (
                    <tr key={f.id}>
                      <td className="a-title-cell">
                        {f.word ? <Link href={`/admin/rijeci/${f.word.id}`}>{f.word.text}</Link> : <span className="a-mute">obrisana riječ</span>}
                      </td>
                      <td data-label="Ocjena">
                        {f.rating === "up" ? (
                          <Badge tone="ok"><ThumbsUp size={14} aria-hidden /> Sviđa se</Badge>
                        ) : (
                          <Badge tone="bad"><ThumbsDown size={14} aria-hidden /> Ne sviđa se</Badge>
                        )}
                      </td>
                      <td data-label="Komentar" className="a-wrap">{f.comment || <span className="a-mute">–</span>}</td>
                      <td data-label="Kategorija">{f.category?.name ?? "–"}</td>
                      <td data-label="Igrač"><PersonLabel person={f.user} /></td>
                      <td data-label="Kada">{formatDateTime(f.created_at)}</td>
                      <td className="a-actions-cell">
                        <button className="a-icon-btn a-danger-text" aria-label="Obriši ocjenu" onClick={() => setDeleting(f)}><Trash2 size={16} /></button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <Pager count={page.count} noun={["ocjena", "ocjene", "ocjena"]} />
            </>
          )
        }
      </View>
      {deleting && (
        <Confirm
          title="Obrisati ocjenu?"
          action="Obriši"
          onClose={() => setDeleting(null)}
          onConfirm={async () => {
            await manage.deleteFeedback(deleting.id)
            feedback.setData((p) => p && { ...p, count: p.count - 1, results: p.results.filter((f) => f.id !== deleting.id) })
            notify("Ocjena je obrisana.")
          }}
        >
          <p>Ocjena riječi „{deleting.word?.text ?? "–"}”{deleting.comment ? `: „${deleting.comment}”` : ""}.</p>
        </Confirm>
      )}
    </>
  )
}

const ROOM_STATUS: Record<RoomStatus, { label: string; tone: "accent" | "plain" | "ok" }> = {
  playing: { label: "U igri", tone: "accent" },
  open: { label: "Otvorena", tone: "ok" },
  closed: { label: "Zatvorena", tone: "plain" },
}

export function RoomsList() {
  const filters = useFilters()
  const { notify } = useAdmin()
  const rooms = useLoad(() => manage.rooms({ status: filters.get("status"), q: filters.get("q"), page: filters.page, page_size: PAGE_SIZE }), filters.key)
  const [closing, setClosing] = useState<AdminRoom | null>(null)
  return (
    <>
      <PageHead title="Online sobe" lead="Sobe Uljeza. Riječ i uloge runde u tijeku se ne prikazuju." actions={<button className="a-btn" onClick={rooms.reload}>Osvježi</button>} />
      <Filters>
        <FilterSearch label="Traži kod ili e-mail domaćina" />
        <FilterSelect name="status" label="Stanje" options={Object.entries(ROOM_STATUS).map(([value, s]) => ({ value, label: s.label }))} />
      </Filters>
      <View loaded={rooms}>
        {(page) =>
          page.results.length === 0 ? (
            <Empty>Nema soba.</Empty>
          ) : (
            <>
              <table className="a-table">
                <thead>
                  <tr>
                    <th>Kod</th>
                    <th>Stanje</th>
                    <th>Domaćin</th>
                    <th>Igrači</th>
                    <th>Postavke</th>
                    <th className="num">Runde</th>
                    <th>Zadnja promjena</th>
                    <th><span className="a-sr">Radnje</span></th>
                  </tr>
                </thead>
                <tbody>
                  {page.results.map((r) => (
                    <tr key={r.id}>
                      <td className="a-title-cell"><code>{r.code}</code></td>
                      <td data-label="Stanje"><Badge tone={ROOM_STATUS[r.status].tone}>{ROOM_STATUS[r.status].label}</Badge></td>
                      <td data-label="Domaćin"><PersonLabel person={r.host} /></td>
                      <td data-label="Igrači">
                        <span className="a-chips">
                          {r.members.length === 0 && <span className="a-mute">–</span>}
                          {r.members.map((m, i) => (
                            <span key={i} className={`a-chip${m.away ? " away" : ""}`} title={m.away ? "Trenutno nije u sobi" : undefined}>
                              {m.name}
                              {m.away && <span className="a-sr"> (nije tu)</span>}
                            </span>
                          ))}
                        </span>
                      </td>
                      <td data-label="Postavke" className="a-wrap a-small">{settingsSummary("imposter", r.settings)}</td>
                      <td data-label="Runde" className="num">{r.rounds}</td>
                      <td data-label="Zadnja promjena">{formatDateTime(r.closed_at ?? r.changed_at)}</td>
                      <td className="a-actions-cell">
                        {r.status !== "closed" && (
                          <button className="a-btn a-small-btn a-danger-text" onClick={() => setClosing(r)}><DoorClosed size={16} /> Zatvori</button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <Pager count={page.count} noun={["soba", "sobe", "soba"]} />
            </>
          )
        }
      </View>
      {closing && (
        <Confirm
          title={`Zatvoriti sobu ${closing.code}?`}
          action="Zatvori sobu"
          onClose={() => setClosing(null)}
          onConfirm={async () => {
            const room = await manage.closeRoom(closing.id)
            rooms.setData((p) => p && { ...p, results: p.results.map((r) => (r.id === room.id ? room : r)) })
            notify(`Soba ${room.code} je zatvorena.`)
          }}
        >
          <p>
            {closing.status === "playing" ? "U sobi je runda u tijeku. " : ""}
            Igrači ({closing.members.length}) izlaze iz sobe, kao kad se soba zatvori zbog neaktivnosti.
          </p>
        </Confirm>
      )}
    </>
  )
}
