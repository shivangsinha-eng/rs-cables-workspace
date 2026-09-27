import React, { useEffect, useMemo, useState } from 'react'
import { useSearchParams, Link, useNavigate } from 'react-router-dom'
import { Plus, Pencil, Trash2, Eye, BellRing } from 'lucide-react'
import type { RFQ, RFQStatus, RFQOrigin, RFQLine, CreditTerm } from '../data/types'
import { useStore } from '../store'
import { priceForProduct, needsApproval } from '../data/pricing'
import { RFQBadge, inr, fmtDate, EmptyRow, Modal, useCanAct } from '../ui/helpers'
import ProductPicker from '../ui/ProductPicker'

const STATUSES: RFQStatus[] = ['New', 'In Review', 'Sourcing', 'Awaiting Approval', 'Quote Sent', 'Won', 'Lost', 'Rejected']
const ORIGINS: RFQOrigin[] = ['Email', 'Manual', 'Website Form', 'WhatsApp']
const CREDIT_TERMS: CreditTerm[] = ['Advance', 'Net 15', 'Net 30', 'Net 45', 'Net 60']

const blankLine = (): RFQLine => ({
  id: Math.random().toString(36).slice(2, 8),
  sku: '', productName: '', category: '', quantity: '', unit: 'unit',
  listPrice: 0, discountPct: 0, creditAdjPct: 0, relationshipPct: 0,
  unitPrice: 0, purchasePrice: 0, stockOnHand: null,
})

export default function RFQs() {
  const { rfqs, addRFQ, updateRFQ, deleteRFQ, products, settings, logActivity } = useStore()
  const navigate = useNavigate()
  const canAct = useCanAct() // viewers browse the pipeline but never create/edit/delete
  const [searchParams] = useSearchParams()
  const [q, setQ] = useState('')
  const [fStatus, setFStatus] = useState(() => {
    const s = searchParams.get('status')
    return s && ['All', ...STATUSES].includes(s) ? s : 'All'
  })
  const [fOrigin, setFOrigin] = useState('All')
  // Follow-up queue: ?followup=due shows only sent quotes whose follow-up email
  // is due (settings.followUpHours passed, no reply recorded on the thread).
  const [fuOnly, setFuOnly] = useState(false)
  // Dashboard CTAs deep-link with ?status=… (e.g. Awaiting Approval) — stay in sync
  useEffect(() => {
    const s = searchParams.get('status')
    if (s) setFStatus(s)
    const fu = searchParams.get('followup')
    setFuOnly(fu === 'due')
    if (fu === 'due') setFStatus('Quote Sent')
  }, [searchParams])
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<RFQ | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<RFQ | null>(null)

  const [form, setForm] = useState({
    customer: '', contact: '', email: '', territory: '', origin: 'Manual' as RFQOrigin,
    status: 'New' as RFQStatus, creditTerm: 'Advance' as CreditTerm, notes: '',
  })
  const [lines, setLines] = useState<RFQLine[]>([blankLine()])

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase()
    return rfqs.filter(r => {
      if (fuOnly) {
        // follow-up queue: sent, follow-up scheduled, not yet sent, no reply
        if (!(r.status === 'Quote Sent' && r.followUpDueAt && !r.followUpSentAt && !r.customerRepliedAt)) return false
        if (Date.now() <= new Date(r.followUpDueAt).getTime()) return false
      }
      if (fStatus !== 'All' && r.status !== fStatus) return false
      if (fOrigin !== 'All' && r.origin !== fOrigin) return false
      if (!term) return true
      return [r.ref, r.customer, r.contact, r.email, r.territory].some(x => x?.toLowerCase().includes(term))
    })
  }, [rfqs, q, fStatus, fOrigin, fuOnly])

  const openCreate = () => {
    setForm({ customer: '', contact: '', email: '', territory: '', origin: 'Manual', status: 'New', creditTerm: 'Advance', notes: '' })
    setLines([blankLine()])
    setCreating(true)
  }

  const openEdit = (r: RFQ) => {
    setForm({ customer: r.customer, contact: r.contact, email: r.email, territory: r.territory, origin: r.origin, status: r.status, creditTerm: r.creditTerm, notes: r.notes ?? '' })
    setLines(r.lines.map(l => ({ ...l })))
    setEditing(r)
  }

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm(f => ({ ...f, [k]: e.target.value }))

  const setLine = (id: string, k: keyof RFQLine, v: any) =>
    setLines(ls => ls.map(l => (l.id === id ? { ...l, [k]: v } : l)))

  const pickProduct = (lineId: string, p: (typeof products)[number]) => {
    setLines(ls => ls.map(l => {
      if (l.id !== lineId) return l
      const qty = parseFloat(l.quantity) || 0
      const f = priceForProduct(p, qty, settings, form.creditTerm)
      return {
        ...l,
        sku: p.sku, productName: p.name, category: p.category, unit: p.unit,
        listPrice: p.listPrice, purchasePrice: p.acquisitionCost, stockOnHand: p.stock,
        discountPct: f.discountPct, creditAdjPct: f.creditAdjPct, relationshipPct: f.relationshipPct,
        unitPrice: f.unitPrice,
      }
    }))
  }

  const save = () => {
    if (!form.customer.trim()) return
    const cleanLines = lines.filter(l => l.productName.trim()).map(l => ({ ...l, category: l.category || 'Uncategorised' }))
    if (editing) {
      updateRFQ(editing.id, { ...form, lines: cleanLines })
      logActivity('rfq', `RFQ ${editing.ref} edited via list`)
    } else {
      const created = addRFQ({ ...form, lines: cleanLines })
      navigate(`/rfqs/${created.id}`)
      return
    }
    setEditing(null)
  }

  const previewHold = useMemo(() => {
    const clean = lines.filter(l => l.productName.trim())
    return clean.length ? needsApproval(clean.map(l => ({ ...l, unitPrice: l.unitPrice || 0, purchasePrice: l.purchasePrice || 0 })), settings) : null
  }, [lines, settings])

  return (
    <>
      <div className="card">
        <div className="card-head">
          <div className="toolbar" style={{ flex: 1 }}>
            <input className="input" style={{ maxWidth: 280 }} placeholder="Search ref, customer, contact…" value={q} onChange={e => setQ(e.target.value)} />
            <select className="select" value={fStatus} onChange={e => setFStatus(e.target.value)} aria-label="Filter by status">
              <option value="All">Status: All</option>{STATUSES.map(s => <option key={s} value={s}>{`Status: ${s}`}</option>)}
            </select>
            <select className="select" value={fOrigin} onChange={e => setFOrigin(e.target.value)} aria-label="Filter by origin">
              <option value="All">Origin: All</option>{ORIGINS.map(o => <option key={o} value={o}>{`Origin: ${o}`}</option>)}
            </select>
            {fuOnly && <span className="badge amber" style={{ whiteSpace: 'nowrap' }}><BellRing size={11} /> Follow-up queue — awaiting reply past {settings.followUpHours}h</span>}
            <span className="result-count">{filtered.length} of {rfqs.length} RFQs</span>
          </div>
          {canAct && <button className="btn primary" onClick={openCreate}><Plus size={15} /> New RFQ</button>}
        </div>
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Ref</th><th>Customer</th><th>Origin</th><th>Status</th><th className="num">Lines</th>
                <th className="num">Est. value</th><th>Created</th><th style={{ width: 110 }}></th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 && <EmptyRow colSpan={8}>No RFQs match the current filters.</EmptyRow>}
              {filtered.map(r => {
                const val = r.lines.reduce((s, l) => s + l.unitPrice * parseFloat(l.quantity || '0'), 0)
                return (
                  <tr key={r.id} className="row-click" onClick={() => navigate(`/rfqs/${r.id}`)}>
                    <td><Link className="strong" to={`/rfqs/${r.id}`} onClick={e => e.stopPropagation()}>{r.ref}</Link></td>
                    <td>
                      <b>{r.customer}</b>
                      <div className="small muted">{r.contact} · {r.territory}</div>
                    </td>
                    <td><span className="badge outline">{r.origin}</span></td>
                    <td>
                      <RFQBadge s={r.status} />
                      {r.holdReason && r.status === 'Awaiting Approval' && (
                        <div className="small muted" style={{ marginTop: 2, maxWidth: 220 }}>{r.holdReason}</div>
                      )}
                    </td>
                    <td className="num">{r.lines.length}</td>
                    <td className="num strong">{val > 0 ? inr(val) : '—'}</td>
                    <td className="small muted">{fmtDate(r.createdAt)}</td>
                    <td>
                      <div style={{ display: 'flex', gap: 4, justifyContent: 'flex-end' }} onClick={e => e.stopPropagation()}>
                        <button className="x-btn" title={canAct ? 'View & approve' : 'View details'} onClick={() => navigate(`/rfqs/${r.id}`)}><Eye size={14} /></button>
                        {canAct && <button className="x-btn" title="Edit RFQ" onClick={() => openEdit(r)}><Pencil size={14} /></button>}
                        {canAct && <button className="x-btn" title="Delete" onClick={() => setConfirmDelete(r)}><Trash2 size={14} /></button>}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      {(creating || editing) && (
        <Modal
          wide
          title={editing ? `Edit RFQ — ${editing.ref}` : 'New RFQ (manual entry)'}
          onClose={() => { setCreating(false); setEditing(null) }}
          footer={
            <>
              <button className="btn" onClick={() => { setCreating(false); setEditing(null) }}>Cancel</button>
              <button className="btn primary" onClick={save} disabled={!form.customer.trim()}>
                {editing ? 'Save changes' : 'Create RFQ'}
              </button>
            </>
          }
        >
          <div className="field-row">
            <div className="field">
              <label className="label required">Customer</label>
              <input className="input" value={form.customer} onChange={set('customer')} placeholder="e.g. Sun Buildcon" />
            </div>
            <div className="field">
              <label className="label">Contact person</label>
              <input className="input" value={form.contact} onChange={set('contact')} placeholder="e.g. Rakesh Menon" />
            </div>
          </div>
          <div className="field-row">
            <div className="field">
              <label className="label">Email / WhatsApp</label>
              <input className="input" value={form.email} onChange={set('email')} placeholder="buyer@company.in" />
            </div>
            <div className="field">
              <label className="label">Territory</label>
              <input className="input" value={form.territory} onChange={set('territory')} placeholder="e.g. Bengaluru" />
            </div>
          </div>
          <div className="field-row">
            <div className="field">
              <label className="label">Origin</label>
              <select className="select" value={form.origin} onChange={set('origin')}>
                {ORIGINS.map(o => <option key={o}>{o}</option>)}
              </select>
            </div>
            <div className="field">
              <label className="label">Credit term (pricing factor)</label>
              <select className="select" value={form.creditTerm} onChange={set('creditTerm')}>
                {CREDIT_TERMS.map(c => <option key={c}>{c}</option>)}
              </select>
            </div>
          </div>
          <div className="field-row">
            <div className="field">
              <label className="label">Status</label>
              <select className="select" value={form.status} onChange={set('status')}>
                {STATUSES.map(s => <option key={s}>{s}</option>)}
              </select>
            </div>
            <div className="field">
              <label className="label">Notes</label>
              <input className="input" value={form.notes} onChange={set('notes')} placeholder="Internal notes" />
            </div>
          </div>

          <hr className="divider" />
          <div className="spread" style={{ marginBottom: 8 }}>
            <label className="label" style={{ margin: 0 }}>Line items — priced from Inventory</label>
            <button className="btn sm" onClick={() => setLines(ls => [...ls, blankLine()])}><Plus size={13} /> Add line</button>
          </div>
          <div className="tbl-wrap pp-table-host" style={{ border: '1px solid var(--line-soft)', borderRadius: 10 }}>
            <table className="tbl">
              <thead>
                <tr><th>SKU / product</th><th style={{ width: 82 }}>Qty</th><th style={{ width: 78 }}>Unit</th><th style={{ width: 100 }}>List ₹</th><th style={{ width: 100 }}>Quote ₹</th><th style={{ width: 40 }}></th></tr>
              </thead>
              <tbody>
                {lines.map(l => {
                  const match = products.find(p => p.name === l.productName)
                  const margin = l.unitPrice > 0 && l.purchasePrice > 0 ? ((l.unitPrice - l.purchasePrice) / l.unitPrice) * 100 : null
                  return (
                    <tr key={l.id}>
                      <td>
                        <ProductPicker
                          products={products}
                          value={l.productName}
                          onPick={p => pickProduct(l.id, p)}
                          onClear={() => {
                            setLine(l.id, 'productName', '')
                            setLine(l.id, 'sku', '')
                            setLine(l.id, 'stockOnHand', null)
                            setLine(l.id, 'unitPrice', 0)
                          }}
                          onFreeText={name => setLine(l.id, 'productName', name)}
                          placeholder="Pick a SKU or type a custom item"
                        />
                        {match && margin !== null && (
                          <div className="small muted" style={{ marginTop: 2 }}>
                            margin {margin.toFixed(1)}%{margin < settings.pricing.marginHoldThresholdPct ? ' · ⚠ below hold threshold' : ''}
                          </div>
                        )}
                      </td>
                      <td><input className="input" value={l.quantity} onChange={e => setLine(l.id, 'quantity', e.target.value)} placeholder="260" /></td>
                      <td><input className="input" value={l.unit} onChange={e => setLine(l.id, 'unit', e.target.value)} /></td>
                      <td><input className="input" type="number" value={l.listPrice || ''} onChange={e => setLine(l.id, 'listPrice', parseFloat(e.target.value) || 0)} /></td>
                      <td><input className="input" type="number" value={l.unitPrice || ''} onChange={e => setLine(l.id, 'unitPrice', parseFloat(e.target.value) || 0)} /></td>
                      <td><button className="x-btn" onClick={() => setLines(ls => ls.filter(x => x.id !== l.id))}>✕</button></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <p className="small muted" style={{ marginBottom: 0 }}>
            Tip: picking a SKU auto-fills list price, acquisition cost, stock and the smart-priced quote price (slabs, credit term).
            {previewHold && <> <b style={{ color: '#b45309' }}>{previewHold}</b></>}
          </p>
        </Modal>
      )}

      {confirmDelete && (
        <Modal
          title="Delete RFQ"
          onClose={() => setConfirmDelete(null)}
          footer={
            <>
              <button className="btn" onClick={() => setConfirmDelete(null)}>Cancel</button>
              <button className="btn danger" onClick={() => { deleteRFQ(confirmDelete.id); setConfirmDelete(null) }}>Delete RFQ</button>
            </>
          }
        >
          <p style={{ margin: 0, lineHeight: 1.6 }}>
            Delete <b>{confirmDelete.ref}</b> ({confirmDelete.customer}) and its {confirmDelete.lines.length} line item{confirmDelete.lines.length === 1 ? '' : 's'}?
          </p>
        </Modal>
      )}
    </>
  )
}
