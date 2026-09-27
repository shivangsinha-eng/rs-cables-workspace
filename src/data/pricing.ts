import type { EmailItem, RFQ, RFQLine, Product, Settings, CreditTerm } from './types'

// ---------- requirements parser ----------
// Pulls structured line items out of free-form RFQ email/WhatsApp/web-form text:
//   "FR House Wire 1.5 sq mm — 260 coils"
//   "need 8 drums control cable 5-core 2.5 and 6 drums armoured 4-core"
// Strategy: scan every quantity+unit occurrence; the text zone before each is the
// product name (cleaned); supports multiple items per line, lists, and "qty of X".

const QTY_SRC = `(\\d[\\d,\\.]*)\\s*(coils?|drums?|boxes?|rolls?|meters?|metres?|m\\b|kgs?|kilos?|units?|pcs|nos?\\.?)`
const QTY_RE = new RegExp(QTY_SRC, 'i')
const QTY_G = new RegExp(QTY_SRC, 'gi')

export interface ParsedRequirement {
  productName: string
  quantity: string
  unit: string
  inCatalogue: boolean
}

// ---------- shared product matching (token-overlap, catalogue-first) ----------
const FORM_WORDS = new Set(['sq', 'mm', 'and', 'the', 'for', 'with', 'size', 'need', 'required', 'qty', 'quantity'])

function tokens(s: string): string[] {
  return s.toLowerCase().split(/[^a-z0-9.]+/).filter(t => (t.length >= 2 || /^\d$/.test(t)) && !FORM_WORDS.has(t))
}

// First significant token must appear in the request AND at least half of the
// product's tokens must match — one shared word ("solar …") alone never wins.
export function matchProduct(name: string, products: Product[]): Product | null {
  const wanted = new Set(tokens(name))
  if (!wanted.size) return null
  let best: Product | null = null
  let bestScore = 0
  for (const p of products) {
    const pt = tokens(`${p.name} ${p.sku}`)
    if (!pt.length) continue
    let hit = 0
    let score = 0
    for (const t of pt) {
      if (wanted.has(t)) { hit++; score += t.length }
    }
    if (hit === 0 || hit < pt.length / 2) continue
    if (wanted.has(pt[0])) score += 6
    if (wanted.has(p.sku.toLowerCase())) score += 6
    if (score > bestScore) { best = p; bestScore = score }
  }
  return bestScore >= 6 ? best : null
}

const NAME_FILLERS = /^(hello|hi|good|morning|afternoon|evening|dear|sir|madam|respected|please|kindly|we|i|are|is|need|needed|require|required|want|wants|looking|looking for|interested in|for|the|a|an|and|also|plus|quote|quotation|price|pricing|rate|rates|cost|costing|your|our|of|following|below|item|items|mainly|confirm|availability|available|share|send|send me|give|give me|approx|approximately|around|some|pls|plz)\b[\s,:-]*/i

function cleanName(raw: string): string {
  let name = raw.replace(/\s+/g, ' ').trim()
  // prefer the last dash/colon segment ("Wiring — FR House Wire 1.5 sq mm")
  const segs = name.split(/[—–:;|]+/).map(s => s.trim()).filter(Boolean)
  if (segs.length) name = segs[segs.length - 1]
  name = name.replace(/^\s*\d+[).:\-]\s*/, '') // list markers "1)"
  for (let i = 0; i < 8; i++) {
    const next = name.replace(NAME_FILLERS, '').trim()
    if (next === name) break
    name = next
  }
  return name.replace(/[\s,:-]+$/, '').replace(/\b(and|also|plus|with)\s*$/i, '').replace(/[\s,:-]+$/, '').trim()
}

function titleCase(s: string): string {
  return s.replace(/\w\S*/g, w => w.charAt(0).toUpperCase() + w.slice(1))
}

function normalizeUnit(u: string): string {
  const s = u.toLowerCase().replace(/\.$/, '')
  const map: Record<string, string> = { coil: 'coil', coils: 'coil', drum: 'drum', drums: 'drum', box: 'box', boxes: 'box', roll: 'roll', rolls: 'roll', meters: 'm', metre: 'm', metres: 'm', kg: 'kg', kgs: 'kg', kilo: 'kg', kilos: 'kg', unit: 'units', units: 'units', pc: 'pcs', pcs: 'pcs', no: 'pcs', nos: 'pcs' }
  return map[s] ?? s
}

export function parseRequirements(subject: string, body: string, products: Product[]): ParsedRequirement[] {
  const text = `${subject}\n${body}`
  const out: ParsedRequirement[] = []
  const seen = new Set<string>()

  const CONJ_TAIL = /\b(and|also|plus|&|\+)\s*$/i
  const matches = [...text.matchAll(QTY_G)]
  matches.forEach((m, i) => {
    const qty = m[1].replace(/,/g, '')
    const unit = normalizeUnit(m[2])
    const zoneBefore = text.slice(i === 0 ? 0 : (matches[i - 1].index ?? 0) + matches[i - 1][0].length, m.index ?? 0)

    let name = ''
    // Only the LAST line of the before-zone can name the item (the subject sits
    // on its own line and must not bleed into the first product name).
    const zoneLines = zoneBefore.split('\n').map(x => x.trim()).filter(Boolean)
    const lastLine = zoneLines[zoneLines.length - 1] ?? ''
    const zone = cleanName(lastLine)
    // Use the before-zone only when it names something and isn't a dangling
    // conjunction ("… 2.5 sq mm and 6 drums ⏎" → the name comes AFTER the qty).
    if (zone && zone.length >= 3 && !CONJ_TAIL.test(lastLine)) name = zone
    // …otherwise take the name from the text after the quantity
    if (!name && m.index !== undefined) {
      const after = text.slice(m.index + m[0].length)
      let seg = after.split(/[,;]/)[0] ?? '' // NB: don't cut at '.' — decimal sizes like 2.5
      const dashSegs = seg.split(/[—–|]/).map(x => x.trim()).filter(Boolean)
      if (dashSegs.length) seg = dashSegs[0]
      seg = seg.split(/\s+(?:and|also|\+|&)\s+/i)[0]
      name = cleanName(seg)
    }
    if (!name || name.length < 3) return
    const key = `${name.toLowerCase()}|${qty}`
    if (seen.has(key)) return
    seen.add(key)

    const inCatalogue = !!matchProduct(name, products)
    out.push({ productName: titleCase(name), quantity: qty, unit, inCatalogue })
  })
  return out
}

// ---------- pricing ----------
export interface PriceFactor {
  unitPrice: number
  discountPct: number
  creditAdjPct: number
  relationshipPct: number
  marginPct: number
  onFloor: boolean
}

/** Compute the quoted unit price for a product/quantity under the active settings.
 *  Sprint 1: list price + markup% (the client's "list +5%" cost-plus draft).
 *  Sprint 2 smart pricing applies volume slabs, credit-term premium and
 *  repeat-customer discount over that base — never below the acquisition floor. */
export function priceForProduct(
  p: Product,
  qty: number,
  settings: Settings,
  creditTerm: CreditTerm = 'Advance',
  repeat: boolean = false,
): PriceFactor {
  const pr = settings.pricing
  const base = p.listPrice * (1 + (pr.defaultMarkupPct || 0) / 100)

  // Floor: category margin on acquisition cost, else global floor margin
  const catMargin = pr.categoryMargins?.[p.category]
  const floorPct = catMargin ?? pr.floorMarginPct
  const floor = p.acquisitionCost * (1 + floorPct / 100)

  // Sprint-1 mode: plain list+markup, no market factors
  if (!pr.useSmartPricing) {
    const unitPrice = Math.max(Math.round(base), Math.round(floor))
    const marginPct = p.acquisitionCost > 0 ? ((unitPrice - p.acquisitionCost) / unitPrice) * 100 : 100
    return { unitPrice, discountPct: 0, creditAdjPct: 0, relationshipPct: 0, marginPct, onFloor: base < floor }
  }

  const slabs = [...pr.discountSlabs].sort((a, b) => b.minQty - a.minQty)
  const slabPct = slabs.find(s => qty >= s.minQty)?.pct ?? 0
  const creditAdj = pr.creditAdjPct?.[creditTerm] ?? 0
  const relPct = repeat ? (pr.relationshipRepeatPct ?? 0) : 0

  let price = base * (1 - slabPct / 100) * (1 - relPct / 100) * (1 + creditAdj / 100)
  const onFloor = price < floor
  if (onFloor) price = floor

  const unitPrice = Math.round(price)
  const marginPct = p.acquisitionCost > 0 ? ((unitPrice - p.acquisitionCost) / unitPrice) * 100 : 100
  return { unitPrice, discountPct: slabPct, creditAdjPct: creditAdj, relationshipPct: relPct, marginPct, onFloor }
}

export function lineMarginPct(l: RFQLine): number {
  return l.unitPrice > 0 ? ((l.unitPrice - l.purchasePrice) / l.unitPrice) * 100 : 0
}

/**
 * Sprint 2 exception routing — a quote is held for approver review when the
 * master switch is ON and any condition fires:
 *   1. a line's margin falls below marginHoldThresholdPct, or
 *   2. the quote total exceeds approvalValueLimitInr (when set > 0).
 * With approvalHoldEnabled = false this always returns null — nothing is ever
 * held and every approval-hold UI hides across the app.
 */
export function needsApproval(lines: RFQLine[], settings: Settings): string | null {
  if (settings.pricing.approvalHoldEnabled === false) return null
  const thr = settings.pricing.marginHoldThresholdPct
  for (const l of lines) {
    if (l.unitPrice <= 0) continue
    const m = lineMarginPct(l)
    if (m < thr) return `Margin on ${l.productName} is ${m.toFixed(1)}% — below the ${thr}% hold threshold`
  }
  const valLimit = settings.pricing.approvalValueLimitInr ?? 0
  if (valLimit > 0) {
    const total = lines.reduce((s, l) => s + l.unitPrice * (parseFloat(l.quantity) || 0), 0)
    if (total > valLimit) {
      return `Quote value ₹${total.toLocaleString('en-IN')} exceeds the ${('₹' + valLimit.toLocaleString('en-IN'))} approval limit`
    }
  }
  return null
}

export function applyMarkup(
  parsed: ParsedRequirement[],
  products: Product[],
  settings: Settings,
  opts: { creditTerm?: CreditTerm; repeat?: boolean } = {},
): RFQLine[] {
  return parsed.map(req => {
    const p = matchProduct(req.productName, products)
    if (p) {
      const f = priceForProduct(p, parseFloat(req.quantity) || 0, settings, opts.creditTerm ?? 'Advance', opts.repeat)
      return {
        id: Math.random().toString(36).slice(2, 10),
        sku: p.sku,
        productName: p.name,
        category: p.category,
        quantity: req.quantity,
        unit: p.unit,
        listPrice: p.listPrice,
        discountPct: f.discountPct,
        creditAdjPct: f.creditAdjPct,
        relationshipPct: f.relationshipPct,
        unitPrice: f.unitPrice,
        purchasePrice: p.acquisitionCost,
        stockOnHand: p.stock,
      }
    }
    // Not in catalogue — create at list 0 so the sales desk prices it manually
    return {
      id: Math.random().toString(36).slice(2, 10),
      sku: '',
      productName: req.productName,
      category: 'Uncategorised',
      quantity: req.quantity,
      unit: req.unit,
      listPrice: 0,
      discountPct: 0,
      creditAdjPct: 0,
      relationshipPct: 0,
      unitPrice: 0,
      purchasePrice: 0,
      stockOnHand: null,
    }
  })
}

export function rfqTotal(rfq: RFQ): number {
  return rfq.lines.reduce((s, l) => s + l.unitPrice * (parseFloat(l.quantity) || 0), 0)
}

// ---------- shared draft generator ----------
// The email follows the user-drafted letterhead (Settings → Quote email template):
// header block on top, generated priced body in the middle, footer/signature at
// the bottom. {DATE} and {CUSTOMER} in the template are substituted.
export function generateDraft(rfq: RFQ, settings: Settings): string {
  const total = rfqTotal(rfq)
  const linesTxt = rfq.lines
    .map(l => {
      const disc = l.discountPct ? ` (slab discount ${l.discountPct}%)` : ''
      return `• ${l.productName}${l.sku ? ` [${l.sku}]` : ''} — ${l.quantity} ${l.unit} @ ₹${l.unitPrice.toLocaleString('en-IN')}/${l.unit}${disc}`
    })
    .join('\n')
  const credit = rfq.creditTerm === 'Advance' ? 'advance payment' : rfq.creditTerm
  const body =
    `Thank you for your enquiry ${rfq.ref}. We are pleased to quote:\n\n` +
    `${linesTxt || '• (add line items)'}\n\n` +
    (total > 0 ? `Total estimated value: ₹${total.toLocaleString('en-IN', { maximumFractionDigits: 0 })} (ex-GST)\n\n` : '') +
    `Prices are ex-works, exclusive of GST, and valid for 15 days, subject to ${credit}. ` +
    `Kindly confirm quantities so we can reserve stock.`
  const tpl = settings.quoteTemplate ?? { header: '', footer: '' }
  const date = new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
  const parts = []
  const header = (tpl.header || '').trim()
  if (header) {
    parts.push(header
      .replace(/\{DATE\}/gi, date)
      .replace(/\{CUSTOMER\}/gi, rfq.contact || rfq.customer || 'Sir/Madam'))
  }
  parts.push(body)
  const footer = (tpl.footer || '').trim()
  if (footer) parts.push(footer.replace(/\{DATE\}/gi, date))
  return parts.join('\n\n')
}

// ---------- intake detection ----------
export interface Detection {
  isRFQ: boolean
  confidence: number
  reasons: string[]
}

/** Classifies an inbound message as an RFQ with a confidence score. */
export function detectRFQ(subject: string, body: string): Detection {
  const text = `${subject}\n${body}`.toLowerCase()
  const reasons: string[] = []
  let score = 0

  const strong = ['quote', 'quotation', 'rfq', 'price for', 'best rate', 'rate for', 'your rate', 'send quote', 'share your rate', 'please quote', 'quotation for']
  for (const k of strong) if (text.includes(k)) { score += 0.3; reasons.push(`strong signal "${k}"`); break }

  if (/\b(need|require|requirement|looking for|interested in)\b/.test(text)) { score += 0.18; reasons.push('requirement language') }
  if (QTY_RE.test(text)) { score += 0.22; reasons.push('quantity + unit present') }
  if (/\b(delivery|deliver|dispatch|tat|lead time|days)\b/.test(text)) { score += 0.08; reasons.push('delivery expectation') }
  if (/\b(gst|credit|payment terms|net \d+)\b/.test(text)) { score += 0.08; reasons.push('commercial terms') }
  if (/\b(mcb|db|box|meter|bill|invoice|payment release|digest|newsletter|webinar|offer|discount coupon|unsubscribe)\b/.test(text)) { score -= 0.25; reasons.push('non-RFQ vocabulary') }
  if (text.length < 60) { score -= 0.1; reasons.push('very short message') }

  const confidence = Math.max(0.05, Math.min(0.98, score))
  return { isRFQ: confidence >= 0.55, confidence, reasons }
}

export function emailToDraftRFQ(
  item: EmailItem,
  products: Product[],
  settings: Settings,
  ref: string,
): RFQ {
  const det = detectRFQ(item.subject, item.body)
  const parsed = parseRequirements(item.subject, item.body, products)
  const creditTerm: CreditTerm = /net ?60/i.test(item.body) ? 'Net 60'
    : /net ?45/i.test(item.body) ? 'Net 45'
    : /net ?30|30[ -]?day/i.test(item.body) ? 'Net 30'
    : /net ?15|15[ -]?day/i.test(item.body) ? 'Net 15'
    : 'Advance'
  const repeat = /repeat|again|previous order|existing customer|ordered/i.test(item.body)
  const lines = applyMarkup(parsed, products, settings, { creditTerm, repeat })
  const nowIso = new Date().toISOString()
  const slaHours = settings.slaFirstResponseHours ?? 2
  return {
    id: Math.random().toString(36).slice(2, 10),
    ref,
    customer: item.fromName.replace(/\s*\((WhatsApp|Website)\)$/, ''),
    contact: item.fromName.replace(/\s*\((WhatsApp|Website)\)$/, ''),
    email: item.from,
    territory: '—',
    origin: item.channel === 'WhatsApp' ? 'WhatsApp' : item.channel === 'Website Form' ? 'Website Form' : 'Email',
    status: 'New',
    creditTerm,
    detectedConfidence: det.confidence,
    lines,
    notes: det.reasons.join(' · '),
    auditTrail: [{
      id: Math.random().toString(36).slice(2, 10),
      at: nowIso, actor: 'System', action: 'Created',
      detail: `Detected from ${item.channel} · ${Math.round(det.confidence * 100)}% confidence`,
    }],
    gmailThreadId: item.gmailThreadId,
    gmailMessageId: item.gmailMessageId,
    sourceSubject: item.subject,
    firstResponseDueAt: new Date(Date.now() + slaHours * 3600_000).toISOString(),
    createdAt: nowIso,
    updatedAt: nowIso,
  }
}
