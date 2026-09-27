import React, { useEffect, useState } from 'react'
import { Routes, Route, NavLink, Navigate, useLocation } from 'react-router-dom'
import {
  LayoutDashboard, Inbox as InboxIcon, FileText, Package, Truck, MessageCircle,
  Settings as SettingsIcon, LogOut, Bell, ShieldCheck, Menu,
} from 'lucide-react'
import { useStore } from './store'
import { timeAgo } from './ui/helpers'
import type { UserAccount } from './data/types'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import InboxPage from './pages/Inbox'
import WhatsAppPage from './pages/WhatsApp'
import RFQs from './pages/RFQs'
import RFQDetail from './pages/RFQDetail'
import Inventory from './pages/Inventory'
import Vendors from './pages/Vendors'
import SettingsPage from './pages/SettingsPage'

function Sidebar({ mobileOpen, onCloseMobile, user, onLogout }: { mobileOpen: boolean; onCloseMobile: () => void; user: UserAccount; onLogout: () => void }) {
  const { rfqs, emails, products } = useStore()
  const pendingApproval = rfqs.filter(r => r.status === 'Awaiting Approval').length
  const rfqNew = rfqs.filter(r => r.status === 'New').length
  const lowStock = products.filter(p => p.stock <= p.reorderLevel).length
  const botFlagged = emails.filter(e => e.direction === 'inbound' && e.isRFQ && !e.converted && e.channel !== 'WhatsApp').length
  const waFlagged = emails.filter(e => e.direction === 'inbound' && e.isRFQ && !e.converted && e.channel === 'WhatsApp').length

  const item = (to: string, icon: React.ReactNode, label: string, badge?: { n: number; cls?: string }) => (
    <NavLink to={to} className={({ isActive }) => 'sb-item' + (isActive ? ' active' : '')}>
      {icon}
      <span>{label}</span>
      {badge && badge.n > 0 && <span className={`sb-badge ${badge.cls ?? ''}`}>{badge.n}</span>}
    </NavLink>
  )

  return (
    <>
      <div className={`sidebar-backdrop ${mobileOpen ? 'show' : ''}`} onClick={onCloseMobile} />
      <aside className={`sidebar ${mobileOpen ? 'open' : ''}`}>
      <div className="sb-logo">
        <div className="logo-mark">R</div>
        <div className="logo-text">
          <b>RS Cables &amp; Wires</b>
          <span>RFQ Workspace</span>
        </div>
      </div>
      <div className="sb-section">Sprint 1</div>
      <nav className="sb-nav">
        {item('/', <LayoutDashboard size={17} />, 'Dashboard')}
        {item('/inbox', <InboxIcon size={17} />, 'Email & Intake', { n: botFlagged, cls: 'blue' })}
        {item('/whatsapp', <MessageCircle size={17} />, 'WhatsApp', { n: waFlagged, cls: 'blue' })}
        {item('/rfqs', <FileText size={17} />, 'RFQs', { n: pendingApproval })}
        <div className="sb-section" style={{ paddingTop: 8 }}>Operations</div>
        {item('/inventory', <Package size={17} />, 'Inventory', { n: lowStock, cls: lowStock ? '' : 'blue' })}
        {item('/vendors', <Truck size={17} />, 'Vendors')}
        <div className="sb-section" style={{ paddingTop: 8 }}>Admin</div>
        {item('/settings', <SettingsIcon size={17} />, 'Settings')}
      </nav>
      <div className="sb-foot">
        <div className="sb-user">
          <div className="avatar">{user.name.split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase()}</div>
          <div>
            <b>{user.name}</b>
            <span>{user.role} · signed in</span>
          </div>
        </div>
        <button className="btn sm block" style={{ marginTop: 10, width: '100%' }} onClick={onLogout}>
          <LogOut size={13} /> Sign out
        </button>
        <div style={{ marginTop: 10, display: 'flex', alignItems: 'center', gap: 6 }}>
          <ShieldCheck size={13} />
          <span>Quotes gated by approver</span>
        </div>
      </div>
      </aside>
    </>
  )
}

function Topbar({ title, sub, onLogout, onOpenMenu }: { title: string; sub: string; onLogout: () => void; onOpenMenu: () => void }) {
  const { approvals, activity } = useStore()
  const [showNotif, setShowNotif] = useState(false)
  return (
    <header className="topbar">
      <button className="btn ghost sm mobile-topbar-btn" onClick={onOpenMenu} aria-label="Open menu" style={{ marginLeft: -6 }}>
        <Menu size={19} />
      </button>
      <div>
        <h1 className="page-title">{title}</h1>
        <p className="page-sub">{sub}</p>
      </div>
      <div className="topbar-actions">
        <button className="btn ghost sm" style={{ position: 'relative' }} onClick={() => setShowNotif(s => !s)} title="Notifications">
          <Bell size={17} />
          {approvals.length > 0 && (
            <span style={{
              position: 'absolute', top: -2, right: -2, background: '#ef4444', color: '#fff',
              fontSize: 9, fontWeight: 700, borderRadius: 99, minWidth: 15, height: 15,
              display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 3px'
            }}>{approvals.length}</span>
          )}
        </button>
        <button className="btn ghost sm" onClick={onLogout} title="Sign out"><LogOut size={16} /></button>
      </div>
      {showNotif && (
        <div style={{
          position: 'absolute', right: 22, top: 54, width: 320, background: '#fff', border: '1px solid var(--line)',
          borderRadius: 12, boxShadow: 'var(--shadow-lg)', zIndex: 60, padding: 8
        }}>
          <div className="small strong" style={{ padding: '6px 10px' }}>Latest activity</div>
          {activity.slice(0, 4).map(a => (
            <div key={a.id} className="small" style={{ padding: '8px 10px', borderTop: '1px solid var(--line-soft)' }}>
              <div>{a.text}</div>
              <div className="muted" style={{ fontSize: 11 }}>{timeAgo(a.at)}</div>
            </div>
          ))}
        </div>
      )}
    </header>
  )
}

const PAGE_META: Record<string, { title: string; sub: string }> = {
  '/': { title: 'Dashboard', sub: 'Sprint 1 & 2 — intake to approved quote, live picture' },
  '/inbox': { title: 'Email & Intake', sub: 'Sprint 1 — email and website-form enquiries, bot-flagged for RFQ intent' },
  '/whatsapp': { title: 'WhatsApp Business', sub: 'Sprint 1 — WhatsApp intake, auto-scanned and flagged for RFQ intent' },
  '/rfqs': { title: 'RFQs', sub: 'Sprint 1 & 2 — SKU-backed quotes, HITL approval, win/loss' },
  '/inventory': { title: 'Inventory', sub: 'Cable SKUs — list price, acquisition cost, stock on hand' },
  '/vendors': { title: 'Vendors', sub: 'Supply partners, indicative prices and TAT' },
  '/settings': { title: 'Settings', sub: 'SLA, pricing rules, approvals, Gmail connection' },
}

export default function App() {
  const { settings, users } = useStore()
  const [user, setUser] = useState<UserAccount | null>(() => {
    try {
      const raw = sessionStorage.getItem('ac-user')
      if (!raw) return null
      const stored = JSON.parse(raw) as UserAccount
      const u = users.find(x => x.id === stored.id && x.active)
      return u ? { ...u, passwordHash: '' } : null
    } catch { return null }
  })
  const [menuOpen, setMenuOpen] = useState(false)
  const loc = useLocation()

  useEffect(() => {
    if (user) sessionStorage.setItem('ac-user', JSON.stringify(user))
    else sessionStorage.removeItem('ac-user')
  }, [user])

  // close the mobile menu on navigation
  useEffect(() => { setMenuOpen(false) }, [loc.pathname])

  if (!user) return <Login onLogin={u => setUser({ ...u, passwordHash: '' })} />

  const base = loc.pathname
  const meta = PAGE_META[base] ?? { title: 'RFQ Detail', sub: 'Review, approve and send the quote' }

  return (
    <div className="app">
      <Sidebar mobileOpen={menuOpen} onCloseMobile={() => setMenuOpen(false)} user={user} onLogout={() => setUser(null)} />
      <div className="main">
        <Topbar title={meta.title} sub={meta.sub} onLogout={() => setUser(null)} onOpenMenu={() => setMenuOpen(true)} />
        <div className="content">
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/inbox" element={<InboxPage />} />
            <Route path="/whatsapp" element={<WhatsAppPage />} />
            <Route path="/rfqs" element={<RFQs />} />
            <Route path="/rfqs/:id" element={<RFQDetail />} />
            <Route path="/inventory" element={<Inventory />} />
            <Route path="/vendors" element={<Vendors />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </div>
      </div>
    </div>
  )
}
