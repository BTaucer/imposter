import { ThumbsDown, ThumbsUp } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { type DrawnWord, type FeedbackRequest, type Rating, api } from "@/lib/api"
import type { Feedback } from "@/lib/game"

/** The newest request of each round. */
const newest = new Map<string, FeedbackRequest>()
let queue: Promise<unknown> = Promise.resolve()

/**
 * Sends one request at a time, so that the last tap also arrives last.
 * Resolves to false when a later one has replaced this one.
 */
function send(word: DrawnWord, { rating, comment }: { rating: Rating; comment: string }): Promise<boolean> {
  const body = { word: word.id, round_id: word.round_id, rating, comment }
  const isNewest = () => newest.get(body.round_id) === body
  newest.set(body.round_id, body)
  const result = queue.then(async () => {
    if (!isNewest()) return false
    try {
      await api.sendFeedback(body)
    } catch (e) {
      if (isNewest()) throw e
    }
    return isNewest()
  })
  queue = result.catch(() => {})
  return result
}

type Props = { word: DrawnWord; hints: string[]; feedback?: Feedback; onChange: (feedback: Feedback) => void }

export function WordFeedback({ word, hints, feedback, onChange }: Props) {
  const [draft, setDraft] = useState(feedback?.comment ?? "")
  const [error, setError] = useState("")
  const text = draft.trim()
  const thanks = !!feedback?.sent && (feedback.rating === "up" || feedback.comment !== "")

  const deliver = (rating: Rating, comment: string) => {
    const next = { rating, comment, sent: false }
    setError("")
    onChange(next)
    send(word, next).then(
      (current) => current && onChange({ ...next, sent: true }),
      (e: Error) => setError(e.message),
    )
  }
  const rate = (rating: Rating) => {
    if (feedback?.rating !== rating) deliver(rating, "")
    else if (error) deliver(rating, feedback.comment)
  }

  // A reload can interrupt a request.
  useEffect(() => {
    if (feedback && !feedback.sent) deliver(feedback.rating, feedback.comment)
  }, [])

  // Text typed but not sent goes out when the player leaves the board.
  const latest = useRef({ text, feedback })
  latest.current = { text, feedback }
  useEffect(
    () => () => {
      const { text, feedback } = latest.current
      if (feedback?.rating !== "down" || !text || (text === feedback.comment && feedback.sent)) return
      send(word, { rating: "down", comment: text }).catch(() => {})
    },
    [word],
  )

  return (
    <div className="blk fb">
      <h2 id="fb-title">Kakva je bila runda?</h2>
      <p className="pair">{hints.length ? `${word.text} · ${hints.join(", ")}` : word.text}</p>
      <div className="thumbs" role="group" aria-labelledby="fb-title">
        <button aria-label="Dobro" aria-pressed={feedback?.rating === "up"} onClick={() => rate("up")}>
          <ThumbsUp aria-hidden="true" />
        </button>
        <button aria-label="Loše" aria-pressed={feedback?.rating === "down"} onClick={() => rate("down")}>
          <ThumbsDown aria-hidden="true" />
        </button>
      </div>
      {feedback?.rating === "down" && !thanks && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (text) deliver("down", text)
          }}
        >
          <textarea
            value={draft}
            placeholder="Što nije bilo dobro i kako bi to promijenio/la?"
            aria-label="Što nije bilo dobro i kako bi to promijenio/la?"
            maxLength={1000}
            rows={3}
            onChange={(e) => setDraft(e.target.value)}
            onFocus={(e) => {
              const field = e.currentTarget
              // Once the on-screen keyboard is up, the field must still be in sight.
              setTimeout(() => field.scrollIntoView({ block: "start", behavior: "smooth" }), 300)
            }}
          />
          <button className="btn" disabled={!text || (text === feedback.comment && !error)}>Pošalji</button>
        </form>
      )}
      <p className="thanks" role="status">{thanks ? "Hvala!" : ""}</p>
      {error && (
        <div role="alert">
          <p className="err">{error}</p>
          <button className="add" onClick={() => feedback && deliver(feedback.rating, feedback.comment)}>Pokušaj ponovno</button>
        </div>
      )}
    </div>
  )
}
