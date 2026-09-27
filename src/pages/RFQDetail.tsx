import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useParams, Link, useNavigate } from 'react-router-dom'
import {
  ArrowLeft, History, Send, CheckCircle2, XCircle, Plus, Sparkles, FileDown, Mail, MailCheck, Loader2, AlertTriangle,
  Pencil, Undo2, Eye, ClipboardList, FilePlus2, RotateCcw, Trophy, ThumbsDown, Clock, BellRing, RefreshCw, TrendingUp,
} from 'lucide-react'
import type { RFQLine, AuditEvent, CreditTerm } from '../data/types'
import { sessionActor } from '../data/auth'
import { useStore } from '../store'
import { generateDraft, priceForProduct, lineMarginPct, rfqTotal } from '../data/pricing'
import { initGmail, requestToken, sendViaGmail } from '../data/gmail'
import { RFQBadge, inr, fmtDateTime, ConfidenceBar, Modal, useCanAct } from '../ui/helpers'
import ProductPicker from '../ui/ProductPicker'

const WIN_REASONS = ['Best rate', 'Relationship', 'Delivery lead time', 'Stock availability', 'Credit terms']
const LOSS_REASONS = ['Price', 'Lead time', 'Competitor bundled', 'Project delayed', 'No response']

export default function RFQDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const store = useStore()
  const { rfqs, settings } = store
  const products = store.products
  const { updateRFQ, addRFQLine, updateRFQLine, removeRFQLine, logApproval, logActivity, checkThreadReplies, markCustomerReplied } = store

  const rfq = rfqs.find(r => r.id === id)
  const canAct = useCanAct()
  const [draft, setDraft] = useState(rfq?.draftResponse ?? '')
  const [reviewNote, setReviewNote] = useState('')
  const [addingLine, setAddingLine] = useState(false)
  const [newLine, setNewLine] = useState({ productName: '', quantity: '', unit: 'unit' })
  const [sending, setSending] = useState(false)
  const [sendErr, setSendErr] = useState('')
  const [sentVia, setSentVia] = useState<string>('')
  const [outcomeModal, setOutcomeModal] = useState<'Won' | 'Lost' | null>(null)
  const [outcomeReason, setOutcomeReason] = useState('')
  const [outcomeNote, setOutcomeNote] = useState('')
  const [replyChecking, setReplyChecking] = useState(false)
  const [replyMsg, setReplyMsg] = useState('')
  const [fuSending, setFuSending] = useState(false)
  // After a quote is sent the lines lock; “Edit quote” unlocks them for a
  // revision that is re-approved and re-sent on the same email thread.
  const [editing, setEditing] = useState(false)

  const customerHistory = useMemo(() => {
    if (!rfq) return []
    return rfqs.filter(x => x.customer === rfq.customer && x.id !== rfq.id)
  }, [rfq, rfqs])

  const wasSent = rfq?.status === 'Quote Sent'
  const locked = !!rfq && wasSent && !editing

  // Audit trail: log who opened this RFQ (once per mount; suppressed when the
  // same actor already has a fresh Opened entry)
  const openedLoggedFor = useRef<string>('')
  useEffect(() => {
    if (!rfq) return
    if (!canAct) return // viewers browse without writing to the audit trail
    if (openedLoggedFor.current === rfq.id) return
    openedLoggedFor.current = rfq.id
    const trail = rfq.auditTrail ?? []
    const actor = sessionActor().name
    const last = trail[trail.length - 1]
    if (last?.action === 'Opened' && last.actor === actor && Date.now() - new Date(last.at).getTime() < 60_000) return
    updateRFQ(rfq.id, { auditTrail: [...trail, { id: Math.random().toString(36).slice(2, 10), at: new Date().toISOString(), actor, action: 'Opened' }] })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rfq?.id])

  if (!rfq) {
    return (
      <div className="card"><div className="card-body">
        RFQ not found. <Link to="/rfqs">Back to RFQ list</Link>
      </div></div>
    )
  }

  const total = rfqTotal(rfq)
  const canSend = rfq.lines.length > 0 && rfq.lines.every(l => l.unitPrice > 0)
  const threshold = settings.confidenceThreshold

  // SLA (Sprint 1): first response due within N hours of creation
  const slaHours = settings.slaFirstResponseHours ?? 2
  const responded = rfq.respondedAt ?? (rfq.sentAt)
  const slaState: 'met' | 'breached' | 'pending' = responded
    ? (new Date(responded).getTime() - new Date(rfq.createdAt).getTime() <= slaHours * 3600_000 ? 'met' : 'breached')
    : (rfq.firstResponseDueAt && Date.now() > new Date(rfq.firstResponseDueAt).getTime() ? 'breached' : 'pending')

  const repeatCustomer = customerHistory.some(x => x.status === 'Won')

  const genDraft = () => generateDraft(rfq, settings)

  const approveAndSend = async () => {
    const isResend = rfq.status === 'Quote Sent'
    const body = draft.trim() || genDraft()
    const subject = `Quotation ${rfq.ref} — ${rfq.lines.map(l => l.productName).slice(0, 2).join(', ')}${rfq.lines.length > 2 ? ` +${rfq.lines.length - 2} more` : ''}`
    let via = 'simulated channel'
    setSending(true); setSendErr('')
    try {
      // Live email path: when a Gmail client ID is configured, actually send from the connected account.
      // If the RFQ arrived by email, reply on the SAME thread so the customer sees it in their conversation.
      if (settings.gmailClientId && rfq.email && !rfq.email.startsWith('wa:') && !rfq.email.startsWith('webform:')) {
        await initGmail(settings.gmailClientId)
        await requestToken()
        const thread = rfq.gmailThreadId || rfq.gmailMessageId
          ? { threadId: rfq.gmailThreadId, messageId: rfq.gmailMessageId, subject: rfq.sourceSubject }
          : undefined
        await sendViaGmail(rfq.email, subject, body, thread)
        via = thread ? 'Gmail (delivered — same thread)' : 'Gmail (delivered)'
      }
    } catch (e: any) {
      setSending(false)
      setSendErr(`Google send failed (${String(e?.message ?? e)}). The quote is NOT sent yet — fix the connection or approve again to dispatch on the simulated channel.`)
      return
    } finally {
      setSending(false)
    }
    const nowIso = new Date().toISOString()
    updateRFQ(rfq.id, {
      status: 'Quote Sent', draftResponse: body, reviewer: sessionActor().name,
      decidedAt: nowIso, sentAt: nowIso, respondedAt: rfq.respondedAt ?? nowIso,
      followUpDueAt: new Date(Date.now() + (settings.followUpHours ?? 24) * 3600_000).toISOString(),
      holdReason: undefined,
      sentEmailBody: body, sentVia: via, customerRepliedAt: undefined,
      auditTrail: [...(rfq.auditTrail ?? []), {
        id: Math.random().toString(36).slice(2, 10), at: nowIso, actor: sessionActor().name,
        action: isResend ? 'Updated & Re-sent' : 'Approved & Sent',
        detail: `${rfq.lines.length} line${rfq.lines.length === 1 ? '' : 's'}${total > 0 ? ` · ${inr(total)} ex-GST` : ''} · via ${via}`,
      }],
    })
    logApproval(isResend ? 'Updated quote sent' : 'Quote sent', `${rfq.ref} · ${rfq.customer} — dispatched via ${via}${rfq.email ? ` to ${rfq.email}` : ''}`, sessionActor().name)
    logActivity('quote', `${isResend ? 'Updated quote re-sent' : 'Quote dispatched'} for ${rfq.ref} (${rfq.customer}) via ${via}`)
    setSentVia(via)
    setEditing(false)
  }

  const reject = () => {
    const nowIso = new Date().toISOString()
    updateRFQ(rfq.id, {
      status: 'Rejected', reviewer: sessionActor().name, decidedAt: nowIso,
      reviewNote: reviewNote || 'Rejected during HITL review.',
      auditTrail: [...(rfq.auditTrail ?? []), { id: Math.random().toString(36).slice(2, 10), at: nowIso, actor: sessionActor().name, action: 'Rejected', detail: reviewNote || 'Rejected during HITL review.' }],
    })
    logApproval('Rejected', `${rfq.ref} · ${rfq.customer}${reviewNote ? ` — ${reviewNote}` : ''}`, sessionActor().name)
    navigate('/rfqs')
  }

  const tagOutcome = () => {
    if (!outcomeModal || !outcomeReason) return
    const nowIso = new Date().toISOString()
    updateRFQ(rfq.id, {
      status: outcomeModal,
      outcome: { result: outcomeModal, reason: outcomeReason, note: outcomeNote.trim() || undefined, at: nowIso, by: sessionActor().name },
      auditTrail: [...(rfq.auditTrail ?? []), {
        id: Math.random().toString(36).slice(2, 10), at: nowIso, actor: sessionActor().name,
        action: outcomeModal, detail: outcomeReason,
      }],
    })
    logActivity('quote', `RFQ ${rfq.ref} marked ${outcomeModal} — ${outcomeReason} (${rfq.customer})`)
    setOutcomeModal(null); setOutcomeReason(''); setOutcomeNote('')
  }

  // Follow-up mail from the user-drafted template (Settings → Follow-up template)
  const renderFollowUp = () =>
    (settings.followUpTemplate || 'Hello {CUSTOMER},\n\nJust following up on our quotation {REF}. Kindly let us know if you would like to proceed.\n\nRegards,\nRS Cables & Wires — Sales Desk')
      .replace(/\{CUSTOMER\}/gi, rfq.contact || rfq.customer || 'Sir/Madam')
      .replace(/\{REF\}/gi, rfq.ref)
      .replace(/\{DATE\}/gi, rfq.sentAt ? fmtDateTime(rfq.sentAt) : fmtDateTime(new Date().toISOString()))
      .replace(/\{TOTAL\}/gi, inr(total))

  const sendFollowUp = async () => {
    const nowIso = new Date().toISOString()
    const body = renderFollowUp()
    let via = 'logged reminder'
    try {
      if (settings.gmailClientId && rfq.email && !rfq.email.startsWith('wa:') && !rfq.email.startsWith('webform:')) {
        await initGmail(settings.gmailClientId)
        await requestToken()
        const thread = rfq.gmailThreadId || rfq.gmailMessageId
          ? { threadId: rfq.gmailThreadId, messageId: rfq.gmailMessageId, subject: rfq.sourceSubject }
          : undefined
        await sendViaGmail(rfq.email, `Following up: Quotation ${rfq.ref}`, body, thread)
        via = thread ? 'Gmail (same thread)' : 'Gmail'
      }
    } catch { via = 'logged reminder (Gmail unavailable)' }
    updateRFQ(rfq.id, {
      followUpSentAt: nowIso,
      auditTrail: [...(rfq.auditTrail ?? []), { id: Math.random().toString(36).slice(2, 10), at: nowIso, actor: sessionActor().name, action: 'Follow-up sent', detail: `Follow-up on quotation ${rfq.ref} · via ${via}` }],
    })
    logActivity('quote', `Follow-up sent for ${rfq.ref} (${rfq.customer}) · ${via}`)
  }

  const startEdit = () => {
    setEditing(true)
    updateRFQ(rfq.id, {
      auditTrail: [...(rfq.auditTrail ?? []), { id: Math.random().toString(36).slice(2, 10), at: new Date().toISOString(), actor: sessionActor().name, action: 'Edited', detail: 'Quote revision started — lines unlocked for editing' }],
    })
  }
  const cancelEdit = () => { setEditing(false); setDraft(rfq.draftResponse ?? '') }

  const repriceAll = () => {
    rfq.lines.forEach(l => {
      const p = products.find(x => x.sku === l.sku)
      if (p) {
        const f = priceForProduct(p, parseFloat(l.quantity) || 0, settings, rfq.creditTerm, repeatCustomer)
        updateRFQLine(rfq.id, l.id, {
          unitPrice: f.unitPrice, discountPct: f.discountPct, creditAdjPct: f.creditAdjPct,
          relationshipPct: f.relationshipPct, purchasePrice: p.acquisitionCost, stockOnHand: p.stock,
        })
      }
    })
  }

  const followUpDue = rfq.followUpDueAt && !rfq.followUpSentAt && Date.now() > new Date(rfq.followUpDueAt).getTime()

  const AUDIT_ICON: Record<AuditEvent['action'], { icon: React.ReactNode; color: string }> = {
    'Created': { icon: <FilePlus2 size={14} />, color: '#2563eb' },
    'Opened': { icon: <Eye size={14} />, color: '#64748b' },
    'Edited': { icon: <Pencil size={14} />, color: '#d97706' },
    'Approved & Sent': { icon: <CheckCircle2 size={14} />, color: '#0f9960' },
    'Updated & Re-sent': { icon: <RotateCcw size={14} />, color: '#0f9960' },
    'Rejected': { icon: <XCircle size={14} />, color: '#dc2626' },
    'Won': { icon: <Trophy size={14} />, color: '#0f9960' },
    'Lost': { icon: <ThumbsDown size={14} />, color: '#94a3b8' },
    'Follow-up sent': { icon: <BellRing size={14} />, color: '#2563eb' },
  }
  const trailForView = useMemo(() => {
    const trail = [...(rfq.auditTrail ?? [])]
    if (!trail.some(e => e.action === 'Created')) {
      trail.unshift({
        id: 'backfill-created', at: rfq.createdAt,
        actor: rfq.reviewer ?? (rfq.origin === 'Manual' ? 'Sales desk' : 'Intake bot'),
        action: 'Created',
        detail: rfq.origin === 'Manual' ? 'Created manually' : `Auto-created from ${rfq.origin.toLowerCase()} intake`,
      })
    }
    return trail.sort((a, b) => a.at.localeCompare(b.at))
  }, [rfq])

  return (
    <>
      {/* ---------- Hero header: ref + status chips left, actions right ---------- */}
      <div className="rfq-hero">
        <div className="rfq-hero-main">
          <div className="rfq-hero-top">
            <button className="btn sm ghost" onClick={() => navigate('/rfqs')}><ArrowLeft size={15} /> Back</button>
            <h1 className="rfq-ref">{rfq.ref}</h1>
          </div>
          <div className="rfq-hero-chips">
            <RFQBadge s={rfq.status} />
            {rfq.detectedConfidence !== undefined && (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }} className="small muted">
                <Sparkles size={13} /> bot confidence <ConfidenceBar c={rfq.detectedConfidence} threshold={threshold} />
              </span>
            )}
            <span className={'badge ' + (slaState === 'met' ? 'green' : slaState === 'breached' ? 'red' : 'blue')} title={`First response SLA: ${slaHours}h from intake`}>
              <Clock size={11} /> {slaState === 'met' ? 'SLA met' : slaState === 'breached' ? 'SLA breached' : `SLA ${slaHours}h running`}
            </span>
            {repeatCustomer && <span className="badge outline" title="This customer has Won business before — relationship discount applied in smart pricing">Repeat customer</span>}
            <span className="badge outline" title="Quote value ex-GST"><TrendingUp size={11} /> {inr(total)}</span>
          </div>
        </div>
        <div className="rfq-hero-actions">
          {canAct && wasSent && !editing && (
            <button className="btn sm primary" onClick={startEdit} title="Unlock the line items and draft to prepare an updated quote">
              <Pencil size={14} /> Edit quote
            </button>
          )}
          {canAct && wasSent && editing && (
            <button className="btn sm" onClick={cancelEdit} title="Discard the revision and re-lock the quote"><Undo2 size={14} /> Undo edits</button>
          )}
          <button className="btn sm" onClick={() => {
            const blob = new Blob([draft || genDraft()], { type: 'text/plain' })
            const url = URL.createObjectURL(blob)
            const a = document.createElement('a')
            a.href = url; a.download = `${rfq.ref}-draft.txt`; a.click()
            URL.revokeObjectURL(url)
          }}><FileDown size={14} /> Export draft</button>
        </div>
      </div>

      {canAct && rfq.holdReason && rfq.status === 'Awaiting Approval' && (
        <div className="callout warn mb-14" style={{ display: 'flex', gap: 9, alignItems: 'flex-start' }}>
          <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
          <div>
            <b>Held for approval</b> — {rfq.holdReason}. Routed to <b>{rfq.reviewer || settings.pricing.approver}</b> (exception routing).
            Approving below sends the quote; or re-price the lines to clear the threshold.
          </div>
        </div>
      )}

      <div className="grid main-split rfq-split">
        {/* LEFT: lines + draft */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 }}>
          <div className="card">
            <div className="card-head" style={{ flexWrap: 'wrap', rowGap: 10 }}>
              <div style={{ flex: '1 1 300px', minWidth: 0 }}>
                <h2 className="card-title">Line items</h2>
                <p className="card-sub">Prices from Inventory · <b>Purchase ₹</b> is internal-only (never shown to the customer)</p>
              </div>
              {locked || !canAct ? (
                <span className="badge grey" title={locked ? 'The quote was dispatched — use Edit quote (top) to revise and re-send' : 'View-only account — ask a Sales Executive or the Approver to make changes'}><Pencil size={11} /> {locked ? 'Locked after send' : 'View-only'}</span>
              ) : (
                <div className="row" style={{ gap: 8, marginLeft: 'auto' }}>
                  <button className="btn sm" onClick={repriceAll} title="Re-apply smart pricing (slabs, credit term, relationship, floor) to every catalogue line">⚡ Re-price</button>
                  <button className="btn sm primary" onClick={() => setAddingLine(true)}><Plus size={13} /> Add line</button>
                </div>
              )}
            </div>
            <div className="tbl-wrap">
              <table className="tbl rfq-lines">
                <thead>
                  <tr>
                    <th>SKU / product</th><th>Qty</th><th>Stock</th><th className="num">List ₹</th>
                    <th className="num">Quote ₹</th>
                    <th className="num" title="Internal reference only — acquisition cost, never shown to the customer">Purchase ₹ (int.)</th>
                    <th className="num">Amount</th><th style={{ width: 44 }}></th>
                  </tr>
                </thead>
                <tbody>
                  {rfq.lines.map(l => {
                    const p = products.find(x => x.sku === l.sku)
                    const stock = p ? p.stock : l.stockOnHand
                    const low = p && stock !== null && stock !== undefined ? stock <= p.reorderLevel : false
                    const margin = lineMarginPct(l)
                    const belowThreshold = margin < settings.pricing.marginHoldThresholdPct
                    return (
                      <tr key={l.id}>
                        <td>
                          <b>{l.productName}</b>
                          <div className="mono small muted" style={{ marginTop: 2 }}>{l.sku || 'custom item'}{l.category ? ` · ${l.category}` : ''}</div>
                          {(l.discountPct > 0 || l.creditAdjPct > 0 || l.relationshipPct > 0) && (
                            <div className="small muted" style={{ marginTop: 2 }}>
                              {l.discountPct > 0 && <>slab −{l.discountPct}% · </>}
                              {l.relationshipPct > 0 && <>repeat −{l.relationshipPct}% · </>}
                              {l.creditAdjPct > 0 && <>credit +{l.creditAdjPct}%</>}
                            </div>
                          )}
                        </td>                        <td>
                          {locked || !canAct ? <span className="qty-readonly">{l.quantity} {l.unit}</span> : (
                          <input className="input input-cell" style={{ width: 84 }} value={l.quantity}
                            onChange={e => updateRFQLine(rfq.id, l.id, { quantity: e.target.value })} />
                        )}</td>
                        <td>
                          {stock === null || stock === undefined ? (
                            <span className="muted small">—</span>
                          ) : (
                            <span className="stock-pill">
                              <span className={`stock-dot ${stock === 0 ? 'out' : low ? 'low' : 'ok'}`} />
                              {stock.toLocaleString('en-IN')} {l.unit}
                            </span>
                          )}
                        </td>
                        <td className="num muted">{l.listPrice > 0 ? inr(l.listPrice) : '—'}</td>
                        <td className="num">
                          {locked || !canAct ? (
                            <span style={{ display: 'inline-block', minWidth: 96 }}>{inr(l.unitPrice)}</span>
                          ) : (
                            <input className="input input-cell" style={{ width: 104, textAlign: 'right' }} type="number" value={l.unitPrice || ''}
                              onChange={e => updateRFQLine(rfq.id, l.id, { unitPrice: parseFloat(e.target.value) || 0 })} />
                          )}
                        </td>
                        <td className="num small muted" title="Internal only — acquisition cost for this SKU">
                          {l.purchasePrice > 0 ? (
                            <>
                              {inr(l.purchasePrice)}
                              {l.unitPrice > 0 && (margin < 0 ? (
                                <div style={{ marginTop: 2 }}><span className="badge red" style={{ fontSize: 9.5 }}>below cost</span></div>
                              ) : belowThreshold ? (
                                <div style={{ marginTop: 2 }}><span className="badge amber" style={{ fontSize: 9.5 }}>{margin.toFixed(1)}% &lt; hold {settings.pricing.marginHoldThresholdPct}%</span></div>
                              ) : (
                                <div style={{ marginTop: 2 }}><span className="badge grey" style={{ fontSize: 9.5 }}>{margin.toFixed(0)}% margin</span></div>
                              ))}
                            </>
                          ) : <span>—</span>}
                        </td>
                        <td className="num strong">{inr(l.unitPrice * parseFloat(l.quantity || '0'))}</td>
                        <td className="num">
                          {!locked && canAct && <button className="x-btn" title="Remove line" onClick={() => removeRFQLine(rfq.id, l.id)}>✕</button>}
                        </td>
                      </tr>
                    )
                  })}
                  {rfq.lines.length === 0 && (
                    <tr className="empty-row"><td colSpan={8}>No lines yet — add the SKUs the customer asked for.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="rfq-total-bar">
              <span className="muted">Est. total (ex-GST)</span>
              <b>{inr(total)}</b>
            </div>
          </div>

          <div className="card">
            <div className="card-head" style={{ flexWrap: 'wrap', rowGap: 10 }}>
              <div style={{ flex: '1 1 300px', minWidth: 0 }}>
                <h2 className="card-title">Draft response</h2>
                <p className="card-sub">Auto-drafted from line data — edit before approval. Sent via Gmail on the customer's thread when connected.</p>
              </div>
              {locked || !canAct ? (
                <span className="badge grey">{locked ? 'Sent — read-only' : 'View-only account'}</span>
              ) : (
                <button className="btn sm" onClick={() => setDraft(genDraft())} title="Rebuild the draft from current line prices and settings"><Sparkles size={13} /> Regenerate</button>
              )}
            </div>
            <div className="card-body">
              <textarea className="textarea" value={draft} onChange={e => setDraft(e.target.value)}
                readOnly={locked || !canAct}
                style={{ minHeight: 220, lineHeight: 1.65, ...(locked ? { background: 'var(--bg)', color: 'var(--muted)' } as React.CSSProperties : null) }}
                placeholder="Draft will be generated from the line items…" />
            </div>
          </div>
        </div>

        {/* RIGHT: customer, HITL actions */}
        <div className="detail-rail">
          <div className="card">
            <div className="card-head"><h2 className="card-title">Customer</h2></div>
            <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 7, fontSize: 13 }}>
              <div><b>{rfq.customer}</b></div>
              <div className="muted">{rfq.contact}</div>
              <div className="muted">{rfq.email}</div>
              <div className="muted">{rfq.territory}</div>
              <div className="small muted">Origin: {rfq.origin} · Credit term: <b>{rfq.creditTerm}</b></div>
              <div className="small muted">Created {fmtDateTime(rfq.createdAt)}</div>
              {customerHistory.length > 0 && (
                <div className="mt-8">
                  <div className="label">Relationship history (Sprint 2)</div>
                  {customerHistory.slice(0, 5).map(x => (
                    <div key={x.id} className="small" style={{ padding: '5px 0', borderBottom: '1px solid var(--line-soft)', display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                      <span>{x.ref}</span>
                      <span className={'badge ' + (x.status === 'Won' ? 'green' : x.status === 'Lost' ? 'grey' : 'blue')} style={{ fontSize: 10 }}>{x.status}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="card" style={{ border: '2px solid var(--amber-600)' }}>
            <div className="card-head">
              <h2 className="card-title">HITL checkpoint</h2>
              <span className="badge amber" style={{ marginLeft: 'auto' }}>Approver: {rfq.reviewer || settings.pricing.approver}</span>
            </div>
            <div className="card-body">
              {(rfq.status === 'Quote Sent' || sentVia) && !editing ? (
                <div className="small" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                    <MailCheck size={16} color="#0f9960" style={{ flexShrink: 0, marginTop: 1 }} />
                    <span>
                      <b>Quote dispatched</b>{rfq.sentAt ? ` ${fmtDateTime(rfq.sentAt)}` : ''}{(rfq.sentVia || sentVia) ? ` — via ${rfq.sentVia ?? sentVia}` : ''}.{rfq.email && <> Recipient: <b>{rfq.email}</b></>}
                    </span>
                  </div>

                  {/* Sent mail — shown verbatim, exactly what the customer received */}
                  <details style={{ border: '1px solid var(--line-soft)', borderRadius: 9, padding: '8px 11px', background: 'var(--bg)' }}>
                    <summary style={{ cursor: 'pointer', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                      <Mail size={13} /> Quote email sent on this thread
                    </summary>
                    <div className="readonly-box" style={{ marginTop: 8, maxHeight: 200, overflow: 'auto', fontSize: 12, whiteSpace: 'pre-wrap' }}>{rfq.sentEmailBody || rfq.draftResponse}</div>
                  </details>

                  {/* Live thread status — checks Gmail / WhatsApp for customer replies */}
                  <div style={{ border: '1px solid var(--line-soft)', borderRadius: 9, padding: '8px 11px', display: 'flex', flexDirection: 'column', gap: 6, background: 'var(--bg)' }}>
                    {rfq.customerRepliedAt ? (
                      <div style={{ display: 'flex', gap: 7, alignItems: 'center' }}>
                        <MailCheck size={14} color="#0f9960" />
                        <span><b>Customer replied</b> on the same {rfq.origin === 'WhatsApp' ? 'WhatsApp chat' : 'email thread'} · {fmtDateTime(rfq.customerRepliedAt)}</span>
                      </div>
                    ) : (
                      <div style={{ display: 'flex', gap: 7, alignItems: 'center' }}>
                        <Clock size={14} color="#64748b" />
                        <span>No reply yet on the {rfq.origin === 'WhatsApp' ? 'WhatsApp chat' : 'email thread'} — checked continuously while the tab is open</span>
                      </div>
                    )}
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {canAct && (
                        <button className="btn sm" disabled={replyChecking} onClick={async () => {
                          setReplyChecking(true); setReplyMsg('')
                          const res = await checkThreadReplies(rfq.id)
                          setReplyChecking(false)
                          setReplyMsg(res.replied ? `Reply detected — ${fmtDateTime(res.at)}` : (res.error ? `Could not check: ${res.error}` : 'Still no reply on the thread.'))
                        }}>
                          {replyChecking ? <Loader2 size={13} className="spin" /> : <RefreshCw size={13} />} Check thread now
                        </button>
                      )}
                      {canAct && !rfq.customerRepliedAt && (
                        <button className="btn sm ghost" onClick={() => markCustomerReplied(rfq.id)}>Mark reply received</button>
                      )}
                    </div>
                    {replyMsg && <span className="muted">{replyMsg}</span>}
                  </div>

                  {/* 24h follow-up — template from Settings, sent on the same thread */}
                  {followUpDue && !rfq.customerRepliedAt && (
                    <div style={{ border: '2px solid var(--amber-600)', borderRadius: 10, padding: '8px 11px' }}>
                      <div style={{ display: 'flex', gap: 7, alignItems: 'center', marginBottom: 6 }}>
                        <BellRing size={14} color="#d97706" />
                        <span><b>{settings.followUpHours}h follow-up due</b> — no customer response on the thread</span>
                      </div>
                      <details style={{ marginBottom: 8 }}>
                        <summary style={{ cursor: 'pointer', fontSize: 12 }} className="muted">Preview follow-up message (template from Settings)</summary>
                        <div className="readonly-box" style={{ marginTop: 6, fontSize: 12, maxHeight: 140, overflow: 'auto', whiteSpace: 'pre-wrap' }}>{renderFollowUp()}</div>
                      </details>
                      {canAct ? (
                        <button className="btn sm primary" disabled={fuSending} onClick={async () => { setFuSending(true); await sendFollowUp(); setFuSending(false) }}>
                          {fuSending ? <Loader2 size={13} className="spin" /> : <Send size={13} />} Send follow-up on the same thread
                        </button>
                      ) : (
                        <span className="small muted">Follow-up sending is disabled on view-only accounts.</span>
                      )}
                    </div>
                  )}
                  {rfq.followUpSentAt && (
                    <span className="small muted">Follow-up sent {fmtDateTime(rfq.followUpSentAt)}</span>
                  )}
                  {canAct && (
                    <>
                      <div className="label" style={{ marginTop: 4 }}>Close out the quote (win/loss tagging)</div>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <button className="btn sm success" style={{ flex: 1 }} onClick={() => { setOutcomeModal('Won'); setOutcomeReason('') }}><Trophy size={13} /> Won</button>
                        <button className="btn sm" style={{ flex: 1 }} onClick={() => { setOutcomeModal('Lost'); setOutcomeReason('') }}><ThumbsDown size={13} /> Lost</button>
                      </div>
                      <button className="btn sm" onClick={startEdit}><Pencil size={13} /> Edit & re-send updated quote</button>
                      <p className="small muted" style={{ margin: 0 }}>Editing unlocks the lines and draft; on approval the updated quote goes to the same email thread.</p>
                    </>
                  )}
                </div>
              ) : rfq.status === 'Rejected' ? (
                <div className="small" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <XCircle size={16} color="#94a3b8" /> Rejected · {rfq.reviewNote}
                </div>
              ) : rfq.status === 'Won' || rfq.status === 'Lost' ? (
                <div className="small" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    {rfq.status === 'Won' ? <Trophy size={16} color="#0f9960" /> : <ThumbsDown size={16} color="#94a3b8" />}
                    <b>{rfq.status}</b> · {rfq.outcome?.reason}
                  </div>
                  {rfq.outcome?.note && <div className="muted">“{rfq.outcome.note}”</div>}
                  <div className="small muted">Tagged by {rfq.outcome?.by} · {fmtDateTime(rfq.outcome?.at)}</div>
                </div>
              ) : (
                <>
                  {settings.gmailClientId && rfq.email && !rfq.email.startsWith('wa:') && !rfq.email.startsWith('webform:') && (
                    <div className="small" style={{ background: 'var(--green-50)', border: '1px solid #cdeeda', borderRadius: 9, padding: '8px 11px', marginBottom: 10, display: 'flex', gap: 7, alignItems: 'center' }}>
                      <Mail size={14} color="var(--green-600)" />
                      Will send the real email from your connected Gmail account{rfq.gmailThreadId ? ' as a reply on the customer\u2019s thread' : ''} to <b>{rfq.email}</b>.
                    </div>
                  )}
                  {(rfq.email.startsWith('wa:') || rfq.email.startsWith('webform:')) && (
                    <div className="small muted" style={{ marginBottom: 10 }}>
                      This RFQ arrived on {rfq.email.startsWith('wa:') ? 'WhatsApp' : 'the website form'} — approval dispatches on the simulated channel and the draft is logged for copy-paste.
                    </div>
                  )}
                  {!settings.gmailClientId && (
                    <div className="small muted" style={{ marginBottom: 10 }}>
                      Gmail not connected — approval dispatches on the simulated channel. Connect it in <Link to="/settings">Settings → Gmail</Link> to deliver for real.
                    </div>
                  )}
                  {canAct ? (
                    <>
                      <div className="field">
                        <label className="label">Review note (optional)</label>
                        <input className="input" value={reviewNote} onChange={e => setReviewNote(e.target.value)} placeholder="e.g. applied relationship discount" />
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        <button className="btn success lg block" onClick={approveAndSend} disabled={!canSend || sending} title={!canSend ? 'Every line needs a price' : ''}>
                          {sending ? <Loader2 size={15} className="spin" /> : <Send size={15} />}
                          {sending ? 'Sending…' : editing ? 'Approve & re-send updated quote' : settings.gmailClientId && rfq.email && !rfq.email.startsWith('wa:') && !rfq.email.startsWith('webform:') ? 'Approve & send via Gmail' : 'Approve & send quote'}
                        </button>
                        {editing
                          ? <button className="btn block" onClick={cancelEdit}><Undo2 size={15} /> Undo edits</button>
                          : <button className="btn danger block" onClick={reject}><XCircle size={15} /> Reject RFQ</button>}
                      </div>
                    </>
                  ) : (
                    <div className="small muted" style={{ display: 'flex', gap: 7, alignItems: 'flex-start' }}>
                      <Eye size={14} style={{ flexShrink: 0, marginTop: 1 }} />
                      <span>View-only account — reviewing and sending quotes is limited to Sales Executives and Approvers.</span>
                    </div>
                  )}
                  {sendErr && <div className="login-error" style={{ marginTop: 10 }}><AlertTriangle size={13} /> {sendErr}</div>}
                  {!canSend && <p className="small muted" style={{ marginBottom: 0 }}>Price every line (and add at least one line) to enable sending.</p>}
                  <p className="small muted mt-8" style={{ marginBottom: 0 }}>
                    Human-in-the-loop: nothing is sent automatically — a person reviews, edits and approves every quote (2-hour first-response SLA tracked).
                  </p>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Add line modal */}
      {addingLine && (
        <Modal
          title="Add line item"
          onClose={() => setAddingLine(false)}
          footer={
            <>
              <button className="btn" onClick={() => setAddingLine(false)}>Cancel</button>
              <button className="btn primary" disabled={!newLine.productName.trim()} onClick={() => {
                const p = products.find(x => x.name === newLine.productName)
                const qty = parseFloat(newLine.quantity) || 0
                const f = p ? priceForProduct(p, qty, settings, rfq.creditTerm, repeatCustomer) : { unitPrice: 0, discountPct: 0, creditAdjPct: 0, relationshipPct: 0 }
                addRFQLine(rfq.id, {
                  sku: p?.sku ?? '', productName: newLine.productName,
                  category: p?.category ?? 'Uncategorised',
                  quantity: newLine.quantity || '0', unit: p?.unit ?? newLine.unit,
                  listPrice: p?.listPrice ?? 0,
                  discountPct: f.discountPct, creditAdjPct: f.creditAdjPct, relationshipPct: f.relationshipPct,
                  unitPrice: f.unitPrice, purchasePrice: p?.acquisitionCost ?? 0, stockOnHand: p?.stock ?? null,
                })
                setNewLine({ productName: '', quantity: '', unit: 'unit' })
                setAddingLine(false)
              }}>Add line</button>
            </>
          }
        >
          <div className="field">
            <label className="label required">SKU / product</label>
            <ProductPicker
              products={products}
              value={newLine.productName}
              autoFocus
              onPick={p => setNewLine({ productName: p.name, quantity: newLine.quantity, unit: p.unit })}
              onClear={() => setNewLine({ productName: '', quantity: '', unit: 'unit' })}
              onFreeText={name => setNewLine({ ...newLine, productName: name })}
            />
          </div>
          <div className="field-row">
            <div className="field">
              <label className="label">Quantity</label>
              <input className="input" value={newLine.quantity} onChange={e => setNewLine({ ...newLine, quantity: e.target.value })} placeholder="e.g. 260" />
            </div>
            <div className="field">
              <label className="label">Unit</label>
              <input className="input" value={newLine.unit} onChange={e => setNewLine({ ...newLine, unit: e.target.value })} />
            </div>
          </div>
        </Modal>
      )}

      {/* Win / Loss modal */}
      {outcomeModal && (
        <Modal
          title={`Tag quote as ${outcomeModal}`}
          onClose={() => setOutcomeModal(null)}
          footer={
            <>
              <button className="btn" onClick={() => setOutcomeModal(null)}>Cancel</button>
              <button className="btn primary" disabled={!outcomeReason} onClick={tagOutcome}>Save outcome</button>
            </>
          }
        >
          <div className="field">
            <label className="label required">Primary reason (weekly review reports on this)</label>
            <select className="input" value={outcomeReason} onChange={e => setOutcomeReason(e.target.value)}>
              <option value="">Select reason…</option>
              {(outcomeModal === 'Won' ? WIN_REASONS : LOSS_REASONS).map(r => <option key={r}>{r}</option>)}
            </select>
          </div>
          <div className="field">
            <label className="label">Note (optional)</label>
            <textarea className="textarea" rows={3} value={outcomeNote} onChange={e => setOutcomeNote(e.target.value)}
              placeholder={outcomeModal === 'Won' ? 'e.g. PO received; Phase 2 repeat likely' : 'e.g. competitor 4% under on drums'} />
          </div>
        </Modal>
      )}

      {/* ---------- Audit trail: who opened, edited, approved, when ---------- */}
      <div className="card mt-16">
        <div className="card-head">
          <div>
            <h2 className="card-title">Activity trail</h2>
            <p className="card-sub">Full history for accuracy — every open, edit and HITL decision is timestamped and attributed.</p>
          </div>
          <span className="badge outline" style={{ marginLeft: 'auto' }}><ClipboardList size={12} /> {trailForView.length} event{trailForView.length === 1 ? '' : 's'}</span>
        </div>
        <div className="card-body audit-list">
          {trailForView.map((ev, i) => {
            const meta = AUDIT_ICON[ev.action] ?? { icon: <History size={14} />, color: '#64748b' }
            return (
              <div key={ev.id} className="audit-row" style={{ borderBottom: i < trailForView.length - 1 ? '1px solid var(--line-soft)' : 'none' }}>
                <div className="audit-icon" style={{ color: meta.color }}>{meta.icon}</div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13 }}>
                    <b>{ev.action}</b>
                    <span className="muted"> · {ev.actor}</span>
                    {ev.detail && <span className="muted"> — {ev.detail}</span>}
                  </div>
                  <div className="small muted">{fmtDateTime(ev.at)}</div>
                </div>
              </div>
            )
          })}
          {trailForView.length === 0 && <span className="small muted">No activity recorded yet.</span>}
        </div>
      </div>
    </>
  )
}
