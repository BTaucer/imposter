import { useState } from "react"
import { COPY, Icon } from "@/components/icons"

/** Copies without the clipboard API, which plain-http addresses do not have. */
function copyByHand(text: string): boolean {
  const field = document.createElement("textarea")
  field.value = text
  field.setAttribute("readonly", "")
  field.style.cssText = "position:fixed;opacity:0"
  document.body.append(field)
  field.select()
  try {
    return document.execCommand("copy")
  } catch {
    return false
  } finally {
    field.remove()
  }
}

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return copyByHand(text)
  }
}

/** Sends or copies the invitation link; opening it leads through signing in to this room. */
export function ShareLink({ code }: { code: string }) {
  const [status, setStatus] = useState<"" | "copied" | "failed">("")
  const text = "Uđi u moju sobu za Imposter:"
  const url = () => `${location.origin}/?room=${code}`

  const copyLink = async () => {
    setStatus("")
    setStatus((await copy(url())) ? "copied" : "failed")
  }

  const share = async () => {
    setStatus("")
    if (!navigator.share) {
      // Mostly computers: no list of apps to choose from, so straight to WhatsApp.
      window.open(`https://wa.me/?text=${encodeURIComponent(`${text} ${url()}`)}`, "_blank", "noopener")
      return
    }
    try {
      await navigator.share({ text, url: url() })
    } catch (e) {
      // Closing the share sheet is not a failure.
      if ((e as Error).name !== "AbortError") await copyLink()
    }
  }

  return (
    <>
      <div className="share">
        <button className="btn copy" aria-label="Kopiraj link" title="Kopiraj link" onClick={copyLink}><Icon>{COPY}</Icon></button>
        <button className="btn" onClick={share}>Pošalji link</button>
      </div>
      <p className="share-note" role="status">
        {status === "copied" && "Link je kopiran."}
        {status === "failed" && <>Kopiranje ne radi. Pošalji ovu adresu: <span className="link">{url()}</span></>}
      </p>
    </>
  )
}
