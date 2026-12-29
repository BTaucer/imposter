import { Game } from "@/components/game"
import { JsonLd } from "@/components/json-ld"
import { HOME_DESCRIPTION, HOME_TITLE, SITE_NAME, SITE_URL, pageMetadata } from "@/lib/site"

export const metadata = pageMetadata({ title: HOME_TITLE, description: HOME_DESCRIPTION, path: "/" })

const STRUCTURED_DATA = {
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "WebSite", "@id": `${SITE_URL}/#website`, url: `${SITE_URL}/`, name: SITE_NAME, inLanguage: "hr" },
    {
      "@type": ["WebApplication", "VideoGame"],
      "@id": `${SITE_URL}/#game`,
      url: `${SITE_URL}/`,
      name: SITE_NAME,
      alternateName: ["Imposter", "Imposter igra na hrvatskom"],
      description: HOME_DESCRIPTION,
      image: `${SITE_URL}/opengraph-image.png`,
      inLanguage: "hr",
      applicationCategory: "GameApplication",
      operatingSystem: "Any",
      browserRequirements: "Requires JavaScript",
      genre: ["Društvena igra", "Igra riječi"],
      playMode: "MultiPlayer",
      numberOfPlayers: { "@type": "QuantitativeValue", minValue: 3, maxValue: 12 },
      offers: { "@type": "Offer", price: 0, priceCurrency: "EUR" },
    },
  ],
}

export default function Page() {
  return (
    <>
      <JsonLd data={STRUCTURED_DATA} />
      <Game />
    </>
  )
}
