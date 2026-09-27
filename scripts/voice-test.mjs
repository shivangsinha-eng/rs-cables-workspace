// node scripts/voice-test.mjs — verifies the voice parser captures ALL spoken items
import { build } from 'esbuild'
import { writeFileSync } from 'fs'

const entry = `
import { parseSpokenRequirements } from './src/data/voice'
import { seedProducts } from './src/data/seed'
const P = seedProducts
let fails = 0
const check = (name, cond, extra) => { if (!cond) { fails++; console.log('FAIL', name, extra ?? '') } else console.log('PASS', name, extra ?? '') }

// 1. Seeded call c1 — 2 items, word-numbers
const t1 = "Hi good morning, this is Rakesh Mehta from Patel Neopharma, Ahmedabad. We are looking at your Sorbitol Solution seventy percent, we need five hundred kg for our syrup line. And also we need the Citric Acid Monohydrate, one hundred kg. Can you share your rate per kg, and what is the lead time for delivery? Payment would be thirty days credit as usual."
const r1 = parseSpokenRequirements(t1, P)
check('c1 finds 2 items', r1.length === 2, JSON.stringify(r1))
check('c1 sorbitol 500kg', r1.find(r => /sorbitol/i.test(r.productName))?.quantity === '500')
check('c1 citric 100kg', r1.find(r => /citric/i.test(r.productName))?.quantity === '100')

// 2. Seeded call c2 — 2 items with "mesh" after the number
const t2 = "Hello, Sunita Rao here from Herbals India, Bengaluru. Following up from CPhI — please quote Xanthan Gum two hundred mesh, seventy five kg. Also Zinc Sulphate Monohydrate feed grade, two hundred kg, if you can source it. We need this within two weeks at our Bengaluru warehouse."
const r2 = parseSpokenRequirements(t2, P)
check('c2 finds 2 items', r2.length === 2, JSON.stringify(r2))
check('c2 xanthan 75kg', r2.find(r => /xanthan/i.test(r.productName))?.quantity === '75')
check('c2 zinc 200kg', r2.find(r => /zinc/i.test(r.productName))?.quantity === '200')

// 3. Three items in ONE sentence (previously dropped)
const t3 = "We need glycerol 400 kg, citric acid 100 kg and also 50 kg of the xanthan gum."
const r3 = parseSpokenRequirements(t3, P)
check('t3 finds 3 items in one sentence', r3.length === 3, JSON.stringify(r3))

// 4. Product AFTER quantity
const t4 = "Please arrange 300 kg stearic acid and 120 kg sodium lauryl sulphate."
const r4 = parseSpokenRequirements(t4, P)
check('t4 finds 2 items (qty-first order)', r4.length === 2, JSON.stringify(r4))

// 5. Same product asked twice at different quantities -> two lines
const t5 = "We need 100 kg glycerol now and 200 kg glycerol next month."
const r5 = parseSpokenRequirements(t5, P)
check('t5 same product two quantities', r5.length === 2, JSON.stringify(r5))

// 6. No conversation junk captured
const t6 = "What is the rate per kg, and what is the lead time for delivery? Payment would be 30 days credit."
const r6 = parseSpokenRequirements(t6, P)
check('t6 no phantom items', r6.length === 0, JSON.stringify(r6))

process.exit(fails ? 1 : 0)
`
writeFileSync('voice-test-entry.ts', entry)
await build({ entryPoints: ['voice-test-entry.ts'], bundle: true, platform: 'node', format: 'cjs', outfile: 'voice-test-bundle.cjs', external: ['crypto'] })
writeFileSync('voice-test-entry.ts', '')
const { default: run } = await import('../voice-test-bundle.cjs')
