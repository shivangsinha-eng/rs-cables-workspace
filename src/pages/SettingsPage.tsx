import React, { useState } from 'react'
import { Bot, ShieldCheck, Save, RotateCcw, Info, Percent, Clock, CheckCircle2, Mail, Loader2, AlertTriangle, Stethoscope, Users, UserPlus, Trash2, KeyRound as KeyIcon, FileText, BellRing, MessageCircle, Globe, RefreshCw } from 'lucide-react'
import { useStore } from '../store'
import { timeAgo, useCanAct } from '../ui/helpers'
import { getSupaConfig, setSupaConfig, pingSupabase, supaSignup, getSupaSession } from '../data/supabase'
import { probeConnection, hintFor } from '../data/oauthDoctor'
import { checkWaRelay } from '../data/whatsapp'
import type { UserAccount, CreditTerm, DiscountSlab } from '../data/types'

const CREDIT_TERMS: CreditTerm[] = ['Advance', 'Net 15', 'Net 30', 'Net 45', 'Net 60']

export default function SettingsPage() {
  const { settings, updateSettings, resetDemoData, rfqs, emails, users, addUser, updateUser, deleteUser, scanWebFormNow, syncNow, applyCloudSnapshot } = useStore()
  const [copiedOrigin, setCopiedOrigin] = useState(false)
  const pageOrigin = typeof window !== 'undefined' ? window.location.origin : ''
  const isFileOrigin = pageOrigin === 'file://' || pageOrigin === 'null' || !/^https?:/.test(pageOrigin)
  const [threshold, setThreshold] = useState(settings.confidenceThreshold)
  const canActPage = useCanAct() // viewers must not mutate workspace settings
  const [saved, setSaved] = useState(false)
  const [confirmReset, setConfirmReset] = useState(false)

  const [sla, setSla] = useState({
    slaFirstResponseHours: settings.slaFirstResponseHours,
    followUpHours: settings.followUpHours,
    autoNoDecisionDays: settings.autoNoDecisionDays,
  })
  const [slaSaved, setSlaSaved] = useState(false)

  const [pricing, setPricing] = useState(settings.pricing)
  const [pricingSaved, setPricingSaved] = useState(false)

  const [tpl, setTpl] = useState(settings.quoteTemplate ?? { header: '', footer: '' })
  const [tplSaved, setTplSaved] = useState(false)
  const [fuTpl, setFuTpl] = useState(settings.followUpTemplate)
  const [fuSaved, setFuSaved] = useState(false)
  const [waUrl, setWaUrl] = useState(settings.whatsappRelayUrl)
  const [waSaved, setWaSaved] = useState(false)
  const [waChecking, setWaChecking] = useState(false)
  const [waHealth, setWaHealth] = useState<{ ok: boolean; user?: string; phone?: string; error?: string }>({ ok: false })
  const [wfUrl, setWfUrl] = useState(settings.webFormSourceUrl ?? '')
  const [wfChecking, setWfChecking] = useState(false)
  const [wfMsg, setWfMsg] = useState('')
  const [supaCfg, setSupaCfg] = useState(getSupaConfig())
  const [supaUrl, setSupaUrl] = useState(getSupaConfig()?.url ?? '')
  const [supaKey, setSupaKey] = useState(getSupaConfig()?.anonKey ?? '')
  const [supaMsg, setSupaMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [supaBusy, setSupaBusy] = useState(false)
  const checkWa = async () => {
    if (!waUrl.trim()) { setWaHealth({ ok: false, error: 'Enter the relay URL first.' }); return }
    setWaChecking(true)
    const res = await checkWaRelay(waUrl.trim())
    setWaHealth(res)
    setWaChecking(false)
  }
  const [gmailId, setGmailId] = useState(settings.gmailClientId)
  const [gmailSaved, setGmailSaved] = useState(false)
  const [diag, setDiag] = useState<null | { running: boolean; steps?: { label: string; status: 'pass' | 'fail'; detail?: string }[]; hint?: string }>(null)

  const runGmailDiag = async () => {
    const id = (gmailId.trim() || settings.gmailClientId || '').trim()
    if (!id) {
      setDiag({ running: false, steps: [], hint: 'Paste your Google OAuth client ID above first, then run the check.' })
      return
    }
    setDiag({ running: true })
    try {
      const res = await probeConnection(id)
      setDiag({ running: false, steps: res.steps, hint: res.hint })
    } catch (e: any) {
      setDiag({ running: false, steps: [], hint: e?.message ?? 'Check failed unexpectedly.' })
    }
  }

  const flaggedNow = emails.filter(e => e.direction === 'inbound' && e.confidence >= threshold).length
  const belowThreshold = emails.filter(e => e.direction === 'inbound' && e.confidence < threshold).length

  const save = () => {
    updateSettings({ confidenceThreshold: threshold })
    setSaved(true)
    setTimeout(() => setSaved(false), 2200)
  }

  const saveSla = () => {
    updateSettings(sla)
    setSlaSaved(true)
    setTimeout(() => setSlaSaved(false), 2200)
  }

  const setSlab = (i: number, k: keyof DiscountSlab, v: string) =>
    setPricing(p => ({ ...p, discountSlabs: p.discountSlabs.map((s, j) => (j === i ? { ...s, [k]: parseFloat(v) || 0 } : s)) }))

  return (
    <>
      {/* Viewers get a hard read-only lock: a disabled fieldset disables every
          input/select/button inside it natively — no mutations possible. */}
      <fieldset disabled={!canActPage} style={{ border: 'none', margin: 0, padding: 0, minWidth: 0 }}>
      <div className="grid cols-2">
        <div className="card">
          <div className="card-head">
            <Bot size={17} />
            <div>
              <h2 className="card-title">RFQ detection</h2>
              <p className="card-sub">Confidence threshold for flagging intake as an RFQ</p>
            </div>
          </div>
          <div className="card-body">
            <div className="field">
              <label className="label">
                Threshold — {Math.round(threshold * 100)}% confidence counts as "this is an RFQ"
              </label>
              <input type="range" min={50} max={95} step={5} value={Math.round(threshold * 100)} style={{ width: '100%' }}
                onChange={e => setThreshold(parseInt(e.target.value, 10) / 100)} />
              <div className="spread small muted" style={{ marginTop: 4 }}>
                <span>50% — catch more, review more</span>
                <span>95% — conservative</span>
              </div>
            </div>
            <div className="small" style={{ background: 'var(--brand-50)', border: '1px solid var(--brand-100)', borderRadius: 9, padding: '10px 12px', lineHeight: 1.6 }}>
              At {Math.round(threshold * 100)}%: <b>{flaggedNow}</b> of {emails.filter(e => e.direction === 'inbound').length} intake items currently flag as RFQ · {belowThreshold} fall below the line and need human triage.
            </div>
            <div className="mt-14" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <button className="btn primary" onClick={save}><Save size={14} /> Save threshold</button>
              {saved && <span className="badge green">Saved</span>}
            </div>
          </div>
        </div>

        <div className="card">
          <div className="card-head">
            <Clock size={17} />
            <div>
              <h2 className="card-title">Response SLA & follow-up</h2>
              <p className="card-sub">Sprint 1 guardrails — tracked on every RFQ</p>
            </div>
          </div>
          <div className="card-body">
            <div className="grid cols-2" style={{ gap: 10 }}>
              <div className="field" style={{ margin: 0 }}>
                <label className="label">First response SLA (hours)</label>
                <input className="input" type="number" min={1} value={sla.slaFirstResponseHours}
                  onChange={e => setSla(s => ({ ...s, slaFirstResponseHours: parseInt(e.target.value, 10) || 2 }))} />
                <p className="small muted" style={{ margin: '4px 0 0' }}>Sprint 1 target: 2h from intake</p>
              </div>
              <div className="field" style={{ margin: 0 }}>
                <label className="label">Follow-up reminder (hours after send)</label>
                <input className="input" type="number" min={1} value={sla.followUpHours}
                  onChange={e => setSla(s => ({ ...s, followUpHours: parseInt(e.target.value, 10) || 24 }))} />
                <p className="small muted" style={{ margin: '4px 0 0' }}>Sprint 1 target: 24h</p>
              </div>
              <div className="field" style={{ margin: 0, gridColumn: '1 / -1' }}>
                <label className="label">Auto close undecided enquiries after (days)</label>
                <input className="input" type="number" min={1} value={sla.autoNoDecisionDays}
                  onChange={e => setSla(s => ({ ...s, autoNoDecisionDays: parseInt(e.target.value, 10) || 14 }))} />
                <p className="small muted" style={{ margin: '4px 0 0' }}>Sprint 1: 14 days → archived as "No Decision"</p>
              </div>
            </div>
            <hr className="divider" />
            <label className="small" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input type="checkbox" checked={settings.lowStockAlerts}
                onChange={e => updateSettings({ lowStockAlerts: e.target.checked })} />
              Surface low-stock alerts on the dashboard
            </label>
            <div className="mt-14" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <button className="btn primary" onClick={saveSla}><Save size={14} /> Save SLA settings</button>
              {slaSaved && <span className="badge green">Saved</span>}
            </div>
          </div>
        </div>
      </div>

      <div className="card mt-14">
        <div className="card-head">
          <Percent size={17} />
          <div>
            <h2 className="card-title">Smart pricing engine</h2>
            <p className="card-sub">Sprint 1 cost-plus default + Sprint 2 factors: acquisition cost, volume slabs, credit terms, relationship history</p>
          </div>
          <span className={'badge ' + (pricing.useSmartPricing ? 'green' : 'grey')} style={{ marginLeft: 'auto' }}>
            {pricing.useSmartPricing ? 'Smart pricing on' : 'Cost-plus only'}
          </span>
        </div>
        <div className="card-body">
          <div className="grid cols-2" style={{ gap: 14 }}>
            <div className="field" style={{ margin: 0 }}>
              <label className="label">Sprint 1 — default markup on acquisition cost (%)</label>
              <input className="input" type="number" step="0.5" min="0" value={pricing.defaultMarkupPct}
                onChange={e => setPricing(p => ({ ...p, defaultMarkupPct: parseFloat(e.target.value) || 0 }))} />
              <p className="small muted" style={{ margin: '4px 0 0' }}>e.g. 8 → acquired at ₹100, quoted at ₹108</p>
            </div>
            <div className="field" style={{ margin: 0 }}>
              <label className="label">Floor margin on acquisition cost (%) — never quote below</label>
              <input className="input" type="number" step="0.5" min="0" value={pricing.floorMarginPct}
                onChange={e => setPricing(p => ({ ...p, floorMarginPct: parseFloat(e.target.value) || 0 }))} />
              <p className="small muted" style={{ margin: '4px 0 0' }}>Discounts can never breach this floor</p>
            </div>
          </div>

          <hr className="divider" />
          <label className="small" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input type="checkbox" checked={pricing.useSmartPricing}
              onChange={e => setPricing(p => ({ ...p, useSmartPricing: e.target.checked }))} />
            <b>Sprint 2 smart pricing</b> — apply volume slabs, credit-term premium and repeat-customer discount over the cost-plus base
          </label>

          {pricing.useSmartPricing && (
            <>
              <div className="mt-14">
                <div className="label">Volume discount slabs (highest qualifying slab wins)</div>
                <div className="table-wrap" style={{ maxWidth: 520 }}>
                  <table className="tbl">
                    <thead><tr><th>Quantity ≥</th><th>Discount %</th></tr></thead>
                    <tbody>
                      {pricing.discountSlabs.map((s, i) => (
                        <tr key={i}>
                          <td><input className="input" type="number" min="1" value={s.minQty} onChange={e => setSlab(i, 'minQty', e.target.value)} /></td>
                          <td><input className="input" type="number" step="0.5" min="0" value={s.pct} onChange={e => setSlab(i, 'pct', e.target.value)} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <button className="btn sm" style={{ marginTop: 6 }}
                  onClick={() => setPricing(p => ({ ...p, discountSlabs: [...p.discountSlabs, { minQty: 500, pct: 8 }] }))}>
                  Add slab
                </button>
              </div>

              <div className="mt-14">
                <div className="label">Credit-term price adjustment (%) — risk premium per term</div>
                <div className="field-row-3" style={{ flexWrap: 'wrap', gap: 8 }}>
                  {CREDIT_TERMS.map(t => (
                    <div key={t} style={{ flex: '1 1 120px' }}>
                      <label className="small muted">{t}</label>
                      <input className="input" type="number" step="0.5" value={pricing.creditAdjPct?.[t] ?? 0}
                        onChange={e => setPricing(p => ({ ...p, creditAdjPct: { ...p.creditAdjPct, [t]: parseFloat(e.target.value) || 0 } }))} />
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid cols-2 mt-14" style={{ gap: 14 }}>
                <div className="field" style={{ margin: 0 }}>
                  <label className="label">Repeat-customer discount (%)</label>
                  <input className="input" type="number" step="0.5" min="0" value={pricing.relationshipRepeatPct}
                    onChange={e => setPricing(p => ({ ...p, relationshipRepeatPct: parseFloat(e.target.value) || 0 }))} />
                  <p className="small muted" style={{ margin: '4px 0 0' }}>Applied automatically to customers with Won history</p>
                </div>
                <div className="field" style={{ margin: 0 }}>
                  <label className="label">Margin hold threshold (%)</label>
                  <input className="input" type="number" step="0.5" min="0" value={pricing.marginHoldThresholdPct}
                    onChange={e => setPricing(p => ({ ...p, marginHoldThresholdPct: parseFloat(e.target.value) || 0 }))} />
                  <p className="small muted" style={{ margin: '4px 0 0' }}>Quotes below this route to the approver</p>
                </div>
              </div>

              <div className="small mt-14" style={{ background: 'var(--brand-50)', border: '1px solid var(--brand-100)', borderRadius: 9, padding: '10px 12px', lineHeight: 1.6 }}>
                Every quote shows its <b>pricing factors transparently</b> on the RFQ (slab, credit premium, repeat discount, floor).
                The customer-facing email never shows internal margins — the factor breakdown is for the sales desk and approver.
              </div>
            </>
          )}

          <div className="mt-14" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button className="btn primary" onClick={() => { updateSettings({ pricing }); setPricingSaved(true); setTimeout(() => setPricingSaved(false), 2200) }}>
              <Save size={14} /> Save pricing engine
            </button>
            {pricingSaved && <span className="badge green"><CheckCircle2 size={11} /> Saved — new drafts use it immediately</span>}
          </div>
        </div>
      </div>

      <div className="grid cols-2 mt-14">
        <div className="card">
          <div className="card-head">
            <ShieldCheck size={17} />
            <div>
              <h2 className="card-title">Approval routing</h2>
              <p className="card-sub">Exception routing and human-in-the-loop gating</p>
            </div>
          </div>
          <div className="card-body">
            <label className="small" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input type="checkbox" checked={settings.pricing.approvalHoldEnabled}
                onChange={e => { setPricing(p => ({ ...p, approvalHoldEnabled: e.target.checked })); updateSettings({ pricing: { ...settings.pricing, approvalHoldEnabled: e.target.checked } }) }} />
              <b>Hold quotes for approval</b> — route exceptions to the approver
              <span className={`badge ${settings.pricing.approvalHoldEnabled ? 'green' : 'grey'}`}>{settings.pricing.approvalHoldEnabled ? 'On' : 'Off'}</span>
            </label>
            <p className="small muted" style={{ margin: '4px 0 10px' }}>
              When <b>Off</b>: no quote is ever held, the "Awaiting approval" dashboard card disappears and every quote goes straight to the HITL send step.
            </p>
            {settings.pricing.approvalHoldEnabled && (
              <>
                <div className="grid cols-2" style={{ gap: 10 }}>
                  <div className="field" style={{ margin: 0 }}>
                    <label className="label">Hold when margin falls below (%)</label>
                    <input className="input" type="number" step="0.5" min="0" value={pricing.marginHoldThresholdPct}
                      onChange={e => setPricing(p => ({ ...p, marginHoldThresholdPct: parseFloat(e.target.value) || 0 }))} />
                    <p className="small muted" style={{ margin: '4px 0 0' }}>Condition 1 — per-line margin (Sprint 2 threshold)</p>
                  </div>
                  <div className="field" style={{ margin: 0 }}>
                    <label className="label">Hold when quote value exceeds ₹ (0 = off)</label>
                    <input className="input" type="number" step="1000" min="0" value={pricing.approvalValueLimitInr ?? 0}
                      onChange={e => setPricing(p => ({ ...p, approvalValueLimitInr: parseFloat(e.target.value) || 0 }))} />
                    <p className="small muted" style={{ margin: '4px 0 0' }}>Condition 2 — big-ticket quotes need a sign-off</p>
                  </div>
                </div>
                <div className="field mt-8">
                  <label className="label">Approver for held quotes</label>
                  <input className="input" value={settings.pricing.approver}
                    onChange={e => updateSettings({ pricing: { ...settings.pricing, approver: e.target.value } })} />
                  <p className="small muted" style={{ margin: '4px 0 0' }}>
                    Currently held: {rfqs.filter(r => r.status === 'Awaiting Approval').length} quote(s) awaiting {settings.pricing.approver}.
                  </p>
                </div>
              </>
            )}
            <div className="field">
              <label className="label">Default reviewer shown on approvals</label>
              <input className="input" value={settings.reviewer}
                onChange={e => updateSettings({ reviewer: e.target.value })} />
            </div>
            <div className="small" style={{ background: 'var(--brand-50)', border: '1px solid var(--brand-100)', borderRadius: 9, padding: '10px 12px', lineHeight: 1.6 }}>
              Nothing is ever sent automatically — every quote passes the HITL checkpoint on its RFQ page, and the approval is logged in the activity trail with a timestamp.
            </div>
          </div>
        </div>

        <div className="card">
          <div className="card-head">
            <Info size={17} />
            <div>
              <h2 className="card-title">Intake channels</h2>
              <p className="card-sub">Where enquiries arrive — all land in Email & Intake</p>
            </div>
          </div>
          <div className="card-body" style={{ display: 'flex', gap: 18, flexWrap: 'wrap' }}>
            {(['email', 'whatsapp', 'webForm'] as const).map(ch => (
              <label key={ch} className="small" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input type="checkbox" checked={settings.channels[ch]}
                  onChange={e => updateSettings({ channels: { ...settings.channels, [ch]: e.target.checked } })} />
                {ch === 'webForm' ? 'Website contact form' : ch === 'whatsapp' ? 'WhatsApp' : 'Email'}
                <span className={`badge ${settings.channels[ch] ? 'green' : 'grey'}`}>{settings.channels[ch] ? 'Active' : 'Off'}</span>
              </label>
            ))}
            <span className="small muted" style={{ alignSelf: 'center', width: '100%' }}>
              Email is live via Gmail. WhatsApp and the website form land through the same intake triage — simulate them from the inbox page to see the flow.
            </span>
          </div>
        </div>
      </div>

      <div className="card mt-14">
        <div className="card-head">
          <Mail size={17} />
          <div>
            <h2 className="card-title">Gmail connection — real inbox in, real quotes out</h2>
            <p className="card-sub">Reads your Gmail inbox through the bot and sends approved quotes from your account, on the customer's thread</p>
          </div>
          <span className={`badge ${settings.gmailClientId ? 'green' : 'amber'}`} style={{ marginLeft: 'auto' }}>
            {settings.gmailClientId ? 'Client ID saved' : 'Not configured'}
          </span>
        </div>
        <div className="card-body">
          <div className="field" style={{ maxWidth: 560 }}>
            <label className="label">Google OAuth client ID</label>
            <input
              className="input mono"
              placeholder="1234567890-abcdefg.apps.googleusercontent.com"
              value={gmailId}
              onChange={e => setGmailId(e.target.value)}
            />
          </div>
          <div className="mt-8" style={{ maxWidth: 680 }}>
            <button className="btn" onClick={runGmailDiag} disabled={diag?.running}>
              {diag?.running ? <Loader2 size={14} className="spin" /> : <Stethoscope size={14} />}
              {diag?.running ? 'Checking Google sign-in…' : 'Run connection check'}
            </button>
            <span className="small muted" style={{ marginLeft: 8 }}>opens the real Google popup and tells you exactly what (if anything) is wrong</span>
          </div>
          {diag && !diag.running && (
            <div className="small mt-8" style={{
              maxWidth: 680, borderRadius: 9, padding: '10px 12px', lineHeight: 1.7,
              background: diag.steps?.some(s => s.status === 'fail') ? 'var(--red-50, #fef2f2)' : '#f0fdf4',
              border: `1px solid ${diag.steps?.some(s => s.status === 'fail') ? 'var(--red-200, #fecaca)' : '#bbf7d0'}`,
            }}>
              {diag.steps?.map((s, i) => (
                <div key={i} className="spread" style={{ alignItems: 'flex-start', gap: 8 }}>
                  <span>
                    {s.status === 'pass' ? '✅' : <AlertTriangle size={12} style={{ color: '#b91c1c', display: 'inline', verticalAlign: '-1px' }} />}{' '}<b>{s.label}</b>
                    {s.detail && <div className="muted" style={{ marginLeft: 20, whiteSpace: 'pre-wrap' }}>{s.detail}</div>}
                  </span>
                </div>
              ))}
              {diag.hint && (
                <div className="mt-8" style={{ whiteSpace: 'pre-wrap' }}><b>Fix:</b>{' '}{diag.hint}</div>
              )}
            </div>
          )}
          <div className="small" style={{ background: 'var(--brand-50)', border: '1px solid var(--brand-100)', borderRadius: 9, padding: '10px 12px', lineHeight: 1.7, maxWidth: 680 }}>
            <b>Seeing "Error 400: origin_mismatch"?</b> Google rejects sign-in from any URL not registered on the client ID.
            Add this page's exact origin (box below) in <b>Google Cloud Console → APIs &amp; Services → Credentials →
            your OAuth Client ID → Authorized JavaScript origins</b>, save, wait 1–2 minutes, retry.
            <div className="mt-8"><b>One-time Google setup (≈5 minutes):</b><br />
            1. <b>console.cloud.google.com</b> → create a project → <b>APIs &amp; Services → Library</b> → enable <b>Gmail API</b>.<br />
            2. <b>OAuth consent screen</b> → External → fill the app name → add your Gmail address under <b>Test users</b>.<br />
            3. <b>Credentials → Create credentials → OAuth client ID → Web application</b>. Under <b>Authorized JavaScript origins</b> add every origin you open the workspace from (local server + public URL).<br />
            4. Copy the client ID here. Then open <b>Email &amp; Intake → "Connect &amp; read inbox"</b>, sign in with the Google account, and the bot starts reading. Approved quotes are sent from that same account — as replies on the customer's own thread.
            <div className="mt-8 muted">The access token lives only in this browser tab (revoked on Disconnect); scopes: gmail.modify — read inbox + send. Sign-in can never work from a downloaded file (file://) — use the local server or the public URL.</div></div>
          </div>
          <div className="small mt-14" style={{ background: isFileOrigin ? 'var(--red-50)' : '#f8fafd', border: '1px solid var(--line-soft)', borderRadius: 9, padding: '10px 12px', maxWidth: 680, lineHeight: 1.6 }}>
            {isFileOrigin ? (
              <><b>OAuth cannot run from a file.</b> Open the workspace from the local server or the public URL, then connect Gmail there.</>
            ) : (
              <div className="spread">
                <span>
                  <b>This page's origin</b> — the exact value to add under Authorized JavaScript origins:<br />
                  <code className="mono" style={{ fontSize: 13 }}>{pageOrigin}</code>
                </span>
                <button
                  className="btn sm"
                  onClick={() => {
                    navigator.clipboard?.writeText(pageOrigin)
                    setCopiedOrigin(true)
                    setTimeout(() => setCopiedOrigin(false), 1800)
                  }}
                >
                  {copiedOrigin ? <><CheckCircle2 size={13} /> Copied</> : 'Copy origin'}
                </button>
              </div>
            )}
          </div>
          <div className="mt-14" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <button className="btn primary" onClick={() => { updateSettings({ gmailClientId: gmailId.trim() }); setGmailSaved(true); setTimeout(() => setGmailSaved(false), 2200) }}>
              <Save size={14} /> Save client ID
            </button>
            {gmailSaved && <span className="badge green"><CheckCircle2 size={11} /> Saved</span>}
            {settings.gmailClientId && <button className="btn sm" onClick={() => { setGmailId(''); updateSettings({ gmailClientId: '' }) }}>Remove</button>}
            <a className="btn sm" href="/inbox">Go to Email &amp; Intake →</a>
          </div>
        </div>
      </div>

      <div className="card mt-14">
        <div className="card-head">
          <BellRing size={17} />
          <div>
            <h2 className="card-title">Follow-up email template</h2>
            <p className="card-sub">Sent on the customer's thread when a quoted RFQ gets no reply within the follow-up window — placeholders are substituted per RFQ</p>
          </div>
        </div>
        <div className="card-body">
          <div className="field" style={{ maxWidth: 720 }}>
            <label className="label">Message body</label>
            <textarea className="textarea mono" style={{ minHeight: 130 }} value={fuTpl}
              onChange={e => setFuTpl(e.target.value)} />
            <p className="small muted" style={{ margin: '5px 0 0' }}>
              Placeholders: <code>{'{CUSTOMER}'}</code> contact name · <code>{'{REF}'}</code> RFQ ref · <code>{'{DATE}'}</code> original send date · <code>{'{TOTAL}'}</code> quoted value. The mail goes out as a reply on the same Gmail/WhatsApp thread, only when no customer response has been detected.
            </p>
          </div>
          <div className="small" style={{ background: 'var(--brand-50)', border: '1px solid var(--brand-100)', borderRadius: 9, padding: '10px 12px', lineHeight: 1.6, maxWidth: 720 }}>
            <b>Preview</b> (as it would go out for a ₹12,47,430 quote):
            <div className="readonly-box mono mt-8" style={{ whiteSpace: 'pre-wrap', fontSize: 12 }}>
              {fuTpl.replace(/\{CUSTOMER\}/gi, 'Rakesh Menon').replace(/\{REF\}/gi, 'RFQ-2401').replace(/\{DATE\}/gi, '26 Sep, 10:25 pm').replace(/\{TOTAL\}/gi, '₹12,47,430')}
            </div>
          </div>
          <div className="mt-14" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button className="btn primary" onClick={() => { updateSettings({ followUpTemplate: fuTpl }); setFuSaved(true); setTimeout(() => setFuSaved(false), 2200) }}>
              <Save size={14} /> Save follow-up template
            </button>
            {fuSaved && <span className="badge green"><CheckCircle2 size={11} /> Saved</span>}
            <button className="btn sm" onClick={() => setFuTpl(settings.followUpTemplate)}><RotateCcw size={13} /> Revert edits</button>
          </div>
        </div>
      </div>

      <div className="card mt-14">
        <div className="card-head">
          <MessageCircle size={17} />
          <div>
            <h2 className="card-title">WhatsApp Business — automated intake</h2>
            <p className="card-sub">Connect the relay that bridges your WhatsApp Business web session — inbound messages are read automatically and RFQs flagged for drafting</p>
          </div>
          <span className={'badge ' + (waHealth.ok ? 'green' : settings.whatsappRelayUrl ? 'red' : 'amber')} style={{ marginLeft: 'auto' }}>
            {waHealth.ok ? `Connected · ${waHealth.user ?? 'session live'}` : settings.whatsappRelayUrl ? 'Relay unreachable' : 'Not configured'}
          </span>
        </div>
        <div className="card-body">
          <div className="grid cols-2" style={{ gap: 14, maxWidth: 760 }}>
            <div className="field" style={{ margin: 0 }}>
              <label className="label">Relay URL (from the machine where WhatsApp Business web runs)</label>
              <input className="input mono" placeholder="http://192.168.1.20:3010" value={waUrl}
                onChange={e => setWaUrl(e.target.value)} />
            </div>
            <div className="field" style={{ margin: 0, alignSelf: 'end' }}>
              <label className="small" style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
                <input type="checkbox" checked={settings.whatsappAutoScan}
                  onChange={e => updateSettings({ whatsappAutoScan: e.target.checked })} />
                Scan incoming messages every 2 minutes
              </label>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button className="btn primary sm" onClick={() => { updateSettings({ whatsappRelayUrl: waUrl.trim() }); checkWa().then(() => setWaSaved(true)); setTimeout(() => setWaSaved(false), 2200) }}>
                  <Save size={13} /> Save & connect
                </button>
                <button className="btn sm" disabled={waChecking} onClick={checkWa}>
                  {waChecking ? <Loader2 size={13} className="spin" /> : <Stethoscope size={13} />} Test connection
                </button>
                {settings.whatsappRelayUrl && (
                  <button className="btn sm" onClick={() => { setWaUrl(''); updateSettings({ whatsappRelayUrl: '' }); setWaHealth({ ok: false }) }}>Remove</button>
                )}
                {waSaved && <span className="badge green"><CheckCircle2 size={11} /> Saved</span>}
              </div>
            </div>
          </div>
          {waHealth.ok ? (
            <div className="small mt-8" style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 9, padding: '10px 12px', maxWidth: 760, lineHeight: 1.6 }}>
              ✅ Relay is live{waHealth.phone ? ` for ${waHealth.phone}` : ''}. Inbound WhatsApp messages flow into <b>Email &amp; Intake</b> automatically —
              the RFQ detector flags buying messages and they wait in <b>Needs triage</b> for one-click conversion. Nothing is ever sent automatically;
              drafted quotes follow the same HITL approval as email.
            </div>
          ) : settings.whatsappRelayUrl ? (
            <div className="small mt-8" style={{ background: 'var(--red-50, #fef2f2)', border: '1px solid var(--red-200, #fecaca)', borderRadius: 9, padding: '10px 12px', maxWidth: 760, lineHeight: 1.6 }}>
              <AlertTriangle size={12} style={{ display: 'inline', verticalAlign: '-1px' }} /> <b>{waHealth.error ?? 'Relay unreachable.'}</b> Check the machine is on and the relay process is running.
            </div>
          ) : (
            <div className="small mt-8" style={{ background: 'var(--brand-50)', border: '1px solid var(--brand-100)', borderRadius: 9, padding: '10px 12px', maxWidth: 760, lineHeight: 1.7 }}>
              <b>One-time setup (≈10 minutes, on the PC that stays signed in to WhatsApp Business web):</b>
              <div className="mt-8">1. Install Node.js, then run:<br />
                <code className="mono" style={{ fontSize: 11.5 }}>&nbsp;&nbsp;npx rs-wa-relay@latest --port 3010</code><br />
                2. Scan the QR code once with the WhatsApp Business phone app (same as WhatsApp Web).<br />
                3. Paste the relay URL here (e.g. <code>http://192.168.1.20:3010</code>) and press <b>Save &amp; connect</b>.</div>
              <div className="mt-8 muted">Messages are read-only — the relay never sends on your behalf. Until it's connected, WhatsApp enquiries can still be simulated on the Email &amp; Intake page.</div>
            </div>
          )}
        </div>
      </div>

      <div className="card mt-14">
        <div className="card-head">
          <Globe size={17} />
          <div>
            <h2 className="card-title">Website form &amp; Google Sheets — automated intake</h2>
            <p className="card-sub">Point the bot at your site's form endpoint or a published Google Sheet — every new row is read and classified as RFQ / not-RFQ automatically</p>
          </div>
          <span className={'badge ' + (settings.webFormSourceUrl ? (settings.webFormAutoScan ? 'green' : 'blue') : 'amber')} style={{ marginLeft: 'auto' }}>
            {settings.webFormSourceUrl ? (settings.webFormAutoScan ? 'Polling every 2 min' : 'Saved — manual scan') : 'Not configured'}
          </span>
        </div>
        <div className="card-body">
          <div className="grid cols-2" style={{ gap: 14, maxWidth: 760 }}>
            <div className="field" style={{ margin: 0 }}>
              <label className="label">Form endpoint or Google Sheet link</label>
              <input className="input mono" placeholder="https://docs.google.com/spreadsheets/d/…/edit" value={wfUrl}
                onChange={e => setWfUrl(e.target.value)} />
              <p className="small muted" style={{ margin: '4px 0 0' }}>
                The bot converts a normal Google Sheet link to its CSV feed automatically. The sheet must be shared <b>Anyone with the link → Viewer</b>.
              </p>
            </div>
            <div className="field" style={{ margin: 0, alignSelf: 'end' }}>
              <label className="small" style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
                <input type="checkbox" checked={settings.webFormAutoScan}
                  onChange={e => updateSettings({ webFormAutoScan: e.target.checked })} />
                Poll for new submissions every 2 minutes
              </label>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button className="btn primary sm" disabled={wfChecking} onClick={async () => {
                  const url = wfUrl.trim()
                  updateSettings({ webFormSourceUrl: url })
                  setWfChecking(true); setWfMsg('')
                  const r = await scanWebFormNow(url || undefined)
                  setWfChecking(false)
                  setWfMsg(r.error ?? `Imported ${r.fresh} row(s) — ${r.flagged} flagged as RFQ.`)
                }}>
                  {wfChecking ? <Loader2 size={13} className="spin" /> : <Save size={13} />} Save &amp; scan now
                </button>
                {settings.webFormSourceUrl && (
                  <button className="btn sm" disabled={wfChecking} onClick={async () => {
                    setWfChecking(true); setWfMsg('')
                    const r = await scanWebFormNow()
                    setWfChecking(false)
                    setWfMsg(r.error ?? `Imported ${r.fresh} new row(s) — ${r.flagged} flagged as RFQ.`)
                  }}><RefreshCw size={13} /> Scan now</button>
                )}
                {settings.webFormSourceUrl && (
                  <button className="btn sm" onClick={() => { setWfUrl(''); updateSettings({ webFormSourceUrl: '', webFormRowsSeen: 0 }); setWfMsg('') }}>Remove</button>
                )}
              </div>
            </div>
          </div>
          {wfMsg && (
            <div className="small mt-8" style={{ maxWidth: 760, borderRadius: 9, padding: '10px 12px', lineHeight: 1.6, background: /Imported/.test(wfMsg) ? '#f0fdf4' : 'var(--red-50, #fef2f2)', border: `1px solid ${/Imported/.test(wfMsg) ? '#bbf7d0' : 'var(--red-200, #fecaca)'}` }}>
              {/Imported/.test(wfMsg) ? '✅ ' : <AlertTriangle size={12} style={{ display: 'inline', verticalAlign: '-1px' }} />} {wfMsg}
            </div>
          )}
          <div className="small mt-8" style={{ background: 'var(--brand-50)', border: '1px solid var(--brand-100)', borderRadius: 9, padding: '10px 12px', lineHeight: 1.7, maxWidth: 760 }}>
            <b>How to connect the website form:</b>
            <div className="mt-8"><b>Option A — Google Sheets (easiest).</b> Make your form write each submission as a row (Google Forms does this natively; most form plugins can sync to Sheets). Paste the link above — the bot reads <b>row 1 as headers</b> (needs a <code>Message</code>/<code>Requirement</code> column; <code>Name</code>/<code>Customer</code> optional) and every new row from row 2 onwards goes through the same RFQ bot as email and WhatsApp.</div>
            <div className="mt-8"><b>Option B — your own endpoint.</b> Point the bot at any URL that returns JSON (e.g. <code>[{'{'}"name": "…", "message": "…"{'}'}]</code>) or CSV — a form-handler webhook, Zapier/Make hook, or a small script on your server.</div>
            <div className="mt-8 muted">New enquiries land in <b>Email &amp; Intake</b> as "Website Form" items — flagged ones wait in <b>Needs triage</b> for one-click conversion. Nothing is sent automatically; drafted quotes follow the same HITL approval as every other channel.</div>
          </div>
        </div>
      </div>

      <div className="card mt-14">
        <div className="card-head">
          <FileText size={17} />
          <div>
            <h2 className="card-title">Quote email template — letterhead &amp; signature</h2>
            <p className="card-sub">Every drafted/sent quote follows this frame: your header on top, the priced body (auto-generated from line items) in the middle, your footer at the bottom</p>
          </div>
        </div>
        <div className="card-body">
          <div className="grid cols-2" style={{ gap: 14 }}>
            <div className="field" style={{ margin: 0 }}>
              <label className="label">Header — company letterhead (top of every quote email)</label>
              <textarea className="textarea mono" style={{ minHeight: 120 }} value={tpl.header}
                onChange={e => setTpl(t => ({ ...t, header: e.target.value }))}
                placeholder={'RS CABLES & WIRES\nAddress · phone · email\nGSTIN'} />
              <p className="small muted" style={{ margin: '5px 0 0' }}>Write {'{DATE}'} and {'{CUSTOMER}'} anywhere — they become the send date and greeting name automatically.</p>
            </div>
            <div className="field" style={{ margin: 0 }}>
              <label className="label">Footer — terms &amp; signature (bottom of every quote email)</label>
              <textarea className="textarea mono" style={{ minHeight: 120 }} value={tpl.footer}
                onChange={e => setTpl(t => ({ ...t, footer: e.target.value }))}
                placeholder={'Terms: ex-works, ex-GST, validity…\nFor RS Cables & Wires — Sales Desk'} />
              <p className="small muted" style={{ margin: '5px 0 0' }}>The middle (priced items, totals, credit terms) is always generated from the RFQ's live line data — never editable here.</p>
            </div>
          </div>
          <div className="mt-14" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button className="btn primary" onClick={() => { updateSettings({ quoteTemplate: tpl }); setTplSaved(true); setTimeout(() => setTplSaved(false), 2200) }}>
              <Save size={14} /> Save template
            </button>
            {tplSaved && <span className="badge green"><CheckCircle2 size={11} /> Saved — new drafts and sends use it immediately</span>}
            <button className="btn sm" onClick={() => { setTpl(settings.quoteTemplate ?? { header: '', footer: '' }) }}>
              <RotateCcw size={13} /> Revert edits
            </button>
          </div>
        </div>
      </div>

      {/* ============ Cloud database (Supabase) ============ */}
      <div className="card mt-14">
        <div className="card-head">
          <Globe size={17} />
          <div>
            <h2 className="card-title">Cloud database — Supabase</h2>
            <p className="card-sub">Every entity (RFQs, lines, intake, catalogue, vendors, movements, trail, settings) syncs here; this browser keeps an offline copy</p>
          </div>
          <span className={'badge ' + (supaCfg ? 'green' : 'amber')} style={{ marginLeft: 'auto' }}>
            {supaCfg ? 'Connected' : 'Not configured'}
          </span>
        </div>
        <div className="card-body">
          <div className="grid cols-2" style={{ gap: 14, maxWidth: 760 }}>
            <div className="field" style={{ margin: 0 }}>
              <label className="label">Project URL</label>
              <input className="input mono" placeholder="https://xxxx.supabase.co" value={supaUrl} onChange={e => setSupaUrl(e.target.value)} />
            </div>
            <div className="field" style={{ margin: 0 }}>
              <label className="label">anon public key</label>
              <input className="input mono" placeholder="eyJhbGciOi…" value={supaKey} onChange={e => setSupaKey(e.target.value)} />
            </div>
          </div>
          <div className="mt-8" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <button className="btn primary sm" disabled={supaBusy} onClick={async () => {
              setSupaBusy(true); setSupaMsg(null)
              setSupaConfig({ url: supaUrl.trim(), anonKey: supaKey.trim() })
              setSupaCfg({ url: supaUrl.trim(), anonKey: supaKey.trim() })
              const r = await pingSupabase()
              setSupaMsg(r.ok
                ? { ok: true, text: 'Connected — the workspace now syncs to this project. Sign out & sign in once to pull the cloud data.' }
                : { ok: false, text: r.error ?? 'Could not reach the project.' })
              setSupaBusy(false)
            }}>
              {supaBusy ? <Loader2 size={13} className="spin" /> : <Save size={13} />} Save &amp; test connection
            </button>
            <button className="btn sm" disabled={supaBusy} onClick={async () => {
              setSupaBusy(true); setSupaMsg(null)
              try { await syncNow(); setSupaMsg({ ok: true, text: 'Pushed the current workspace to Supabase (upserted every entity).' }) }
              catch (e: any) { setSupaMsg({ ok: false, text: String(e?.message ?? e).slice(0, 200) }) }
              setSupaBusy(false)
            }}>
              <RefreshCw size={13} /> Push local → cloud now
            </button>
            <button className="btn sm" disabled={supaBusy} onClick={async () => {
              setSupaBusy(true); setSupaMsg(null)
              try { await applyCloudSnapshot(getSupaSession()?.token); setSupaMsg({ ok: true, text: 'Pulled the cloud snapshot into this browser.' }) }
              catch (e: any) { setSupaMsg({ ok: false, text: String(e?.message ?? e).slice(0, 200) }) }
              setSupaBusy(false)
            }}>
              <RotateCcw size={13} /> Pull cloud → local now
            </button>
            {supaCfg && <button className="btn sm" onClick={() => { setSupaConfig(null); setSupaCfg(null); setSupaUrl(''); setSupaKey(''); setSupaMsg(null) }}>Disconnect</button>}
          </div>
          {supaMsg && (
            <div className="small mt-8" style={{ maxWidth: 760, borderRadius: 9, padding: '10px 12px', lineHeight: 1.6, background: supaMsg.ok ? '#f0fdf4' : 'var(--red-50, #fef2f2)', border: `1px solid ${supaMsg.ok ? '#bbf7d0' : 'var(--red-200, #fecaca)'}` }}>
              {supaMsg.ok ? '✅ ' : <AlertTriangle size={12} style={{ display: 'inline', verticalAlign: '-1px' }} />} {supaMsg.text}
            </div>
          )}
          <div className="small muted mt-8" style={{ maxWidth: 760, lineHeight: 1.6 }}>
            The anon key is safe in the browser — row-level security is the gate (Viewers read-only,
            Sales Executives operational, only Approvers write settings). Auth users are created in
            Supabase → Authentication with <code>{'{"role": …, "name": …}'}</code> metadata — see
            <b> supabase/SETUP.md</b> in the repo. Signing in then authenticates against the cloud and
            pulls this workspace automatically.
          </div>
        </div>
      </div>

      <UsersCard
        users={users}
        addUser={addUser}
        updateUser={updateUser}
        deleteUser={deleteUser}
      />

      <div className="card mt-14" style={{ borderColor: '#f3caca' }}>
        <div className="card-head">
          <RotateCcw size={17} color="#dc2626" />
          <div>
            <h2 className="card-title">Demo data</h2>
            <p className="card-sub">Everything you enter is stored locally in this browser</p>
          </div>
        </div>
        <div className="card-body spread">
          <span className="small muted">
            {rfqs.length} RFQs · {emails.length} intake items · {users.length} users · full local persistence. Reset restores the original showcase dataset.
          </span>
          {canActPage ? (
            confirmReset ? (
              <span style={{ display: 'flex', gap: 8 }}>
                <button className="btn" onClick={() => setConfirmReset(false)}>Cancel</button>
                <button className="btn danger" onClick={() => { resetDemoData(); setConfirmReset(false) }}>Yes, reset everything</button>
              </span>
            ) : (
              <button className="btn danger" onClick={() => setConfirmReset(true)}><RotateCcw size={14} /> Reset demo data</button>
            )
          ) : (
            <span className="badge grey">View-only account</span>
          )}
        </div>
      </div>
      </fieldset>
    </>
  )
}

// ============ Users & access ============
const ROLE_OPTS: UserAccount['role'][] = ['Approver', 'Sales Executive', 'Viewer']

function UsersCard({ users, addUser, updateUser, deleteUser }: {
  users: UserAccount[]
  addUser: (v: { name: string; email: string; password: string; role: UserAccount['role'] }) => { ok: boolean; error?: string }
  updateUser: (id: string, v: Partial<Omit<UserAccount, 'id' | 'passwordHash'>> & { password?: string }) => { ok: boolean; error?: string }
  deleteUser: (id: string) => { ok: boolean; error?: string }
}) {
  const [showForm, setShowForm] = useState(false)
  const canAct = useCanAct() // viewers can see the roster but never add/edit/deactivate/delete users
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'Sales Executive' as UserAccount['role'] })
  const [editingId, setEditingId] = useState<string | null>(null)
  const [edit, setEdit] = useState<{ name: string; email: string; role: UserAccount['role']; password: string } | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)

  const flash = (ok: boolean, text: string) => { setMsg({ ok, text }); setTimeout(() => setMsg(null), 3200) }

  const submitNew = (e: React.FormEvent) => {
    e.preventDefault()
    const res = addUser(form)
    if (res.ok) {
      flash(true, `Account created — ${form.email} can now sign in.`)
      setForm({ name: '', email: '', password: '', role: 'Sales Executive' })
      setShowForm(false)
    } else flash(false, res.error ?? 'Could not create the account.')
  }

  const submitEdit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!editingId || !edit) return
    const res = updateUser(editingId, {
      name: edit.name, email: edit.email, role: edit.role,
      ...(edit.password ? { password: edit.password } : {}),
    })
    if (res.ok) { flash(true, 'Account updated.'); setEditingId(null); setEdit(null) }
    else flash(false, res.error ?? 'Could not update the account.')
  }

  return (
    <div className="card mt-14">
      <div className="card-head">
        <Users size={17} />
        <div>
          <h2 className="card-title">Users &amp; access</h2>
          <p className="card-sub">Create sign-in accounts for your team — each person logs in with their own email and password. Approvers clear held quotes.</p>
        </div>
        <button className="btn primary sm" style={{ marginLeft: 'auto' }} onClick={() => setShowForm(s => !s)} disabled={!canAct} title={canAct ? undefined : 'View-only account'}>
          <UserPlus size={14} /> Add user
        </button>
      </div>
      <div className="card-body">
        {msg && (
          <div className="small" style={{
            display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12, padding: '8px 12px', borderRadius: 9,
            background: msg.ok ? 'var(--green-50)' : 'var(--red-50)', color: msg.ok ? 'var(--green-700)' : 'var(--red-700)',
          }}>
            {msg.ok ? <CheckCircle2 size={13} /> : <AlertTriangle size={13} />} {msg.text}
          </div>
        )}

        {showForm && (
          <form onSubmit={submitNew} className="user-form" style={{ marginBottom: 14 }}>
            <div className="grid cols-2" style={{ gap: 10 }}>
              <div className="field" style={{ margin: 0 }}>
                <label className="label">Full name</label>
                <input className="input" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} placeholder="e.g. Gaurav Sharma" />
              </div>
              <div className="field" style={{ margin: 0 }}>
                <label className="label">Email (used to sign in)</label>
                <input className="input" type="email" value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} placeholder="name@rscables.in" />
              </div>
              <div className="field" style={{ margin: 0 }}>
                <label className="label">Password (min 6 chars)</label>
                <input className="input" type="text" value={form.password} onChange={e => setForm(f => ({ ...f, password: e.target.value }))} placeholder="Set an initial password" />
              </div>
              <div className="field" style={{ margin: 0 }}>
                <label className="label">Role</label>
                <select className="input" value={form.role} onChange={e => setForm(f => ({ ...f, role: e.target.value as UserAccount['role'] }))}>
                  {ROLE_OPTS.map(r => <option key={r} value={r}>{r}</option>)}
                </select>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
              <button className="btn primary sm" type="submit"><UserPlus size={13} /> Create account</button>
              <button className="btn sm" type="button" onClick={() => setShowForm(false)}>Cancel</button>
            </div>
          </form>
        )}

        <div className="user-rows">
          {users.map(u => (
            <div key={u.id} className="user-row">
              {editingId === u.id && edit ? (
                <form onSubmit={submitEdit} style={{ width: '100%' }}>
                  <div className="grid cols-2" style={{ gap: 8 }}>
                    <input className="input" value={edit.name} onChange={e => setEdit(x => x && { ...x, name: e.target.value })} placeholder="Name" />
                    <input className="input" type="email" value={edit.email} onChange={e => setEdit(x => x && { ...x, email: e.target.value })} placeholder="Email" />
                    <select className="input" value={edit.role} onChange={e => setEdit(x => x && { ...x, role: e.target.value as UserAccount['role'] })}>
                      {ROLE_OPTS.map(r => <option key={r} value={r}>{r}</option>)}
                    </select>
                    <input className="input" type="text" value={edit.password} onChange={e => setEdit(x => x && { ...x, password: e.target.value })} placeholder="New password (leave blank to keep)" />
                  </div>
                  <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                    <button className="btn primary sm" type="submit"><Save size={13} /> Save</button>
                    <button className="btn sm" type="button" onClick={() => { setEditingId(null); setEdit(null) }}>Cancel</button>
                  </div>
                </form>
              ) : (
                <>
                  <div className="avatar" style={{ flexShrink: 0 }}>{u.name.split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase()}</div>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="small" style={{ fontWeight: 700 }}>
                      {u.name}
                      <span className={`badge ${u.role === 'Approver' ? 'teal' : u.role === 'Sales Executive' ? 'blue' : ''}`} style={{ marginLeft: 8 }}>{u.role}</span>
                      {!u.active && <span className="badge" style={{ marginLeft: 6, background: 'var(--red-50)', color: 'var(--red-700)' }}>Deactivated</span>}
                    </div>
                    <div className="small muted" style={{ wordBreak: 'break-all' }}>{u.email}</div>
                    <div className="small muted" style={{ fontSize: 11 }}>
                      {u.lastLoginAt ? `Last signed in ${timeAgo(u.lastLoginAt)}` : 'Never signed in'}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexShrink: 0, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    {canAct ? (
                      <>
                        <button
                          className={`btn sm ${u.active ? '' : 'primary'}`}
                          onClick={() => { const r = updateUser(u.id, { active: !u.active }); if (!r.ok) flash(false, r.error ?? '') }}
                          title={u.active ? 'Block sign-in for this account' : 'Allow sign-in again'}
                        >
                          {u.active ? 'Deactivate' : 'Reactivate'}
                        </button>
                        <button className="btn sm" onClick={() => { setEditingId(u.id); setEdit({ name: u.name, email: u.email, role: u.role, password: '' }) }}>
                          <KeyIcon size={13} /> Edit
                        </button>
                        {confirmDelete === u.id ? (
                          <>
                            <button className="btn danger sm" onClick={() => { const r = deleteUser(u.id); if (!r.ok) flash(false, r.error ?? ''); setConfirmDelete(null) }}>Confirm</button>
                            <button className="btn sm" onClick={() => setConfirmDelete(null)}>Keep</button>
                          </>
                        ) : (
                          <button className="btn sm" style={{ color: 'var(--red-600)' }} onClick={() => setConfirmDelete(u.id)} title="Remove account">
                            <Trash2 size={13} />
                          </button>
                        )}
                      </>
                    ) : (
                      <span className="badge grey">View-only</span>
                    )}
                  </div>
                </>
              )}
            </div>
          ))}
        </div>
        <div className="small muted" style={{ marginTop: 10, lineHeight: 1.55 }}>
          Passwords are stored salted &amp; hashed — never in plain text. New accounts can sign in immediately with the
          credentials you set. Deactivated accounts keep their data but cannot log in.
        </div>
      </div>
    </div>
  )
}
