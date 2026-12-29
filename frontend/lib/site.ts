import type { Metadata } from "next"

/** The public name of the site. Renaming it is a change of this line. */
export const SITE_NAME = "Imposter"
/** Read when the pages are built: docker-compose.yml passes APP_URL as a build argument. */
export const SITE_URL = (process.env.APP_URL || "http://localhost:3000").replace(/\/+$/, "")
export const RULES_PATH = "/kako-se-igra"

export const HOME_TITLE = "Imposter igra na hrvatskom"
export const HOME_DESCRIPTION =
  "Besplatna Imposter igra riječi na hrvatskom, za 3 do 12 igrača. Igrajte na jednom mobitelu ili online. Svi znaju tajnu riječ, a uljez samo glumi."

/** Everything search engines and link previews need to know about one page. */
export function pageMetadata({ title, description, path }: { title: string; description: string; path: string }): Metadata {
  const images = [{ url: "/opengraph-image.png", width: 1200, height: 630, alt: "Imposter na hrvatskom. Lažeš, buraz!" }]
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { type: "website", locale: "hr_HR", siteName: SITE_NAME, url: path, title, description, images },
    twitter: { card: "summary_large_image", title, description, images },
  }
}
