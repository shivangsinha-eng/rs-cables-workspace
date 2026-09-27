// =====================================================================
// Supabase client + full row ↔ entity mapping for RS Cables.
// Zero dependencies — PostgREST over fetch, so it survives the single-file
// inline build with no extra vendor code.
//
// Connection config lives in localStorage ('rs-cables-supabase') and is set
// from Settings → Cloud database (URL + anon key). When unset (or unreachable),
// the app runs purely on localStorage (existing behaviour, offline-first).
//
// Entity ↔ row mapping table (camelCase entity → snake_case column):
//   Product   → products        · StockMovement → stock_movements
//   Vendor    → vendors         · EmailItem     → intake_messages
//   RFQ       → rfqs            · RFQLine       → rfq_lines
//   AuditEvent→ audit_events    · Activity      → activity
//   Approval  → approvals       · Settings      → app_settings (flattened)
//   UserAccount → auth.users + user_profiles (matched by email)
// =====================================================================
import type {
  Product, StockMovement, Vendor, EmailItem, RFQ, RFQLine, AuditEvent,
  Activity, Approval, Settings, UserAccount, CreditTerm,
} from './types'

export interface SupaConfig { url: string; anonKey: string }

const CFG_KEY = 'rs-cables-supabase'
const AUTH_KEY = 'rs-cables-supabase-session'

export function getSupaConfig(): SupaConfig | null {
  try {
    const raw = localStorage.getItem(CFG_KEY)
    if (!raw) return null
    const { url, anonKey } = JSON.parse(raw)
    if (!url || !anonKey) return null
    return { url: url.replace(/\/+$/, ''), anonKey }
  } catch { return null }
}

export function setSupaConfig(cfg: SupaConfig | null) {
  if (cfg) localStorage.setItem(CFG_KEY, JSON.stringify(cfg))
  else localStorage.removeItem(CFG_KEY)
  listeners.forEach(fn => fn())
  if (!cfg) { try { localStorage.removeItem(AUTH_KEY) } catch { /* ignore */ } }
}

let listeners: (() => void)[] = []
export function onSupaConfigChange(fn: () => void): () => void {
  listeners.push(fn)
  return () => { listeners = listeners.filter(x => x !== fn) }
}

// ---------------------------------------------------------------------
// Minimal PostgREST/REST helpers
// ---------------------------------------------------------------------
type Rows = Record<string, any>

async function api(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: any, opts: { prefer?: string; jwt?: string } = {}) {
  const cfg = getSupaConfig()
  if (!cfg) throw new Error('Supabase not configured')
  const headers: Record<string, string> = {
    apikey: cfg.anonKey,
    Authorization: `Bearer ${opts.jwt ?? cfg.anonKey}`,
    'Content-Type': 'application/json',
  }
  if (opts.prefer) headers.Prefer = opts.prefer
  const res = await fetch(`${cfg.url}${path}`, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`Supabase ${res.status} on ${method} ${path.split('?')[0]}: ${text.slice(0, 200)}`)
  }
  const text = await res.text()
  return text ? JSON.parse(text) : null
}

const q = (params: Record<string, string | undefined>) =>
  '?' + Object.entries(params).filter(([, v]) => v !== undefined).map(([k, v]) => `${k}=${encodeURIComponent(v as string)}`).join('&')

async function select(table: string, columns = '*', order?: string): Promise<Rows[]> {
  return api('GET', `/${table}${q({ select: columns, order })}`) as Promise<Rows[]>
}
async function upsertRows(table: string, rows: Rows[], onConflict: string) {
  if (!rows.length) return
  await api('POST', `/${table}${q({ on_conflict: onConflict })}`, rows, { prefer: 'resolution=merge-duplicates,return=minimal' })
}
async function deleteRows(table: string, filters: Record<string, string>) {
  const where = Object.entries(filters).map(([k, v]) => `${k}=eq.${encodeURIComponent(v)}`).join('&')
  await api('DELETE', `/${table}?${where}`)
}

// ---------------------------------------------------------------------
// Auth — Supabase GoTrue (password grant). Session JWT cached in localStorage
// so RLS policies run as the signed-in user.
// ---------------------------------------------------------------------
export interface SupaSession { userId: string; email: string; token: string; expiresAt: number }

export async function supaLogin(email: string, password: string): Promise<SupaSession> {
  const cfg = getSupaConfig()
  if (!cfg) throw new Error('Supabase not configured')
  const res = await fetch(`${cfg.url}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: cfg.anonKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
  const j = await res.json().catch(() => ({}))
  if (!res.ok || !j.access_token) {
    const msg = j.msg || j.error_description || j.message || `HTTP ${res.status}`
    throw new Error(msg === 'Invalid login credentials' ? 'Incorrect email or password.' : msg)
  }
  const session: SupaSession = {
    userId: j.user.id, email: j.user.email, token: j.access_token,
    expiresAt: Date.now() + (j.expires_in ?? 3600) * 1000,
  }
  localStorage.setItem(AUTH_KEY, JSON.stringify(session))
  return session
}

export async function supaSignup(email: string, password: string, name: string, role: string): Promise<void> {
  const cfg = getSupaConfig()
  if (!cfg) throw new Error('Supabase not configured')
  const res = await fetch(`${cfg.url}/auth/v1/signup`, {
    method: 'POST',
    headers: { apikey: cfg.anonKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, data: { name, role } }),
  })
  const j = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(j.msg || j.error_description || j.message || `HTTP ${res.status}`)
}

export function getSupaSession(): SupaSession | null {
  try {
    const raw = localStorage.getItem(AUTH_KEY)
    if (!raw) return null
    const s: SupaSession = JSON.parse(raw)
    return s.expiresAt > Date.now() + 60_000 ? s : null
  } catch { return null }
}

export function clearSupaSession() { localStorage.removeItem(AUTH_KEY) }

/** Login against Supabase when configured, else fall back to local accounts. */
export async function loginSmart(email: string, password: string): Promise<{ via: 'cloud' | 'local'; user?: any; error?: string }> {
  if (getSupaConfig()) {
    try {
      const s = await supaLogin(email, password)
      // Pull the profile row (RLS: authenticated select on user_profiles)
      const profiles = await api('GET', `/user_profiles?id=eq.${s.userId}`, undefined, { jwt: s.token }) as any[]
      return { via: 'cloud', user: profiles[0] ?? { id: s.userId, email: s.email, name: s.email.split('@')[0], role: 'Sales Executive', active: true } }
    } catch (e: any) {
      return { via: 'cloud', error: String(e?.message ?? e) }
    }
  }
  return { via: 'local' }
}

// ---------------------------------------------------------------------
// Row ↔ entity mappers (app camelCase ↔ Postgres snake_case)
// ---------------------------------------------------------------------
const iso = (v: any): string | undefined => (v ? new Date(v).toISOString() : undefined)
const num = (v: any, d = 0): number => (v === null || v === undefined ? d : Number(v))

// ---- products ----
export function productToRow(p: Product): Rows {
  return {
    id: p.id, sku: p.sku, name: p.name, category: p.category, size: p.size, unit: p.unit,
    stock: p.stock, reorder_level: p.reorderLevel, list_price: p.listPrice,
    acquisition_cost: p.acquisitionCost, location: p.location, updated_at: p.updatedAt,
  }
}
export function rowToProduct(r: Rows): Product {
  return {
    id: r.id, sku: r.sku, name: r.name, category: r.category, size: r.size ?? '', unit: r.unit,
    stock: num(r.stock), reorderLevel: num(r.reorder_level), listPrice: num(r.list_price),
    acquisitionCost: num(r.acquisition_cost), location: r.location ?? '',
    updatedAt: r.updated_at ?? new Date().toISOString(),
  }
}

// ---- stock movements ----
export function movementToRow(m: StockMovement): Rows {
  return { id: m.id, sku: m.sku, product_name: m.productName, type: m.type, qty: m.qty, balance_after: m.balanceAfter, reason: m.reason, by_name: m.by, at: m.at }
}
export function rowToMovement(r: Rows): StockMovement {
  return { id: r.id, sku: r.sku, productName: r.product_name ?? '', type: r.type, qty: num(r.qty), balanceAfter: num(r.balance_after), reason: r.reason ?? '', by: r.by_name ?? '', at: r.at }
}

// ---- vendors ----
export function vendorToRow(v: Vendor): Rows {
  return { id: v.id, name: v.name, categories: v.categories, contact: v.contact, email: v.email, phone: v.phone, indicative_price: v.indicativePrice, tat: v.tat, status: v.status }
}
export function rowToVendor(r: Rows): Vendor {
  return { id: r.id, name: r.name, categories: r.categories ?? '', contact: r.contact ?? '', email: r.email ?? '', phone: r.phone ?? '', indicativePrice: r.indicative_price ?? '', tat: r.tat ?? '', status: r.status }
}

// ---- intake messages ----
export function emailToRow(e: EmailItem): Rows {
  return {
    id: e.id, from_addr: e.from, from_name: e.fromName, subject: e.subject, body: e.body,
    channel: e.channel, direction: e.direction, is_rfq: e.isRFQ, confidence: e.confidence,
    converted: !!e.converted, rfq_ref: e.rfqRef ?? null, gmail_id: e.gmailId ?? null,
    gmail_thread_id: e.gmailThreadId ?? null, gmail_message_id: e.gmailMessageId ?? null,
    wa_chat_id: e.waChatId ?? null, at: e.at,
  }
}
export function rowToEmail(r: Rows): EmailItem {
  return {
    id: r.id, from: r.from_addr ?? '', fromName: r.from_name ?? '', subject: r.subject ?? '',
    body: r.body ?? '', at: r.at, direction: r.direction, isRFQ: !!r.is_rfq,
    confidence: num(r.confidence), converted: !!r.converted, channel: r.channel,
    ...(r.rfq_ref ? { rfqRef: r.rfq_ref } : {}),
    ...(r.gmail_id ? { gmailId: r.gmail_id } : {}),
    ...(r.gmail_thread_id ? { gmailThreadId: r.gmail_thread_id } : {}),
    ...(r.gmail_message_id ? { gmailMessageId: r.gmail_message_id } : {}),
    ...(r.wa_chat_id ? { waChatId: r.wa_chat_id } : {}),
  }
}

// ---- RFQs ----
export function rfqToRow(r: RFQ): Rows {
  return {
    id: r.id, ref: r.ref, customer: r.customer, contact: r.contact, email: r.email,
    territory: r.territory, origin: r.origin, status: r.status, credit_term: r.creditTerm,
    notes: r.notes ?? '', hold_reason: r.holdReason ?? null, reviewer: r.reviewer ?? null,
    review_note: r.reviewNote ?? null, detected_confidence: r.detectedConfidence ?? null,
    draft_response: r.draftResponse ?? null, decided_at: iso(r.decidedAt),
    first_response_due_at: iso(r.firstResponseDueAt), responded_at: iso(r.respondedAt),
    follow_up_due_at: iso(r.followUpDueAt), follow_up_sent_at: iso(r.followUpSentAt),
    customer_replied_at: iso(r.customerRepliedAt), gmail_thread_id: r.gmailThreadId ?? null,
    gmail_message_id: r.gmailMessageId ?? null, source_subject: r.sourceSubject ?? null,
    sent_at: iso(r.sentAt), sent_via: r.sentVia ?? null, sent_email_body: r.sentEmailBody ?? null,
    outcome_result: r.outcome?.result ?? null, outcome_reason: r.outcome?.reason ?? null,
    outcome_note: r.outcome?.note ?? null, outcome_by: r.outcome?.by ?? null, outcome_at: iso(r.outcome?.at),
    created_at: r.createdAt, updated_at: r.updatedAt,
  }
}
export function rowToRfq(r: Rows, lines: Rows[], trail: Rows[]): RFQ {
  const out: RFQ = {
    id: r.id, ref: r.ref, customer: r.customer, contact: r.contact ?? '', email: r.email ?? '',
    territory: r.territory ?? '', origin: r.origin, status: r.status, creditTerm: r.credit_term as CreditTerm,
    lines: lines.filter(l => l.rfq_id === r.id).sort((a, b) => (a.line_order ?? 0) - (b.line_order ?? 0)).map(rowToLine),
    notes: r.notes ?? '', createdAt: r.created_at, updatedAt: r.updated_at ?? r.created_at,
  }
  if (r.detected_confidence !== null && r.detected_confidence !== undefined) out.detectedConfidence = num(r.detected_confidence)
  if (r.draft_response) out.draftResponse = r.draft_response
  if (r.hold_reason) out.holdReason = r.hold_reason
  if (r.reviewer) out.reviewer = r.reviewer
  if (r.review_note) out.reviewNote = r.review_note
  if (r.decided_at) out.decidedAt = r.decided_at
  if (r.first_response_due_at) out.firstResponseDueAt = r.first_response_due_at
  if (r.responded_at) out.respondedAt = r.responded_at
  if (r.follow_up_due_at) out.followUpDueAt = r.follow_up_due_at
  if (r.follow_up_sent_at) out.followUpSentAt = r.follow_up_sent_at
  if (r.customer_replied_at) out.customerRepliedAt = r.customer_replied_at
  if (r.gmail_thread_id) out.gmailThreadId = r.gmail_thread_id
  if (r.gmail_message_id) out.gmailMessageId = r.gmail_message_id
  if (r.source_subject) out.sourceSubject = r.source_subject
  if (r.sent_at) out.sentAt = r.sent_at
  if (r.sent_via) out.sentVia = r.sent_via
  if (r.sent_email_body) out.sentEmailBody = r.sent_email_body
  if (r.outcome_result) out.outcome = { result: r.outcome_result, reason: r.outcome_reason ?? '', note: r.outcome_note ?? undefined, at: r.outcome_at ?? r.updated_at, by: r.outcome_by ?? '' }
  if (trail.length) out.auditTrail = trail.filter(t => t.rfq_id === r.id).map(rowToAudit)
  return out
}

// ---- RFQ lines ----
export function lineToRow(l: RFQLine, rfqId: string, order: number): Rows {
  return {
    id: l.id, rfq_id: rfqId, line_order: order, sku: l.sku, product_name: l.productName,
    category: l.category, quantity: l.quantity, unit: l.unit, list_price: l.listPrice,
    discount_pct: l.discountPct, credit_adj_pct: l.creditAdjPct, relationship_pct: l.relationshipPct,
    unit_price: l.unitPrice, purchase_price: l.purchasePrice,
    stock_on_hand: l.stockOnHand === null ? null : l.stockOnHand,
  }
}
export function rowToLine(r: Rows): RFQLine {
  return {
    id: r.id, sku: r.sku ?? '', productName: r.product_name, category: r.category ?? '',
    quantity: r.quantity ?? '0', unit: r.unit ?? 'unit', listPrice: num(r.list_price),
    discountPct: num(r.discount_pct), creditAdjPct: num(r.credit_adj_pct),
    relationshipPct: num(r.relationship_pct), unitPrice: num(r.unit_price),
    purchasePrice: num(r.purchase_price), stockOnHand: r.stock_on_hand === null || r.stock_on_hand === undefined ? null : num(r.stock_on_hand),
  }
}

// ---- audit trail ----
export function auditToRow(a: AuditEvent, rfqId: string): Rows {
  return { id: a.id, rfq_id: rfqId, action: a.action, actor: a.actor, detail: a.detail ?? null, at: a.at }
}
export function rowToAudit(r: Rows): AuditEvent {
  const ev: AuditEvent = { id: r.id, at: r.at, actor: r.actor ?? '', action: r.action }
  if (r.detail) ev.detail = r.detail
  return ev
}

// ---- activity / approvals ----
export function activityToRow(a: Activity): Rows {
  return { id: a.id, kind: a.kind, text: a.text, at: a.at }
}
export function rowToActivity(r: Rows): Activity {
  return { id: r.id, at: r.at, kind: r.kind, text: r.text }
}
export function approvalToRow(a: Approval): Rows {
  return { id: a.id, action: a.action, detail: a.detail, by_name: a.by, at: a.at }
}
export function rowToApproval(r: Rows): Approval {
  return { id: r.id, at: r.at, action: r.action, detail: r.detail ?? '', by: r.by_name ?? '' }
}

// ---- settings (flattened) ----
export function settingsToRow(s: Settings): Rows {
  return {
    id: 1,
    confidence_threshold: s.confidenceThreshold, reviewer: s.reviewer,
    sla_first_response_hours: s.slaFirstResponseHours, follow_up_hours: s.followUpHours,
    auto_no_decision_days: s.autoNoDecisionDays, low_stock_alerts: s.lowStockAlerts,
    channels_email: s.channels.email, channels_whatsapp: s.channels.whatsapp, channels_web_form: s.channels.webForm,
    gmail_client_id: s.gmailClientId, gmail_auto_scan: s.gmailAutoScan,
    whatsapp_relay_url: s.whatsappRelayUrl, whatsapp_auto_scan: s.whatsappAutoScan,
    web_form_source_url: s.webFormSourceUrl, web_form_auto_scan: s.webFormAutoScan, web_form_rows_seen: s.webFormRowsSeen,
    follow_up_template: s.followUpTemplate, quote_template_header: s.quoteTemplate.header, quote_template_footer: s.quoteTemplate.footer,
    default_markup_pct: s.pricing.defaultMarkupPct, use_smart_pricing: s.pricing.useSmartPricing,
    floor_margin_pct: s.pricing.floorMarginPct, category_margins: s.pricing.categoryMargins ?? {},
    discount_slabs: s.pricing.discountSlabs, credit_adj_map: s.pricing.creditAdjPct,
    relationship_repeat_pct: s.pricing.relationshipRepeatPct, margin_hold_threshold_pct: s.pricing.marginHoldThresholdPct,
    approval_hold_enabled: s.pricing.approvalHoldEnabled, approval_value_limit_inr: s.pricing.approvalValueLimitInr,
    approver: s.pricing.approver, updated_at: new Date().toISOString(),
  }
}
export function rowToSettings(r: Rows): Settings {
  const creditMap = (r.credit_adj_map ?? {}) as Record<CreditTerm, number>
  return {
    confidenceThreshold: num(r.confidence_threshold, 0.6), reviewer: r.reviewer ?? 'Gaurav Sharma',
    slaFirstResponseHours: num(r.sla_first_response_hours, 2), followUpHours: num(r.follow_up_hours, 24),
    autoNoDecisionDays: num(r.auto_no_decision_days, 14),
    channels: { email: r.channels_email !== false, whatsapp: r.channels_whatsapp !== false, webForm: r.channels_web_form !== false },
    gmailClientId: r.gmail_client_id ?? '', gmailAutoScan: r.gmail_auto_scan !== false,
    whatsappRelayUrl: r.whatsapp_relay_url ?? '', whatsappAutoScan: r.whatsapp_auto_scan !== false,
    webFormSourceUrl: r.web_form_source_url ?? '', webFormAutoScan: !!r.web_form_auto_scan,
    webFormRowsSeen: num(r.web_form_rows_seen), lowStockAlerts: r.low_stock_alerts !== false,
    quoteTemplate: { header: r.quote_template_header ?? '', footer: r.quote_template_footer ?? '' },
    followUpTemplate: r.follow_up_template ?? '',
    pricing: {
      defaultMarkupPct: num(r.default_markup_pct, 5), useSmartPricing: r.use_smart_pricing !== false,
      floorMarginPct: num(r.floor_margin_pct, 6), categoryMargins: (r.category_margins ?? {}) as Record<string, number>,
      discountSlabs: Array.isArray(r.discount_slabs) ? r.discount_slabs : [],
      creditAdjPct: creditMap, relationshipRepeatPct: num(r.relationship_repeat_pct, 3),
      marginHoldThresholdPct: num(r.margin_hold_threshold_pct, 12), approver: r.approver ?? 'Gaurav Sharma',
      approvalHoldEnabled: r.approval_hold_enabled !== false,
      approvalValueLimitInr: num(r.approval_value_limit_inr),
    },
  }
}

// ---------------------------------------------------------------------
// Bulk pull / push — the whole workspace in a handful of requests
// ---------------------------------------------------------------------
export interface Snapshot {
  users?: any[]
  rfqs: RFQ[]
  products: Product[]
  movements: StockMovement[]
  vendors: Vendor[]
  emails: EmailItem[]
  approvals: Approval[]
  activity: Activity[]
  settings?: Settings
}

export async function pullSnapshot(jwt?: string): Promise<Snapshot> {
  void jwt // selects run under the cached session via RLS; jwt kept for future per-call override
  const [rfqRows, lineRows, auditRows, productRows, movementRows, vendorRows, emailRows, approvalRows, activityRows, settingsRows] = await Promise.all([
    select('rfqs', '*', 'created_at.asc'),
    select('rfq_lines', '*', 'line_order.asc').catch(() => null),
    select('audit_events', '*', 'at.asc').catch(() => null),
    select('products', '*'),
    select('stock_movements', '*', 'at.asc'),
    select('vendors'),
    select('intake_messages', '*', 'at.desc'),
    select('approvals', '*', 'at.desc'),
    select('activity', '*', 'at.desc'),
    select('app_settings'),
  ])
  const snap: Snapshot = {
    rfqs: (rfqRows ?? []).map(r => rowToRfq(r, lineRows ?? [], auditRows ?? [])),
    products: (productRows ?? []).map(rowToProduct),
    movements: (movementRows ?? []).map(rowToMovement),
    vendors: (vendorRows ?? []).map(rowToVendor),
    emails: (emailRows ?? []).map(rowToEmail),
    approvals: (approvalRows ?? []).map(rowToApproval),
    activity: (activityRows ?? []).map(rowToActivity),
  }
  if (settingsRows && settingsRows.length) snap.settings = rowToSettings(settingsRows[0])
  return snap
}

export async function pushSnapshot(snap: Snapshot, jwt?: string): Promise<void> {
  const opts = { jwt }
  void opts
  const token = jwt ?? getSupaSession()?.token
  // Order matters: parents first (FK), settings last (Approver-only RLS)
  await upsertRows('products', snap.products.map(productToRow), 'id')
  await upsertRows('stock_movements', snap.movements.map(movementToRow), 'id')
  await upsertRows('vendors', snap.vendors.map(vendorToRow), 'id')
  await upsertRows('intake_messages', snap.emails.map(emailToRow), 'id')
  await upsertRows('rfqs', snap.rfqs.map(rfqToRow), 'id')
  const lines: Rows[] = []
  const trail: Rows[] = []
  snap.rfqs.forEach(r => {
    r.lines.forEach((l, i) => lines.push(lineToRow(l, r.id, i)))
    ;(r.auditTrail ?? []).forEach(a => trail.push(auditToRow(a, r.id)))
  })
  await upsertRows('rfq_lines', lines, 'id')
  await upsertRows('audit_events', trail, 'id')
  await upsertRows('activity', snap.activity.map(activityToRow), 'id')
  await upsertRows('approvals', snap.approvals.map(approvalToRow), 'id')
  if (snap.settings) await upsertRows('app_settings', [settingsToRow(snap.settings)], 'id')
  void token
}

/** Connection health probe used by the Settings card. */
export async function pingSupabase(): Promise<{ ok: boolean; error?: string }> {
  try {
    const cfg = getSupaConfig()
    if (!cfg) return { ok: false, error: 'Not configured' }
    const res = await fetch(`${cfg.url}/rest/v1/app_settings?select=id&limit=1`, {
      headers: { apikey: cfg.anonKey, Authorization: `Bearer ${cfg.anonKey}` },
    })
    if (!res.ok) return { ok: false, error: `HTTP ${res.status} — ${(await res.text()).slice(0, 120)}` }
    return { ok: true }
  } catch (e: any) {
    return { ok: false, error: String(e?.message ?? e) }
  }
}
