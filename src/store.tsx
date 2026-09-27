import React, { createContext, useContext, useEffect, useMemo, useState } from 'react'
import type {
  RFQ, RFQLine, Product, StockMovement, Vendor, EmailItem, Approval, Settings, Activity,
  UserAccount, AuditEvent,
} from './data/types'
import {
  products as seedProducts, movements as seedMovements, vendors as seedVendors, emails as seedEmails,
  approvals as seedApprovals, defaultSettings, activity as seedActivity, users as seedUsers, rfqs as seedRFQs,
} from './data/seed'
import { hashPassword, verifyPassword } from './data/auth'
import {
  parseRequirements, applyMarkup, generateDraft, detectRFQ, priceForProduct, needsApproval,
  emailToDraftRFQ, rfqTotal,
} from './data/pricing'
import { listInbox, listThread, getProfile, isTokenLive, startAutoScan, stopAutoScan, onAutoScan, initGmail, onTokenChange } from './data/gmail'
import type { GmailMessage } from './data/gmail'
import { listWaMessages, checkWaRelay } from './data/whatsapp'
import { parseDelimited } from './data/sheetImport'
import { pullSnapshot, pushSnapshot, getSupaConfig, getSupaSession } from './data/supabase'
import { sessionActor } from './data/auth'

const KEY = 'rs-cables-v1'
const uid = () => Math.random().toString(36).slice(2, 10)

function load(): Partial<StoreState> | null {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (parsed?.settings && !parsed.settings.gmailClientId) {
      parsed.settings.gmailClientId = defaultSettings.gmailClientId
    }
    if (parsed?.settings && parsed.settings.gmailAutoScan === undefined) {
      parsed.settings.gmailAutoScan = defaultSettings.gmailAutoScan
    }
    if (parsed?.settings && !parsed.settings.quoteTemplate) {
      parsed.settings.quoteTemplate = defaultSettings.quoteTemplate
    }
    if (parsed?.settings && !parsed.settings.followUpTemplate) {
      parsed.settings.followUpTemplate = defaultSettings.followUpTemplate
    }
    if (parsed?.settings && parsed.settings.whatsappRelayUrl === undefined) {
      parsed.settings.whatsappRelayUrl = ''
    }
    if (parsed?.settings && parsed.settings.whatsappAutoScan === undefined) {
      parsed.settings.whatsappAutoScan = true
    }
    if (parsed?.settings && !parsed.settings.pricing) {
      parsed.settings.pricing = defaultSettings.pricing
    }
    if (parsed?.settings?.pricing && parsed.settings.pricing.approvalHoldEnabled === undefined) {
      parsed.settings.pricing.approvalHoldEnabled = true
    }
    if (parsed?.settings?.pricing && parsed.settings.pricing.approvalValueLimitInr === undefined) {
      parsed.settings.pricing.approvalValueLimitInr = 0
    }
    if (parsed?.settings && parsed.settings.webFormSourceUrl === undefined) {
      parsed.settings.webFormSourceUrl = ''
    }
    if (parsed?.settings && parsed.settings.webFormAutoScan === undefined) {
      parsed.settings.webFormAutoScan = false
    }
    if (parsed?.settings && parsed.settings.webFormRowsSeen === undefined) {
      parsed.settings.webFormRowsSeen = 0
    }
    return parsed
  } catch { return null }
}

export interface StoreState {
  users: UserAccount[]
  rfqs: RFQ[]
  products: Product[]
  movements: StockMovement[]
  vendors: Vendor[]
  emails: EmailItem[]
  approvals: Approval[]
  activity: Activity[]
  settings: Settings
}

const initialState: StoreState = {
  users: seedUsers,
  rfqs: seedRFQs,
  products: seedProducts,
  movements: seedMovements,
  vendors: seedVendors,
  emails: seedEmails,
  approvals: seedApprovals,
  activity: seedActivity,
  settings: defaultSettings,
}

export interface StoreApi extends StoreState {
  login(email: string, password: string): { ok: true; user: UserAccount } | { ok: false; error: string }
  addUser(v: { name: string; email: string; password: string; role: UserAccount['role'] }): { ok: boolean; error?: string }
  updateUser(id: string, v: Partial<Omit<UserAccount, 'id' | 'passwordHash'>> & { password?: string }): { ok: boolean; error?: string }
  deleteUser(id: string): { ok: boolean; error?: string }
  addRFQ(v: Omit<RFQ, 'id' | 'ref' | 'createdAt' | 'updatedAt'>): RFQ
  updateRFQ(id: string, v: Partial<RFQ>): void
  deleteRFQ(id: string): void
  addRFQLine(rfqId: string, line: Omit<RFQLine, 'id'>): void
  updateRFQLine(rfqId: string, lineId: string, v: Partial<RFQLine>): void
  removeRFQLine(rfqId: string, lineId: string): void
  /** Re-price a line from the catalogue under current settings (qty/credit aware) */
  repriceLine(rfqId: string, lineId: string, qty?: number): void
  addProduct(v: Omit<Product, 'id' | 'updatedAt'>): Product
  updateProduct(id: string, v: Partial<Product>): void
  deleteProduct(id: string): void
  recordMovement(sku: string, type: 'IN' | 'OUT' | 'ADJUST', qty: number, reason: string, by: string): { ok: boolean; error?: string; balanceAfter: number }
  addVendor(v: Omit<Vendor, 'id'>): Vendor
  updateVendor(id: string, v: Partial<Vendor>): void
  deleteVendor(id: string): void
  addInboundEmail(v: Omit<EmailItem, 'id' | 'at' | 'direction'>): EmailItem
  convertEmailToRFQ(id: string): RFQ | null
  importProducts(rows: Partial<Product>[]): { added: number; updated: number; errors: string[] }
  importVendors(rows: Partial<Vendor>[]): { added: number; updated: number; errors: string[] }
  logApproval(action: string, detail: string, by: string): void
  logActivity(kind: Activity['kind'], text: string): void
  updateSettings(v: Partial<Settings>): void
  scanGmailNow(msgs?: GmailMessage[]): Promise<{ fresh: number; flagged: number }>
  /** Poll the WhatsApp Business relay, detect + flag RFQ messages (auto or manual) */
  scanWhatsAppNow(): Promise<{ fresh: number; flagged: number; error?: string }>
  /** Poll the website-form source (endpoint or published Google Sheet CSV) and flag RFQs */
  scanWebFormNow(urlOverride?: string): Promise<{ fresh: number; flagged: number; error?: string }>
  /** Pull the whole workspace from Supabase into local state (cloud configured) */
  applyCloudSnapshot(jwt?: string): Promise<void>
  /** Push the current local workspace to Supabase (debounced auto-run) */
  syncNow(): Promise<void>
  /** Ask the live thread whether the customer replied after our sent mail */
  checkThreadReplies(rfqId: string): Promise<{ replied: boolean; at?: string; error?: string }>
  /** Record a customer reply seen on the thread (manual mark) */
  markCustomerReplied(rfqId: string): void
  gmailLive: boolean
  resetDemoData(): void
}

const Ctx = createContext<StoreApi | null>(null)

function nextRef(rfqs: RFQ[]): string {
  const max = rfqs.reduce((m, r) => {
    const n = parseInt(r.ref.match(/(\d+)$/)?.[1] ?? '0', 10)
    return Math.max(m, n)
  }, 2400)
  return `RFQ-${String(max + 1).padStart(4, '0')}`
}

type StoreMethods = Omit<StoreApi, keyof StoreState | 'gmailLive'>

function buildApi(set: React.Dispatch<React.SetStateAction<StoreState>>, get: () => StoreState): StoreMethods {
  const patch = (fn: (s: StoreState) => StoreState) => set(s => fn(s))

  const addActivity = (s: StoreState, kind: Activity['kind'], text: string): Activity[] =>
    [{ id: uid(), at: new Date().toISOString(), kind, text }, ...s.activity].slice(0, 60)

  const audit = (action: AuditEvent['action'], actor: string, detail?: string): AuditEvent => ({
    id: uid(), at: new Date().toISOString(), actor, action, detail,
  })

  return {
    // ---------- Users & auth ----------
    login(email, password) {
      const em = email.trim().toLowerCase()
      let result: { ok: true; user: UserAccount } | { ok: false; error: string } = { ok: false, error: 'No account found for this email — ask an admin to add you in Settings → Users & access.' }
      patch(s => {
        const u = s.users.find(x => x.email.toLowerCase() === em)
        if (!u) return s
        if (!u.active) { result = { ok: false, error: 'This account is deactivated. Ask an admin to reactivate it in Settings → Users & access.' }; return s }
        if (!verifyPassword(password, u.passwordHash)) { result = { ok: false, error: 'Incorrect password.' }; return s }
        result = { ok: true, user: u }
        return { ...s, users: s.users.map(x => (x.id === u.id ? { ...x, lastLoginAt: new Date().toISOString() } : x)) }
      })
      return result
    },
    addUser(v) {
      let res: { ok: boolean; error?: string } = { ok: false }
      patch(s => {
        const em = v.email.trim().toLowerCase()
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) { res = { ok: false, error: 'Enter a valid email address.' }; return s }
        if (s.users.some(u => u.email.toLowerCase() === em)) { res = { ok: false, error: 'A user with this email already exists.' }; return s }
        if (v.password.length < 6) { res = { ok: false, error: 'Password must be at least 6 characters.' }; return s }
        const u: UserAccount = {
          id: uid(), name: v.name.trim() || v.email.split('@')[0], email: em,
          role: v.role, passwordHash: hashPassword(v.password), active: true,
          createdAt: new Date().toISOString(),
        }
        return { ...s, users: [u, ...s.users], activity: addActivity(s, 'system', `User account created — ${u.email} (${u.role})`) }
      })
      return res
    },
    updateUser(id, v) {
      let res: { ok: boolean; error?: string } = { ok: false }
      patch(s => {
        const u = s.users.find(x => x.id === id)
        if (!u) { res = { ok: false, error: 'User not found.' }; return s }
        if (v.email) {
          const em = v.email.trim().toLowerCase()
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) { res = { ok: false, error: 'Enter a valid email address.' }; return s }
          if (s.users.some(x => x.id !== id && x.email.toLowerCase() === em)) { res = { ok: false, error: 'Another user already uses this email.' }; return s }
        }
        if (v.password !== undefined && v.password !== '' && v.password.length < 6) { res = { ok: false, error: 'Password must be at least 6 characters.' }; return s }
        const { password, ...rest } = v as any
        const next: UserAccount = {
          ...u, ...rest,
          ...(v.email ? { email: v.email.trim().toLowerCase() } : {}),
          ...(password ? { passwordHash: hashPassword(password) } : {}),
        }
        return { ...s, users: s.users.map(x => (x.id === id ? next : x)) }
      })
      return res
    },
    deleteUser(id) {
      let res: { ok: boolean; error?: string } = { ok: false }
      patch(s => {
        if (s.users.length <= 1) { res = { ok: false, error: 'At least one user must remain.' }; return s }
        return { ...s, users: s.users.filter(x => x.id !== id), activity: addActivity(s, 'system', `User account removed (${s.users.find(x => x.id === id)?.email ?? id})`) }
      })
      return res
    },

    // ---------- RFQs ----------
    addRFQ(v) {
      let created!: RFQ
      patch(s => {
        created = { ...v, id: uid(), ref: nextRef(s.rfqs), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }
        created.auditTrail = [...(created.auditTrail ?? []), audit('Created', created.auditTrail?.[created.auditTrail.length - 1]?.actor || 'Manual', 'Manual entry')]
        created.firstResponseDueAt = created.firstResponseDueAt
          ?? new Date(Date.now() + (s.settings.slaFirstResponseHours ?? 2) * 3600_000).toISOString()
        if (created.lines.length) created.draftResponse = generateDraft(created, s.settings)
        const hold = (created.lines.length ? needsApproval(created.lines, s.settings) : null)
        if (hold && created.status !== 'Quote Sent') {
          created.holdReason = hold
          created.status = 'Awaiting Approval'
          created.reviewer = s.settings.pricing.approver
        }
        return {
          ...s,
          rfqs: [created, ...s.rfqs],
          activity: addActivity(s, 'rfq', `RFQ ${created.ref} created manually for ${created.customer} (${created.lines.length} line${created.lines.length === 1 ? '' : 's'}${created.lines.length ? ', draft quote generated' : ''})`),
        }
      })
      return created
    },
    updateRFQ(id, v) {
      patch(s => ({ ...s, rfqs: s.rfqs.map(r => (r.id === id ? { ...r, ...v, updatedAt: new Date().toISOString() } : r)) }))
    },
    deleteRFQ(id) {
      patch(s => ({ ...s, rfqs: s.rfqs.filter(r => r.id !== id) }))
    },
    addRFQLine(rfqId, line) {
      patch(s => ({
        ...s,
        rfqs: s.rfqs.map(r => (r.id === rfqId ? { ...r, lines: [...r.lines, { ...line, id: uid() }], updatedAt: new Date().toISOString() } : r)),
      }))
    },
    updateRFQLine(rfqId, lineId, v) {
      patch(s => ({
        ...s,
        rfqs: s.rfqs.map(r => (r.id === rfqId ? { ...r, lines: r.lines.map(l => (l.id === lineId ? { ...l, ...v } : l)), updatedAt: new Date().toISOString() } : r)),
      }))
    },
    removeRFQLine(rfqId, lineId) {
      patch(s => ({
        ...s,
        rfqs: s.rfqs.map(r => (r.id === rfqId ? { ...r, lines: r.lines.filter(l => l.id !== lineId), updatedAt: new Date().toISOString() } : r)),
      }))
    },
    repriceLine(rfqId, lineId, qty) {
      patch(s => {
        const r = s.rfqs.find(x => x.id === rfqId)
        if (!r) return s
        const l = r.lines.find(x => x.id === lineId)
        if (!l || !l.sku) return s
        const p = s.products.find(x => x.sku === l.sku)
        if (!p) return s
        const q = qty ?? (parseFloat(l.quantity) || 0)
        const f = priceForProduct(p, q, s.settings, r.creditTerm, /repeat|ordered/i.test(r.notes ?? ''))
        return {
          ...s,
          rfqs: s.rfqs.map(x => (x.id === rfqId
            ? {
                ...x,
                lines: x.lines.map(line => (line.id === lineId
                  ? { ...line, quantity: String(q), unitPrice: f.unitPrice, discountPct: f.discountPct, creditAdjPct: f.creditAdjPct, relationshipPct: f.relationshipPct }
                  : line)),
                updatedAt: new Date().toISOString(),
              }
            : x)),
        }
      })
    },

    // ---------- Inventory ----------
    addProduct(v) {
      const p: Product = { ...v, id: uid(), updatedAt: new Date().toISOString() }
      patch(s => ({ ...s, products: [p, ...s.products] }))
      return p
    },
    updateProduct(id, v) {
      patch(s => ({ ...s, products: s.products.map(p => (p.id === id ? { ...p, ...v, updatedAt: new Date().toISOString() } : p)) }))
    },
    deleteProduct(id) {
      patch(s => ({ ...s, products: s.products.filter(p => p.id !== id) }))
    },
    recordMovement(sku, type, qty, reason, by) {
      let result: { ok: boolean; error?: string; balanceAfter: number } = { ok: false, error: 'Product not found', balanceAfter: 0 }
      patch(s => {
        const p = s.products.find(x => x.sku === sku)
        if (!p) return s
        const delta = type === 'IN' ? qty : type === 'OUT' ? -qty : qty
        const balanceAfter = p.stock + delta
        if (balanceAfter < 0) {
          result = { ok: false, error: `Insufficient stock — ${p.name} has only ${p.stock} ${p.unit} on hand`, balanceAfter: p.stock }
          return s
        }
        result = { ok: true, balanceAfter }
        const mv: StockMovement = {
          id: uid(), sku, productName: p.name, type, qty: delta,
          balanceAfter, reason, by, at: new Date().toISOString(),
        }
        const low = balanceAfter <= p.reorderLevel
        return {
          ...s,
          products: s.products.map(x => (x.sku === sku ? { ...x, stock: balanceAfter, updatedAt: new Date().toISOString() } : x)),
          movements: [mv, ...s.movements].slice(0, 200),
          activity: addActivity(s, 'stock', `${type === 'IN' ? 'GRN posted' : type === 'OUT' ? 'Dispatch posted' : 'Adjustment posted'}: ${p.name} ${delta > 0 ? '+' : ''}${delta} ${p.unit} (${sku}) — balance ${balanceAfter}${low ? ' · LOW STOCK' : ''}`),
        }
      })
      return result
    },

    // ---------- Vendors ----------
    addVendor(v) {
      const vendor: Vendor = { ...v, id: uid() }
      patch(s => ({ ...s, vendors: [vendor, ...s.vendors] }))
      return vendor
    },
    updateVendor(id, v) {
      patch(s => ({ ...s, vendors: s.vendors.map(x => (x.id === id ? { ...x, ...v } : x)) }))
    },
    deleteVendor(id) {
      patch(s => ({ ...s, vendors: s.vendors.filter(x => x.id !== id) }))
    },

    // ---------- Intake → RFQ ----------
    addInboundEmail(v) {
      const e: EmailItem = { ...v, id: uid(), at: new Date().toISOString(), direction: 'inbound' }
      patch(s => ({
        ...s,
        emails: [e, ...s.emails],
        activity: addActivity(s, 'rfq', e.isRFQ
          ? `Probable RFQ from ${e.fromName} via ${e.channel} (confidence ${Math.round(e.confidence * 100)}%)`
          : `New inbound ${e.channel} enquiry logged from ${e.fromName} — not classified as RFQ`),
      }))
      return e
    },
    convertEmailToRFQ(id) {
      let created: RFQ | null = null
      patch(s => {
        const e = s.emails.find(x => x.id === id)
        if (!e || e.converted) return s
        const ref = nextRef(s.rfqs)
        const r = emailToDraftRFQ(e, s.products, s.settings, ref)
        if (r.lines.length) r.draftResponse = generateDraft(r, s.settings)
        // Hold routing: margin below threshold → awaiting approval (Sprint 2)
        const hold = needsApproval(r.lines, s.settings)
        if (hold && r.lines.length) {
          r.holdReason = hold
          r.status = 'Awaiting Approval'
          r.reviewer = s.settings.pricing.approver
        } else {
          r.status = 'In Review'
        }
        created = r
        return {
          ...s,
          rfqs: [created, ...s.rfqs],
          emails: s.emails.map(x => (x.id === id ? { ...x, converted: true, rfqRef: ref } : x)),
          activity: addActivity(s, 'rfq', r.lines.length
            ? `${ref} drafted from ${e.fromName} — ${r.lines.length} line${r.lines.length === 1 ? '' : 's'} priced from Inventory${hold ? ' · held for approval' : ''}, awaiting HITL review`
            : `${ref} created from ${e.channel} intake of ${e.fromName} (no catalogue items detected — needs manual entry)`),
        }
      })
      return created
    },

    // ---------- Mass import ----------
    importProducts(rows) {
      let res = { added: 0, updated: 0, errors: [] as string[] }
      patch(s => {
        const products = [...s.products]
        const errors: string[] = []
        let added = 0
        let updated = 0
        rows.forEach((r, i) => {
          const label = r.name || r.sku || `row ${i + 1}`
          if (!r.sku || !r.name) { errors.push(`${label}: SKU and product name are required`); return }
          if (r.stock !== undefined && Number.isNaN(r.stock)) { errors.push(`${label}: stock must be a number`); return }
          if (r.listPrice !== undefined && Number.isNaN(r.listPrice)) { errors.push(`${label}: list price must be a number`); return }
          if (r.acquisitionCost !== undefined && Number.isNaN(r.acquisitionCost)) { errors.push(`${label}: acquisition cost must be a number`); return }
          const idx = products.findIndex(p => p.sku.toLowerCase() === r.sku!.toLowerCase())
          if (idx >= 0) {
            products[idx] = { ...products[idx], ...r, sku: products[idx].sku, updatedAt: new Date().toISOString() }
            updated++
          } else {
            products.unshift({
              id: uid(), sku: r.sku, name: r.name, category: r.category ?? 'Uncategorised',
              size: r.size ?? '', unit: r.unit ?? 'unit', stock: r.stock ?? 0,
              reorderLevel: r.reorderLevel ?? 0, listPrice: r.listPrice ?? 0,
              acquisitionCost: r.acquisitionCost ?? r.listPrice ?? 0, location: r.location ?? '',
              updatedAt: new Date().toISOString(),
            })
            added++
          }
        })
        res = { added, updated, errors }
        if (added || updated) {
          return { ...s, products, activity: addActivity(s, 'stock', `Inventory import: ${added} SKU${added === 1 ? '' : 's'} added, ${updated} updated via mass import`) }
        }
        return s
      })
      return res
    },
    importVendors(rows) {
      let res = { added: 0, updated: 0, errors: [] as string[] }
      patch(s => {
        const vendors = [...s.vendors]
        const errors: string[] = []
        let added = 0
        let updated = 0
        rows.forEach((r, i) => {
          const label = r.name || `row ${i + 1}`
          if (!r.name || !r.name.trim()) { errors.push(`${label}: vendor name is required`); return }
          const status = r.status && ['Preferred', 'Active', 'Backup'].includes(r.status) ? r.status : 'Active'
          const idx = vendors.findIndex(v => v.name.toLowerCase() === r.name!.trim().toLowerCase())
          if (idx >= 0) {
            vendors[idx] = { ...vendors[idx], ...r, name: vendors[idx].name, status: status as Vendor['status'] }
            updated++
          } else {
            vendors.unshift({
              id: uid(), name: r.name.trim(), categories: r.categories ?? '', contact: r.contact ?? '',
              email: r.email ?? '', phone: r.phone ?? '', indicativePrice: r.indicativePrice ?? '',
              tat: r.tat ?? '', status: status as Vendor['status'],
            })
            added++
          }
        })
        res = { added, updated, errors }
        if (added || updated) {
          return { ...s, vendors, activity: addActivity(s, 'system', `Vendor import: ${added} added, ${updated} updated via mass import`) }
        }
        return s
      })
      return res
    },

    // ---------- Approvals / activity / settings ----------
    logApproval(action, detail, by) {
      const a: Approval = { id: uid(), at: new Date().toISOString(), action, detail, by }
      patch(s => ({ ...s, approvals: [a, ...s.approvals].slice(0, 100) }))
    },
    logActivity(kind, text) {
      patch(s => ({ ...s, activity: addActivity(s, kind, text) }))
    },
    updateSettings(v) {
      patch(s => ({ ...s, settings: { ...s.settings, ...v } }))
    },

    async applyCloudSnapshot(jwt) {
      if (!getSupaConfig()) return
      const snap = await pullSnapshot(jwt)
      patch(s => ({
        ...s,
        ...(snap.rfqs ? { rfqs: snap.rfqs } : {}),
        ...(snap.products ? { products: snap.products } : {}),
        ...(snap.movements ? { movements: snap.movements } : {}),
        ...(snap.vendors ? { vendors: snap.vendors } : {}),
        ...(snap.emails ? { emails: snap.emails } : {}),
        ...(snap.approvals ? { approvals: snap.approvals } : {}),
        ...(snap.activity ? { activity: snap.activity } : {}),
        ...(snap.settings ? { settings: snap.settings } : {}),
      }))
    },

    async syncNow() {
      if (!getSupaConfig()) return
      const s = get()
      const jwt = getSupaSession()?.token
      await pushSnapshot({
        rfqs: s.rfqs, products: s.products, movements: s.movements, vendors: s.vendors,
        emails: s.emails, approvals: s.approvals, activity: s.activity, settings: s.settings,
      }, jwt)
    },

    async scanGmailNow(msgs) {
      const messages = msgs ?? await listInbox(25)
      let fresh = 0
      let flagged = 0
      for (const m of messages) {
        patch(s => {
          if (s.emails.some(e => e.gmailId === m.id)) return s // dedupe
          const d = detectRFQ(m.subject, m.body)
          const isRFQ = d.confidence >= s.settings.confidenceThreshold
          if (isRFQ) flagged++
          fresh++
          const e: EmailItem = {
            id: uid(),
            from: m.from,
            fromName: m.fromName,
            subject: m.subject,
            body: m.body,
            at: m.at,
            direction: 'inbound',
            isRFQ,
            confidence: d.confidence,
            channel: 'Email',
            gmailId: m.id,
            gmailThreadId: m.threadId,
            gmailMessageId: m.messageId,
          }
          return {
            ...s,
            emails: [e, ...s.emails],
            activity: addActivity(s, 'rfq', isRFQ
              ? `Probable RFQ from ${m.fromName} (confidence ${Math.round(d.confidence * 100)}%)`
              : `New inbound email logged from ${m.fromName} — not classified as RFQ`),
          }
        })
      }
      return { fresh, flagged }
    },

    async scanWhatsAppNow() {
      const url = get().settings.whatsappRelayUrl ?? ''
      if (!url) return { fresh: 0, flagged: 0, error: 'No WhatsApp relay configured — add it in Settings → WhatsApp Business.' }
      const health = await checkWaRelay(url)
      if (!health.ok) return { fresh: 0, flagged: 0, error: health.error ?? 'Relay unreachable.' }
      const msgs = await listWaMessages(url)
      let fresh = 0
      let flagged = 0
      for (const m of msgs) {
        patch(s => {
          if (s.emails.some(e => e.gmailId === m.id)) return s // dedupe on id
          const d = detectRFQ(m.body.slice(0, 80), m.body)
          const isRFQ = d.confidence >= s.settings.confidenceThreshold
          if (isRFQ) flagged++
          fresh++
          const e: EmailItem = {
            id: uid(),
            from: m.from,
            fromName: m.fromName,
            subject: 'WhatsApp enquiry',
            body: m.body,
            at: m.at,
            direction: 'inbound',
            isRFQ,
            confidence: d.confidence,
            channel: 'WhatsApp',
            gmailId: m.id,
            waChatId: m.chatId ?? m.from,
          }
          return {
            ...s,
            emails: [e, ...s.emails],
            activity: addActivity(s, 'rfq', isRFQ
              ? `Probable RFQ from ${m.fromName} via WhatsApp (confidence ${Math.round(d.confidence * 100)}%)`
              : `New WhatsApp message logged from ${m.fromName} — not classified as RFQ`),
          }
        })
      }
      return { fresh, flagged }
    },

    /**
     * Website-form intake: poll the configured source — either a direct JSON
     * endpoint (array of {name,message,...}) or a published Google Sheet
     * (the /gviz/tq?tqx=out:csv URL) — and run every row through the same
     * RFQ detector as email/WhatsApp. Dedupes on row position, so the sheet
     * can keep growing (form handlers append one row per submission).
     */
    async scanWebFormNow(urlOverride?: string) {
      // urlOverride lets “Save & scan now” pass the freshly-typed URL — React
      // batches state updates, so get().settings may not have it committed yet.
      const url = (urlOverride ?? get().settings.webFormSourceUrl ?? '').trim()
      if (!url) return { fresh: 0, flagged: 0, error: 'No website-form source configured — add it in Settings → Website form & Google Sheets.' }
      let text = ''
      try {
        const res = await fetch(url, { cache: 'no-store' })
        if (!res.ok) return { fresh: 0, flagged: 0, error: `Source responded ${res.status} ${res.statusText}.` }
        text = await res.text()
      } catch (e: any) {
        return { fresh: 0, flagged: 0, error: `Could not reach the source: ${String(e?.message ?? e)}` }
      }
      if (!text.trim()) return { fresh: 0, flagged: 0, error: 'Source returned an empty response.' }

      type FormRow = { name: string; message: string; at: string }
      let rows: FormRow[] = []
      const trimmed = text.trim()
      if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
        try {
          const j = JSON.parse(trimmed)
          const arr = Array.isArray(j) ? j : Array.isArray(j?.rows ?? j?.entries ?? j?.data) ? (j.rows ?? j.entries ?? j.data) : [j]
          rows = arr.map((r: any) => ({
            name: String(r.name ?? r.customer ?? r.contact ?? r.from ?? r.Name ?? 'Website visitor'),
            message: String(r.message ?? r.requirement ?? r.enquiry ?? r.body ?? r.Message ?? ''),
            at: String(r.at ?? r.timestamp ?? r.date ?? r.submittedAt ?? '') || new Date().toISOString(),
          }))
        } catch {
          return { fresh: 0, flagged: 0, error: 'Source looked like JSON but could not be parsed.' }
        }
      } else {
        // CSV — published Google Sheet or any CSV endpoint. Header row 1, data from row 2.
        const table = parseDelimited(trimmed)
        if (table.length < 2) return { fresh: 0, flagged: 0, error: 'The sheet has a header row but no data rows yet.' }
        const header = table[0].map(h => h.toLowerCase().trim())
        const col = (...names: string[]) => {
          for (const n of names) { const i = header.indexOf(n); if (i >= 0) return i }
          return -1
        }
        const iName = col('name', 'customer', 'company', 'contact person', 'contact', 'full name')
        const iMsg = col('message', 'requirement', 'enquiry', 'inquiry', 'description', 'details', 'rfq details')
        if (iMsg < 0) return { fresh: 0, flagged: 0, error: `Could not find a message/requirement column. Headers found: ${header.join(', ').slice(0, 120)}` }
        rows = table.slice(1).map(r => ({
          name: (iName >= 0 ? (r[iName] ?? '') : '').toString().trim() || 'Website visitor',
          message: (r[iMsg] ?? '').toString().trim(),
          at: new Date().toISOString(),
        }))
      }

      let fresh = 0
      let flagged = 0
      for (const row of rows) {
        patch(s => {
          // Poll cursor: rows are positional; every raw row advances it (blank
          // rows too) so the sheet can grow append-only without duplicates.
          const seen = s.settings.webFormRowsSeen ?? 0
          const nextSeen = seen + 1
          if (!row.message) return { ...s, settings: { ...s.settings, webFormRowsSeen: nextSeen } }
          const d = detectRFQ(row.message.slice(0, 80), row.message)
          const isRFQ = d.confidence >= s.settings.confidenceThreshold
          if (isRFQ) flagged++
          fresh++
          const e: EmailItem = {
            id: uid(),
            from: `webform:${row.name.toLowerCase().replace(/\s+/g, '-').slice(0, 40) || 'visitor'}`,
            fromName: row.name,
            subject: 'Website form enquiry',
            body: row.message,
            at: row.at,
            direction: 'inbound',
            isRFQ,
            confidence: d.confidence,
            channel: 'Website Form',
          }
          return {
            ...s,
            emails: [e, ...s.emails],
            settings: { ...s.settings, webFormRowsSeen: nextSeen },
            activity: addActivity(s, 'rfq', isRFQ
              ? `Probable RFQ from ${row.name} via website form (confidence ${Math.round(d.confidence * 100)}%)`
              : `New website-form enquiry from ${row.name} — not classified as RFQ`),
          }
        })
      }
      return { fresh, flagged }
    },

    async checkThreadReplies(rfqId) {
      const r = get().rfqs.find(x => x.id === rfqId)
      if (!r) return { replied: false, error: 'RFQ not found.' }
      const after = (at: string) => !r.sentAt || new Date(at).getTime() > new Date(r.sentAt).getTime()
      // WhatsApp-origin RFQs: re-read the relay chat for customer messages after our send
      if (r.origin === 'WhatsApp' && get().settings.whatsappRelayUrl) {
        try {
          const msgs = await listWaMessages(get().settings.whatsappRelayUrl)
          const mine = msgs.filter(m => (m.chatId ?? m.from) === (r.email.replace('wa:', '') || r.email))
            .filter(m => m.body && !/following up|quotation/i.test(m.body))
          const reply = mine.find(m => after(m.at))
          if (reply) {
            patch(s => ({ ...s, rfqs: s.rfqs.map(x => x.id === rfqId ? { ...x, customerRepliedAt: reply.at, updatedAt: new Date().toISOString() } : x) }))
            return { replied: true, at: reply.at }
          }
          return { replied: false }
        } catch (e: any) { return { replied: false, error: String(e?.message ?? e) } }
      }
      // Gmail-origin RFQs: the LAST message on the thread must be from the
      // customer (not our own reply) and arrive after our quote.
      if (r.gmailThreadId) {
        try {
          await initGmail(get().settings.gmailClientId ?? '')
          const prof = await getProfile().catch(() => null)
          const msgs = await listThread(r.gmailThreadId)
          const lastMsg = msgs[msgs.length - 1]
          const ours = prof ? lastMsg?.from.includes(prof.emailAddress) : false
          if (lastMsg && !ours && lastMsg.from !== r.email && after(lastMsg.at)) {
            patch(s => ({ ...s, rfqs: s.rfqs.map(x => x.id === rfqId ? { ...x, customerRepliedAt: lastMsg.at, updatedAt: new Date().toISOString() } : x) }))
            return { replied: true, at: lastMsg.at }
          }
          return { replied: false }
        } catch (e: any) { return { replied: false, error: String(e?.message ?? e) } }
      }
      return { replied: false, error: 'No live thread connected to this RFQ (simulated send).' }
    },

    markCustomerReplied(rfqId) {
      patch(s => ({ ...s, rfqs: s.rfqs.map(x => x.id === rfqId ? { ...x, customerRepliedAt: new Date().toISOString(), updatedAt: new Date().toISOString() } : x) }))
    },

    resetDemoData() {
      try { localStorage.removeItem(KEY) } catch { /* ignore */ }
      set(() => ({ ...initialState }))
    },
  }
}

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<StoreState>(() => ({ ...initialState, ...(load() ?? {}) }))

  useEffect(() => {
    try { localStorage.setItem(KEY, JSON.stringify(state)) } catch { /* quota exceeded */ }
  }, [state])

  const stateRef = React.useRef(state)
  stateRef.current = state
  const api = useMemo(() => buildApi(setState, () => stateRef.current), [])
  const [gmailLive, setGmailLive] = useState(isTokenLive())
  useEffect(() => {
    const off = onTokenChange(t => setGmailLive(!!t))
    return () => { off() }
  }, [])
  const value = useMemo<StoreApi>(() => ({ ...state, ...api, gmailLive }), [state, api, gmailLive])

  // ---- Background Gmail auto-scan (always on while a token is live) ----
  useEffect(() => {
    onAutoScan(
      msgs => { api.scanGmailNow(msgs) },
      () => { /* errors surface in the Inbox page's own state */ },
    )
    if (!state.settings.gmailAutoScan || !state.settings.gmailClientId) { stopAutoScan(); return }
    let cancelled = false
    initGmail(state.settings.gmailClientId)
      .then(() => { if (!cancelled) startAutoScan() })
      .catch(() => { /* no network / blocked CDN — manual Connect still works */ })
    return () => { cancelled = true }
  }, [state.settings.gmailAutoScan, state.settings.gmailClientId])

  // ---- Background WhatsApp relay scan (every 2 min when configured) ----
  useEffect(() => {
    if (!state.settings.whatsappAutoScan || !state.settings.whatsappRelayUrl) return
    const tick = () => { api.scanWhatsAppNow().catch(() => { /* relay offline — Settings shows health */ }) }
    tick()
    const t = setInterval(tick, 120_000)
    return () => clearInterval(t)
  }, [state.settings.whatsappAutoScan, state.settings.whatsappRelayUrl])

  // ---- Background website-form / Google Sheets poll (every 2 min when enabled) ----
  useEffect(() => {
    if (!state.settings.webFormAutoScan || !state.settings.webFormSourceUrl) return
    const tick = () => { api.scanWebFormNow().catch(() => { /* source offline — Settings shows health */ }) }
    tick()
    const t = setInterval(tick, 120_000)
    return () => clearInterval(t)
  }, [state.settings.webFormAutoScan, state.settings.webFormSourceUrl])

  // ---- Background thread-reply watch (Sprint 1: 24h follow-up gating) ----
  // Polls sent-quote threads every 3 minutes so the follow-up CTA only shows
  // while the customer genuinely hasn't responded.
  useEffect(() => {
    const tick = () => {
      const sent = stateRef.current.rfqs.filter(r => r.status === 'Quote Sent' && !r.customerRepliedAt)
      sent.forEach(r => { api.checkThreadReplies(r.id).catch(() => { /* offline — manual check still works */ }) })
    }
    const t = setInterval(tick, 180_000)
    return () => clearInterval(t)
  }, [])

  // ---- Background Supabase sync (debounced push 5s after the last change;
  //      pull happens at login). Cloud off = pure localStorage, as before. ----
  useEffect(() => {
    if (!getSupaConfig()) return
    let t: ReturnType<typeof setTimeout> | null = null
    t = setTimeout(() => { api.syncNow().catch(() => { /* offline — retried on next change */ }) }, 5000)
    return () => { if (t) clearTimeout(t) }
  }, [state])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useStore(): StoreApi {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('useStore must be used inside StoreProvider')
  return ctx
}
