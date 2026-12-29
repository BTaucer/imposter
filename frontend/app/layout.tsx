import type { Metadata, Viewport } from "next"
import { Figtree, Lilita_One } from "next/font/google"
import localFont from "next/font/local"
import type { ReactNode } from "react"
import { SITE_NAME, SITE_URL } from "@/lib/site"
import "./globals.css"

const text = Figtree({ subsets: ["latin", "latin-ext"], weight: ["500", "700", "800"], variable: "--font-text" })
const display = Lilita_One({ subsets: ["latin", "latin-ext"], weight: "400", variable: "--font-display" })
// Lilita One has no č ć đ. This file adds just those six letters, built from its own shapes.
const displayCroatian = localFont({
  src: "./fonts/croatian-supplement.woff2",
  variable: "--font-display-croatian",
  adjustFontFallback: false,
  declarations: [{ prop: "unicode-range", value: "U+0106-0107, U+010C-010D, U+0110-0111" }],
})

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  applicationName: SITE_NAME,
  appleWebApp: { capable: true, title: "Imposter", statusBarStyle: "black-translucent" },
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffa9c9" },
    { media: "(prefers-color-scheme: dark)", color: "#33091f" },
  ],
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="hr" className={`${text.variable} ${display.variable} ${displayCroatian.variable}`}>
      <body>{children}</body>
    </html>
  )
}
