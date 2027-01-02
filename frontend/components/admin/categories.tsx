"use client"

import { ArrowDown, ArrowUp, GripVertical, Pencil, Plus, Trash2 } from "lucide-react"
import Link from "next/link"
import { useId, useState } from "react"
import { move, moveTo } from "@/lib/admin"
import type { Role } from "@/lib/api"
import { categoryIcon } from "@/lib/category-icons"
import { type AdminCategory, type CategoryInput, manage } from "@/lib/manage-api"
import { plural } from "@/lib/plural"
import { useAdmin, useLoad, useOptimistic } from "./hooks"
import { Badge, Confirm, Empty, FormDialog, PageHead, Switch, View } from "./ui"

export const ROLE_NAMES: Record<Role, string> = { basic: "Osnovni", premium: "Premium", admin: "Admin" }

export function useRoles() {
  const { meta } = useAdmin()
  return meta?.roles ?? (Object.entries(ROLE_NAMES) as [Role, string][]).map(([value, label]) => ({ value, label }))
}

export function Categories() {
  const categories = useLoad(manage.categories, "categories")
  const [editing, setEditing] = useState<AdminCategory | "new" | null>(null)
  const [deleting, setDeleting] = useState<AdminCategory | null>(null)
  const [dragged, setDragged] = useState<number | null>(null)
  const optimistic = useOptimistic()
  const { notify } = useAdmin()
  const roles = useRoles()
  const roleName = (r: Role) => roles.find((x) => x.value === r)?.label ?? r

  const list = categories.data ?? []
  const setList = (next: AdminCategory[]) => categories.setData(next)

  const reorder = (next: AdminCategory[]) => {
    if (next === list) return
    const before = list
    setList(next)
    optimistic(manage.orderCategories(next.map((c) => c.id)), () => setList(before), "Redoslijed je spremljen.")
  }

  const toggle = (c: AdminCategory, active: boolean) => {
    const before = list
    setList(list.map((x) => (x.id === c.id ? { ...x, active } : x)))
    optimistic(manage.updateCategory(c.id, { active }), () => setList(before))
  }

  return (
    <>
      <PageHead
        title="Kategorije"
        lead="Zajedničke za sve igre. Redoslijed je onaj u igri; povuci ili koristi strelice."
        actions={<button className="a-btn a-primary" onClick={() => setEditing("new")}><Plus size={18} /> Nova kategorija</button>}
      />
      <View loaded={categories}>
        {(all) =>
          all.length === 0 ? (
            <Empty>Još nema kategorija. Dodaj prvu.</Empty>
          ) : (
            <ol className="a-cats">
              {all.map((c, i) => {
                const Icon = categoryIcon(c.icon)
                return (
                  <li
                    key={c.id}
                    className={`a-cat${dragged === i ? " dragging" : ""}${c.active ? "" : " inactive"}`}
                    draggable
                    onDragStart={(e) => (setDragged(i), (e.dataTransfer.effectAllowed = "move"))}
                    onDragEnd={() => setDragged(null)}
                    onDragOver={(e) => {
                      e.preventDefault()
                      if (dragged === null || dragged === i) return
                      // Moves while dragging so the place is visible; saved on drop.
                      categories.setData(moveTo(all, dragged, i))
                      setDragged(i)
                    }}
                    onDrop={(e) => {
                      e.preventDefault()
                      setDragged(null)
                      optimistic(manage.orderCategories(all.map((x) => x.id)), categories.reload, "Redoslijed je spremljen.")
                    }}
                  >
                    <span className="a-grip" aria-hidden><GripVertical size={18} /></span>
                    <span className="a-cat-icon" aria-hidden><Icon size={22} /></span>
                    <span className="a-cat-main">
                      <b>{c.name}</b>
                      <small>
                        <Link href={`/admin/rijeci?category=${c.id}`}>
                          {c.active_word_count} / {c.word_count} {plural(c.word_count, "riječ", "riječi", "riječi")}
                        </Link>
                        {" · "}
                        {c.daily_limit === null ? "bez dnevnog ograničenja" : `${c.daily_limit} na dan`}
                      </small>
                    </span>
                    <Badge tone={c.required_role === "basic" ? "plain" : "accent"}>{roleName(c.required_role)}</Badge>
                    <Switch checked={c.active} label={`Aktivna: ${c.name}`} onChange={(on) => toggle(c, on)} />
                    <span className="a-row-actions">
                      <button className="a-icon-btn" aria-label={`Pomakni gore: ${c.name}`} disabled={i === 0} onClick={() => reorder(move(all, i, -1))}><ArrowUp size={18} /></button>
                      <button className="a-icon-btn" aria-label={`Pomakni dolje: ${c.name}`} disabled={i === all.length - 1} onClick={() => reorder(move(all, i, 1))}><ArrowDown size={18} /></button>
                      <button className="a-icon-btn" aria-label={`Uredi: ${c.name}`} onClick={() => setEditing(c)}><Pencil size={18} /></button>
                      <button className="a-icon-btn a-danger-text" aria-label={`Obriši: ${c.name}`} onClick={() => setDeleting(c)}><Trash2 size={18} /></button>
                    </span>
                  </li>
                )
              })}
            </ol>
          )
        }
      </View>
      {editing && (
        <CategoryDialog
          category={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(saved) => {
            const exists = list.some((c) => c.id === saved.id)
            setList(exists ? list.map((c) => (c.id === saved.id ? saved : c)) : [...list, saved])
            notify(exists ? "Kategorija je spremljena." : "Kategorija je dodana.")
          }}
        />
      )}
      {deleting && (
        <Confirm
          title={`Obrisati „${deleting.name}”?`}
          action="Obriši kategoriju"
          onClose={() => setDeleting(null)}
          onConfirm={async () => {
            await manage.deleteCategory(deleting.id)
            setList(list.filter((c) => c.id !== deleting.id))
            notify("Kategorija je obrisana.")
          }}
        >
          <p>
            S njom se brišu i sve njezine riječi ({deleting.word_count}), s tragovima i zabranjenim riječima. To se ne može vratiti.
            Ako je samo želiš skloniti iz igre, isključi je.
          </p>
        </Confirm>
      )}
    </>
  )
}

function CategoryDialog({ category, onClose, onSaved }: { category: AdminCategory | null; onClose: () => void; onSaved: (c: AdminCategory) => void }) {
  const { meta } = useAdmin()
  const roles = useRoles()
  const id = useId()
  const [form, setForm] = useState<CategoryInput>(
    category
      ? { name: category.name, icon: category.icon, required_role: category.required_role, daily_limit: category.daily_limit, active: category.active }
      : { name: "", icon: meta?.icons[0]?.value ?? "shapes", required_role: "basic", daily_limit: null, active: true },
  )
  const icons = meta?.icons ?? [{ value: form.icon, label: form.icon }]
  const set = (patch: Partial<CategoryInput>) => setForm((f) => ({ ...f, ...patch }))

  return (
    <FormDialog
      title={category ? "Uredi kategoriju" : "Nova kategorija"}
      submit={category ? "Spremi" : "Dodaj"}
      onClose={onClose}
      onSubmit={async () => {
        const input = { ...form, name: form.name.trim() }
        onSaved(category ? await manage.updateCategory(category.id, input) : await manage.createCategory(input))
      }}
    >
      <div className="a-field">
        <label htmlFor={`${id}n`}>Naziv</label>
        <input id={`${id}n`} className="a-input" required maxLength={100} value={form.name} onChange={(e) => set({ name: e.target.value })} autoFocus />
      </div>
      <fieldset className="a-field">
        <legend>Ikona</legend>
        <div className="a-icons">
          {icons.map((icon) => {
            const Icon = categoryIcon(icon.value)
            return (
              <label key={icon.value} title={icon.label}>
                <input type="radio" name={`${id}i`} value={icon.value} checked={form.icon === icon.value} onChange={() => set({ icon: icon.value })} aria-label={icon.label} />
                <Icon size={22} aria-hidden />
              </label>
            )
          })}
        </div>
      </fieldset>
      <div className="a-field-row">
        <div className="a-field">
          <label htmlFor={`${id}r`}>Tko može igrati</label>
          <select id={`${id}r`} className="a-input" value={form.required_role} onChange={(e) => set({ required_role: e.target.value as Role })}>
            {roles.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
        </div>
        <div className="a-field">
          <label htmlFor={`${id}l`}>Riječi na dan</label>
          <input
            id={`${id}l`}
            className="a-input"
            type="number"
            min={1}
            inputMode="numeric"
            placeholder="bez ograničenja"
            value={form.daily_limit ?? ""}
            onChange={(e) => set({ daily_limit: e.target.value === "" ? null : Number(e.target.value) })}
          />
        </div>
      </div>
      <Switch checked={form.active} onChange={(active) => set({ active })} label="Aktivna (vidi se u igri)" showLabel />
    </FormDialog>
  )
}
