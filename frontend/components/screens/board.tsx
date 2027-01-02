import type { Dispatch } from "react"
import { Pawn } from "@/components/pawn"
import { RulesButton } from "@/components/rules"
import { WordFeedback } from "@/components/word-feedback"
import { type Action, type Game, type Round, playerName, shownHints } from "@/lib/game"
import { plural } from "@/lib/plural"
import type { ImposterPoints } from "@/lib/game-settings"
import { type Ballot, type ReasonKey, scoreRound } from "@/lib/scoring"

export type Row = { id: number; name: string; color: number; points: number; gained?: number; imposter?: boolean }

export function Leaderboard({ rows }: { rows: Row[] }) {
  const order = [...rows].sort((a, b) => b.points - a.points)
  return (
    <ol className="lb">
      {order.map((row) => (
        <li key={row.id}>
          <span className="r">{1 + rows.filter((r) => r.points > row.points).length}</span>
          <Pawn color={row.color} />
          <b>
            {row.name}
            {row.imposter && <small>Uljez</small>}
          </b>
          <i>{row.gained ? `+${row.gained}` : ""}</i>
          <span className="p">{row.points}</span>
        </li>
      ))}
    </ol>
  )
}

const rowsOf = (game: Game, round?: Round): Row[] =>
  game.players.map((p, i) => ({
    id: p.color,
    name: playerName(game.players, i),
    color: p.color,
    points: p.points,
    gained: round?.gained[i],
    imposter: round?.imposters.includes(i),
  }))

const REASONS: Record<ReasonKey, string> = {
  hit: "pogođen uljez",
  first: "već prvim glasom",
  allCaught: "svi uljezi uhvaćeni",
  civilOut: "izbačen civil",
  hidden: "neotkriven do kraja",
  word: "pogođena riječ",
}

/** `points` is what each reason was worth; the defaults when not given. */
type ReportProps = { players: { name: string; color: number }[]; imposters: number[]; ballots: Ballot[]; guessed: boolean | null; points?: ImposterPoints }

/** This round's points with a reason for each, and every vote. */
export function RoundReport({ players, imposters, ballots, guessed, points: table }: ReportProps) {
  // A round carried over from an earlier version has no votes to explain.
  if (ballots.some((b) => !b.votes.length)) return null
  const { reasons, points } = scoreRound({ players: players.length, imposters, ballots, guessed }, table)
  const name = (seat: number) => players[seat].name
  const order = players.map((_, i) => i).sort((a, b) => points[b] - points[a])
  return (
    <>
      <div className="blk gains">
        <h2>Bodovi u ovoj rundi</h2>
        <ul>
          {order.map((i) => (
            <li key={i}>
              <Pawn color={players[i].color} mask={imposters.includes(i)} />
              <b>
                {name(i)}
                {imposters.includes(i) && <small> · uljez</small>}
              </b>
              <i>{points[i] ? `+${points[i]}` : "0"}</i>
              {reasons[i].length > 0 && (
                <ul>{reasons[i].map((r, k) => <li key={k}>{`+${r.points} ${REASONS[r.key]}`}</li>)}</ul>
              )}
            </li>
          ))}
        </ul>
      </div>
      <VotesReport players={players} ballots={ballots} />
    </>
  )
}

/** Every vote of the round, ballot by ballot. */
export function VotesReport({ players, ballots }: Pick<ReportProps, "players" | "ballots">) {
  const name = (seat: number) => players[seat].name
  return (
    <details className="blk votes">
      <summary>Tko je za koga glasao</summary>
      {ballots.map((ballot, k) => (
        <div key={k}>
          <h3>{`${k + 1}. glasanje · ispada ${name(ballot.out)}`}</h3>
          <ul>
            {ballot.votes.map((v) => (
              <li key={v.voter}>
                <b>{name(v.voter)}</b>
                {` → ${name(v.target)}`}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </details>
  )
}

type BoardProps = { game: Game; round: Round; dispatch: Dispatch<Action>; error: string; busy: boolean; onNextRound: () => void; onFinish: () => void }

export function BoardScreen({ game, round, dispatch, error, busy, onNextRound, onFinish }: BoardProps) {
  const players = game.players.map((p, i) => ({ name: playerName(game.players, i), color: p.color }))
  return (
    <section className="s">
      <div className="bhead accent">
        <div className="w">
          <div className="crew">{round.imposters.map((i) => <Pawn key={i} color={game.players[i].color} mask />)}</div>
          <h1>{round.skipped ? "Runda je preskočena" : round.winner === "civilians" ? "Civili pobjeđuju" : round.imposters.length === 1 ? "Uljez pobjeđuje" : "Uljezi pobjeđuju"}</h1>
          <p>{`Riječ je bila: ${round.word.text}`}</p>
          <p>{`${round.imposters.length === 1 ? "Uljez" : "Uljezi"}: ${round.imposters.map((i) => playerName(game.players, i)).join(", ")}`}</p>
        </div>
      </div>
      <div className="scr">
        <div className="w">
          {round.word.round_id && (
            <WordFeedback
              key={round.word.round_id}
              word={round.word}
              hints={shownHints(game, round)}
              feedback={round.feedback}
              onChange={(feedback) => dispatch({ type: "feedback", roundId: round.word.round_id, feedback })}
            />
          )}
          {!round.skipped ? (
            <RoundReport players={players} imposters={round.imposters} ballots={round.ballots} guessed={round.guessed} points={game.points} />
          ) : (
            round.ballots.length > 0 && <VotesReport players={players} ballots={round.ballots} />
          )}
          <Leaderboard rows={rowsOf(game, round)} />
          <RulesButton />
        </div>
      </div>
      <div className="w foot">
        {error && <p className="err" role="alert">{error}</p>}
        <button className="btn" disabled={busy} onClick={onNextRound}>Sljedeća runda</button>
        <button className="txt" onClick={onFinish}>Završi igru</button>
      </div>
    </section>
  )
}

export function FinalScreen({ game, dispatch }: { game: Game; dispatch: Dispatch<Action> }) {
  const { players } = game
  const top = Math.max(...players.map((p) => p.points))
  const winners = players.map((_, i) => i).filter((i) => players[i].points === top)
  const names = winners.map((i) => playerName(players, i))
  const title =
    winners.length === players.length
      ? "Svi su izjednačeni"
      : names.length > 1
        ? `Pobjeđuju ${names.slice(0, -1).join(", ")} i ${names.at(-1)}`
        : `Pobjeđuje ${names[0]}`
  return (
    <section className="s">
      <div className="bhead accent">
        <div className="w">
          <div className="crew">{winners.slice(0, 4).map((i) => <Pawn key={i} color={players[i].color} className="pop" />)}</div>
          <h1>{title}</h1>
          <p>{`Nakon ${game.rounds} ${plural(game.rounds, "runde", "runde", "rundi")}`}</p>
        </div>
      </div>
      <div className="scr">
        <div className="w">
          <Leaderboard rows={rowsOf(game)} />
          <RulesButton />
        </div>
      </div>
      <div className="w foot"><button className="btn" onClick={() => dispatch({ type: "reset" })}>Nova igra</button></div>
    </section>
  )
}
