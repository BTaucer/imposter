import { redirect } from "next/navigation"

// Stored games moved to /admin/igre.
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  redirect(`/admin/igre/${encodeURIComponent((await params).id)}`)
}
