import { useState } from "react"
import { CHECK, Icon, LOCK } from "@/components/icons"
import { Modal } from "@/components/modal"
import type { Category, Role } from "@/lib/api"
import { categoryIcon } from "@/lib/category-icons"
import { MAX_MINUTES, MIN_MINUTES, maxImposters } from "@/lib/game"
import { type ImposterPoints, type Range, SPEC } from "@/lib/game-settings"
import { plural } from "@/lib/plural"

/* The controls of a game's settings, the same on one phone and in an online room. */

export function Stepper({ label, value, min, max, step = 1, disabled, onChange }: { label: string; value: number; min: number; max: number; step?: number; disabled?: boolean; onChange: (v: number) => void }) {
  return (
    <div className="step" role="group" aria-label={label}>
      <button aria-label="−" disabled={disabled || value <= min} onClick={() => onChange(value - step)}>−</button>
      <output>{value}</output>
      <button aria-label="+" disabled={disabled || value >= max} onClick={() => onChange(value + step)}>+</button>
    </div>
  )
}

const ROLE_NOTES: Record<Role, string> = { basic: "Dostupno", premium: "Premium", admin: "Admin" }

function categoryNote(category: Category): string {
  if (category.access === "used_up") return "Sutra opet"
  if (category.access === "locked") return "Premium"
  const left = category.words_left
  // Open without a daily limit: say who the category is for.
  if (left === null) return ROLE_NOTES[category.required_role]
  return `Još ${left} ${plural(left, "riječ", "riječi", "riječi")} danas`
}

function CategoryCard({ category, selected, onClick }: { category: Category; selected: boolean; onClick: () => void }) {
  const open = category.access === "open"
  const CategoryIcon = categoryIcon(category.icon)
  return (
    <button className={`cat ${open ? "" : "lock"}`} aria-pressed={open ? selected : undefined} onClick={onClick}>
      <CategoryIcon size={30} strokeWidth={2.2} aria-hidden="true" />
      <span className="st">{open ? selected && <Icon size={18}>{CHECK}</Icon> : <Icon size={20}>{LOCK}</Icon>}</span>
      <span><b>{category.name}</b><small>{categoryNote(category)}</small></span>
    </button>
  )
}

function ClosedCategoryModal({ category, onClose }: { category: Category; onClose: () => void }) {
  return (
    <Modal title={`${category.name}: zaključano`} onClose={onClose}>
      <p>
        {category.access === "used_up"
          ? "Današnje besplatne riječi iz ove kategorije su odigrane. Nove stižu sutra."
          : "Ovo je premium kategorija. Premium još nije moguće kupiti."}
      </p>
      <button className="btn" onClick={onClose}>U redu</button>
    </Modal>
  )
}

type ImposterProps = {
  players: number
  imposters: number
  hint: boolean
  disabled?: boolean
  onImposters: (count: number) => void
  onHint: () => void
}

export function ImposterSettings({ players, imposters, hint, disabled, onImposters, onHint }: ImposterProps) {
  const max = maxImposters(players)
  return (
    <div className="blk">
      <div className="row">
        <div><h2>Uljezi</h2><p>{`Najviše ${max} za ovaj broj igrača`}</p></div>
        <Stepper label="Uljezi" value={imposters} min={1} max={max} disabled={disabled} onChange={onImposters} />
      </div>
      <div className="row">
        <div><h2>Hint za uljeze</h2><p>Vide jednu povezanu riječ.</p></div>
        <button className="sw" role="switch" aria-checked={hint} aria-label="Hint za uljeze" disabled={disabled} onClick={onHint} />
      </div>
    </div>
  )
}

type TimeLimitProps = {
  timed: boolean
  minutes: number
  disabled?: boolean
  onTimed: () => void
  onMinutes: (minutes: number) => void
}

export function TimeLimitSettings({ timed, minutes, disabled, onTimed, onMinutes }: TimeLimitProps) {
  return (
    <div className="blk">
      <div className="row">
        <div><h2>Vremensko ograničenje</h2><p>Odbrojava vrijeme za raspravu.</p></div>
        <button className="sw" role="switch" aria-checked={timed} aria-label="Vremensko ograničenje" disabled={disabled} onClick={onTimed} />
      </div>
      {timed && (
        <div className="row">
          <h2>Minute</h2>
          <Stepper label="Minute" value={minutes} min={MIN_MINUTES} max={MAX_MINUTES} disabled={disabled} onChange={onMinutes} />
        </div>
      )}
    </div>
  )
}

/** A setting of the scoring: what it is, when it is given, and its allowed values. */
export type PointRow = { id: string; label: string; note: string; range: Range; value: number; onChange: (value: number) => void }

type PointsProps = {
  rows: PointRow[]
  /** Whether any value differs from the default; said while the section is closed. */
  custom: boolean
  disabled?: boolean
  onReset: () => void
}

/** What the game pays, closed until opened: a stepper for each reason, and back to the defaults. */
export function PointsSettings({ rows, custom, disabled, onReset }: PointsProps) {
  return (
    <details className="blk opts">
      <summary>
        <span><b>Bodovanje</b><small>{custom ? "Prilagođeno" : "Zadano"}</small></span>
      </summary>
      {rows.map(({ id, label, note, range, value, onChange }) => (
        <div className="row" key={id}>
          <div><h2>{label}</h2><p>{note}</p></div>
          <Stepper label={label} value={value} min={range.min} max={range.max} step={range.step} disabled={disabled} onChange={onChange} />
        </div>
      ))}
      <button className="txt" disabled={disabled || !custom} onClick={onReset}>Vrati zadano</button>
    </details>
  )
}

const IMPOSTER_REASONS: [keyof ImposterPoints, string, string][] = [
  ["hit", "Glas za uljeza", "Civil koji je glasao za uljeza, u bilo kojem glasanju."],
  ["first", "Prvi glas za uljeza", "Još toliko civilu koji je za uljeza glasao već u prvom glasanju."],
  ["allCaught", "Svi uljezi otkriveni", "Svakom civilu, i izbačenom, kad su uhvaćeni svi uljezi."],
  ["civilOut", "Uljez preživi glasanje", "Izbačen je civil, a uljez ostaje u igri. Najviše dvaput u rundi."],
  ["hidden", "Uljez ostane skriven", "Uljez kojeg nitko nije otkrio do kraja runde."],
  ["word", "Uljez pogodi riječ", "Jedini uljez, kad ga uhvate, pogodi riječ."],
]

/** The scoring of Uljez, the same on one phone and in an online room. */
export const imposterPointRows = (points: ImposterPoints, onChange: (reason: keyof ImposterPoints, value: number) => void): PointRow[] =>
  IMPOSTER_REASONS.map(([id, label, note]) => ({ id, label, note, range: SPEC.imposter.points[id], value: points[id], onChange: (value) => onChange(id, value) }))

type PickerProps = {
  categories: Category[] | null
  failed: boolean
  onRetry: () => void
  selected: number[]
  onToggle: (id: number) => void
}

export function CategoryPicker({ categories, failed, onRetry, selected, onToggle }: PickerProps) {
  const [closedCategory, setClosedCategory] = useState<Category | null>(null)
  return (
    <div className="cats">
      <h2>Kategorije</h2>
      {!!categories && categories.length > 1 && <p>Odaberi jednu ili više.</p>}
      {categories ? (
        <div className="grid">
          {categories.map((category) => (
            <CategoryCard
              key={category.id}
              category={category}
              selected={selected.includes(category.id)}
              onClick={() => (category.access === "open" ? onToggle(category.id) : setClosedCategory(category))}
            />
          ))}
        </div>
      ) : failed ? (
        <div className="blk" role="alert">
          <h2>Kategorije se nisu učitale.</h2>
          <button className="add" onClick={onRetry}>Pokušaj ponovno</button>
        </div>
      ) : (
        <p role="status">Učitavanje…</p>
      )}
      {closedCategory && <ClosedCategoryModal category={closedCategory} onClose={() => setClosedCategory(null)} />}
    </div>
  )
}
