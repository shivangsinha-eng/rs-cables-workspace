// ============ RFQ Detection Engine (heuristic, demo-grade) ============
import type { EmailItem } from './types'

const STRONG = [
  'quote', 'quotation', 'rfq', 'price for', 'pricing', 'best rate', 'best price',
  'rate for', 'cost of', 'your rate', 'pl quote', 'please quote', 'share your rate',
]
const MEDIUM = [
  'requirement', 'require', 'needed', 'need', 'supply', 'availability', 'available',
  'kg', 'mt', 'litre', 'liter', 'drum', 'bags', 'carton', 'cas', 'procurement', 'purchase',
  'lead time', 'deliver', 'moq', 'bulk',
]
const WEAK = ['catalogue', 'brochure', 'coa', 'sample', 'visit', 'meeting', 'invoice', 'payment', 'reminder']

export interface DetectionResult {
  isRFQ: boolean
  confidence: number
  reasons: string[]
}

export function detectRFQ(subject: string, body: string, from: string): DetectionResult {
  const text = `${subject}\n${body}`.toLowerCase()
  const reasons: string[] = []
  let score = 0

  const strongHits = STRONG.filter(k => text.includes(k))
  if (strongHits.length) {
    score += 0.45
    reasons.push(`Pricing language: "${strongHits[0]}"`)
    if (strongHits.length > 1) score += 0.08
  }

  const mediumHits = MEDIUM.filter(k => text.includes(k))
  if (mediumHits.length >= 2) {
    score += 0.3
    reasons.push(`Quantity/supply cues ×${mediumHits.length}`)
  } else if (mediumHits.length === 1) {
    score += 0.12
  }

  // Quantity pattern: number followed by unit
  if (/\b\d+(\.\d+)?\s*(kg|mt|tons?|litres?|liters?|l|drums?|bags?|cartons?|units?|pcs)\b/i.test(body)) {
    score += 0.22
    reasons.push('Structured quantity line detected (number + unit)')
  }

  // CAS number pattern
  if (/\b\d{2,7}-\d{2}-\d\b/.test(text)) {
    score += 0.15
    reasons.push('CAS number present')
  }

  // Numbered/quoted list pattern
  if (/^\s*[·•\-*]|^\s*\d+[\).]/m.test(body)) {
    score += 0.1
    reasons.push('Itemised list formatting')
  }

  const weakHits = WEAK.filter(k => text.includes(k))
  if (weakHits.length && !strongHits.length) {
    score -= 0.15
    reasons.push(`Non-RFQ cue: "${weakHits[0]}"`)
  }

  // Known domain (existing customer) lifts slightly; cold domain lowers slightly
  const knownDomains = ['patelneopharma.in', 'herbalsindia.co.in', 'dhirajsons.com', 'novadrug.in', 'zenithnutra.com', 'keralalabs.in', 'coastalpharma.in', 'westerndyes.com']
  if (knownDomains.some(d => from.toLowerCase().endsWith(d))) {
    score += 0.06
    reasons.push('Sender matches existing CRM account')
  }

  score = Math.max(0.02, Math.min(0.98, score))
  const isRFQ = score >= 0.5
  return { isRFQ, confidence: Math.round(score * 100) / 100, reasons }
}

export function reclassifyEmail(e: EmailItem, threshold: number): EmailItem {
  const result = detectRFQ(e.subject, e.body, e.from)
  return { ...e, isRFQ: result.confidence >= threshold, confidence: result.confidence }
}
