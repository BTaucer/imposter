import { useState } from "react"
import { BACK, Icon } from "@/components/icons"
import { CrowdScene } from "@/components/pawn"
import { recall, remember } from "@/lib/online-memory"
import { NAME_LENGTH, type Snapshot, cleanCode, firstName } from "@/lib/room"
import { Tap } from "./tap"

const ENDED = { declined: "Zahtjev nije prihvaćen.", removed: "Više nisi u sobi." }

type Props = {
  loading: boolean
  ended: Snapshot["ended"]
  accountName: string
  busy: boolean
  onBack: () => void
  onCreate: (name: string) => void
  onJoin: (code: string, name: string) => void
}

export function Entry({ loading, ended, accountName, busy, onBack, onCreate, onJoin }: Props) {
  const [name, setName] = useState(() => recall("imposter-name") ?? firstName(accountName))
  // From an invitation link; stays filled in if joining by itself did not work.
  const [code, setCode] = useState(() => recall("imposter-invite") ?? "")
  const named = name.trim()

  const go = (enter: (name: string) => void) => {
    remember("imposter-name", named)
    enter(named)
  }

  return (
    <section className="s">
      <header className="w top">
        <button className="ic" aria-label="Natrag" onClick={onBack}><Icon>{BACK}</Icon></button>
        <h1>Online igra</h1>
      </header>
      {loading ? (
        <p className="w" role="status">Učitavanje…</p>
      ) : (
        <div className="scr">
          <div className="w">
            {ended && <p className="blk notice" role="alert">{ENDED[ended]}</p>}
            <form
              className="blk entry"
              onSubmit={(e) => {
                e.preventDefault()
                if (!busy && named && code.length === 4) go((name) => onJoin(code, name))
              }}
            >
              <label htmlFor="room-name">Ime</label>
              <input id="room-name" value={name} maxLength={NAME_LENGTH} autoComplete="off" autoCapitalize="words" onChange={(e) => setName(e.target.value)} />
              <label htmlFor="room-code">Kod sobe</label>
              {/* No maxLength: it would cut a pasted text before the digits are picked out. */}
              <input id="room-code" className="code" value={code} inputMode="numeric" autoComplete="off" enterKeyHint="go" placeholder="0000" onChange={(e) => setCode(cleanCode(e.target.value))} />
              <button className="btn" disabled={busy || !named || code.length !== 4}>Uđi u sobu</button>
            </form>
            <div className="scene-small"><CrowdScene /></div>
          </div>
        </div>
      )}
      {!loading && (
        <div className="w foot">
          {!named && <p className="err">Upiši ime.</p>}
          <Tap className="btn" disabled={busy || !named} onTap={() => go(onCreate)}>Nova soba</Tap>
        </div>
      )}
    </section>
  )
}

export function Waiting({ host, busy, onCancel }: { host: string; busy: boolean; onCancel: () => void }) {
  return (
    <section className="s res">
      <div className="mid w">
        <div className="scene-small"><CrowdScene /></div>
        <h1>{`Čekamo da te ${host} primi.`}</h1>
      </div>
      <div className="w foot">
        <Tap className="btn" disabled={busy} onTap={onCancel}>Odustani</Tap>
      </div>
    </section>
  )
}
