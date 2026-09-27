import React, { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  RefreshCw, MessageCircle, ArrowRight, CheckCircle2, Bot, Loader2, LogOut, Info, Sparkles,
} from 'lucide-react'
import type { EmailItem } from '../data/types'
import { useStore } from '../store'
import { detectRFQ } from '../data/pricing'
import { checkWaRelay } from '../data/whatsapp'
import { ConfidenceBar, fmtDateTime, EmptyRow, timeAgo, useCanAct } from '../ui/helpers'

// WhatsApp Business intake — a dedicated tab that mirrors the Email & Intake
// page: relay status, auto-scanned messages, RFQ flags with confidence, and
// one-click conversion into the RFQ workspace.
export default function WhatsAppPage() {
  const { emails, rfqs, settings, updateSettings, convertEmailToRFQ, addInboundEmail, scanWhatsAppNow } = useStore()
  const navigate = useNavigate()
  const canAct = useCanAct() // viewers read the queue; converting/importing are staff actions
  const [f, setF] = useState<'all' | 'rfq' | 'needs-triage' | 'converted' | 'not-rfq'>('needs-triage')
  const [selected, setSelected] = useState<EmailItem | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')

  const relayUrl = settings.whatsappRelayUrl
  const [health, setHealth] = useState<{ ok: boolean; user?: string; phone?: string; error?: string } | null>(null)

  const checkHealth = async () => {
    if (!relayUrl) { setHealth(null); return }
    setHealth(await checkWaRelay(relayUrl))
  }

  // Health check on mount + whenever the relay URL changes
  useEffect(() => { checkHealth() /* eslint-disable-line react-hooks/exhaustive-deps */ }, [relayUrl])

  const waMessages = useMemo(
    () => emails.filter(e => e.channel === 'WhatsApp'),
    [emails],
  )

  const threshold = settings.confidenceThreshold
  const filtered = useMemo(() => {
    return waMessages.filter(e => {
      if (f === 'all') return true
      if (f === 'rfq') return e.isRFQ
      if (f === 'needs-triage') return e.isRFQ && !e.converted
      if (f === 'converted') return e.converted
      if (f === 'not-rfq') return !e.isRFQ
      return true
    })
  }, [waMessages, f])

  const triageCount = waMessages.filter(e => e.isRFQ && !e.converted).length

  const reasonsOf = (e: EmailItem): string[] => detectRFQ(e.subject, e.body).reasons

  const doScan = async () => {
    setBusy(true); setErr(''); setMsg('')
    try {
      const { fresh, flagged, error } = await scanWhatsAppNow()
      if (error) setErr(error)
      else setMsg(`${fresh} message${fresh === 1 ? '' : 's'} imported (${flagged} flagged as RFQ). Auto-scan runs every 2 minutes while the relay is connected.`)
      checkHealth()
    } catch (e: any) {
      setErr(String(e?.message ?? e))
    } finally {
      setBusy(false)
    }
  }

  const doConvert = (e: EmailItem) => {
    const rfq = convertEmailToRFQ(e.id)
    if (rfq) navigate(`/rfqs/${rfq.id}`)
  }

  return (
    <>
      {/* ============ Relay status bar ============ */}
      <div className="card mb-14">
        <div className="card-body spread" style={{ padding: '12px 16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <span className="wa-badge"><MessageCircle size={18} /></span>
            <div>
              <div className="small strong">
                WhatsApp Business
                {health?.ok ? (
                  <span className="badge green" style={{ marginLeft: 6 }}>Connected · {health.user ?? 'session live'}</span>
                ) : relayUrl ? (
                  <span className="badge red" style={{ marginLeft: 6 }}>Relay unreachable</span>
                ) : (
                  <span className="badge amber" style={{ marginLeft: 6 }}>Relay not configured</span>
                )}
                {health?.ok && settings.whatsappAutoScan && (
                  <span className="badge grey" style={{ marginLeft: 6 }} title="While this tab is open, incoming messages are pulled every 2 minutes">⚡ Auto-scan every 2 min</span>
                )}
              </div>
              <div className="small muted">
                {msg || (health?.ok
                  ? 'Inbound messages flow in automatically — buying messages are flagged as RFQs and wait here for your decision. Nothing converts without a human click.'
                  : 'Connect the relay process (Settings → WhatsApp Business) to read your WhatsApp Business inbox automatically. Until then you can use the simulate button below.')}
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            {!canAct ? (
              <span className="badge grey" title="View-only account">👁 View-only account</span>
            ) : (
              <>
                {!relayUrl && <a className="btn sm" href="/settings">Set up in Settings</a>}
                {relayUrl && (
                  <button className="btn sm" onClick={async () => {
                    updateSettings({ whatsappRelayUrl: '' })
                    setHealth(null); setMsg(''); setErr('')
                  }}><LogOut size={13} /> Disconnect</button>
                )}
                {relayUrl && health?.ok && (
                  <button
                    className="btn sm"
                    title={settings.whatsappAutoScan ? 'Turn off the background 2-minute scan' : 'Scan incoming messages every 2 minutes'}
                    onClick={() => updateSettings({ whatsappAutoScan: !settings.whatsappAutoScan })}
                  >
                    {settings.whatsappAutoScan ? 'Pause auto-scan' : 'Resume auto-scan'}
                  </button>
                )}
                <button className="btn sm primary" onClick={doScan} disabled={busy || !relayUrl} title={!relayUrl ? 'Configure the relay first' : ''}>
                  {busy ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />}
                  Fetch messages
                </button>
                {!relayUrl && (
                  <button className="btn sm" onClick={() => {
                    const d = detectRFQ('Solar DC cable requirement', 'Hello, need 25 drums Solar DC Cable 4 sq mm for a Kolar solar farm. Send quote on this number. — Shetty Traders')
                    addInboundEmail({
                      from: 'wa:+919845123450', fromName: 'Shetty Traders (WhatsApp)',
                      subject: 'WhatsApp enquiry',
                      body: 'Hello, need 25 drums Solar DC Cable 4 sq mm for a Kolar solar farm. Send quote on this number. — Shetty Traders',
                      isRFQ: d.confidence >= threshold, confidence: d.confidence, channel: 'WhatsApp',
                    })
                    setF('needs-triage')
                  }}>
                    <Sparkles size={14} /> Simulate a message
                  </button>
                )}
              </>
            )}
          </div>
        </div>
        {(err || (relayUrl && health && !health.ok)) && (
          <div className="login-error" style={{ margin: '0 16px 12px', lineHeight: 1.55 }}>
            {err || health?.error}
            <div className="mt-8 muted">
              Check the machine running the relay is on and the process is alive, then verify the URL in <a href="/settings">Settings → WhatsApp Business</a>.
            </div>
          </div>
        )}
      </div>

      <div className="inbox-grid">
        {/* ============ Message list ============ */}
        <div className="card">
          <div className="card-head">
            <div className="toolbar" style={{ flex: 1 }}>
              <select className="select" value={f} onChange={e => setF(e.target.value as any)}>
                <option value="all">All messages</option>
                <option value="rfq">RFQ-flagged</option>
                <option value="needs-triage">Needs triage (awaiting review)</option>
                <option value="converted">Converted</option>
                <option value="not-rfq">Not RFQ</option>
              </select>
              <span className="result-count">{triageCount} awaiting action</span>
            </div>
          </div>
          {f === 'needs-triage' && (
            <div style={{ padding: '12px 16px', background: '#fffbeb', borderBottom: '1px solid var(--line-soft)' }}>
              <div className="small" style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                <Info size={15} color="#d97706" style={{ flexShrink: 0, marginTop: 1 }} />
                <div>
                  <b>Needs triage</b> = the bot flagged the WhatsApp message as an RFQ but a human hasn't reviewed it yet.
                  Nothing converts automatically — each one waits for your decision here, then moves to the RFQ tab where you can add or edit items manually before approval.
                  {triageCount === 0 && (
                    <div className="muted" style={{ marginTop: 4 }}>The queue is clear — every flagged message has been handled. New flags land here automatically.</div>
                  )}
                </div>
              </div>
            </div>
          )}
          <div className="tbl-wrap">
            <table className="tbl">
              <thead>
                <tr><th>Sender / message</th><th>Bot verdict</th><th>Confidence</th><th>When</th></tr>
              </thead>
              <tbody>
                {filtered.length === 0 && <EmptyRow colSpan={4}>No WhatsApp messages in this view.</EmptyRow>}
                {filtered.map(e => (
                  <tr key={e.id} className="row-click" onClick={() => setSelected(e)}
                    style={{ background: selected?.id === e.id ? 'var(--brand-50)' : undefined }}>
                    <td>
                      <b className={e.isRFQ ? '' : 'muted'}>{e.body.slice(0, 60)}{e.body.length > 60 ? '…' : ''}</b>
                      <div className="small muted">{e.fromName}</div>
                    </td>
                    <td>
                      {e.converted ? <span className="badge green"><CheckCircle2 size={11} /> Converted · {e.rfqRef}</span>
                        : e.isRFQ ? <span className="badge blue"><Bot size={11} /> RFQ flagged</span>
                        : <span className="badge grey">Not RFQ</span>}
                    </td>
                    <td><ConfidenceBar c={e.confidence} threshold={threshold} /></td>
                    <td className="small muted">{timeAgo(e.at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* ============ Message detail ============ */}
        <div className="inbox-detail">
          {selected ? (
            <div className="card">
              <div className="card-head">
                <div>
                  <h2 className="card-title">{selected.fromName}</h2>
                  <p className="card-sub">{selected.from} · {fmtDateTime(selected.at)}</p>
                </div>
                <div style={{ marginLeft: 'auto' }}>
                  <ConfidenceBar c={selected.confidence} threshold={threshold} />
                </div>
              </div>
              <div className="card-body">
                <div className="wa-msg-bubble">{selected.body}</div>

                <div className="mt-14">
                  <div className="label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Sparkles size={12} /> Why the bot classified this
                  </div>
                  <ul style={{ margin: '4px 0 0', paddingLeft: 18, lineHeight: 1.7, fontSize: 13 }}>
                    {reasonsOf(selected).map((r, i) => <li key={i}>{r}</li>)}
                  </ul>
                </div>

                <div className="mt-14 small muted" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <Bot size={13} />
                  Threshold is {Math.round(threshold * 100)}% — {selected.isRFQ ? 'flagged for review' : 'not an RFQ'}.
                </div>

                <div className="mt-18" style={{ display: 'flex', gap: 9, flexWrap: 'wrap' }}>
                  {selected.converted ? (
                    <button className="btn success" onClick={() => navigate(rfqs.find(r => r.ref === selected.rfqRef) ? `/rfqs/${rfqs.find(r => r.ref === selected.rfqRef)!.id}` : '/rfqs')}>
                      <CheckCircle2 size={15} /> Open {selected.rfqRef}
                    </button>
                  ) : canAct ? (
                    <button className="btn primary" onClick={() => doConvert(selected)} disabled={selected.confidence < 0.5}>
                      Convert to RFQ <ArrowRight size={14} />
                    </button>
                  ) : (
                    <span className="badge grey" style={{ alignSelf: 'center' }} title="View-only account">👁 View-only — conversion is limited to Sales Executives and Approvers</span>
                  )}
                </div>
                {!selected.converted && (
                  <p className="small muted mt-8" style={{ marginBottom: 0 }}>
                    The RFQ opens pre-filled with the items detected in the message — add or edit lines manually, re-price, and approve before anything is sent.
                  </p>
                )}
              </div>
            </div>
          ) : (
            <div className="card">
              <div className="card-body" style={{ textAlign: 'center', padding: 48, color: 'var(--muted)' }}>
                <MessageCircle size={30} style={{ marginBottom: 10 }} />
                <p>Select a message to see the bot's classification and act on it.</p>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  )
}
