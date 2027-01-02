"use client"

import { ArrowLeft, Trash2 } from "lucide-react"
import Link from "next/link"
import { useParams, useRouter } from "next/navigation"
import { useState } from "react"
import { PAGE_SIZE, formatDateTime, settingGroups, settingsSummary } from "@/lib/admin"
import type { GameId, StoredGame, StoredGameDetail } from "@/lib/manage-api"
import { manage } from "@/lib/manage-api"
import { plural } from "@/lib/plural"
import { GAME_IDS, useAdmin, useFilters, useLoad } from "./hooks"
import { Badge, Confirm, Empty, FilterSearch, FilterSelect, Filters, PageHead, Pager, PersonLabel, View } from "./ui"

// Every game played, of any kind: the list and one game with its settings (and, for Uljez, its rounds).

export const GAMES_HREF = "/admin/igre"
/** The list of one game's games, for the links from that game's pages. */
export const gamesOf = (game: GameId, query = "") => `${GAMES_HREF}?game=${game}${query}`

const MODES = { single_phone: "Jedan mobitel", online: "Online" }
const isGameId = (value: string): value is GameId => (GAME_IDS as string[]).includes(value)

export function GamesList() {
  const filters = useFilters()
  const { gameName } = useAdmin()
  const chosen = filters.get("game")
  const game = isGameId(chosen) ? chosen : null
  const games = useLoad(
    () => manage.games({ game, mode: filters.get("mode"), q: filters.get("q"), page: filters.page, page_size: PAGE_SIZE }),
    filters.key,
  )
  // Players and rounds are kept only for Uljez; the columns are left out when only the others are listed.
  const imposter = game === null || game === "imposter"
  return (
    <>
      <PageHead
        title={game ? `Igre: ${gameName(game)}` : "Igre"}
        lead={game === "imposter" ? "Igre Uljeza s najmanje jednom odigranom rundom." : "Svaka započeta igra, s postavkama s kojima se igrala."}
      />
      <Filters>
        <FilterSearch label={imposter ? "Traži domaćina ili igrača" : "Traži domaćina"} />
        <FilterSelect name="game" label="Igra" all="Sve igre" options={GAME_IDS.map((id) => ({ value: id, label: gameName(id) }))} />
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
                    {!game && <th>Igra</th>}
                    <th>Način</th>
                    <th>Postavke</th>
                    <th>Domaćin</th>
                    {imposter && <th>Igrači</th>}
                    {imposter && <th className="num">Runde</th>}
                  </tr>
                </thead>
                <tbody>
                  {page.results.map((g) => (
                    <tr key={g.id}>
                      <td className="a-title-cell">
                        <Link href={`${GAMES_HREF}/${g.id}`}>{formatDateTime(g.created_at)}</Link>
                      </td>
                      {!game && <td data-label="Igra">{gameName(g.game)}</td>}
                      <td data-label="Način"><GameMode game={g} /></td>
                      <td data-label="Postavke" className="a-wrap a-small">{settingsSummary(g.game, g.settings)}</td>
                      <td data-label="Domaćin"><PersonLabel person={g.host} /></td>
                      {imposter && <td data-label="Igrači" className="a-wrap">{g.players.join(", ") || <span className="a-mute">–</span>}</td>}
                      {imposter && <td data-label="Runde" className="num">{g.game === "imposter" ? g.rounds : <span className="a-mute">–</span>}</td>}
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

const GameMode = ({ game }: { game: Pick<StoredGame, "mode" | "finished_at"> }) => (
  <span className="a-counts">
    <Badge tone={game.mode === "online" ? "accent" : "plain"}>{MODES[game.mode]}</Badge>
    {!game.finished_at && <Badge tone="warn">nije završena</Badge>}
  </span>
)

/** What a game was played with, with Croatian labels; what differs from the default is marked. */
export function SettingsPanel({ game, settings }: { game: GameId; settings: unknown }) {
  const groups = settingGroups(game, settings)
  const changed = groups.flatMap((g) => g.rows).filter((r) => r.changed).length
  return (
    <section className="a-card">
      <div className="a-card-head">
        <h2>Postavke</h2>
        <Badge tone={changed ? "accent" : "plain"}>{changed ? `${changed} ${plural(changed, "promjena", "promjene", "promjena")}` : "zadane"}</Badge>
      </div>
      <div className="a-two">
        {groups.map((group) => (
          <div key={group.title}>
            <h3>{group.title}</h3>
            <dl className="a-dl">
              {group.rows.map((row) => (
                <div key={row.label} className={row.changed ? "a-changed" : undefined}>
                  <dt>{row.label}</dt>
                  <dd>
                    {row.value}
                    {row.changed && <small className="a-mute"> (zadano {row.default})</small>}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
    </section>
  )
}

export function GameDetail() {
  const id = Number(useParams<{ id: string }>().id)
  const game = useLoad(() => manage.game(id), String(id))
  const router = useRouter()
  const { notify, gameName } = useAdmin()
  const [deleting, setDeleting] = useState(false)
  const back = game.data ? gamesOf(game.data.game) : GAMES_HREF
  return (
    <>
      <Link className="a-back" href={back}><ArrowLeft size={18} /> Sve igre</Link>
      <View loaded={game}>
        {(g) => (
          <div className="a-stack">
            <PageHead
              title={`${gameName(g.game)} ${formatDateTime(g.created_at)}`}
              lead={
                <>
                  {g.game === "imposter" && (
                    <>{g.players.length} {plural(g.players.length, "igrač", "igrača", "igrača")} · {g.rounds.length} {plural(g.rounds.length, "runda", "runde", "rundi")} · </>
                  )}
                  domaćin <PersonLabel person={g.host} />
                  {g.finished_at && <> · završena {formatDateTime(g.finished_at)}</>}
                </>
              }
              actions={<button className="a-btn a-ghost a-danger-text" onClick={() => setDeleting(true)}><Trash2 size={18} /> Obriši igru</button>}
            />
            <GameMode game={g} />
            <SettingsPanel game={g.game} settings={g.settings} />
            {g.game === "imposter" ? (
              <ImposterRounds game={g} />
            ) : (
              <p className="a-mute a-small">Za ovu igru sprema se samo zapis o igri: bez ekipa, imena i bodova.</p>
            )}
            {deleting && (
              <Confirm
                title="Obrisati igru?"
                action="Obriši igru"
                onClose={() => setDeleting(false)}
                onConfirm={async () => {
                  await manage.deleteGame(g.id)
                  notify("Igra je obrisana.")
                  router.push(gamesOf(g.game))
                }}
              >
                <p>
                  {g.game === "imposter" ? "Brišu se sve runde i glasanja ove igre; izvlačenja riječi ostaju u statistici." : "Briše se zapis o igri; izvlačenja ostaju u statistici."}
                </p>
              </Confirm>
            )}
          </div>
        )}
      </View>
    </>
  )
}

function ImposterRounds({ game: g }: { game: StoredGameDetail }) {
  return (
    <>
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
    </>
  )
}
