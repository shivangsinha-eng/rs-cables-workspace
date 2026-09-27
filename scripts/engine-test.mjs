// Standalone engine test for the RS Cables pricing/detection modules.
import { parseRequirements, matchProduct, priceForProduct, needsApproval, detectRFQ, generateDraft, emailToDraftRFQ, rfqTotal } from '../src/data/pricing.ts'
import { products, defaultSettings, emails } from '../src/data/seed.ts'
import assert from 'node:assert'

let pass = 0
function t(name, fn) {
  try { fn(); pass++; console.log(`  ✓ ${name}`) }
  catch (e) { console.error(`  ✗ ${name}\n      ${e.message}`) }
}

const S = defaultSettings
const bySku = sku => products.find(p => p.sku === sku)

console.log('— Requirements parsing —')
t('multi-item bullet list parses with quantities', () => {
  const parsed = parseRequirements(
    'Wiring requirement',
    '• FR House Wire 1.5 sq mm — 260 coils\n• FR House Wire 2.5 sq mm — 310 coils\n• FR House Wire 4.0 sq mm — 40 coils',
    products,
  )
  assert.strictEqual(parsed.length, 3)
  assert.strictEqual(parsed[0].quantity, '260')
  assert.ok(parsed.every(p => p.inCatalogue), JSON.stringify(parsed))
})
t('inline sentence with two items', () => {
  const parsed = parseRequirements('enquiry', 'need 8 drums Control Cable 5-Core 2.5 sq mm and 6 drums Armoured 4-Core 25 sq mm', products)
  assert.strictEqual(parsed.length, 2)
  assert.ok(parsed[0].inCatalogue)
  assert.ok(parsed[1].inCatalogue)
})
t('no phantom items from commercial chatter', () => {
  const parsed = parseRequirements('bill check', 'Please verify the vendor bill before payment release. GST at 18%.', products)
  assert.strictEqual(parsed.length, 0)
})

console.log('— SKU matching —')
t('paraphrase matches armoured cable', () => {
  const p = matchProduct('4 core armoured cable 25 sqmm', products)
  assert.ok(p, 'expected a match')
  assert.strictEqual(p.sku, 'RS-AR-4C')
})
t('unrelated request does not match', () => {
  assert.strictEqual(matchProduct('solar panel mounting structure', products), null)
})

console.log('— Smart pricing —')
t('base price below list markup +8%', () => {
  const f = priceForProduct(bySku('RS-FR-15'), 10, S, 'Advance', false)
  assert.strictEqual(f.unitPrice, Math.round(1450 * 1.08))
  assert.strictEqual(f.discountPct, 0)
})
t('quantity slab applies at 200+ and floor respected', () => {
  const f = priceForProduct(bySku('RS-FR-15'), 260, S, 'Advance', false)
  assert.strictEqual(f.discountPct, 6)
  const floor = bySku('RS-FR-15').acquisitionCost * 1.05
  assert.ok(f.unitPrice >= floor, `slab price ${f.unitPrice} dipped below floor ${floor}`)
})
t('credit premium added for Net 60', () => {
  const a = priceForProduct(bySku('RS-FR-15'), 10, S, 'Advance', false)
  const b = priceForProduct(bySku('RS-FR-15'), 10, S, 'Net 60', false)
  assert.ok(b.unitPrice > a.unitPrice)
})
t('repeat-customer discount lowers price', () => {
  const a = priceForProduct(bySku('RS-FR-15'), 10, S, 'Advance', false)
  const b = priceForProduct(bySku('RS-FR-15'), 10, S, 'Advance', true)
  assert.ok(b.unitPrice < a.unitPrice)
})
t('low-margin line trips the approval hold', () => {
  const lines = [{ unitPrice: bySku('RS-AR-4C').acquisitionCost + 10, purchasePrice: bySku('RS-AR-4C').acquisitionCost, productName: 'Armoured 4-Core 25 sq mm' }]
  assert.ok(needsApproval(lines, S))
  const healthy = [{ unitPrice: bySku('RS-AR-4C').acquisitionCost * 1.2, purchasePrice: bySku('RS-AR-4C').acquisitionCost, productName: 'Armoured 4-Core 25 sq mm' }]
  assert.strictEqual(needsApproval(healthy, S), null)
})
t('Sprint-1 mode (smart pricing off) = list + markup, no factors', () => {
  const S1 = { ...S, pricing: { ...S.pricing, useSmartPricing: false } }
  const f = priceForProduct(bySku('RS-FR-15'), 500, S1, 'Net 60', true)
  assert.strictEqual(f.unitPrice, Math.round(1450 * 1.08))
  assert.strictEqual(f.discountPct, 0)
  assert.strictEqual(f.creditAdjPct, 0)
})

console.log('— Detection & draft —')
t('clear RFQ classifies high', () => {
  const d = detectRFQ('Wiring requirement', 'Need 260 coils FR house wire, share your best rate with 30-day credit.')
  assert.ok(d.isRFQ && d.confidence >= 0.7, JSON.stringify(d))
})
t('newsletter/bill classify as non-RFQ', () => {
  const d1 = detectRFQ('Weekly copper price digest', 'Copper futures eased 0.8% this week. Full report inside.')
  const d2 = detectRFQ('Vendor bill for verification', 'PFA the Hindcon bill for the March stock receipt. Please verify rate before payment release.')
  assert.ok(!d1.isRFQ, JSON.stringify(d1))
  assert.ok(!d2.isRFQ, JSON.stringify(d2))
})
t('seeded inbox flags sensible items only', () => {
  const flagged = emails.filter(e => detectRFQ(e.subject, e.body).isRFQ)
  const names = flagged.map(e => e.fromName)
  assert.ok(names.some(n => n.includes('Rakesh')), 'Rakesh should flag')
  assert.ok(!names.some(n => n.includes('Gaurav')), 'bill mail should not flag')
  assert.ok(!names.some(n => n.includes('Electrical Monitor')), 'digest should not flag')
})
t('draft uses template header and footer with substitutions', () => {
  const rfq = emailToDraftRFQ(emails[0], products, S, 'RFQ-9999')
  const draft = generateDraft(rfq, S)
  assert.ok(draft.includes('RS CABLES & WIRES'), 'header present')
  assert.ok(draft.includes('Terms: Prices are ex-works'), 'footer present')
  assert.ok(draft.includes('Shweta Nair — Sales Desk'), 'signature present')
  assert.ok(draft.includes('Dear Rakesh Menon') || draft.includes('Rakesh Menon'), 'customer greeting substituted')
  assert.ok(draft.includes('RFQ-9999'), 'ref included in body')
  assert.ok(!draft.includes('{DATE}') && !draft.includes('{CUSTOMER}'), 'placeholders substituted')
})
t('converted RFQ from a seeded email prices its lines from the catalogue', () => {
  const rfq = emailToDraftRFQ(emails[0], products, S, 'RFQ-9998')
  assert.ok(rfq.lines.length >= 2, `expected >=2 lines, got ${rfq.lines.length}: ${rfq.lines.map(l => l.productName)}`)
  assert.ok(rfq.lines.every(l => l.unitPrice > 0))
  assert.ok(rfqTotal(rfq) > 0)
  assert.strictEqual(rfq.creditTerm, 'Net 30')
  assert.ok(rfq.firstResponseDueAt)
})

console.log(`\n${pass} checks passed`)
if (pass < 16) { console.error('SOME CHECKS FAILED'); process.exit(1) }
