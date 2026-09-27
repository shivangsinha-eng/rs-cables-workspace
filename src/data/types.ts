// ============ RS Cables & Wires — Domain Model (Sprint 1 & 2) ============
// No lead aggregation: the Inventory module (cable SKUs) is the backbone from
// which RFQ responses are created. Intake channels: Email (Gmail), WhatsApp
// and the website contact form — all land in one Inbox for triage.

export type RFQStatus =
  | 'New' | 'In Review' | 'Sourcing' | 'Awaiting Approval' | 'Quote Sent'
  | 'Rejected' | 'Won' | 'Lost'
export type RFQOrigin = 'Email' | 'Manual' | 'Website Form' | 'WhatsApp'
export type CreditTerm = 'Advance' | 'Net 15' | 'Net 30' | 'Net 45' | 'Net 60'

export interface RFQLine {
  id: string
  sku: string
  productName: string
  category: string
  quantity: string
  unit: string
  /** Catalogue list price (₹ per unit) from Inventory */
  listPrice: number
  /** Volume-slab discount applied (%) */
  discountPct: number
  /** Credit-terms risk adjustment (%) */
  creditAdjPct: number
  /** Repeat-customer relationship discount (%) */
  relationshipPct: number
  /** Final quoted unit price after all factors */
  unitPrice: number
  /** Acquisition cost (internal) — margin is measured against this */
  purchasePrice: number
  stockOnHand: number | null
}

/** Audit-trail entry on an RFQ: who opened it, who approved it, when. */
export interface AuditEvent {
  id: string
  at: string
  actor: string
  action:
    | 'Created' | 'Opened' | 'Edited' | 'Approved & Sent' | 'Updated & Re-sent'
    | 'Rejected' | 'Won' | 'Lost' | 'Follow-up sent'
  detail?: string
}

/** Win/loss tagging (Sprint 2) — recorded when a sent quote is closed out. */
export interface RFQOutcome {
  result: 'Won' | 'Lost'
  reason: string
  note?: string
  at: string
  by: string
}

export interface RFQ {
  id: string
  ref: string
  customer: string
  contact: string
  email: string
  territory: string
  origin: RFQOrigin
  status: RFQStatus
  creditTerm: CreditTerm
  detectedConfidence?: number
  lines: RFQLine[]
  draftResponse?: string
  reviewer?: string
  reviewNote?: string
  decidedAt?: string
  sentAt?: string
  notes?: string
  /** Sprint 2 — exception routing: quote held because margin < threshold */
  holdReason?: string
  /** SLA (Sprint 1): first response due within N hours of creation */
  firstResponseDueAt?: string
  respondedAt?: string
  /** 24h follow-up reminder after a quote is sent */
  followUpDueAt?: string
  followUpSentAt?: string
  /** Win/loss outcome once closed */
  outcome?: RFQOutcome
  /** Activity trail — openings, edits, approvals with timestamps */
  auditTrail?: AuditEvent[]
  /** Gmail thread to reply on when this RFQ arrived by email */
  gmailThreadId?: string
  /** RFC Message-ID of the originating email */
  gmailMessageId?: string
  /** Subject of the originating email (used for the Re: subject) */
  sourceSubject?: string
  /** Exact mail that was sent (shown verbatim on the RFQ after dispatch) */
  sentEmailBody?: string
  /** Channel the quote was dispatched on — Gmail / WhatsApp / simulated */
  sentVia?: string
  /** Customer reply detected on the same thread (Gmail or WhatsApp) */
  customerRepliedAt?: string
  createdAt: string
  updatedAt: string
}

/** One SKU — a cable item the company stocks and quotes from. */
export interface Product {
  id: string
  sku: string
  name: string
  category: string
  /** Size / construction note, e.g. "2.5 sq mm · 90 m coil" */
  size: string
  unit: string
  stock: number
  reorderLevel: number
  /** Published list price (₹ per unit) */
  listPrice: number
  /** Actual acquisition cost (₹ per unit) — Sprint 2 smart pricing floor */
  acquisitionCost: number
  location: string
  updatedAt: string
}

export interface StockMovement {
  id: string
  sku: string
  productName: string
  type: 'IN' | 'OUT' | 'ADJUST'
  qty: number
  balanceAfter: number
  reason: string
  by: string
  at: string
}

export type VendorStatus = 'Preferred' | 'Active' | 'Backup'

export interface Vendor {
  id: string
  name: string
  categories: string
  contact: string
  email: string
  phone: string
  indicativePrice: string
  tat: string
  status: VendorStatus
}

export type EmailDirection = 'inbound' | 'outbound'

/** Unified intake item — Email, WhatsApp and website-form enquiries all land here. */
export interface EmailItem {
  id: string
  from: string
  fromName: string
  subject: string
  body: string
  at: string
  direction: EmailDirection
  isRFQ: boolean
  confidence: number
  converted?: boolean
  channel: string
  rfqRef?: string
  /** Gmail message id when imported from the live inbox (dedupe key) */
  gmailId?: string
  /** Gmail conversation id — quotes reply on this thread */
  gmailThreadId?: string
  /** RFC Message-ID of the original mail — In-Reply-To/References headers */
  gmailMessageId?: string
  /** WhatsApp chat id when imported via the Business relay */
  waChatId?: string
}

export interface Approval {
  id: string
  at: string
  action: string
  detail: string
  by: string
}

// ============ User accounts (Settings → Users & access) ============
export interface UserAccount {
  id: string
  name: string
  email: string
  role: 'Approver' | 'Sales Executive' | 'Viewer'
  /** SHA-256 of salt+password — the plaintext is never stored */
  passwordHash: string
  active: boolean
  createdAt: string
  lastLoginAt?: string
}

// ============ Sprint 2 — smart pricing configuration ============
export interface DiscountSlab {
  minQty: number
  pct: number
}

export interface PricingSettings {
  /** Sprint 1 cost-plus default: list price + this % */
  defaultMarkupPct: number
  /** Sprint 2: use acquisition cost, slabs, credit terms & relationship factors */
  useSmartPricing: boolean
  /** Floor margin on acquisition cost — never quote below cost + this */
  floorMarginPct: number
  /** Per-category markup overrides on acquisition cost */
  categoryMargins: Record<string, number>
  /** Quantity-based discount slabs (highest qualifying slab wins) */
  discountSlabs: DiscountSlab[]
  /** Price adjustment per credit term (risk premium) */
  creditAdjPct: Record<CreditTerm, number>
  /** Discount for repeat customers (won business before) */
  relationshipRepeatPct: number
  /** Quotes whose margin falls below this % route to the approver */
  marginHoldThresholdPct: number
  /** Named approver for exception routing */
  approver: string
  /** Master switch — when OFF no quote is ever held and all approval UI hides */
  approvalHoldEnabled: boolean
  /** Optional second condition: hold when quote total exceeds this ₹ (0 = off) */
  approvalValueLimitInr: number
}

/** Editable quote-email letterhead: fixed header above the priced body and
 *  fixed footer/signature below it. The middle body is always generated from
 *  the live line items; only these two blocks are user-drafted. */
export interface QuoteTemplate {
  header: string
  footer: string
}

export interface Settings {
  confidenceThreshold: number
  reviewer: string
  /** SLA — first response due within N hours of intake (Sprint 1: 2h) */
  slaFirstResponseHours: number
  /** Follow-up reminder N hours after a quote is sent (Sprint 1: 24h) */
  followUpHours: number
  /** Auto close undecided enquiries after N days (Sprint 1: 14) */
  autoNoDecisionDays: number
  channels: { email: boolean; whatsapp: boolean; webForm: boolean }
  gmailClientId: string
  /** Background inbox scan every 2 min while the tab is open */
  gmailAutoScan: boolean
  /** WhatsApp Business relay URL (whatsapp-web.js bridge) + auto-scan */
  whatsappRelayUrl: string
  whatsappAutoScan: boolean
  /** Website-form intake: an endpoint or published Google Sheet (CSV) the bot polls */
  webFormSourceUrl: string
  webFormAutoScan: boolean
  /** Rows already ingested from the web-form source (poll cursor for dedupe) */
  webFormRowsSeen: number
  lowStockAlerts: boolean
  pricing: PricingSettings
  /** Quote email letterhead — header above the body, footer/signature below */
  quoteTemplate: QuoteTemplate
  /** Follow-up email template — {CUSTOMER}, {REF}, {DATE}, {TOTAL} substituted */
  followUpTemplate: string
}

export interface Activity {
  id: string
  at: string
  kind: 'rfq' | 'stock' | 'quote' | 'system'
  text: string
}
