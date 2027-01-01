import Link from "next/link"
import { useEffect, useState } from "react"
import { AccountButton, type Auth } from "@/components/account"
import { TabooRulesButton } from "@/components/taboo/rules"
import { CrowdScene } from "@/components/pawn"
import { RULES_PATH } from "@/lib/site"
import { SLOGANS } from "@/lib/slogans"

/** `waiting` while a tap on a play button waits to hear who is signed in. */
type Props = { auth: Auth; waiting: boolean; onPlay: () => void; onPlayOnline: () => void; onPlayTaboo: () => void; onSignIn: () => void; onLogout: () => void }

const MODES = {
  offline: { name: "Offline", note: "Dodajte mobitel ukrug oko stola.", play: "Igraj" },
  online: { name: "Online", note: "Svatko na svom mobitelu.", play: "Igraj online" },
  taboo: { name: "Taboo", note: "Ekipe objašnjavaju riječi, jedan mobitel.", play: "Igraj Taboo" },
}

export function HomeScreen({ auth, waiting, onPlay, onPlayOnline, onPlayTaboo, onSignIn, onLogout }: Props) {
  const [mode, setMode] = useState<keyof typeof MODES>("offline")
  const { note, play } = MODES[mode]
  const start = { offline: onPlay, online: onPlayOnline, taboo: onPlayTaboo }[mode]
  /** Picked in the browser: the page itself is built once, the same for everyone. */
  const [slogan, setSlogan] = useState("")
  useEffect(() => setSlogan(SLOGANS[Math.floor(Math.random() * SLOGANS.length)]), [])
  return (
    <section className="s home">
      <AccountButton auth={auth} onSignIn={onSignIn} onLogout={onLogout} />
      <div className="hero">
        <h1>Imposter</h1>
        <p className="sub w">Nema do hrvatskog Impostera.</p>
        <p className="w slogan">{slogan && <span>{slogan}</span>}</p>
        <div className="scene"><CrowdScene /></div>
      </div>
      <div className="panel accent">
        <div className="w foot">
          <div className="seg" role="group">
            {(Object.keys(MODES) as (keyof typeof MODES)[]).map((key) => (
              <button key={key} aria-pressed={mode === key} onClick={() => setMode(key)}>{MODES[key].name}</button>
            ))}
          </div>
          <p className="note">{note}</p>
          <button className="btn inv" disabled={waiting} onClick={start}>{play}</button>
          {mode === "taboo" ? <TabooRulesButton /> : <Link className="txt" href={RULES_PATH}>Kako se igra</Link>}
        </div>
      </div>
    </section>
  )
}
