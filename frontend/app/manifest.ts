import type { MetadataRoute } from "next"
import { HOME_DESCRIPTION } from "@/lib/site"

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Imposter",
    short_name: "Imposter",
    description: HOME_DESCRIPTION,
    lang: "hr",
    start_url: "/",
    display: "standalone",
    background_color: "#ffa9c9",
    theme_color: "#ffa9c9",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
      { src: "/apple-icon.png", sizes: "180x180", type: "image/png" },
    ],
  }
}
