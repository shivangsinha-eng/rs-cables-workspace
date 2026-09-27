import React, { useState } from 'react'
import { AlertTriangle, Loader2 } from 'lucide-react'
import { useStore } from '../store'
import type { UserAccount } from '../data/types'
import { getSupaConfig, loginSmart, getSupaSession } from '../data/supabase'

export default function Login({ onLogin }: { onLogin: (user: UserAccount) => void }) {
  const { login, users, applyCloudSnapshot } = useStore()
  const [email, setEmail] = useState('shweta@rscables.in')
  const [pw, setPw] = useState('rs2026')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setErr('')
    if (!email.trim() || !pw) { setErr('Enter your email and password to continue.'); return }
    setBusy(true)
    const run = async () => {
      // Cloud path: Supabase configured → GoTrue auth + pull the workspace snapshot
      if (getSupaConfig()) {
        try {
          const res = await loginSmart(email, pw)
          if (res.error || !res.user) { setErr(res.error ?? 'Sign-in failed.'); setBusy(false); return }
          const session = getSupaSession()
          try { await applyCloudSnapshot(session?.token) } catch { /* offline — local cache keeps working */ }
          const p: any = res.user
          onLogin({
            id: p.id, name: p.name ?? p.email, email: p.email,
            role: p.role, passwordHash: '', active: p.active !== false,
            createdAt: p.created_at ?? new Date().toISOString(),
            ...(p.last_login_at ? { lastLoginAt: p.last_login_at } : {}),
          } as UserAccount)
          setBusy(false)
          return
        } catch (e: any) {
          setErr(String(e?.message ?? e)); setBusy(false); return
        }
      }
      // Local path (no Supabase configured): seeded accounts + localStorage
      setTimeout(() => {
        const res = login(email, pw)
        setBusy(false)
        if (res.ok) onLogin(res.user)
        else setErr(res.error)
      }, 250)
    }
    run()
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
