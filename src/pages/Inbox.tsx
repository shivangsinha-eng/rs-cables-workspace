import React, { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { RefreshCw, MailPlus, ArrowRight, Sparkles, CheckCircle2, Bot, Mail, Loader2, LogOut, Info } from 'lucide-react'
import type { EmailItem } from '../data/types'
import { useStore } from '../store'
import { detectRFQ } from '../data/pricing'
import { initGmail, requestToken, disconnectGmail, listInbox, getProfile, isTokenLive, startAutoScan, stopAutoScan } from '../data/gmail'
import { hintFor } from '../data/oauthDoctor'
import { ConfidenceBar, fmtDateTime, EmptyRow, Modal, timeAgo, useCanAct } from '../ui/helpers'

type GmailPhase = 'disconnected' | 'connecting' | 'connected'

export default function InboxPage() {
  const { emails, rfqs, settings, updateSettings, convertEmailToRFQ, addInboundEmail, scanGmailNow, gmailLive } = useStore()
  const navigate = useNavigate()
  const canAct = useCanAct() // viewers read the intake queue; conversion + imports are staff actions
  const [searchParams] = useSearchParams()
  const [f, setF] = useState<'all' | 'rfq' | 'needs-triage' | 'converted' | 'not-rfq'>(() => {
    const s = searchParams.get('f')
    return s && ['all', 'rfq', 'needs-triage', 'converted', 'not-rfq'].includes(s) ? (s as any) : 'all'
  })
  // Dashboard CTAs deep-link with ?f=needs-triage — stay in sync
  useEffect(() => {
    const s = searchParams.get('f')
    if (s && ['all', 'rfq', 'needs-triage', 'converted', 'not-rfq'].includes(s)) setF(s as any)
  }, [searchParams])
  const [selected, setSelected] = useState<EmailItem | null>(emails.find(e => e.id === 'e1') ?? null)
  const [simOpen, setSimOpen] = useState(false)
  const [sim, setSim] = useState({ from: '', subject: '', body: '', channel: 'Email' })
  const [lastScanAt, setLastScanAt] = useState<number | null>(null)

  // Gmail state (client id persists in settings; token lives in-memory only).
  // gmailLive mirrors the real token state — after a page reload the silent
  // reconnect (browser still holds the Google session) flips this back on
  // without any click, so the badge always shows the truth.
  const [gPhase, setGPhase] = useState<GmailPhase>(gmailLive ? 'connected' : 'disconnected')
  useEffect(() => {
    if (gmailLive) {
      setGPhase('connected')
      setGErr('')
    } else {
      setGPhase('disconnected')
    }
  }, [gmailLive])
  const [gAccount, setGAccount] = useState('')
  const [gBusy, setGBusy] = useState(false)
  const [gMsg, setGMsg] = useState('')
  const [gErr, setGErr] = useState('')

  const threshold = settings.confidenceThreshold
  const filtered = useMemo(() => {
    return emails.filter(e => {
      if (f === 'all') return true
      if (f === 'rfq') return e.isRFQ
      if (f === 'needs-triage') return e.isRFQ && !e.converted
      if (f === 'converted') return e.converted
      if (f === 'not-rfq') return !e.isRFQ
      return true
    })
  }, [emails, f])

  // “Needs triage” = the bot flagged it as an RFQ but no human has acted yet.
  // These are the emails waiting for review → convert (or dismiss).
  const triageList = useMemo(() => emails.filter(e => e.direction === 'inbound' && e.isRFQ && !e.converted), [emails])
  const [showTriageHelp, setShowTriageHelp] = useState(false)

  const reasonsOf = (e: EmailItem): string[] => detectRFQ(e.subject, e.body).reasons

  const doConvert = (e: EmailItem) => {
    const rfq = convertEmailToRFQ(e.id)
    if (rfq) {
      setSelected(null)
      navigate(`/rfqs/${rfq.id}`)
    }
  }

  // ---- Gmail: connect + fetch ---------------------------------------------
  // Flip to “connected” and stamp the scan time whenever a scan succeeds
  const scanNow = async () => {
    setGErr(''); setGMsg('Reading your inbox…')
    try {
      const { fresh, flagged } = await scanGmailNow()
      setLastScanAt(Date.now())
      setGMsg(`${fresh} new message${fresh === 1 ? '' : 's'} imported (${flagged} flagged as RFQ). Auto-scan checks the inbox every 2 minutes.`)
      setF('all')
      return { fresh, flagged }
    } catch (e: any) {
      setGErr(String(e?.message ?? e))
      return { fresh: 0, flagged: 0 }
    }
  }

  const connectAndFetch = async () => {
    setGErr(''); setGMsg(''); setGBusy(true)
    try {
      await initGmail(settings.gmailClientId)
      await requestToken() // opens the Google account chooser on first use
      setGPhase('connected')
      const prof = await getProfile()
      setGAccount(prof.emailAddress)

      setGMsg('Reading your inbox…')
      await scanNow()
      // Refresh silently + arm the background loop for this tab
      startAutoScan()
      setF('all')
    } catch (e: any) {
      setGErr(String(e?.message ?? e))
    } finally {
      setGBusy(false)
    }
  }

  const disconnect = () => {
    disconnectGmail()
    stopAutoScan()
    setGPhase('disconnected')
    setGAccount(''); setGMsg(''); setGErr('')
  }

  const submitSim = () => {
    if (!sim.subject.trim()) return
    const d = detectRFQ(sim.subject, sim.body)
    const from = sim.channel === 'WhatsApp' ? `wa:${sim.from || '+919000000000'}`
      : sim.channel === 'Website Form' ? `webform:${sim.from || 'company-website.com'}`
      : (sim.from || 'unknown@sender.com')
    addInboundEmail({
      from,
      fromName: sim.from ? sim.from.split('@')[0].replace(/[._]/g, ' ') : 'Unknown sender',
      subject: sim.channel === 'Email' ? sim.subject : `${sim.channel} enquiry`,
      body: sim.body,
      isRFQ: d.confidence >= threshold, confidence: d.confidence, channel: sim.channel,
    })
    setSim({ from: '', subject: '', body: '', channel: 'Email' })
    setSimOpen(false)
    setF('all')
  }

  const gmailReady = !!settings.gmailClientId

  return (
    <>
      {/* ============ Gmail connection bar ============ */}
      <div className="card mb-14">
        <div className="card-body spread" style={{ padding: '12px 16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <span style={{
              width: 34, height: 34, borderRadius: 9, flexShrink: 0,
              background: gPhase === 'connected' ? 'var(--green-50)' : 'var(--brand-50)',
              color: gPhase === 'connected' ? 'var(--green-600)' : 'var(--brand-500)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}>
              <Mail size={18} />
            </span>
            <div>
              <div className="small strong">
                Gmail connection {gPhase === 'connected' && gAccount ? <span className="badge green" style={{ marginLeft: 6 }}>Connected · {gAccount}</span> : gPhase === 'connected' ? <span className="badge green" style={{ marginLeft: 6 }}>Connected</span> : gmailReady ? <span className="badge grey" style={{ marginLeft: 6 }}>Client ID saved — not signed in</span> : <span className="badge amber" style={{ marginLeft: 6 }}>Not configured</span>}
                {settings.gmailAutoScan && gPhase === 'connected' && <span className="badge grey" style={{ marginLeft: 6 }} title="While this tab is open, the inbox is scanned every 2 minutes without pressing anything">⚡ Auto-scan every 2 min</span>}
                {lastScanAt && gPhase === 'connected' && <span className="badge grey" style={{ marginLeft: 6 }} title="Time of the last successful inbox sweep (manual or automatic)">Last scan {timeAgo(new Date(lastScanAt).toISOString())}</span>}
              </div>
              <div className="small muted">
                {gMsg || `Pulls your real inbox in, runs every message through the RFQ detector${gPhase === 'connected' ? ', and sends approved quotes from this account' : ''}. New mail is picked up automatically — the button is there whenever you want an instant refresh.`}
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            {!canAct ? (
              <span className="badge grey" title="View-only account">👁 View-only account</span>
            ) : (
              <>
                {!gmailReady && (
                  <a className="btn sm" href="/settings">Set up in Settings</a>
                )}
                {gPhase === 'connected' && (
                  <button className="btn sm" onClick={disconnect} title="Revoke the Google session"><LogOut size={13} /> Disconnect</button>
                )}
                {gPhase === 'connected' && (
                  <button
                    className="btn sm"
                    title={settings.gmailAutoScan ? 'Turn off the background 2-minute inbox scan' : 'Scan the inbox automatically every 2 minutes'}
                    onClick={() => updateSettings({ gmailAutoScan: !settings.gmailAutoScan })}
                  >
                    {settings.gmailAutoScan ? 'Pause auto-scan' : 'Resume auto-scan'}
                  </button>
                )}
                <button className="btn sm primary" onClick={connectAndFetch} disabled={gBusy || !gmailReady}>
                  {gBusy ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />}
                  {gPhase === 'connected' ? 'Fetch latest' : 'Connect & read inbox'}
                </button>
              </>
            )}
          </div>
        </div>
        {gErr && (
          <div className="login-error" style={{ margin: '0 16px 12px', lineHeight: 1.55 }}>
            {/origin_mismatch/i.test(gErr) ? (
              <>
                <b>Google rejected this page's origin</b> (Error 400: origin_mismatch). Fix:
                add <code className="mono" style={{ fontWeight: 700 }}>{window.location.origin}</code> under
                <b> Google Cloud Console → Credentials → your OAuth Client ID → Authorized JavaScript origins</b>,
                save, wait 1–2 min, then press Connect again. Full walkthrough + a one-click connection check in <a href="/settings">Settings → Gmail</a>.
              </>
            ) : (
              <>
                {gErr}
                <div className="mt-8" style={{ whiteSpace: 'pre-wrap', color: 'var(--muted)' }}>{hintFor(gErr)}</div>
                {/client/i.test(gErr) && <> — check the client ID in <a href="/settings">Settings</a>.</>}
              </>
            )}
          </div>
        )}
      </div>

      <div className="inbox-grid">
        <div className="card">
          <div className="card-head">
            <div className="toolbar" style={{ flex: 1 }}>
              <select className="select" value={f} onChange={e => setF(e.target.value as any)} title="What each filter shows — pick “Needs triage” for the queue that awaits your decision">
                <option value="all">All email</option>
                <option value="rfq">RFQ-flagged</option>
                <option value="needs-triage">Needs triage (awaiting review)</option>
                <option value="converted">Converted</option>
                <option value="not-rfq">Not RFQ</option>
              </select>
              <span className="result-count">
                {emails.filter(e => e.direction === 'inbound' && e.isRFQ && !e.converted).length} awaiting action
              </span>
              {canAct && (
                <button className="btn sm" style={{ marginLeft: 'auto' }} onClick={() => setSimOpen(true)}>
                  <MailPlus size={14} /> Simulate inbound
                </button>
              )}
            </div>
          </div>
          {f === 'needs-triage' && (
            <div style={{ padding: '12px 16px', background: 'var(--amber-50, #fffbeb)', borderBottom: '1px solid var(--line-soft)' }}>
              <div className="small" style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                <Info size={15} color="#d97706" style={{ flexShrink: 0, marginTop: 1 }} />
                <div>
                  <b>Needs triage</b> = the bot flagged the email as an RFQ but a human hasn't reviewed it yet. Nothing is sent or converted automatically — each one waits for a decision here.
                  {triageList.length > 0 && (
                    <ul style={{ margin: '6px 0 0', paddingLeft: 18, lineHeight: 1.7 }}>
                      {triageList.slice(0, 3).map(e => (
                        <li key={e.id}>
                          <b>{e.fromName}</b> — “{e.subject}” <span className="muted">({Math.round(e.confidence * 100)}% confidence{e.confidence < threshold ? ' · below threshold' : ''})</span>
                        </li>
                      ))}
                      {triageList.length > 3 && <li className="muted">…and {triageList.length - 3} more below</li>}
                    </ul>
                  )}
                  {triageList.length === 0 && (
                    <div className="muted" style={{ marginTop: 4 }}>The triage queue is clear — every flagged RFQ has been converted or dismissed. New flags land here automatically as mail is scanned.</div>
                  )}
                  <div className="muted" style={{ marginTop: 6 }}>
                    Typical examples: a buyer asking for prices and quantities (convert it), a confidence-below-threshold enquiry the bot wasn't sure about (read &amp; decide), or a supplier email that mentions products but no request (dismiss — it goes to Not RFQ).
                  </div>
                </div>
              </div>
            </div>
          )}
          <div className="tbl-wrap">
            <table className="tbl">
              <thead>
                <tr><th>Sender / subject</th><th>Bot verdict</th><th>Confidence</th><th>When</th></tr>
              </thead>
              <tbody>
                {filtered.length === 0 && <EmptyRow colSpan={4}>No emails in this view.</EmptyRow>}
                {filtered.map(e => (
                  <tr key={e.id} className="row-click" onClick={() => setSelected(e)}
                    style={{ background: selected?.id === e.id ? 'var(--brand-50)' : undefined }}>
                    <td>
                      <b className={e.isRFQ ? '' : 'muted'}>{e.subject}</b>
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

        <div className="inbox-detail">
          {selected ? (
            <div className="card">
              <div className="card-head">
                <div>
                  <h2 className="card-title">{selected.subject}</h2>
                  <p className="card-sub">
                    {selected.fromName} · {selected.from} · {fmtDateTime(selected.at)}
                  </p>
                </div>
                <div style={{ marginLeft: 'auto' }}>
                  <ConfidenceBar c={selected.confidence} threshold={threshold} />
                </div>
              </div>
              <div className="card-body">
                <div className="readonly-box" style={{ minHeight: 140 }}>{selected.body}</div>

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
                  Threshold is {Math.round(threshold * 100)}% — {selected.isRFQ ? 'flagged for review' : 'not an RFQ'}. Manual verdict recorded for the training window.
                </div>

                <div className="mt-18" style={{ display: 'flex', gap: 9, flexWrap: 'wrap' }}>
                  {selected.converted ? (
                    <button className="btn success" onClick={() => navigate(rfqs.find(r => r.ref === selected.rfqRef) ? `/rfqs/${rfqs.find(r => r.ref === selected.rfqRef)!.id}` : '/rfqs')}><CheckCircle2 size={15} /> Open {selected.rfqRef}</button>
                  ) : canAct ? (
                    <button className="btn primary" onClick={() => doConvert(selected)} disabled={selected.confidence < 0.5}>
                      Create RFQ from this email <ArrowRight size={14} />
                    </button>
                  ) : (
                    <span className="badge grey" style={{ alignSelf: 'center' }} title="View-only account">👁 View-only — conversion is limited to Sales Executives and Approvers</span>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="card">
              <div className="card-body" style={{ textAlign: 'center', padding: 48, color: 'var(--muted)' }}>
                <Bot size={30} style={{ marginBottom: 10 }} />
                <p>Select an email to see the bot's classification and act on it.</p>
              </div>
            </div>
          )}
        </div>
      </div>

      {simOpen && (
        <Modal
          title="Simulate inbound email"
          onClose={() => setSimOpen(false)}
          footer={
            <>
              <button className="btn" onClick={() => setSimOpen(false)}>Cancel</button>
              <button className="btn primary" onClick={submitSim}>Deliver to inbox</button>
            </>
          }
        >
          <p className="small muted" style={{ marginTop: 0 }}>
            Runs through the same detection engine as the live mailbox.
          </p>
          <div className="field">
            <label className="label">Channel</label>
            <select className="input" value={sim.channel} onChange={e => setSim({ ...sim, channel: e.target.value })}>
              <option>Email</option>
              <option>WhatsApp</option>
              <option>Website Form</option>
            </select>
          </div>
          <div className="field">
            <label className="label">{sim.channel === 'Email' ? 'Sender email' : sim.channel === 'WhatsApp' ? 'WhatsApp number / contact' : 'Company / website'}</label>
            <input className="input" value={sim.from} onChange={e => setSim({ ...sim, from: e.target.value })} placeholder={sim.channel === 'Email' ? 'buyer@company.in' : sim.channel === 'WhatsApp' ? '+91 98450 12345 · Shetty Traders' : 'kvfabtech.com'} />
          </div>
          <div className="field">
            <label className="label required">Requirement / message</label>
            <input className="input" value={sim.subject} onChange={e => setSim({ ...sim, subject: e.target.value })} placeholder="Requirement — 200 coils FR House Wire 2.5 sq mm" />
          </div>
          <div className="field">
            <label className="label">Body</label>
            <textarea className="textarea" rows={6} value={sim.body} onChange={e => setSim({ ...sim, body: e.target.value })}
              placeholder="Please quote 200 coils FR House Wire 2.5 sq mm, delivery Tumakuru, 30-day credit…" />
          </div>
        </Modal>
      )}
    </>
  )
}
