import { useState } from "react"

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

export function ShareCode({ code }: { code: string }) {
  const [status, setStatus] = useState<"" | "copied" | "failed">("")
  const text = `Uđi u moju sobu za Imposter. Kod: ${code}`
  const url = () => `${location.origin}/?room=${code}`

  const share = async () => {
    setStatus("")
    if (navigator.share) {
      try {
        await navigator.share({ text, url: url() })
        return
      } catch (e) {
        // Closing the share sheet is not a failure.
        if ((e as Error).name === "AbortError") return
      }
    }
    setStatus((await copy(`${text}\n${url()}`)) ? "copied" : "failed")
  }

  return (
    <>
      <button className="btn" onClick={share}>Pošalji kod</button>
      <p className="share-note" role="status">
        {status === "copied" && "Kopirano. Zalijepi u poruku."}
        {status === "failed" && <>Kopiranje ne radi. Pošalji ovu adresu: <span className="link">{url()}</span></>}
      </p>
    </>
  )
}
