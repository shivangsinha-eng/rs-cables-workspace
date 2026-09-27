import React, { useState } from 'react'
import { AlertTriangle, Loader2 } from 'lucide-react'
import { useStore } from '../store'
import type { UserAccount } from '../data/types'

export default function Login({ onLogin }: { onLogin: (user: UserAccount) => void }) {
  const { login, users } = useStore()
  const [email, setEmail] = useState('shweta@rscables.in')
  const [pw, setPw] = useState('rs2026')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setErr('')
    if (!email.trim() || !pw) { setErr('Enter your email and password to continue.'); return }
    setBusy(true)
    // tiny delay so the spinner is honest on fast devices
    setTimeout(() => {
      const res = login(email, pw)
      setBusy(false)
      if (res.ok) onLogin(res.user)
      else setErr(res.error)
    }, 250)
  }

  const activeCount = users.filter(u => u.active).length

  return (
    <div className="login-wrap">
      <div className="login-card">
        <div className="login-logo">
          <div className="logo-mark">R</div>
          <div>
            <b>RS Cables &amp; Wires</b>
            <span>RFQ Automation Workspace</span>
          </div>
        </div>
        <p className="login-tag">
          Inventory-backed RFQ intake, smart pricing &amp; human-in-the-loop quote approval.
        </p>
        {err && (
          <div className="login-error" style={{ lineHeight: 1.5 }}>
            <AlertTriangle size={13} /> {err}
          </div>
        )}
        <form onSubmit={submit}>
          <div className="field">
            <label className="label">Work email</label>
            <input className="input" type="email" autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} />
          </div>
          <div className="field">
            <label className="label">Password</label>
            <input className="input" type="password" autoComplete="current-password" value={pw} onChange={e => setPw(e.target.value)} />
          </div>
          <button className="btn primary lg block" type="submit" disabled={busy}>
            {busy ? <><Loader2 size={15} className="spin" /> Signing in…</> : 'Sign in'}
          </button>
        </form>
        <div className="login-hint">
          Accounts are managed in <b>Settings → Users &amp; access</b>. Seeded demo sign-in:
          gaurav@rscables.in (Approver) / shweta@rscables.in (Sales Executive) / ravi@rscables.in (Viewer) — password <b>rs2026</b>.
          ({activeCount} active account{activeCount === 1 ? '' : 's'})
        </div>
        <div className="login-foot">RS Cables &amp; Wires · Versian Advisors build</div>
      </div>
    </div>
  )
}
