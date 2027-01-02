import type { Metadata } from "next"
import { type ReactNode, Suspense } from "react"
import { AdminShell } from "@/components/admin/shell"
import { Loading } from "@/components/admin/ui"
import "./admin.css"

export const metadata: Metadata = {
  title: { template: "%s · Administracija", default: "Administracija" },
  robots: { index: false, follow: false },
}

/** The admin replaces Django's: every page is drawn in the browser from /api/manage/. */
export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    // The pages read their filters from the address, which is known only in the browser.
    <Suspense fallback={<div className="adm adm-center"><Loading /></div>}>
      <AdminShell>{children}</AdminShell>
    </Suspense>
  )
}
