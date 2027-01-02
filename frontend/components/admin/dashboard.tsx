"use client"

import Link from "next/link"
import { percent, sum } from "@/lib/admin"
import { type GameId, type Stats, manage } from "@/lib/manage-api"
import { BarChart, type Series } from "./bar-chart"
import { GAMES_HREF, gamesOf } from "./games"
import { GAME_IDS, useAdmin, useFilters, useLoad } from "./hooks"
import { Badge, Empty, PageHead, Stat, View } from "./ui"

export const PERIODS = [7, 30, 90]
/** Fixed per game, so a game keeps its colour on every chart. */
export const GAME_COLORS: Record<GameId, string> = {
  imposter: "var(--a-s1)",
  guess: "var(--a-s2)",
  trio: "var(--a-s3)",
}

/** The period of the statistics, kept in `?days=`. */
export function usePeriod() {
  const filters = useFilters()
  const asked = Number(filters.get("days"))
  const days = PERIODS.includes(asked) ? asked : 30
  return { days, set: (d: number) => filters.set({ days: d === 30 ? null : d }) }
}

export function PeriodSwitch() {
  const { days, set } = usePeriod()
  return (
    <div className="a-seg" role="group" aria-label="Razdoblje">
      {PERIODS.map((d) => (
        <button key={d} aria-pressed={d === days} onClick={() => set(d)}>{d} dana</button>
      ))}
    </div>
  )
}

const n = (value: number) => value.toLocaleString("hr-HR")

export function Dashboard() {
  const { days } = usePeriod()
  const stats = useLoad(() => manage.stats(days), String(days))
  return (
    <>
      <PageHead title="Nadzorna ploča" lead={`Zadnjih ${days} dana, uz ukupne brojke.`} actions={<PeriodSwitch />} />
      <View loaded={stats}>{(s) => <Overview stats={s} days={days} />}</View>
    </>
  )
}

function Overview({ stats: s, days }: { stats: Stats; days: number }) {
  const { gameName } = useAdmin()
  const series: Series<GameId>[] = GAME_IDS.map((id) => ({ key: id, label: gameName(id), color: GAME_COLORS[id] }))
  const finished = s.imposter.civilian_wins + s.imposter.imposter_wins
  const todo = [
    { label: "Tragovi na čekanju", value: s.words.hints.suggested, href: "/admin/uljez/tragovi" },
    { label: "Zabranjene na čekanju", value: s.words.forbidden.suggested, href: "/admin/pogadjaj/zabranjene" },
    { label: `Riječi bez traga (${gameName("imposter")})`, value: s.words.without_hint, href: "/admin/rijeci?active=true&missing=hint" },
    { label: `Riječi bez 5 zabranjenih (${gameName("guess")})`, value: s.words.without_forbidden, href: "/admin/rijeci?active=true&missing=forbidden" },
  ]

  return (
    <div className="a-stack">
      <div className="a-tiles">
        <Stat label="Izvlačenja" value={n(s.draws.period)} note={`${n(s.draws.total)} ukupno`} />
        <Stat label="Aktivni igrači" value={n(s.users.active)} note={`od ${n(s.users.total)} korisnika`} href="/admin/korisnici" />
        <Stat label="Novi korisnici" value={n(s.users.new)} note={`${n(s.users.signed_in)} prijavljeno sada`} />
        <Stat label="Riječi u igri" value={n(s.words.active)} note={`od ${n(s.words.words)} · ${s.words.categories} kategorija`} href="/admin/rijeci" />
        <Stat label={`Runde (${gameName("imposter")})`} value={n(s.imposter.rounds)} note={`${n(s.imposter.online_rounds)} online · ${n(s.imposter.games)} igara`} href={gamesOf("imposter")} />
        <Stat label="Pobjede civila" value={percent(s.imposter.civilian_wins, finished)} note={`${n(s.imposter.civilian_wins)} : ${n(s.imposter.imposter_wins)} protiv uljeza`} />
        <Stat label="Online sobe" value={n(s.rooms.open + s.rooms.playing)} note={`${s.rooms.playing} u igri · ${s.rooms.members} igrača`} href="/admin/uljez/sobe" />
        <Stat
          label={`Kartice (${gameName("trio")})`}
          value={n(s.words.trio_cards.active)}
          note={`aktivnih od ${n(s.words.trio_cards.total)}`}
          href="/admin/sveta-trojka/kartice"
        />
        <Stat label="Ocjene riječi" value={`${n(s.feedback.up)} / ${n(s.feedback.down)}`} note="sviđa se / ne sviđa se" href="/admin/uljez/ocjene" />
      </div>

      <section className="a-card">
        <h2>Treba pogledati</h2>
        <ul className="a-todo">
          {todo.map((t) => (
            <li key={t.href}>
              <Link href={t.href}>
                <span>{t.label}</span>
                <Badge tone={t.value > 0 ? "warn" : "ok"}>{n(t.value)}</Badge>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section className="a-card">
        <BarChart title="Izvlačenja po danu i igri" days={s.per_day.map((d) => ({ date: d.date, values: d.draws }))} series={series} />
        <p className="a-mute a-small">
          {GAME_IDS.map((id) => `${gameName(id)} ${n(s.draws.by_game[id])} (${percent(s.draws.by_game[id], s.draws.period)})`).join(" · ")}
        </p>
      </section>

      <section className="a-card">
        <div className="a-card-head">
          <h2>Igre po igri</h2>
          <Link href={GAMES_HREF}>Sve igre</Link>
        </div>
        <div className="a-tiles">
          {GAME_IDS.map((id) => (
            <Stat
              key={id}
              label={gameName(id)}
              value={n(s.games[id])}
              note={`${percent(s.games[id], sum(s.games))} igara u ${days} dana`}
              href={gamesOf(id)}
            />
          ))}
        </div>
        <BarChart title="Započete igre po danu" height={180} days={s.per_day.map((d) => ({ date: d.date, values: d.games }))} series={series} />
      </section>

      <div className="a-two">
        <section className="a-card">
          <BarChart
            title={`Odigrane runde (${gameName("imposter")})`}
            height={160}
            days={s.per_day.map((d) => ({ date: d.date, values: { rounds: d.rounds } }))}
            series={[{ key: "rounds", label: "Runde", color: GAME_COLORS.imposter }]}
          />
        </section>
        <section className="a-card">
          <BarChart
            title="Novi korisnici"
            height={160}
            days={s.per_day.map((d) => ({ date: d.date, values: { new_users: d.new_users } }))}
            series={[{ key: "new_users", label: "Novi", color: "var(--a-s4)" }]}
          />
        </section>
      </div>

      <div className="a-two">
        <section className="a-card">
          <h2>Najviše izvlačene riječi</h2>
          {s.top_words.length === 0 ? (
            <Empty>Nijedna riječ nije izvučena u {days} dana.</Empty>
          ) : (
            <ol className="a-rank">
              {s.top_words.map((w) => (
                <li key={w.id}>
                  <Link href={`/admin/rijeci/${w.id}`}>{w.text}</Link>
                  <small>{w.category}</small>
                  <b>{n(w.draws)}</b>
                </li>
              ))}
            </ol>
          )}
        </section>
        <section className="a-card">
          <h2>Najlošije ocijenjene riječi</h2>
          {s.worst_words.length === 0 ? (
            <Empty>Nema loših ocjena u {days} dana.</Empty>
          ) : (
            <ol className="a-rank">
              {s.worst_words.map((w) => (
                <li key={w.id}>
                  <Link href={`/admin/rijeci/${w.id}`}>{w.text}</Link>
                  <small>{w.category}</small>
                  <b><span className="a-up">+{w.up}</span> <span className="a-down">−{w.down}</span></b>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>

      <LiveRooms />
    </div>
  )
}

function LiveRooms() {
  const rooms = useLoad(
    () => Promise.all([manage.rooms({ status: "playing", page_size: 10 }), manage.rooms({ status: "open", page_size: 10 })]),
    "rooms",
  )
  return (
    <section className="a-card">
      <div className="a-card-head">
        <h2>Otvorene sobe sada</h2>
        <Link href="/admin/uljez/sobe">Sve sobe</Link>
      </div>
      <View loaded={rooms}>
        {([playing, open]) =>
          playing.count + open.count === 0 ? (
            <Empty>Nijedna soba nije otvorena.</Empty>
          ) : (
            <ul className="a-rooms-mini">
              {[...playing.results, ...open.results].map((r) => (
                <li key={r.id}>
                  <code>{r.code}</code>
                  <Badge tone={r.status === "playing" ? "accent" : "plain"}>{r.status === "playing" ? "U igri" : "Otvorena"}</Badge>
                  <span className="a-mute">{r.members.map((m) => m.name).join(", ") || "bez igrača"}</span>
                </li>
              ))}
            </ul>
          )
        }
      </View>
    </section>
  )
}

export function TrioStats() {
  const { days } = usePeriod()
  const { gameName } = useAdmin()
  const stats = useLoad(() => manage.stats(days), String(days))
  const name = gameName("trio")
  return (
    <>
      <PageHead title={name} lead={`${name} igra s karticama od po tri riječi, bez tragova i zabranjenih riječi.`} actions={<PeriodSwitch />} />
      <View loaded={stats}>
        {(s) => (
          <div className="a-stack">
            <div className="a-tiles">
              <Stat label={`Izvlačenja u ${days} dana`} value={n(s.draws.by_game.trio)} note={`${percent(s.draws.by_game.trio, s.draws.period)} svih izvlačenja`} />
              <Stat label="Prosjek po danu" value={(s.draws.by_game.trio / Math.max(1, s.per_day.length)).toLocaleString("hr-HR", { maximumFractionDigits: 1 })} />
              <Stat label="Aktivne kartice" value={n(s.words.trio_cards.active)} note={`od ${n(s.words.trio_cards.total)} kartica`} href="/admin/sveta-trojka/kartice" />
            </div>
            <section className="a-card">
              <BarChart
                title={`Izvlačenja po danu (${name})`}
                days={s.per_day.map((d) => ({ date: d.date, values: { trio: d.draws.trio } }))}
                series={[{ key: "trio", label: name, color: GAME_COLORS.trio }]}
              />
            </section>
          </div>
        )}
      </View>
    </>
  )
}
