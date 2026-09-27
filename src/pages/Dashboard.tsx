import React, { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, Cell,
} from 'recharts'
import {
  Inbox as InboxIcon, FileText, Package, Clock, ShieldAlert, BellRing, Trophy,
  ChevronRight, AlertTriangle, TrendingUp, Users, MessageCircle,
} from 'lucide-react'
import { useStore } from '../store'
import { rfqTotal } from '../data/pricing'
import { inr, timeAgo } from '../ui/helpers'

const DAY_MS = 86_400_000
const CHANNEL_COLORS: Record<string, string> = {
  Email: '#2563eb', Gmail: '#2563eb', WhatsApp: '#16a34a', 'Website Form': '#9333ea',
}

function dayKey(iso: string): string {
  const d = new Date(iso)
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}-${d.getDay()}`
}

export default function Dashboard() {
  const { rfqs, emails, products, activity, settings } = useStore()
  const navigate = useNavigate()

  // ---- KPI counts (live) ----
  // Needs-triage, split by intake channel: mail vs WhatsApp.
  const triageEmail = emails.filter(e => e.direction === 'inbound' && e.isRFQ && !e.converted && e.channel !== 'WhatsApp').length
  const triageWhatsApp = emails.filter(e => e.direction === 'inbound' && e.isRFQ && !e.converted && e.channel === 'WhatsApp').length
  const openCount = rfqs.filter(r => ['New', 'In Review', 'Sourcing'].includes(r.status)).length
  // Approval hold is a toggle: when OFF, quotes are never held and the
  // "Awaiting approval" KPI/rows must not show anywhere.
  const holdCount = settings.pricing.approvalHoldEnabled
    ? rfqs.filter(r => r.status === 'Awaiting Approval').length
    : 0
  const wonCount = rfqs.filter(r => r.status === 'Won').length
  const lostCount = rfqs.filter(r => r.status === 'Lost').length
  const lowStock = products.filter(p => p.stock <= p.reorderLevel).length
  const openValue = rfqs.filter(r => ['New', 'In Review', 'Sourcing', 'Awaiting Approval'].includes(r.status))
    .reduce((s, r) => s + rfqTotal(r), 0)
  const winRate = wonCount + lostCount > 0 ? Math.round((wonCount / (wonCount + lostCount)) * 100) : null

  // ---- SLA breaches + follow-ups due (Sprint 1 guardrails) ----
  const slaBreaches = rfqs.filter(r =>
    ['New', 'In Review', 'Sourcing'].includes(r.status) &&
    r.firstResponseDueAt && Date.now() > new Date(r.firstResponseDueAt).getTime(),
  )
  const followUpsDue = rfqs.filter(r =>
    r.status === 'Quote Sent' && r.followUpDueAt && !r.followUpSentAt && !r.customerRepliedAt && Date.now() > new Date(r.followUpDueAt).getTime(),
  )
  const followUpsAhead = rfqs.filter(r =>
    r.status === 'Quote Sent' && r.followUpDueAt && !r.followUpSentAt && !r.customerRepliedAt && Date.now() <= new Date(r.followUpDueAt).getTime(),
  )

  const card = (
    icon: React.ReactNode, label: string, value: string | number, sub: string,
    to: string, tone: 'blue' | 'amber' | 'green' | 'red' = 'blue',
  ) => (
    <button className={`kpi-card tone-${tone}`} onClick={() => navigate(to)}>
      <div className="kpi-icon">{icon}</div>
      <div className="kpi-body">
        <div className="kpi-value">{value}</div>
        <div className="kpi-label">{label}</div>
        <div className="kpi-sub">{sub}</div>
      </div>
      <ChevronRight size={16} className="kpi-go" />
    </button>
  )

  // ---- Chart data ----
  const [range, setRange] = useState<7 | 14 | 30>(7)
  const [tick, setTick] = useState(0)
  useMemo(() => { const t = setInterval(() => setTick(x => x + 1), 60_000); return () => clearInterval(t) }, [])

  const { intakeData, channelKeys, followData, maxStack } = useMemo(() => {
    void tick
    // Follow-up chart: a quote sent today becomes +1 on THIS day + 24h, so the
    // bar can land on a FUTURE day — the window therefore runs from
    // (range-1 days ago) to (range/2 days ahead).
    const ahead = Math.max(2, Math.round(range / 2))
    const start = new Date(); start.setHours(0, 0, 0, 0)
    start.setDate(start.getDate() - (range - 1))
    const days: { key: string; label: string; leads: Record<string, number>; follow: number }[] = []
    for (let i = 0; i < range + ahead; i++) {
      const d = new Date(start.getTime() + i * DAY_MS)
      days.push({ key: dayKey(d.toISOString()), label: d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }), leads: {}, follow: 0 })
    }
    const idx = new Map(days.map((d, i) => [d.key, i]))
    const todayIdx = range - 1

    emails.filter(e => e.direction === 'inbound').forEach(e => {
      const i = idx.get(dayKey(e.at))
      if (i === undefined || i > todayIdx) return
      const ch = e.channel || 'Email'
      days[i].leads[ch] = (days[i].leads[ch] ?? 0) + 1
    })

    rfqs.forEach(r => {
      if (r.status !== 'Quote Sent' || r.followUpSentAt || r.customerRepliedAt || !r.followUpDueAt) return
      const i = idx.get(dayKey(r.followUpDueAt))
      if (i !== undefined) days[i].follow++
    })

    // intake chart only shows the past window; follow-up chart shows past + future
    const ck = [...new Set(days.slice(0, range).flatMap(d => Object.keys(d.leads)))]
    const intake = days.slice(0, range).map(d => ({ label: d.label, ...d.leads, _total: Object.values(d.leads).reduce((a, b) => a + b, 0) }))
    const follow = days.map(d => ({ label: d.label, 'Follow-ups due': d.follow, _future: days.indexOf(d) > todayIdx }))
    const maxStack = Math.max(1, ...intake.map(d => d._total), ...follow.map(d => d['Follow-ups due']))
    return { intakeData: intake, channelKeys: ck, followData: follow, maxStack }
  }, [emails, rfqs, range, tick])

  return (
    <div className="stack">
      {/* ============ Action KPIs — every card deep-links into the flow ============ */}
      <div className="kpi-grid">
        {card(<InboxIcon size={19} />, 'RFQ mails to triage', triageEmail, 'email RFQs awaiting review', '/inbox?f=needs-triage', triageEmail ? 'blue' : 'green')}
        {card(<MessageCircle size={19} />, 'WhatsApp to triage', triageWhatsApp, 'WhatsApp RFQs awaiting review', '/whatsapp', triageWhatsApp ? 'green' : 'green')}
        {card(<FileText size={19} />, 'Open RFQs', openCount, `${inr(openValue)} quoted value in flow`, '/rfqs', 'blue')}
        {settings.pricing.approvalHoldEnabled && card(<ShieldAlert size={19} />, 'Awaiting approval', holdCount, 'margin below threshold — approver decision', '/rfqs?status=Awaiting Approval', holdCount ? 'amber' : 'green')}
        {card(<Clock size={19} />, 'SLA breached', slaBreaches.length, `first response due within ${settings.slaFirstResponseHours}h`, '/rfqs', slaBreaches.length ? 'red' : 'green')}
        {card(<Package size={19} />, 'Low / out of stock', lowStock, 'SKUs at or below reorder level', '/inventory?stock=Low', lowStock ? 'amber' : 'green')}
        {card(<Trophy size={19} />, 'Win rate', winRate === null ? '—' : `${winRate}%`, `${wonCount} won · ${lostCount} lost`, '/rfqs', 'green')}
      </div>

      {/* ============ Charts — recharts ============ */}
      <div className="grid cols-2" style={{ gap: 16, alignItems: 'stretch' }}>
        <div className="card chart-card">
          <div className="card-head" style={{ flexWrap: 'wrap', gap: 8 }}>
            <div>
              <h2 className="card-title">RFQ intakes per day</h2>
              <p className="card-sub">Stacked by channel — email, WhatsApp, website form</p>
            </div>
          </div>
          <div className="card-body chart-body">
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={intakeData} margin={{ top: 4, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--line-soft)" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 10, fill: 'var(--muted)' }} interval="preserveStartEnd" />
                <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: 'var(--muted)' }} domain={[0, Math.max(3, maxStack + 1)]} />
                <Tooltip cursor={{ fill: 'rgba(37,99,235,0.05)' }} contentStyle={{ borderRadius: 10, border: '1px solid var(--line)', fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                {channelKeys.map(ch => (
                  <Bar key={ch} dataKey={ch} stackId="intake" fill={CHANNEL_COLORS[ch] ?? '#64748b'} radius={[0, 0, 0, 0]} maxBarSize={34} />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card chart-card">
          <div className="card-head" style={{ flexWrap: 'wrap', gap: 8 }}>
            <div>
              <h2 className="card-title">Follow-ups due</h2>
              <p className="card-sub">Each sent quote lands here {settings.followUpHours}h later — right side shows the coming days</p>
            </div>
            <button
              className={'btn sm ' + (followUpsDue.length ? 'primary' : '')}
              onClick={() => navigate('/rfqs?followup=due')}
              title="Open the follow-up queue — only RFQs whose follow-up email is due"
            >
              <BellRing size={13} /> Follow-up queue{followUpsDue.length ? ` (${followUpsDue.length})` : ''}
            </button>
          </div>
          <div className="card-body chart-body">
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={followData} margin={{ top: 4, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--line-soft)" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 10, fill: 'var(--muted)' }} interval="preserveStartEnd" />
                <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: 'var(--muted)' }} domain={[0, Math.max(3, maxStack + 1)]} />
                <Tooltip cursor={{ fill: 'rgba(217,119,6,0.05)' }} contentStyle={{ borderRadius: 10, border: '1px solid var(--line)', fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="Follow-ups due" fill="#d97706" radius={[6, 6, 0, 0]} maxBarSize={34}
                  onClick={(_: any, i: number) => { if (followData[i]?.['Follow-ups due']) navigate('/rfqs?followup=due') }}
                  className="bar-click" />
              </BarChart>
            </ResponsiveContainer>
            <div className="small muted" style={{ marginTop: 4 }}>
              {followUpsDue.length} need action now · {followUpsAhead.length} scheduled in the coming days
            </div>
          </div>
        </div>
      </div>

      {/* ============ Needs attention ============ */}
      {(slaBreaches.length > 0 || followUpsDue.length > 0 || holdCount > 0) && (
        <div className="card">
          <div className="card-head">
            <div>
              <h2>Needs attention today</h2>
              <p className="muted" style={{ fontSize: 13 }}>Sprint 1 guardrails — SLA, follow-ups and approval exceptions.</p>
            </div>
          </div>
          <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {slaBreaches.slice(0, 3).map(r => (
              <button key={r.id} className="attn-row" onClick={() => navigate(`/rfqs/${r.id}`)}>
                <AlertTriangle size={15} color="#dc2626" />
                <span><b>{r.ref}</b> · {r.customer} — first response SLA breached</span>
                <span className="muted small">{timeAgo(r.firstResponseDueAt)} over</span>
                <ChevronRight size={14} />
              </button>
            ))}
            {followUpsDue.slice(0, 2).map(r => (
              <button key={r.id} className="attn-row" onClick={() => navigate(`/rfqs/${r.id}`)}>
                <BellRing size={15} color="#d97706" />
                <span><b>{r.ref}</b> · {r.customer} — {settings.followUpHours}h follow-up due, no reply on thread</span>
                <span className="muted small">{timeAgo(r.followUpDueAt)}</span>
                <ChevronRight size={14} />
              </button>
            ))}
            {holdCount > 0 && (
              <button className="attn-row" onClick={() => navigate('/rfqs?status=Awaiting Approval')}>
                <ShieldAlert size={15} color="#d97706" />
                <span><b>{holdCount} quote{holdCount === 1 ? '' : 's'}</b> held — {settings.pricing.approvalValueLimitInr > 0 ? `below ${settings.pricing.marginHoldThresholdPct}% margin or over ${inr(settings.pricing.approvalValueLimitInr)}` : `below the ${settings.pricing.marginHoldThresholdPct}% margin threshold`}</span>
                <span className="muted small">approver: {settings.pricing.approver}</span>
                <ChevronRight size={14} />
              </button>
            )}
          </div>
        </div>
      )}

      {/* ============ Lower grid: funnel + stock + activity ============ */}
      <div className="grid3">
        <div className="card">
          <div className="card-head"><h2>Pipeline funnel</h2></div>
          <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {[
              { label: 'Intake (all enquiries)', n: emails.filter(e => e.direction === 'inbound').length, cls: 'blue' },
              { label: 'RFQ created', n: rfqs.length, cls: 'blue' },
              { label: 'Quote sent', n: rfqs.filter(r => ['Quote Sent', 'Won', 'Lost'].includes(r.status)).length, cls: 'violet' },
              { label: 'Won', n: wonCount, cls: 'green' },
            ].map(row => (
              <div key={row.label} className="spread" style={{ fontSize: 13 }}>
                <span className="muted">{row.label}</span>
                <span className={`badge ${row.cls}`}>{row.n}</span>
              </div>
            ))}
            {winRate !== null && (
              <div className="spread" style={{ fontSize: 13, borderTop: '1px solid var(--line-soft)', paddingTop: 8 }}>
                <span className="muted"><TrendingUp size={12} style={{ verticalAlign: -2 }} /> Win rate</span>
                <b>{winRate}%</b>
              </div>
            )}
            <button className="btn sm" style={{ marginTop: 4 }} onClick={() => navigate('/rfqs')}>Open RFQ pipeline</button>
          </div>
        </div>

        <div className="card">
          <div className="card-head">
            <h2>Stock watch</h2>
            <button className="btn sm" onClick={() => navigate('/inventory?stock=Low')}>View all</button>
          </div>
          <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {products.filter(p => p.stock <= p.reorderLevel).slice(0, 6).map(p => (
              <button key={p.id} className="attn-row" onClick={() => navigate('/inventory?stock=Low')} style={{ padding: '6px 8px' }}>
                <span className="stock-dot out" />
                <span className="small"><b>{p.name}</b> <span className="muted">({p.sku})</span></span>
                <span className="small muted">{p.stock}/{p.reorderLevel} {p.unit}</span>
              </button>
            ))}
            {lowStock === 0 && <span className="small muted">All SKUs above reorder level. 👍</span>}
          </div>
        </div>

        <div className="card">
          <div className="card-head"><h2>Latest activity</h2></div>
          <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {activity.slice(0, 7).map(a => (
              <div key={a.id} className="small" style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                <Users size={12} style={{ flexShrink: 0, marginTop: 2, opacity: 0.5 }} />
                <div>
                  <div>{a.text}</div>
                  <div className="muted" style={{ fontSize: 11 }}>{timeAgo(a.at)}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
