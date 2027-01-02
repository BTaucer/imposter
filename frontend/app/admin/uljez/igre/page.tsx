import { redirect } from "next/navigation"

// Uljez's stored games moved to the list of all games; old links keep their filters.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(await searchParams)) {
    for (const v of [value ?? []].flat()) params.append(key, v)
  }
  params.set("game", "imposter")
  redirect(`/admin/igre?${params}`)
}
