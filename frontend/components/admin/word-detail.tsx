"use client"

import { ArrowLeft, Check, Plus, Trash2, Undo2 } from "lucide-react"
import Link from "next/link"
import { useParams, useRouter } from "next/navigation"
import { useId, useState } from "react"
import { type Clue, type ClueKind, type WordDetail as Word, manage } from "@/lib/manage-api"
import { plural } from "@/lib/plural"
import { useAdmin, useLoad, useOptimistic } from "./hooks"
import { Badge, Confirm, Empty, InlineText, Switch, View } from "./ui"
import { FORBIDDEN_NEEDED, useCategories } from "./words"

export function WordDetail() {
  const id = Number(useParams<{ id: string }>().id)
  const word = useLoad(() => manage.word(id), String(id))
  return (
    <>
      <Link className="a-back" href="/admin/rijeci"><ArrowLeft size={18} /> Sve riječi</Link>
      <View loaded={word}>{(w) => <WordView word={w} setWord={(next) => word.setData(next)} />}</View>
    </>
  )
}

function WordView({ word, setWord }: { word: Word; setWord: (w: Word) => void }) {
  const categories = useCategories()
  const optimistic = useOptimistic()
  const router = useRouter()
  const { notify, gameName } = useAdmin()
  const [deleting, setDeleting] = useState(false)
  const id = useId()

  const change = (patch: Partial<Pick<Word, "text" | "active">> & { category?: number }) => {
    const before = word
    const category = patch.category === undefined ? word.category : (categories.data?.find((c) => c.id === patch.category) ?? word.category)
    setWord({ ...word, ...patch, category })
    optimistic(manage.updateWord(word.id, patch).then(setWord), () => setWord(before), "Spremljeno.")
  }

  return (
    <div className="a-stack">
      <header className="a-word-head">
        <InlineText className="a-word-title" value={word.text} label="Riječ" onSave={(text) => change({ text })} />
        <div className="a-word-meta">
          <div className="a-field a-inline-field">
            <label htmlFor={`${id}c`}>Kategorija</label>
            <select id={`${id}c`} className="a-input" value={word.category.id} onChange={(e) => change({ category: Number(e.target.value) })}>
              {(categories.data ?? [{ id: word.category.id, name: word.category.name }]).map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <Switch checked={word.active} onChange={(active) => change({ active })} label="Aktivna u igrama" showLabel />
          <span className="a-mute">
            {word.draws} {plural(word.draws, "izvlačenje", "izvlačenja", "izvlačenja")}
          </span>
          <Link href={`/admin/uljez/ocjene?q=${encodeURIComponent(word.text)}`} className="a-mute">
            Ocjene: <span className="a-up">+{word.feedback.up}</span> <span className="a-down">−{word.feedback.down}</span>
          </Link>
          <button className="a-btn a-ghost a-danger-text" onClick={() => setDeleting(true)}><Trash2 size={18} /> Obriši riječ</button>
        </div>
      </header>
      <div className="a-two">
        <ClueList
          kind="hints"
          title={`Tragovi (${gameName("imposter")})`}
          note="Uljez dobiva jedan trag u igri s tragovima. Treba barem jedan u igri."
          need={1}
          clues={word.hints}
          setClues={(hints) => setWord({ ...word, hints })}
          word={word.id}
        />
        <ClueList
          kind="forbidden"
          title={`Zabranjene riječi (${gameName("guess")})`}
          note={`Za kartu sa zabranjenim riječima treba ih barem ${FORBIDDEN_NEEDED} u igri.`}
          need={FORBIDDEN_NEEDED}
          clues={word.forbidden}
          setClues={(forbidden) => setWord({ ...word, forbidden })}
          word={word.id}
        />
      </div>
      {deleting && (
        <Confirm
          title={`Obrisati „${word.text}”?`}
          action="Obriši riječ"
          onClose={() => setDeleting(false)}
          onConfirm={async () => {
            await manage.deleteWord(word.id)
            notify("Riječ je obrisana.")
            router.push("/admin/rijeci")
          }}
        >
          <p>Brišu se i njezini tragovi i zabranjene riječi. Ako je samo želiš skloniti iz igre, isključi je.</p>
        </Confirm>
      )}
    </div>
  )
}

function ClueList({ kind, title, note, need, clues, setClues, word }: {
  kind: ClueKind
  title: string
  note: string
  need: number
  clues: Clue[]
  setClues: (c: Clue[]) => void
  word: number
}) {
  const optimistic = useOptimistic()
  const { refreshPending } = useAdmin()
  const [text, setText] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState<Clue | null>(null)
  const id = useId()
  const inGame = clues.filter((c) => c.status === "initial").length
  const sorted = [...clues].sort((a, b) => (a.status === b.status ? a.text.localeCompare(b.text, "hr") : a.status === "suggested" ? -1 : 1))

  const update = (clue: Clue, patch: Partial<Pick<Clue, "text" | "status">>) => {
    const before = clues
    setClues(clues.map((c) => (c.id === clue.id ? { ...c, ...patch } : c)))
    optimistic(manage.updateClue(kind, clue.id, patch), () => setClues(before)).then(() => patch.status && refreshPending())
  }

  const add = async () => {
    const clean = text.trim()
    if (!clean) return
    setBusy(true)
    setError("")
    try {
      const clue = await manage.addClue(kind, word, clean)
      setClues([...clues, clue])
      setText("")
    } catch (e) {
      setError((e as Error).message)
    }
    setBusy(false)
  }

  return (
    <section className="a-card">
      <div className="a-card-head">
        <h2>{title}</h2>
        <Badge tone={inGame >= need ? "ok" : "warn"}>{inGame} u igri</Badge>
      </div>
      <p className="a-mute a-small">{note}</p>
      <form
        className="a-add"
        onSubmit={(e) => {
          e.preventDefault()
          add()
        }}
      >
        <label htmlFor={`${id}a`} className="a-sr">Dodaj</label>
        <input id={`${id}a`} className="a-input" placeholder={kind === "hints" ? "Novi trag" : "Nova zabranjena riječ"} value={text} onChange={(e) => setText(e.target.value)} />
        <button className="a-btn a-primary" disabled={busy || !text.trim()} aria-label="Dodaj"><Plus size={18} /></button>
      </form>
      {error && <p className="a-msg bad" role="alert">{error}</p>}
      {sorted.length === 0 ? (
        <Empty>Još ništa.</Empty>
      ) : (
        <ul className="a-clues">
          {sorted.map((c) => (
            <li key={c.id} className={c.status}>
              <InlineText value={c.text} label={kind === "hints" ? "Trag" : "Zabranjena riječ"} onSave={(t) => update(c, { text: t })} />
              {c.status === "suggested" ? (
                <>
                  <Badge tone="accent">Prijedlog</Badge>
                  <button className="a-btn a-small-btn a-primary" onClick={() => update(c, { status: "initial" })}><Check size={16} /> Koristi</button>
                </>
              ) : (
                <button className="a-icon-btn" title="Vrati u prijedloge" aria-label={`Vrati u prijedloge: ${c.text}`} onClick={() => update(c, { status: "suggested" })}>
                  <Undo2 size={16} />
                </button>
              )}
              <button className="a-icon-btn a-danger-text" aria-label={`Obriši: ${c.text}`} onClick={() => setDeleting(c)}><Trash2 size={16} /></button>
            </li>
          ))}
        </ul>
      )}
      {deleting && (
        <Confirm
          title={`Obrisati „${deleting.text}”?`}
          action="Obriši"
          onClose={() => setDeleting(null)}
          onConfirm={async () => {
            await manage.deleteClue(kind, deleting.id)
            setClues(clues.filter((c) => c.id !== deleting.id))
            if (deleting.status === "suggested") refreshPending()
          }}
        >
          <p>{deleting.status === "suggested" ? "Prijedlog se briše i neće se koristiti." : "Više se neće koristiti u igri."}</p>
        </Confirm>
      )}
    </section>
  )
}
