import { ClueQueue } from "@/components/admin/clue-queue"

export const metadata = { title: "Zabranjene riječi na čekanju" }

export default function Page() {
  return <ClueQueue kind="forbidden" title="Zabranjene riječi na čekanju" lead="Prijedlozi zabranjenih riječi za Pogađaj. Karta treba barem pet zabranjenih riječi u igri." />
}
