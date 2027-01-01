"use client"

import { useState } from "react"
import { LOGIN_URL, type Role, type User, api } from "@/lib/api"
import { GoogleLogo, Icon, PERSON } from "./icons"
import { Modal } from "./modal"

/** Who is signed in: the user, nobody (`null`), not asked yet, or the server could not be asked. */
export type Auth = User | null | "unknown" | "unreachable"

export const signedInUser = (auth: Auth): User | null => (typeof auth === "string" ? null : auth)

const ROLE_NAMES: Record<Role, string> = { basic: "Osnovni", premium: "Premium", admin: "Admin" }

function GoogleButton() {
  return (
    // A plain link: signing in leaves the app and comes back.
    <a className="google" href={LOGIN_URL}>
      <GoogleLogo />
      Nastavi s Googleom
    </a>
  )
}

/** Asks for signing in, or says that the server cannot be asked who is signed in. */
export function SignInModal({ unreachable, invited, onRetry, onClose }: { unreachable: boolean; invited: boolean; onRetry: () => void; onClose: () => void }) {
  return (
    <Modal title={unreachable ? "Nema veze s poslužiteljem." : "Prijavi se"} onClose={onClose}>
      <p>
        {unreachable ? "Provjeri internet i pokušaj ponovno."
          : invited ? "Imaš pozivnicu za sobu. Nakon prijave domaćin te prima u igru."
            : "Za igru je potrebna prijava. Prijavljuje se samo vlasnik mobitela."}
      </p>
      {unreachable ? <button className="btn" onClick={onRetry}>Pokušaj ponovno</button> : <GoogleButton />}
      <button className="txt" onClick={onClose}>Zatvori</button>
    </Modal>
  )
}

type Props = { auth: Auth; onSignIn: () => void; onLogout: () => void; onPlayTaboo: () => void }

/** The button in the corner of the home screen, hidden until the server has been asked. */
export function AccountButton({ auth, onSignIn, onLogout, onPlayTaboo }: Props) {
  const [open, setOpen] = useState(false)
  const [error, setError] = useState("")
  const user = signedInUser(auth)
  if (auth === "unknown") return null

  const logout = async () => {
    try {
      await api.logout()
      setOpen(false)
      onLogout()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <>
      <button className="account" onClick={() => (user ? setOpen(true) : onSignIn())} aria-label={user ? "Tvoj račun" : undefined}>
        {user?.avatar_url ? (
          // eslint-disable-next-line @next/next/no-img-element -- Google's CDN already serves it small
          <img src={user.avatar_url} alt="" width={34} height={34} referrerPolicy="no-referrer" />
        ) : (
          <Icon size={22}>{PERSON}</Icon>
        )}
        {!user && "Prijava"}
      </button>
      {user && open && (
        <Modal title={user.name || "Tvoj račun"} onClose={() => setOpen(false)}>
          <p>
            {user.email}
            <span className="role">{ROLE_NAMES[user.role]}</span>
          </p>
          {error && <p className="err" role="alert">{error}</p>}
          <button className="btn" onClick={onPlayTaboo}>Igraj Taboo</button>
          <button className="txt" onClick={logout}>Odjavi se</button>
          {/* A plain link: the admin is Django's, outside this app. */}
          {user.role === "admin" && <a className="txt" href="/api/admin/">Administracija</a>}
          <button className="txt" onClick={() => setOpen(false)}>Zatvori</button>
        </Modal>
      )}
    </>
  )
}
