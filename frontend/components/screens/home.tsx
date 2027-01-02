import Link from "next/link"
import { type ReactNode, useEffect, useState } from "react"
import { AccountButton, type Auth } from "@/components/account"
import { GuessRulesButton } from "@/components/guess/rules"
import { CrowdScene } from "@/components/pawn"
import { TrioRulesButton } from "@/components/trio/rules"
import { GAMES, type GameInfo, type Opening } from "@/lib/games"
import { SITE_NAME } from "@/lib/site"
import { SLOGANS } from "@/lib/slogans"

/** `waiting` while a tap on a play button waits to hear who is signed in. */
type Props = { auth: Auth; waiting: boolean; onOpen: (opening: Opening) => void; onSignIn: () => void; onLogout: () => void }

/** The rules of the games that have no page for them. */
const RULES_DIALOGS: Record<string, ReactNode> = { guess: <GuessRulesButton />, trio: <TrioRulesButton /> }

/** One game: what it is, its ways to play and its rules. */
function GameCard({ game, waiting, onOpen }: { game: GameInfo; waiting: boolean; onOpen: (opening: Opening) => void }) {
  const titleId = `game-${game.id}`
  return (
    <li>
      <article className="gm" aria-labelledby={titleId}>
        <div className="gm-h">
          <h2 id={titleId}>{game.name}</h2>
          <small>{game.players}</small>
        </div>
        <p>{game.tagline}</p>
        <div className="gm-ways">
          {game.ways.map(({ opens, label }, i) => (
            <button key={opens} className={i ? "btn inv" : "btn"} disabled={waiting} aria-label={`${game.name}: ${label}`} onClick={() => onOpen(opens)}>
              {label}
            </button>
          ))}
        </div>
        {game.rulesPath ? <Link className="txt" href={game.rulesPath}>{`Kako se igra ${game.name}`}</Link> : RULES_DIALOGS[game.id]}
      </article>
    </li>
  )
}

export function HomeScreen({ auth, waiting, onOpen, onSignIn, onLogout }: Props) {
  /** Picked in the browser: the page itself is built once, the same for everyone. */
  const [slogan, setSlogan] = useState("")
  useEffect(() => setSlogan(SLOGANS[Math.floor(Math.random() * SLOGANS.length)]), [])
  return (
    <section className="s home">
      <AccountButton auth={auth} onSignIn={onSignIn} onLogout={onLogout} />
      <div className="hero">
        <h1>{SITE_NAME}</h1>
        <p className="sub w">Nema do hrvatskog Impostera.</p>
        <p className="w slogan">{slogan && <span>{slogan}</span>}</p>
        <div className="scene"><CrowdScene /></div>
      </div>
      <div className="panel accent">
        <div className="w foot">
          <h2 className="sr">Igre</h2>
          <ul className="games">
            {GAMES.map((game) => <GameCard key={game.id} game={game} waiting={waiting} onOpen={onOpen} />)}
          </ul>
        </div>
      </div>
    </section>
  )
}
