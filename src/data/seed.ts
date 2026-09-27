// ============ RS Cables & Wires — demo data ============
import type {
  RFQ, RFQLine, Product, StockMovement, Vendor, EmailItem, Settings, Activity,
  UserAccount, CreditTerm, AuditEvent,
} from './types'
import { generateDraft } from './pricing'

const now = new Date()
const daysAgo = (d: number, h = 9, m = 30) => {
  const t = new Date(now)
  t.setDate(t.getDate() - d)
  t.setHours(h, m, 0, 0)
  return t.toISOString()
}
const hoursAgo = (h: number) => new Date(now.getTime() - h * 3600_000).toISOString()
const hoursFromNow = (h: number) => new Date(now.getTime() + h * 3600_000).toISOString()

let _id = 0
const uid = (p: string) => `${p}_${(++_id).toString(36)}${Date.now().toString(36)}`

// ------------------------------------------------------------------
// Cable catalogue — the Inventory backbone every RFQ quotes from
// ------------------------------------------------------------------
export const products: Product[] = [
  {
    id: 'p1', sku: 'RS-FR-15', name: 'FR House Wire 1.5 sq mm', category: 'House Wires',
    size: '90 m coil', unit: 'coil', stock: 340, reorderLevel: 80,
    listPrice: 1450, acquisitionCost: 1180, location: 'WH-A · Rack 3',
    updatedAt: daysAgo(12),
  },
  {
    id: 'p2', sku: 'RS-FR-25', name: 'FR House Wire 2.5 sq mm', category: 'House Wires',
    size: '90 m coil', unit: 'coil', stock: 210, reorderLevel: 80,
    listPrice: 2230, acquisitionCost: 1810, location: 'WH-A · Rack 3',
    updatedAt: daysAgo(12),
  },
  {
    id: 'p3', sku: 'RS-FR-40', name: 'FR House Wire 4.0 sq mm', category: 'House Wires',
    size: '90 m coil', unit: 'coil', stock: 46, reorderLevel: 50,
    listPrice: 3480, acquisitionCost: 2860, location: 'WH-A · Rack 3',
    updatedAt: daysAgo(9),
  },
  {
    id: 'p4', sku: 'RS-SC-25', name: 'Flexible Single Core 2.5 sq mm', category: 'Industrial Cables',
    size: '100 m drum', unit: 'drum', stock: 95, reorderLevel: 40,
    listPrice: 3100, acquisitionCost: 2520, location: 'WH-B · Rack 1',
    updatedAt: daysAgo(15),
  },
  {
    id: 'p5', sku: 'RS-SC-60', name: 'Flexible Single Core 6.0 sq mm', category: 'Industrial Cables',
    size: '100 m drum', unit: 'drum', stock: 8, reorderLevel: 25,
    listPrice: 7150, acquisitionCost: 5900, location: 'WH-B · Rack 1',
    updatedAt: daysAgo(15),
  },
  {
    id: 'p6', sku: 'RS-AR-3C', name: 'Armoured 3-Core 25 sq mm', category: 'Armoured Cables',
    size: '250 m drum', unit: 'drum', stock: 22, reorderLevel: 10,
    listPrice: 42500, acquisitionCost: 36100, location: 'WH-C · Bay 2',
    updatedAt: daysAgo(20),
  },
  {
    id: 'p7', sku: 'RS-AR-4C', name: 'Armoured 4-Core 25 sq mm', category: 'Armoured Cables',
    size: '250 m drum', unit: 'drum', stock: 14, reorderLevel: 10,
    listPrice: 56900, acquisitionCost: 48300, location: 'WH-C · Bay 2',
    updatedAt: daysAgo(20),
  },
  {
    id: 'p8', sku: 'RS-CT-25', name: 'Control Cable 5-Core 2.5 sq mm', category: 'Control Cables',
    size: '500 m drum', unit: 'drum', stock: 31, reorderLevel: 15,
    listPrice: 18400, acquisitionCost: 15200, location: 'WH-C · Bay 1',
    updatedAt: daysAgo(18),
  },
  {
    id: 'p9', sku: 'RS-SL-16', name: 'Solar DC Cable 4 sq mm', category: 'Solar Cables',
    size: '500 m drum', unit: 'drum', stock: 57, reorderLevel: 20,
    listPrice: 9800, acquisitionCost: 8100, location: 'WH-B · Rack 4',
    updatedAt: daysAgo(7),
  },
  {
    id: 'p10', sku: 'RS-CAT6', name: 'CAT6 LAN Cable 305 m', category: 'LAN / Data',
    size: '305 m box', unit: 'box', stock: 74, reorderLevel: 30,
    listPrice: 2650, acquisitionCost: 2140, location: 'WH-A · Rack 7',
    updatedAt: daysAgo(11),
  },
  {
    id: 'p11', sku: 'RS-SPK-2x', name: 'Speaker Cable 2×1.5 sq mm', category: 'Audio / Specialty',
    size: '100 m coil', unit: 'coil', stock: 0, reorderLevel: 25,
    listPrice: 2100, acquisitionCost: 1690, location: 'WH-A · Rack 7',
    updatedAt: daysAgo(5),
  },
  {
    id: 'p12', sku: 'RS-TEL-PR', name: 'Telephone Pair Cable', category: 'LAN / Data',
    size: '500 m drum', unit: 'drum', stock: 118, reorderLevel: 40,
    listPrice: 4900, acquisitionCost: 3980, location: 'WH-A · Rack 7',
    updatedAt: daysAgo(25),
  },
]

export const vendors: Vendor[] = [
  { id: 'v1', name: 'Hindcon Industries', categories: 'Armoured Cables, Industrial Cables', contact: 'R. Mehta', email: 'sales@hindcon.in', phone: '98300 11221', indicativePrice: '3-core 25sqmm @ ₹34,800', tat: '5–7 days', status: 'Preferred' },
  { id: 'v2', name: 'Electrode Cables Pvt Ltd', categories: 'House Wires', contact: 'S. Iyer', email: 'enquiry@electrodecables.com', phone: '98204 44519', indicativePrice: 'FR 2.5 @ ₹1,760', tat: '3–4 days', status: 'Preferred' },
  { id: 'v3', name: 'Sterling Wire Co', categories: 'Solar Cables, Control Cables', contact: 'A. Kapoor', email: 'ap@sterlingwire.in', phone: '97400 33218', indicativePrice: 'Solar 4sqmm @ ₹7,850', tat: '4–6 days', status: 'Active' },
  { id: 'v4', name: 'Metro Polymers', categories: 'LAN / Data, Audio / Specialty', contact: 'D. Fernandes', email: 'info@metropolymers.in', phone: '99872 60044', indicativePrice: 'CAT6 @ ₹2,090', tat: '2–3 days', status: 'Active' },
  { id: 'v5', name: 'Bharat Insulations', categories: 'House Wires, Industrial Cables', contact: 'V. Sharma', email: 'vsharma@bharatinsul.co.in', phone: '98110 78092', indicativePrice: 'FR 1.5 @ ₹1,145', tat: '6–8 days', status: 'Backup' },
]

// ------------------------------------------------------------------
// Intake inbox — email + WhatsApp + website form enquiries
// ------------------------------------------------------------------
export const emails: EmailItem[] = [
  {
    id: 'e1', from: 'rakesh@sunbuildcon.com', fromName: 'Rakesh Menon',
    subject: 'Wiring requirement — 3 towers, possession in June',
    body: `Hello,\n\nWe are finishing 3 towers (240 flats) at Sun Buildcon Heights, Whitefield. Need FR house wire:\n• FR House Wire 1.5 sq mm — 260 coils\n• FR House Wire 2.5 sq mm — 310 coils\n• FR House Wire 4.0 sq mm — 40 coils\n\nShare your best rate with 30-day credit. Site delivery preferred.\n\nRakesh Menon\nPurchase Head, Sun Buildcon`,
    at: hoursAgo(1), direction: 'inbound', isRFQ: true, confidence: 0.93, channel: 'Email',
  },
  {
    id: 'e2', from: 'procurement@mechlift.in', fromName: 'Mechlift Industries',
    subject: 'Control + armoured cable enquiry — new plant',
    body: `Hi,\n\nFor our Chakan plant electrification we need:\n• Control Cable 5-Core 2.5 sq mm — 8 drums\n• Armoured 4-Core 25 sq mm — 6 drums\n\nPlease quote with GST. Delivery Chakan, Pune.\n\nProcurement, Mechlift Industries`,
    at: hoursAgo(4), direction: 'inbound', isRFQ: true, confidence: 0.88, channel: 'Email',
  },
  {
    id: 'e3', from: 'solar.pulse@eggroup.co.in', fromName: 'EcoGrid Solar',
    subject: 'Solar DC cable 4 sqmm — 1.2 MW rooftop',
    body: `Team,\n\nRooftop project in Hosur — need Solar DC Cable 4 sq mm, around 14 drums. Rate and delivery time please. Repeat customer (ordered 10 drums in Jan).\n\nArvind K, EcoGrid Solar`,
    at: hoursAgo(9), direction: 'inbound', isRFQ: true, confidence: 0.91, channel: 'Email',
  },
  {
    id: 'e4', from: 'office@brightarc.co', fromName: 'BrightArc Interiors',
    subject: 'Networking fitout — 40 workstations',
    body: `Hello,\n\n40-workstation office fitout at Embassy Tech Village. Need:\n• CAT6 LAN Cable 305 m — 9 boxes\n• Telephone Pair Cable — 2 drums\n\nNeed by month end.\n\nFaizal, BrightArc`,
    at: hoursAgo(21), direction: 'inbound', isRFQ: true, confidence: 0.84, channel: 'Email',
  },
  {
    id: 'e5', from: 'amit.destiny@gmail.com', fromName: 'Amit Deshpande',
    subject: '_bulk folder — wiring material list',
    body: `Hello sir,\n\nI am building house in Dharwad. Need 15 coils 2.5 wire and some MCBs also. What price you will give?\n\nAmit`,
    at: hoursAgo(26), direction: 'inbound', isRFQ: true, confidence: 0.72, channel: 'Email',
  },
  {
    id: 'e6', from: 'gaurav@rscables.in', fromName: 'Gaurav (Approver)',
    subject: 'Vendor bill for verification',
    body: `PFA the Hindcon bill for the March stock receipt. Please verify rate before payment release.`,
    at: hoursAgo(31), direction: 'inbound', isRFQ: false, confidence: 0.12, channel: 'Email',
  },
  {
    id: 'e7', from: 'newsletter@electricalmonitor.com', fromName: 'Electrical Monitor',
    subject: 'Weekly copper price digest',
    body: `Copper futures eased 0.8% this week; insulation-grade PVC compounds stable. Full report inside.`,
    at: hoursAgo(50), direction: 'inbound', isRFQ: false, confidence: 0.05, channel: 'Email',
  },
  {
    id: 'e8', from: 'wa:+919845123450', fromName: 'Shetty Traders (WhatsApp)',
    subject: 'WhatsApp enquiry',
    body: `Hi, need 25 drums Solar DC Cable 4 sq mm for a Kolar solar farm. Send quote on this number. — Shetty Traders`,
    at: hoursAgo(2), direction: 'inbound', isRFQ: true, confidence: 0.9, channel: 'WhatsApp',
  },
  {
    id: 'e9', from: 'webform:kvfabtech.com', fromName: 'KV Fabtech (Website)',
    subject: 'Website contact form — cable requirement',
    body: `Name: Prakash Rao\nCompany: KV Fabtech\nMessage: Requirement for 4-Core 25 sq mm armoured cable — 3 drums and 5-core control 2.5 — 4 drums. Please share quotation.`,
    at: hoursAgo(6), direction: 'inbound', isRFQ: true, confidence: 0.86, channel: 'Website Form',
  },
  {
    id: 'e10', from: 'wa:+919611998877', fromName: 'Reena Electricals (WhatsApp)',
    subject: 'WhatsApp enquiry',
    body: `Good morning. 1.5 sqmm FR wire 60 coils — dealer price?`,
    at: hoursAgo(13), direction: 'inbound', isRFQ: true, confidence: 0.83, channel: 'WhatsApp',
  },
]

// ------------------------------------------------------------------
// Helper to build priced RFQ lines from the catalogue
// ------------------------------------------------------------------
export function seedLines(
  items: Array<[sku: string, qty: number]>,
  creditTerm: CreditTerm,
  pricing: Settings['pricing'],
  repeat = false,
): RFQLine[] {
  const slabs = [...pricing.discountSlabs].sort((a, b) => b.minQty - a.minQty)
  return items.map(([sku, qty]) => {
    const p = products.find(x => x.sku === sku)!
    const slab = slabs.find(s => qty >= s.minQty)?.pct ?? 0
    const rel = repeat ? pricing.relationshipRepeatPct : 0
    const credit = pricing.creditAdjPct[creditTerm] ?? 0
    const floorPct = pricing.categoryMargins[p.category] ?? pricing.defaultMarkupPct
    const floor = p.acquisitionCost * (1 + floorPct / 100)
    const unitPrice = Math.max(
      floor,
      p.listPrice * (1 - slab / 100) * (1 - rel / 100) * (1 + credit / 100),
    )
    return {
      id: uid('l'), sku: p.sku, productName: p.name, category: p.category,
      quantity: String(qty), unit: p.unit,
      listPrice: p.listPrice, discountPct: slab, creditAdjPct: credit,
      relationshipPct: rel, unitPrice: Math.round(unitPrice),
      purchasePrice: p.acquisitionCost,
      stockOnHand: p.stock,
    }
  })
}

const DEFAULT_PRICING = {
  defaultMarkupPct: 8,
  useSmartPricing: true,
  floorMarginPct: 5,
  categoryMargins: { 'Armoured Cables': 10, 'Solar Cables': 9 } as Record<string, number>,
  discountSlabs: [
    { minQty: 50, pct: 2 },
    { minQty: 100, pct: 4 },
    { minQty: 200, pct: 6 },
  ],
  creditAdjPct: { Advance: 0, 'Net 15': 0, 'Net 30': 1, 'Net 45': 2, 'Net 60': 3.5 } as Record<CreditTerm, number>,
  relationshipRepeatPct: 1.5,
  marginHoldThresholdPct: 12,
  approver: 'Gaurav Sharma',
  approvalHoldEnabled: true,
  approvalValueLimitInr: 0,
}

export const defaultSettings: Settings = {
  confidenceThreshold: 0.7,
  reviewer: 'Shweta Nair',
  slaFirstResponseHours: 2,
  followUpHours: 24,
  autoNoDecisionDays: 14,
  channels: { email: true, whatsapp: true, webForm: true },
  gmailClientId: '',
  gmailAutoScan: true,
  whatsappRelayUrl: '',
  whatsappAutoScan: true,
  webFormSourceUrl: '',
  webFormAutoScan: false,
  webFormRowsSeen: 0,
  lowStockAlerts: true,
  pricing: DEFAULT_PRICING,
  quoteTemplate: {
    header: 'RS CABLES & WIRES\nPlot 14, Peenya Industrial Area, Bengaluru 560058\nGSTIN 29ABCDE1234F1Z5 · +91 80 4711 2200 · sales@rscables.in\n\n{DATE}\n\nDear {CUSTOMER},\n\nThank you for your enquiry. We are pleased to submit our quotation below:',
    footer: '\n\nTerms: Prices are ex-works Peenya, exclusive of GST. Freight at actuals. Delivery ex-stock for listed quantities unless indicated. Prices valid 15 days.\n\nFor RS Cables & Wires,\nShweta Nair — Sales Desk',
  },
  followUpTemplate: 'Hello {CUSTOMER},\n\nJust following up on our quotation {REF} sent on {DATE} ({TOTAL}). Kindly let us know if you would like to proceed or need any clarification on quantities, credit terms or delivery.\n\nRegards,\nRS Cables & Wires — Sales Desk',
}

// ------------------------------------------------------------------
// RFQs at every stage of the flow
// ------------------------------------------------------------------
function rfq(partial: Omit<RFQ, 'id' | 'createdAt' | 'updatedAt' | 'lines'> & { lines: RFQLine[] }): RFQ {
  const r: RFQ = { id: uid('r'), createdAt: partial.sentAt ?? partial.decidedAt ?? daysAgo(3, 10), updatedAt: new Date().toISOString(), ...partial }
  // Sent RFQs ship with the exact mail that went out (rendered verbatim on the detail page)
  if (r.sentAt && !r.draftResponse) r.draftResponse = generateDraft(r, defaultSettings)
  return r
}

const P = DEFAULT_PRICING

export const rfqs: RFQ[] = [
  rfq({
    ref: 'RFQ-2401', customer: 'Sun Buildcon', contact: 'Rakesh Menon', email: 'rakesh@sunbuildcon.com',
    territory: 'Bengaluru', origin: 'Email', status: 'Quote Sent', creditTerm: 'Net 30',
    sentVia: 'Gmail (delivered — same thread)',
    detectedConfidence: 0.93,
    lines: seedLines([['RS-FR-15', 260], ['RS-FR-25', 310], ['RS-FR-40', 40]], 'Net 30', P),
    draftResponse: '',
    sentAt: hoursAgo(22), respondedAt: hoursAgo(21),
    firstResponseDueAt: hoursFromNow(-21 + 2), followUpDueAt: hoursFromNow(-2),
    auditTrail: [
      { id: uid('a'), at: daysAgo(2, 11), actor: 'System', action: 'Created', detail: 'Detected from email · 93% confidence' },
      { id: uid('a'), at: daysAgo(2, 11, 20), actor: 'Shweta Nair', action: 'Opened' },
      { id: uid('a'), at: daysAgo(2, 12), actor: 'Shweta Nair', action: 'Edited', detail: 'Manual price review on 4.0 sq mm line' },
      { id: uid('a'), at: daysAgo(2, 12, 15), actor: 'Shweta Nair', action: 'Approved & Sent', detail: 'Replied on Gmail thread' },
    ],
    sourceSubject: 'Wiring requirement — 3 towers, possession in June',
    gmailThreadId: 'demo-thread-2401',
  }),
  rfq({
    ref: 'RFQ-2402', customer: 'Mechlift Industries', contact: 'Procurement', email: 'procurement@mechlift.in',
    territory: 'Pune', origin: 'Email', status: 'Awaiting Approval', creditTerm: 'Net 30',
    detectedConfidence: 0.88,
    lines: seedLines([['RS-CT-25', 8], ['RS-AR-4C', 6]], 'Net 30', P),
    holdReason: 'Margin on Armoured 4-Core line 11.4% — below the 12% hold threshold',
    reviewer: 'Gaurav Sharma',
    auditTrail: [
      { id: uid('a'), at: hoursAgo(4), actor: 'System', action: 'Created', detail: 'Detected from email · 88% confidence' },
      { id: uid('a'), at: hoursAgo(3), actor: 'Shweta Nair', action: 'Opened' },
    ],
    sourceSubject: 'Control + armoured cable enquiry — new plant',
    firstResponseDueAt: hoursFromNow(-1),
  }),
  rfq({
    ref: 'RFQ-2403', customer: 'EcoGrid Solar', contact: 'Arvind K', email: 'solar.pulse@eggroup.co.in',
    territory: 'Hosur', origin: 'Email', status: 'In Review', creditTerm: 'Advance',
    detectedConfidence: 0.91,
    lines: seedLines([['RS-SL-16', 14]], 'Advance', P, true),
    auditTrail: [
      { id: uid('a'), at: hoursAgo(9), actor: 'System', action: 'Created', detail: 'Detected from email · 91% confidence' },
      { id: uid('a'), at: hoursAgo(8), actor: 'Shweta Nair', action: 'Opened' },
    ],
    sourceSubject: 'Solar DC cable 4 sqmm — 1.2 MW rooftop',
    firstResponseDueAt: hoursFromNow(1),
  }),
  rfq({
    ref: 'RFQ-2404', customer: 'Shetty Traders', contact: 'Shetty', email: 'wa:+919845123450',
    territory: 'Kolar', origin: 'WhatsApp', status: 'Sourcing', creditTerm: 'Advance',
    detectedConfidence: 0.9,
    lines: seedLines([['RS-SL-16', 25]], 'Advance', P),
    notes: '25 drums solar — above the 20-drum ex-stock position, confirming with Sterling Wire before committing a date.',
    auditTrail: [{ id: uid('a'), at: hoursAgo(2), actor: 'System', action: 'Created', detail: 'Converted from WhatsApp intake' }],
    firstResponseDueAt: hoursFromNow(0.5),
  }),
  rfq({
    ref: 'RFQ-2405', customer: 'BrightArc Interiors', contact: 'Faizal', email: 'office@brightarc.co',
    territory: 'Bengaluru', origin: 'Email', status: 'New', creditTerm: 'Net 15',
    detectedConfidence: 0.84,
    lines: seedLines([['RS-CAT6', 9], ['RS-TEL-PR', 2]], 'Net 15', P),
    auditTrail: [{ id: uid('a'), at: hoursAgo(21), actor: 'System', action: 'Created', detail: 'Detected from email · 84% confidence' }],
    sourceSubject: 'Networking fitout — 40 workstations',
    firstResponseDueAt: hoursFromNow(-18),
  }),
  rfq({
    ref: 'RFQ-2406', customer: 'KV Fabtech', contact: 'Prakash Rao', email: 'webform:kvfabtech.com',
    territory: 'Bengaluru', origin: 'Website Form', status: 'New', creditTerm: 'Net 30',
    detectedConfidence: 0.86,
    lines: seedLines([['RS-AR-4C', 3], ['RS-CT-25', 4]], 'Net 30', P),
    auditTrail: [{ id: uid('a'), at: hoursAgo(6), actor: 'System', action: 'Created', detail: 'Converted from website contact form' }],
    firstResponseDueAt: hoursFromNow(-4),
  }),
  rfq({
    ref: 'RFQ-2395', customer: 'Greenfield Estates', contact: 'Deepak Rao', email: 'deepak@greenfieldestates.in',
    territory: 'Mysuru', origin: 'Email', status: 'Won', creditTerm: 'Net 30',
    sentVia: 'Gmail (delivered — same thread)',
    lines: seedLines([['RS-FR-15', 120], ['RS-FR-25', 150]], 'Net 30', P),
    sentAt: daysAgo(9, 15), respondedAt: daysAgo(9, 15, 30),
    outcome: { result: 'Won', reason: 'Best rate', note: 'PO received for both coils; repeat order likely for Phase 2.', at: daysAgo(5), by: 'Shweta Nair' },
    auditTrail: [
      { id: uid('a'), at: daysAgo(10), actor: 'System', action: 'Created', detail: 'Detected from email' },
      { id: uid('a'), at: daysAgo(10, 12), actor: 'Shweta Nair', action: 'Approved & Sent', detail: 'Replied on Gmail thread' },
      { id: uid('a'), at: daysAgo(5), actor: 'Shweta Nair', action: 'Won', detail: 'Best rate' },
    ],
    sourceSubject: 'Phase 1 wiring — Greenfield Estates',
    gmailThreadId: 'demo-thread-2395',
  }),
  rfq({
    ref: 'RFQ-2390', customer: 'Volta Switchgear', contact: 'Nagesh', email: 'nagesh@voltaswitch.in',
    territory: 'Hubballi', origin: 'Email', status: 'Lost', creditTerm: 'Net 45',
    sentVia: 'Gmail (delivered — same thread)',
    lines: seedLines([['RS-SC-25', 30], ['RS-SC-60', 12]], 'Net 45', P),
    sentAt: daysAgo(13, 16), respondedAt: daysAgo(13, 16, 20),
    outcome: { result: 'Lost', reason: 'Price', note: 'Competitor 4% under on single-core drums. Review slab on industrial drums.', at: daysAgo(8), by: 'Shweta Nair' },
    auditTrail: [
      { id: uid('a'), at: daysAgo(14), actor: 'System', action: 'Created', detail: 'Detected from email' },
      { id: uid('a'), at: daysAgo(14, 12), actor: 'Shweta Nair', action: 'Approved & Sent' },
      { id: uid('a'), at: daysAgo(8), actor: 'Shweta Nair', action: 'Lost', detail: 'Price' },
    ],
    sourceSubject: 'Single core requirement — panel wiring',
    gmailThreadId: 'demo-thread-2390',
  }),
  rfq({
    ref: 'RFQ-2385', customer: 'Nandi Cables', contact: 'Manjunath', email: 'manju@nandicables.in',
    territory: 'Tumakuru', origin: 'Manual', status: 'Rejected', creditTerm: 'Advance',
    lines: seedLines([['RS-SPK-2x', 40]], 'Advance', P),
    reviewNote: 'Speaker cable — specialty item we no longer stock; declined politely.',
    auditTrail: [
      { id: uid('a'), at: daysAgo(16), actor: 'Shweta Nair', action: 'Created', detail: 'Manual entry' },
      { id: uid('a'), at: daysAgo(16, 11), actor: 'Shweta Nair', action: 'Rejected', detail: 'Specialty item not stocked' },
    ],
  }),
]

// ------------------------------------------------------------------
// Stock movements + users
// ------------------------------------------------------------------
export const movements: StockMovement[] = [
  { id: uid('m'), sku: 'RS-FR-25', productName: 'FR House Wire 2.5 sq mm', type: 'IN', qty: 100, balanceAfter: 310, reason: 'GRN #2281 — Electrode Cables', by: 'Shweta Nair', at: daysAgo(4) },
  { id: uid('m'), sku: 'RS-FR-25', productName: 'FR House Wire 2.5 sq mm', type: 'OUT', qty: 60, balanceAfter: 250, reason: 'Issue to site — Greenfield Ph 1', by: 'Shweta Nair', at: daysAgo(3) },
  { id: uid('m'), sku: 'RS-SC-60', productName: 'Flexible Single Core 6.0 sq mm', type: 'OUT', qty: 12, balanceAfter: 8, reason: 'Dispatch — Volta Switchgear (partial)', by: 'Gaurav Sharma', at: daysAgo(2) },
  { id: uid('m'), sku: 'RS-CAT6', productName: 'CAT6 LAN Cable 305 m', type: 'IN', qty: 40, balanceAfter: 74, reason: 'GRN #2285 — Metro Polymers', by: 'Shweta Nair', at: daysAgo(6) },
  { id: uid('m'), sku: 'RS-AR-4C', productName: 'Armoured 4-Core 25 sq mm', type: 'ADJUST', qty: -1, balanceAfter: 14, reason: 'Drum damage — written off', by: 'Gaurav Sharma', at: daysAgo(8) },
]

const DEMO_HASH = 'b688ae178faed8269caceaade626df7bfa5fc24672721298af898258b2432281' // sha256('rs-cables::rs2026')

export const users: UserAccount[] = [
  { id: 'u1', name: 'Gaurav Sharma', email: 'gaurav@rscables.in', role: 'Approver', passwordHash: DEMO_HASH, active: true, createdAt: daysAgo(60) },
  { id: 'u2', name: 'Shweta Nair', email: 'shweta@rscables.in', role: 'Sales Executive', passwordHash: DEMO_HASH, active: true, createdAt: daysAgo(58) },
  { id: 'u3', name: 'Ravi Kumar', email: 'ravi@rscables.in', role: 'Viewer', passwordHash: DEMO_HASH, active: true, createdAt: daysAgo(30) },
]

export const approvals = [
  { id: uid('ap'), at: hoursAgo(4), action: 'Hold raised', detail: 'RFQ-2402 armoured line margin 11.4% < 12% — routed to Gaurav Sharma', by: 'System' },
  { id: uid('ap'), at: daysAgo(2, 12, 15), action: 'Quote approved', detail: 'RFQ-2401 approved & sent to Sun Buildcon on the Gmail thread', by: 'Shweta Nair' },
  { id: uid('ap'), at: daysAgo(10, 12), action: 'Quote approved', detail: 'RFQ-2395 approved & sent to Greenfield Estates', by: 'Shweta Nair' },
  { id: uid('ap'), at: daysAgo(16, 11), action: 'RFQ rejected', detail: 'RFQ-2385 declined — specialty item not stocked', by: 'Shweta Nair' },
]

export const activity: Activity[] = [
  { id: uid('ac'), at: hoursAgo(1), kind: 'rfq', text: 'New RFQ detected from email — Sun Buildcon (93%)' },
  { id: uid('ac'), at: hoursAgo(2), kind: 'rfq', text: 'RFQ-2404 converted from WhatsApp intake — Shetty Traders' },
  { id: uid('ac'), at: hoursAgo(4), kind: 'rfq', text: 'RFQ-2402 held for approval — margin below 12% on armoured line' },
  { id: uid('ac'), at: hoursAgo(6), kind: 'rfq', text: 'Website-form enquiry converted — KV Fabtech' },
  { id: uid('ac'), at: hoursAgo(9), kind: 'rfq', text: 'RFQ-2403 created from email — EcoGrid Solar (repeat customer)' },
  { id: uid('ac'), at: hoursAgo(22), kind: 'quote', text: 'Quote sent to Sun Buildcon on Gmail thread — RFQ-2401' },
  { id: uid('ac'), at: daysAgo(2), kind: 'stock', text: 'Stock IN 100 coils — FR House Wire 2.5 sq mm (GRN #2281)' },
  { id: uid('ac'), at: daysAgo(5), kind: 'quote', text: 'RFQ-2395 marked Won — Greenfield Estates' },
  { id: uid('ac'), at: daysAgo(8), kind: 'quote', text: 'RFQ-2390 marked Lost — price undercut on industrial drums' },
]
