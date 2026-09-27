import React from 'react'
import type { RFQStatus, UserAccount } from '../data/types'

/**
 * Signed-in user's role from the session (sessionStorage 'ac-user').
 * Viewers are read-only: they can look at everything but never act —
 * no sending/approving quotes, no edits, no deletes, no intake conversions.
 * Approve/send/quote CTAs belong to Sales Executives and Approvers.
 */
export function useCanAct(): boolean {
  try {
    const raw = sessionStorage.getItem('ac-user')
    if (!raw) return true
    const u: Partial<UserAccount> | null = JSON.parse(raw)
    return (u?.role ?? 'Sales Executive') !== 'Viewer'
  } catch { return true }
}

/** Component variant: wraps children in nothing, just applies the rule. */
export function useViewer(): boolean {
  try {
    const raw = sessionStorage.getItem('ac-user')
    if (!raw) return false
    const u: Partial<UserAccount> | null = JSON.parse(raw)
    return (u?.role ?? '') === 'Viewer'
  } catch { return false }
}

export const inr = (n: number) =>
  '₹' + n.toLocaleString('en-IN', { maximumFractionDigits: 0 })

export const inrFull = (n: number) =>
  '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export const fmtDate = (iso?: string) =>
  iso ? new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'

export const fmtDateTime = (iso?: string) =>
  iso
    ? new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
    : '—'

export const timeAgo = (iso?: string) => {
  if (!iso) return '—'
  const diff = Date.now() - new Date(iso).getTime()
  const m = Math.floor(diff / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m}m ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ago`
  const d = Math.floor(h / 24)
  return d === 1 ? 'yesterday' : `${d}d ago`
}

const rfqStatusBadge: Record<RFQStatus, string> = {
  New: 'blue', 'In Review': 'amber', Sourcing: 'violet',
  'Awaiting Approval': 'amber', 'Quote Sent': 'green', Rejected: 'grey',
  Won: 'green', Lost: 'grey',
}
export const RFQBadge = ({ s }: { s: RFQStatus }) => (
  <span className={`badge ${rfqStatusBadge[s] ?? 'grey'}`}>
    <span className="dot" />{s}
  </span>
)

const channelIcon: Record<string, string> = {
  Email: '✉️', WhatsApp: '💬', 'Website Form': '🌐',
}
export const ChannelBadge = ({ s }: { s: string }) => (
  <span className="badge outline" title={`Channel: ${s}`}>{channelIcon[s] ?? '•'} {s}</span>
)

export const StockPill = ({ stock, reorder, unit }: { stock: number; reorder: number; unit: string }) => {
  const cls = stock === 0 ? 'out' : stock <= reorder ? 'low' : 'ok'
  return (
    <span className="stock-pill">
      <span className={`stock-dot ${cls}`} />
      {stock.toLocaleString('en-IN')} {unit}
    </span>
  )
}

export const ConfidenceBar = ({ c, threshold }: { c: number; threshold: number }) => {
  const pct = Math.round(c * 100)
  const cls = c >= threshold ? 'green' : c >= 0.5 ? 'amber' : 'grey'
  return (
    <span className={`badge ${cls}`} title={`Model confidence ${pct}% · threshold ${Math.round(threshold * 100)}%`}>
      {pct}%
    </span>
  )
}

export const EmptyRow = ({ colSpan, children }: { colSpan: number; children: React.ReactNode }) => (
  <tr className="empty-row"><td colSpan={colSpan}>{children}</td></tr>
)

export const Modal = ({
  title, onClose, children, footer, wide,
}: { title: React.ReactNode; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode; wide?: boolean }) => (
  <div className="modal-overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
    <div className={`modal ${wide ? 'wide' : ''}`}>
      <div className="modal-head">
        <h3>{title}</h3>
        <button className="x-btn" onClick={onClose} aria-label="Close">✕</button>
      </div>
      <div className="modal-body">{children}</div>
      {footer && <div className="modal-foot">{footer}</div>}
    </div>
  </div>
)

export const Drawer = ({
  title, subtitle, onClose, children, footer, wide,
}: { title: React.ReactNode; subtitle?: React.ReactNode; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode; wide?: boolean }) => (
  <>
    <div className="drawer-overlay" onClick={onClose} />
    <div className={`drawer ${wide ? 'wide' : ''}`}>
      <div className="drawer-head">
        <div>
          <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>{title}</h3>
          {subtitle && <div className="small muted" style={{ marginTop: 2 }}>{subtitle}</div>}
        </div>
        <button className="x-btn" onClick={onClose} aria-label="Close" style={{ marginLeft: 'auto' }}>✕</button>
      </div>
      <div className="drawer-body">{children}</div>
      {footer && <div className="drawer-foot">{footer}</div>}
    </div>
  </>
)
