import Link from "next/link"
import { useEffect, useState } from "react"
import { AccountButton, type Auth } from "@/components/account"
import { CrowdScene } from "@/components/pawn"
import { RULES_PATH } from "@/lib/site"
import { SLOGANS } from "@/lib/slogans"

/** `waiting` while a tap on either play button waits to hear who is signed in. */
type Props = { auth: Auth; waiting: boolean; onPlay: () => void; onPlayOnline: () => void; onPlayTaboo: () => void; onSignIn: () => void; onLogout: () => void }

export function HomeScreen({ auth, waiting, onPlay, onPlayOnline, onPlayTaboo, onSignIn, onLogout }: Props) {
  const [online, setOnline] = useState(false)
  /** Picked in the browser: the page itself is built once, the same for everyone. */
  const [slogan, setSlogan] = useState("")
  useEffect(() => setSlogan(SLOGANS[Math.floor(Math.random() * SLOGANS.length)]), [])
  return (
    <section className="s home">
      <AccountButton auth={auth} onSignIn={onSignIn} onLogout={onLogout} onPlayTaboo={onPlayTaboo} />
      <div className="hero">
        <h1>Imposter</h1>
        <p className="sub w">Nema do hrvatskog Impostera.</p>
        <p className="w slogan">{slogan && <span>{slogan}</span>}</p>
        <div className="scene"><CrowdScene /></div>
      </div>
      <div className="panel accent">
        <div className="w foot">
          <div className="seg" role="group">
            <button aria-pressed={!online} onClick={() => setOnline(false)}>Offline</button>
            <button aria-pressed={online} onClick={() => setOnline(true)}>Online</button>
          </div>
          <p className="note">{online ? "Svatko na svom mobitelu." : "Dodajte mobitel ukrug oko stola."}</p>
          <button className="btn inv" disabled={waiting} onClick={online ? onPlayOnline : onPlay}>{online ? "Igraj online" : "Igraj"}</button>
          <Link className="txt" href={RULES_PATH}>Kako se igra</Link>
        </div>
      </div>
    </section>
  )
}
