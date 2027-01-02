"use client"

import { Info, LogOut, Trash2 } from "lucide-react"
import Link from "next/link"
import { useState } from "react"
import { Modal } from "@/components/modal"
import { PAGE_SIZE, formatDate, formatDateTime } from "@/lib/admin"
import type { Role } from "@/lib/api"
import { type AdminUser, type Session, manage } from "@/lib/manage-api"
import { plural } from "@/lib/plural"
import { useRoles } from "./categories"
import { GAME_IDS, useAdmin, useFilters, useLoad, useOptimistic } from "./hooks"
import { Badge, Confirm, Empty, FilterSearch, FilterSelect, Filters, Loading, ErrorBox, PageHead, Pager, PersonLabel, Switch, View } from "./ui"

type Pending = { kind: "delete" | "sign-out"; user: AdminUser }

export function UsersList() {
  const filters = useFilters()
  const roles = useRoles()
  const optimistic = useOptimistic()
  const { user: me, notify } = useAdmin()
  const users = useLoad(
    () => manage.users({ role: filters.get("role"), active: filters.get("active"), q: filters.get("q"), page: filters.page, page_size: PAGE_SIZE }),
    filters.key,
  )
  const [pending, setPending] = useState<Pending | null>(null)
  const [showing, setShowing] = useState<AdminUser | null>(null)
  const isMe = (u: AdminUser) => u.email === me.email

  const change = (u: AdminUser, patch: { role?: Role; is_active?: boolean }) => {
    const put = (value: AdminUser) => users.setData((p) => p && { ...p, results: p.results.map((x) => (x.id === u.id ? value : x)) })
    put({ ...u, ...patch, sessions: patch.is_active === false ? 0 : u.sessions })
    optimistic(manage.updateUser(u.id, patch).then(put), () => put(u), "Spremljeno.")
  }

  return (
    <>
      <PageHead title="Korisnici" lead="Prijavljeni Google računi. Uloga određuje koje kategorije smiju igrati." />
      <Filters>
        <FilterSearch label="Traži e-mail ili ime" />
        <FilterSelect name="role" label="Uloga" options={roles} />
        <FilterSelect name="active" label="Račun" options={[{ value: "true", label: "Aktivan" }, { value: "false", label: "Isključen" }]} />
      </Filters>
      <View loaded={users}>
        {(page) =>
          page.results.length === 0 ? (
            <Empty>Nema korisnika.</Empty>
          ) : (
            <>
              <table className="a-table">
                <thead>
                  <tr>
                    <th>Korisnik</th>
                    <th>Uloga</th>
                    <th>Aktivan</th>
                    <th className="num">Izvlačenja</th>
                    <th className="num">Sesije</th>
                    <th>Zadnja prijava</th>
                    <th><span className="a-sr">Radnje</span></th>
                  </tr>
                </thead>
                <tbody>
                  {page.results.map((u) => (
                    <tr key={u.id} className={u.is_active ? undefined : "inactive"}>
                      <td className="a-title-cell">
                        <span className="a-user">
                          {u.avatar_url ? (
                            // eslint-disable-next-line @next/next/no-img-element -- Google's CDN already serves it small
                            <img src={u.avatar_url} alt="" width={32} height={32} referrerPolicy="no-referrer" />
                          ) : (
                            <span className="a-avatar" aria-hidden>{(u.name || u.email).slice(0, 1).toUpperCase()}</span>
                          )}
                          <PersonLabel person={u} />
                          {isMe(u) && <Badge tone="accent">Ti</Badge>}
                        </span>
                      </td>
                      <td data-label="Uloga">
                        <select
                          className="a-input a-compact"
                          aria-label={`Uloga: ${u.email}`}
                          value={u.role}
                          disabled={isMe(u)}
                          title={isMe(u) ? "Svoju ulogu ne možeš mijenjati." : undefined}
                          onChange={(e) => change(u, { role: e.target.value as Role })}
                        >
                          {roles.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                        </select>
                      </td>
                      <td data-label="Aktivan">
                        <Switch checked={u.is_active} disabled={isMe(u)} label={`Aktivan: ${u.email}`} onChange={(on) => change(u, { is_active: on })} />
                      </td>
                      <td data-label="Izvlačenja" className="num">{u.draws}</td>
                      <td data-label="Sesije" className="num">
                        {u.sessions > 0 ? <Link href={`/admin/korisnici/sesije?user=${u.id}`}>{u.sessions}</Link> : 0}
                      </td>
                      <td data-label="Zadnja prijava">{formatDateTime(u.last_login)}</td>
                      <td className="a-actions-cell">
                        <button className="a-icon-btn" aria-label={`Detalji: ${u.email}`} title="Detalji" onClick={() => setShowing(u)}><Info size={16} /></button>
                        <button className="a-icon-btn" aria-label={`Odjavi sa svih uređaja: ${u.email}`} title="Odjavi sa svih uređaja" disabled={u.sessions === 0} onClick={() => setPending({ kind: "sign-out", user: u })}><LogOut size={16} /></button>
                        <button className="a-icon-btn a-danger-text" aria-label={`Obriši: ${u.email}`} title={isMe(u) ? "Sebe ne možeš obrisati." : "Obriši"} disabled={isMe(u)} onClick={() => setPending({ kind: "delete", user: u })}><Trash2 size={16} /></button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <Pager count={page.count} noun={["korisnik", "korisnika", "korisnika"]} />
            </>
          )
        }
      </View>
      {showing && <UserDetail user={showing} onClose={() => setShowing(null)} />}
      {pending?.kind === "sign-out" && (
        <Confirm
          title="Odjaviti sa svih uređaja?"
          action="Odjavi"
          danger={false}
          onClose={() => setPending(null)}
          onConfirm={async () => {
            const u = pending.user
            const { ended } = await manage.signOutUser(u.id)
            users.setData((p) => p && { ...p, results: p.results.map((x) => (x.id === u.id ? { ...x, sessions: 0 } : x)) })
            notify(`Završeno ${ended} ${plural(ended, "sesija", "sesije", "sesija")}.`)
          }}
        >
          <p>
            {pending.user.email} se mora ponovno prijaviti na svakom uređaju.
            {isMe(pending.user) && " To uključuje i ovaj: odjavit ćeš sebe."}
          </p>
        </Confirm>
      )}
      {pending?.kind === "delete" && (
        <Confirm
          title={`Obrisati ${pending.user.email}?`}
          action="Obriši korisnika"
          onClose={() => setPending(null)}
          onConfirm={async () => {
            const u = pending.user
            await manage.deleteUser(u.id)
            users.setData((p) => p && { ...p, count: p.count - 1, results: p.results.filter((x) => x.id !== u.id) })
            notify("Korisnik je obrisan.")
          }}
        >
          <p>Brišu se račun i igre koje je pokrenuo. Ako se ponovno prijavi, dobiva novi račun. Da ga samo zaustaviš, isključi račun.</p>
        </Confirm>
      )}
    </>
  )
}

function UserDetail({ user, onClose }: { user: AdminUser; onClose: () => void }) {
  const detail = useLoad(() => manage.user(user.id), String(user.id))
  const { gameName } = useAdmin()
  return (
    <Modal title={user.name || user.email} onClose={onClose}>
      <div className="a-dialog">
        {detail.error ? (
          <ErrorBox error={detail.error} onRetry={detail.reload} />
        ) : !detail.data ? (
          <Loading />
        ) : (
          <dl className="a-dl">
            {[
              ["E-mail", detail.data.email],
              ["Račun otvoren", formatDate(detail.data.created_at)],
              ["Zadnja prijava", formatDateTime(detail.data.last_login)],
              ["Igre (Uljez)", <Link key="g" href={`/admin/igre?game=imposter&q=${encodeURIComponent(user.email)}`}>{detail.data.games}</Link>],
              ...GAME_IDS.map((id) => [`Izvlačenja: ${gameName(id)}`, detail.data!.draws_by_game[id]]),
              ["Aktivne sesije", <Link key="s" href={`/admin/korisnici/sesije?user=${user.id}`}>{detail.data.sessions}</Link>],
            ].map(([label, value]) => (
              <div key={String(label)}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        )}
        <div className="a-dialog-actions">
          <button className="a-btn" onClick={onClose}>Zatvori</button>
        </div>
      </div>
    </Modal>
  )
}

export function SessionsList() {
  const filters = useFilters()
  const { notify } = useAdmin()
  const user = filters.get("user")
  const sessions = useLoad(() => manage.sessions({ user, page: filters.page, page_size: PAGE_SIZE }), filters.key)
  const [ending, setEnding] = useState<Session | null>(null)
  const who = sessions.data?.results[0]?.user
  return (
    <>
      <PageHead title="Sesije" lead="Prijave koje još nisu istekle. Završena sesija odjavljuje taj uređaj." />
      {user && (
        <Filters onClear={() => filters.set({ user: null })}>
          <span className="a-mute">Samo korisnik: <b>{who?.email ?? `#${user}`}</b></span>
        </Filters>
      )}
      <View loaded={sessions}>
        {(page) =>
          page.results.length === 0 ? (
            <Empty>Nema aktivnih sesija.</Empty>
          ) : (
            <>
              <table className="a-table">
                <thead>
                  <tr>
                    <th>Korisnik</th>
                    <th>Zadnja aktivnost</th>
                    <th>Istječe</th>
                    <th><span className="a-sr">Radnje</span></th>
                  </tr>
                </thead>
                <tbody>
                  {page.results.map((s) => (
                    <tr key={s.id}>
                      <td className="a-title-cell">
                        <span className="a-user">
                          <Link href={`/admin/korisnici/sesije?user=${s.user.id}`}><PersonLabel person={s.user} /></Link>
                          {s.current && <Badge tone="accent">Ova sesija</Badge>}
                        </span>
                      </td>
                      <td data-label="Zadnja aktivnost">{formatDateTime(s.last_activity)}</td>
                      <td data-label="Istječe">{formatDateTime(s.expires_at)}</td>
                      <td className="a-actions-cell">
                        <button className="a-btn a-small-btn a-danger-text" onClick={() => setEnding(s)}><LogOut size={16} /> Završi</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <Pager count={page.count} noun={["sesija", "sesije", "sesija"]} />
            </>
          )
        }
      </View>
      {ending && (
        <Confirm
          title="Završiti sesiju?"
          action={ending.current ? "Odjavi me" : "Završi sesiju"}
          onClose={() => setEnding(null)}
          onConfirm={async () => {
            await manage.endSession(ending.id)
            if (ending.current) return window.location.assign("/")
            sessions.setData((p) => p && { ...p, count: p.count - 1, results: p.results.filter((x) => x.id !== ending.id) })
            notify("Sesija je završena.")
          }}
        >
          <p>{ending.current ? "Ovo je tvoja sesija: odjavit ćeš se s ovog uređaja." : `${ending.user.email} se mora ponovno prijaviti na tom uređaju.`}</p>
        </Confirm>
      )}
    </>
  )
}
