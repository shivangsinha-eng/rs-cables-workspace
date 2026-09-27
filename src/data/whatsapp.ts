// ============ WhatsApp Business relay ============
//
// WhatsApp has no browser-callable API, so the workspace pairs with a tiny
// relay process (whatsapp-web.js on Node) that runs wherever the user keeps
// their WhatsApp Business session. The relay exposes two endpoints:
//
//   GET  /health      → { ok: true, user: "<connected wa id>", phone?: string }
//   GET  /messages    → { messages: [{ id, from, fromName, body, at, chatId }] }
//   POST /send        → { to, body }   (future: quote delivery on WhatsApp)
//
// The relay URL is stored in Settings → WhatsApp Business. With no relay
// configured the page shows a clean setup card; demo data keeps the flow
// demonstrable end-to-end.

export interface WaMessage {
  id: string
  from: string
  fromName: string
  body: string
  at: string
  chatId?: string
}

const HEALTH_TIMEOUT_MS = 8000

export async function checkWaRelay(url: string): Promise<{ ok: boolean; user?: string; phone?: string; error?: string }> {
  try {
    const base = normalizeBase(url)
    const res = await fetch(`${base}/health`, { signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS) })
    if (!res.ok) return { ok: false, error: `Relay answered HTTP ${res.status}.` }
    const data = await res.json()
    return { ok: true, user: data.user, phone: data.phone }
  } catch (e: any) {
    return { ok: false, error: e?.name === 'TimeoutError' ? 'Relay did not answer within 8s.' : String(e?.message ?? e) }
  }
}

export async function listWaMessages(url: string, sinceMs = 0): Promise<WaMessage[]> {
  const base = normalizeBase(url)
  const res = await fetch(`${base}/messages?since=${encodeURIComponent(String(sinceMs))}`, {
    signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
  })
  if (!res.ok) throw new Error(`Relay answered HTTP ${res.status}.`)
  const data = await res.json()
  const msgs: WaMessage[] = data.messages ?? []
  return msgs.map(m => ({
    id: m.id,
    from: m.from,
    fromName: m.fromName || m.from,
    body: m.body,
    at: typeof m.at === 'number' ? new Date(m.at).toISOString() : m.at,
    chatId: m.chatId,
  }))
}

function normalizeBase(url: string): string {
  let u = url.trim().replace(/\/+$/, '')
  if (u && !/^https?:\/\//i.test(u)) u = `http://${u}`
  return u
}
