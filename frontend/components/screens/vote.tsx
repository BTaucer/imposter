import { type Dispatch, type ReactNode, useEffect, useState } from "react"
import { Pawn } from "@/components/pawn"
import { SkipButton } from "@/components/skip"
import { type Action, type Game, type Round, isScored, nextVoter, playerName } from "@/lib/game"
import { plural } from "@/lib/plural"
import { hiddenImposters, leaders, seatsIn, voteCounts } from "@/lib/scoring"
import { useTapGuard } from "@/lib/tap-guard"

type Props = { game: Game; round: Round; dispatch: Dispatch<Action> }

const votesLabel = (n: number) => `${n} ${plural(n, "glas", "glasa", "glasova")}`

/** A player as the lists show them; lists of seats index into an array of these. */
export type Seated = { name: string; color: number }

const seated = (game: Game): Seated[] => game.players.map((p, i) => ({ name: playerName(game.players, i), color: p.color }))

type ChoicesProps = {
  players: Seated[]
  seats: number[]
  chosen: number | null
  onChoose: (seat: number) => void
  note?: (seat: number) => string
}

function Choices({ players, seats, chosen, onChoose, note }: ChoicesProps) {
  return (
    <div className="who">
      {seats.map((i) => {
        const { name, color } = players[i]
        return (
          <button key={i} aria-pressed={i === chosen} onClick={() => onChoose(i)}>
            <Pawn color={color} />
            <span>
              <b className={name.length > 8 ? "long" : undefined}>{name}</b>
              {note && <small>{note(i)}</small>}
            </span>
          </button>
        )
      })}
    </div>
  )
}

/** The phone goes round everyone still in the game; a tie is then settled by the group. */
export function VoteScreen({ game, round, dispatch }: Props) {
  const voter = nextVoter(game.players.length, round)
  if (voter === null) return <Tie game={game} round={round} dispatch={dispatch} />
  // Keyed, so that every voter starts covered.
  return <Voter key={`${round.ballots.length}-${voter}`} game={game} round={round} dispatch={dispatch} voter={voter} />
}

function Voter({ game, round, dispatch, voter }: Props & { voter: number }) {
  const [covered, setCovered] = useState(true)
  return covered ? (
    <HandOver game={game} round={round} dispatch={dispatch} voter={voter} onReady={() => setCovered(false)} />
  ) : (
    <Ballot game={game} round={round} dispatch={dispatch} voter={voter} />
  )
}

/** Covers the list, so that nobody sees the previous vote. */
function HandOver({ game, round, dispatch, voter, onReady }: Props & { voter: number; onReady: () => void }) {
  const guarded = useTapGuard()
  const voters = seatsIn(game.players.length, round.ballots).length
  return (
    <section className="s res">
      <div className="mid w">
        <Pawn color={game.players[voter].color} />
        <h1>{`${playerName(game.players, voter)}, ti glasaš`}</h1>
        <p>Uzmi mobitel i ne pokazuj ekran drugima.</p>
        <p>{`Glasanje ${round.votes.length + 1} od ${voters}`}</p>
      </div>
      <div className="w foot">
        <button className="btn" onClick={guarded(onReady)}>Glasaj</button>
        {/* Only before the first vote: later it would let the others vote again. */}
        {!round.votes.length && (
          <button className="txt" onClick={guarded(() => dispatch({ type: "discuss", now: Date.now() }))}>Natrag na raspravu</button>
        )}
      </div>
    </section>
  )
}

/** One secret vote. It never shows whether the voter is an impostor. */
function Ballot({ game, round, dispatch, voter }: Props & { voter: number }) {
  return (
    <BallotPicker
      players={seated(game)}
      others={seatsIn(game.players.length, round.ballots).filter((i) => i !== voter)}
      lead={`${playerName(game.players, voter)}, odaberi jednu osobu. Glas je tajan.`}
      onConfirm={(target) => dispatch({ type: "castVote", voter, target })}
    />
  )
}

type PickerProps = {
  players: Seated[]
  others: number[]
  lead: string
  busy?: boolean
  onConfirm: (target: number) => void
}

export function BallotPicker({ players, others, lead, busy, onConfirm }: PickerProps) {
  const [target, setTarget] = useState<number | null>(null)

  return (
    <section className="s vote">
      <div className="w mid-w">
        <h1>Tko je uljez?</h1>
        <p className="lead">{lead}</p>
      </div>
      <div className="scr">
        <div className="w mid-w">
          <Choices players={players} seats={others} chosen={target} onChoose={setTarget} />
        </div>
      </div>
      <div className="w foot">
        <button className="btn" disabled={busy || target === null} onClick={() => target !== null && onConfirm(target)}>
          {target === null ? "Odaberi osobu" : `Glasam za: ${players[target].name}`}
        </button>
      </div>
    </section>
  )
}

function Tie({ game, round, dispatch }: Props) {
  const [pick, setPick] = useState<number | null>(null)
  const counts = voteCounts(game.players.length, round.votes)
  return (
    <section className="s vote">
      <div className="w mid-w">
        <h1>Izjednačeno je</h1>
        <p className="lead">Dogovorite se tko ispada.</p>
      </div>
      <div className="scr">
        <div className="w mid-w">
          <Choices players={seated(game)} seats={leaders(game.players.length, round.votes)} chosen={pick} onChoose={setPick} note={(i) => votesLabel(counts[i])} />
        </div>
      </div>
      <div className="w foot">
        <button className="btn" disabled={pick === null} onClick={() => pick !== null && dispatch({ type: "eject", seat: pick })}>
          {pick === null ? "Odaberi igrača" : `Izbaci: ${playerName(game.players, pick)}`}
        </button>
      </div>
    </section>
  )
}

export function ResultScreen({ game, round, dispatch }: Props) {
  const guarded = useTapGuard()
  const ballot = round.ballots[round.ballots.length - 1]
  const accused = ballot.out
  const caught = round.imposters.includes(accused)
  const left = hiddenImposters(round.imposters, round.ballots).length
  const name = playerName(game.players, accused)
  const message = round.winner
    ? round.winner === "civilians" ? (round.imposters.length === 1 ? "Uljez je uhvaćen." : "Svi uljezi su uhvaćeni.") : "Pogrešno, a ostalo je premalo civila za pobjedu."
    : `${caught ? "Bravo!" : "Pogrešno."} Treba uhvatiti još ${left} uljeza.`
  const button = `btn ${caught ? "inv" : ""}`

  return (
    <Outcome
      accused={{ name, color: game.players[accused].color }}
      caught={caught}
      messages={[message, ...(!round.winner && caught ? [`${name}, ne govori riječ${game.hint ? " ni hint" : ""}.`] : [])]}
      players={seated(game)}
      counts={voteCounts(game.players.length, ballot.votes)}
    >
      {round.winner ? (
        <button className={button} onClick={guarded(() => dispatch({ type: "show", screen: isScored(round) ? "board" : "guess" }))}>
          {isScored(round) ? "Pogledaj rezultate" : "Dalje"}
        </button>
      ) : (
        <>
          <button className={button} onClick={guarded(() => dispatch({ type: "vote", now: Date.now() }))}>Glasaj ponovno</button>
          <button className="txt" onClick={guarded(() => dispatch({ type: "discuss", now: Date.now() }))}>Natrag na raspravu</button>
          <SkipButton onSkip={() => dispatch({ type: "skip", now: Date.now() })} />
        </>
      )}
    </Outcome>
  )
}

type OutcomeProps = {
  accused: Seated
  caught: boolean
  messages: string[]
  players: Seated[]
  /** Votes against each seat. */
  counts: number[]
  children: ReactNode
}

/** Who is out and with how many votes; `children` is the footer. */
export function Outcome({ accused, caught, messages, players, counts, children }: OutcomeProps) {
  const voted = players.map((_, i) => i).filter((i) => counts[i]).sort((a, b) => counts[b] - counts[a])

  useEffect(() => {
    navigator.vibrate?.(caught ? [30, 40, 30] : 120)
  }, [])

  return (
    <section className={`s res ${caught ? "accent" : "bad"}`}>
      <div className="scr">
        <div className="mid w" role="status">
          <Pawn color={accused.color} mask={caught} sad className="pop" />
          <h1>{caught ? `${accused.name} je uljez` : `${accused.name} je civil`}</h1>
          {messages.map((message) => <p key={message}>{message}</p>)}
          {voted.length > 0 && (
            <ul className="counts" aria-label="Glasovi">
              {voted.map((i) => (
                <li key={i}>{`${players[i].name}: ${votesLabel(counts[i])}`}</li>
              ))}
            </ul>
          )}
        </div>
      </div>
      <div className="w foot">{children}</div>
    </section>
  )
}
