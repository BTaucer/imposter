import { ClueQueue } from "@/components/admin/clue-queue"

export const metadata = { title: "Tragovi na čekanju" }

export default function Page() {
  return <ClueQueue kind="hints" title="Tragovi na čekanju" lead="Tragove predlažu igrači. Odabrani tragovi ulaze u igru Uljez." />
}
