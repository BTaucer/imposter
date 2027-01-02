"use client"

import { ArrowLeft, DoorClosed, ThumbsDown, ThumbsUp, Trash2 } from "lucide-react"
import Link from "next/link"
import { useParams, useRouter } from "next/navigation"
import { useState } from "react"
import { PAGE_SIZE, formatDateTime } from "@/lib/admin"
import { type AdminRoom, type Feedback, type RoomStatus, type StoredGame, manage } from "@/lib/manage-api"
import { plural } from "@/lib/plural"
import { useAdmin, useFilters, useLoad } from "./hooks"
import { Badge, Confirm, Empty, FilterSearch, FilterSelect, Filters, PageHead, Pager, PersonLabel, View } from "./ui"
import { categoryOptions, useCategories } from "./words"

// The pages of Uljez: ratings of words, stored games, online rooms.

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

const MODES = { single_phone: "Jedan mobitel", online: "Online" }

export function GamesList() {
  const filters = useFilters()
  const games = useLoad(() => manage.games({ mode: filters.get("mode"), q: filters.get("q"), page: filters.page, page_size: PAGE_SIZE }), filters.key)
  return (
    <>
      <PageHead title="Spremljene igre" lead="Igre Uljeza s najmanje jednom odigranom rundom." />
      <Filters>
        <FilterSearch label="Traži vlasnika ili igrača" />
        <FilterSelect name="mode" label="Način" options={Object.entries(MODES).map(([value, label]) => ({ value, label }))} />
      </Filters>
      <View loaded={games}>
        {(page) =>
          page.results.length === 0 ? (
            <Empty>Nema igara.</Empty>
          ) : (
            <>
              <table className="a-table">
                <thead>
                  <tr>
                    <th>Početak</th>
                    <th>Način</th>
                    <th>Vlasnik</th>
                    <th>Igrači</th>
                    <th className="num">Runde</th>
                  </tr>
                </thead>
                <tbody>
                  {page.results.map((g) => (
                    <tr key={g.id}>
                      <td className="a-title-cell">
                        <Link href={`/admin/uljez/igre/${g.id}`}>{formatDateTime(g.created_at)}</Link>
                      </td>
                      <td data-label="Način"><GameMode game={g} /></td>
                      <td data-label="Vlasnik"><PersonLabel person={g.owner} /></td>
                      <td data-label="Igrači" className="a-wrap">{g.players.join(", ")}</td>
                      <td data-label="Runde" className="num">{g.rounds}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <Pager count={page.count} noun={["igra", "igre", "igara"]} />
            </>
          )
        }
      </View>
    </>
  )
}

const GameMode = ({ game }: { game: StoredGame }) => (
  <span className="a-counts">
    <Badge tone={game.mode === "online" ? "accent" : "plain"}>{MODES[game.mode]}</Badge>
    {game.hints_on && <Badge>s tragovima</Badge>}
    {!game.finished_at && <Badge tone="warn">nije završena</Badge>}
  </span>
)

export function GameDetail() {
  const id = Number(useParams<{ id: string }>().id)
  const game = useLoad(() => manage.game(id), String(id))
  const router = useRouter()
  const { notify } = useAdmin()
  const [deleting, setDeleting] = useState(false)
  return (
    <>
      <Link className="a-back" href="/admin/uljez/igre"><ArrowLeft size={18} /> Sve igre</Link>
      <View loaded={game}>
        {(g) => (
          <div className="a-stack">
            <PageHead
              title={`Igra ${formatDateTime(g.created_at)}`}
              lead={<>{g.players.length} {plural(g.players.length, "igrač", "igrača", "igrača")} · {g.rounds.length} {plural(g.rounds.length, "runda", "runde", "rundi")} · vlasnik <PersonLabel person={g.owner} /></>}
              actions={<button className="a-btn a-ghost a-danger-text" onClick={() => setDeleting(true)}><Trash2 size={18} /> Obriši igru</button>}
            />
            <GameMode game={g} />
            <section className="a-card">
              <h2>Bodovi</h2>
              <ol className="a-rank">
                {g.totals.map((t) => (
                  <li key={t.name}><span>{t.name}</span><b>{t.points}</b></li>
                ))}
              </ol>
            </section>
            {g.rounds.map((r) => (
              <section key={r.number} className="a-card">
                <div className="a-card-head">
                  <h2>Runda {r.number}: {r.word}</h2>
                  <Badge tone={r.winner === "civilians" ? "ok" : "bad"}>{r.winner === "civilians" ? "Pobijedili civili" : "Pobijedili uljezi"}</Badge>
                </div>
                <p>
                  {plural(r.imposters.length, "Uljez", "Uljezi", "Uljezi")}: <b>{r.imposters.join(", ")}</b>
                  {r.word_guessed !== null && <> · riječ {r.word_guessed ? "pogođena" : "nije pogođena"}</>}
                </p>
                {r.ballots.map((b) => (
                  <div key={b.number} className="a-ballot">
                    <h3>Glasanje {b.number}{b.out && <> · ispada <b>{b.out}</b></>}</h3>
                    <ul>
                      {b.votes.map((v) => (
                        <li key={v.voter}>
                          {v.voter} → <b>{v.for || "nitko"}</b>
                          {v.also.length > 0 && <span className="a-mute"> (i {v.also.join(", ")})</span>}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
                <p className="a-mute a-small">Bodovi: {r.points.map((p) => `${p.name} ${p.points > 0 ? "+" : ""}${p.points}`).join(" · ")}</p>
              </section>
            ))}
            {deleting && (
              <Confirm
                title="Obrisati igru?"
                action="Obriši igru"
                onClose={() => setDeleting(false)}
                onConfirm={async () => {
                  await manage.deleteGame(g.id)
                  notify("Igra je obrisana.")
                  router.push("/admin/uljez/igre")
                }}
              >
                <p>Brišu se sve runde i glasanja ove igre; izvlačenja riječi ostaju u statistici.</p>
              </Confirm>
            )}
          </div>
        )}
      </View>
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
