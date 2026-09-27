// ============ Gmail integration (Google Identity Services + Gmail API) ============
// Browser-only OAuth token flow — no server needed. The workspace loads the GIS
// script, the user consents with their Google account, and the app then:
//   • lists unread/primary inbox messages   (GET /gmail/v1/users/me/messages)
//   • parses each into the EmailItem shape  (subject, from, body, date)
//   • sends approved quotes for real        (POST /gmail/v1/users/me/messages/send)
//
// One-time setup (documented in Settings → Gmail connection):
//   1. console.cloud.google.com → new project → enable "Gmail API"
//   2. OAuth consent screen (External, add yourself as test user)
//   3. Credentials → OAuth Client ID → Web application
//      Authorized JavaScript origins: the URL you open this app from
//      (e.g. https://<your-tunnel>.trycloudflare.com and http://localhost:5173)
//   4. Paste the client ID (ends in .apps.googleusercontent.com) into Settings.

export interface GmailMessage {
  id: string
  threadId?: string
  /** RFC 4322 Message-ID of the original mail, e.g. <abc@mail.gmail.com> */
  messageId?: string
  from: string
  fromName: string
  subject: string
  body: string
  at: string
}

type TokenListener = (token: string | null) => void

const SCOPE = 'https://www.googleapis.com/auth/gmail.modify'
let currentToken: string | null = null
let tokenClient: any = null
const listeners = new Set<TokenListener>()
let gisLoading: Promise<void> | null = null
let lastExpiry = 0
// GIS always invokes the callback configured in initTokenClient — so requestToken
// parks its resolvers here for that callback to complete.
let pendingResolve: ((t: string) => void) | null = null
let pendingReject: ((e: Error) => void) | null = null

// Raw-error relay: oauthDoctor reads window.__adventOauthError to translate
// Google's exact failure (origin_mismatch, popup_closed…) into fix steps.
function relayOauthError(raw: unknown) {
  try { (window as any).__adventOauthError = typeof raw === 'string' ? raw : JSON.stringify(raw) } catch { /* noop */ }
}

export function onTokenChange(fn: TokenListener) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

function emit(t: string | null) {
  if (t) {
    everConnected = true
    // Fresh token (connect or silent refresh) — wake the scanner within seconds
    // instead of waiting out the full interval.
    if (typeof scanTimer !== 'undefined' && scanTimer) setTimeout(() => { tick() }, 2_500)
  }
  currentToken = t
  listeners.forEach(fn => fn(t))
}

/** Inject the GIS script once and prepare the token client for the given OAuth client id. */
export async function initGmail(clientId: string): Promise<void> {
  if (!clientId) throw new Error('No Google OAuth client ID configured — add it in Settings → Gmail connection.')
  if (!('google' in window) || !(window as any).google?.accounts?.oauth2) {
    if (!gisLoading) {
      gisLoading = new Promise<void>((res, rej) => {
        const s = document.createElement('script')
        s.src = 'https://accounts.google.com/gsi/client'
        s.async = true
        s.onload = () => res()
        s.onerror = () => { gisLoading = null; rej(new Error('Could not load Google Identity Services (network blocked? run the setup once online).')) }
        document.head.appendChild(s)
      })
    }
    await gisLoading
  }
  const google = (window as any).google
  if (!google?.accounts?.oauth2) throw new Error('Google Identity Services loaded but oauth2 is unavailable.')

  tokenClient = google.accounts.oauth2.initTokenClient({
    client_id: clientId,
    scope: SCOPE,
    // Auto-scan runs while the tab is open; with a valid token GIS refreshes
    // silently (prompt: ''), so the loop never re-pops the account chooser.
    prompt: '',
    callback: (resp: any) => {
      if (resp?.access_token) {
        lastExpiry = Date.now() + (Number(resp.expires_in ?? 3600) - 120) * 1000
        emit(resp.access_token)
        pendingResolve?.(resp.access_token)
      } else {
        relayOauthError(resp?.error ? `Google: ${resp.error}${resp.error_description ? ' — ' + resp.error_description : ''}` : 'Google sign-in failed with an unknown response.')
        emit(null)
        pendingReject?.(new Error(resp?.error_description || resp?.error || 'Google sign-in was cancelled.'))
      }
      pendingResolve = null
      pendingReject = null
    },
    error_callback: (err: any) => {
      relayOauthError(err?.type ? `Google: ${err.type}${err?.message ? ' — ' + err.message : ''}` : (err?.message || 'Google sign-in was cancelled or the popup was closed.'))
      pendingReject?.(new Error(err?.message || 'Google sign-in was cancelled or the popup was closed.'))
      pendingResolve = null
      pendingReject = null
    },
  })
}

/** Ask the signed-in user for a valid access token (pops the Google chooser when needed). */
export function requestToken(): Promise<string> {
  return new Promise((resolve, reject) => {
    if (currentToken && Date.now() < lastExpiry) return resolve(currentToken)
    if (!tokenClient) return reject(new Error('Gmail is not connected yet — set it up in Settings → Gmail connection.'))
    pendingResolve = resolve
    pendingReject = reject
    try { tokenClient.requestAccessToken({ prompt: currentToken ? '' : 'consent' }) }
    catch (e: any) {
      pendingResolve = null; pendingReject = null
      reject(new Error(e?.message ?? 'Could not start Google sign-in.'))
    }
  })
}

export function disconnectGmail() {
  if (currentToken && (window as any).google?.accounts?.oauth2) {
    try { (window as any).google.accounts.oauth2.revoke(currentToken, () => { /* noop */ }) } catch { /* noop */ }
  }
  emit(null)
}

export const isTokenLive = () => !!currentToken && Date.now() < lastExpiry

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const token = await requestToken()
  const res = await fetch(`https://gmail.googleapis.com/${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      ...(init?.headers ?? {}),
    },
  })
  if (res.status === 401) { emit(null); throw new Error('Google session expired — fetch again to re-authorise.') }
  if (!res.ok) {
    const detail = await res.text().catch(() => '')
    throw new Error(`Gmail API ${res.status}: ${detail.slice(0, 220) || res.statusText}`)
  }
  return res.json() as Promise<T>
}

// ---- MIME helpers -----------------------------------------------------------

function header(msg: any, name: string): string {
  const h = (msg.payload?.headers ?? []).find((x: any) => x.name.toLowerCase() === name.toLowerCase())
  return h?.value ?? ''
}

function decodeB64Url(data: string): string {
  const b64 = data.replace(/-/g, '+').replace(/_/g, '/')
  const bin = atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, '='))
  try { return decodeURIComponent(escape(bin)) } catch { return bin }
}

/** Prefer text/plain; fall back to a text/html part stripped to readable text. */
function extractBody(msg: any): string {
  const pick = (part: any): string | null => {
    if (!part) return null
    if (part.mimeType === 'text/plain' && part.body?.data) return decodeB64Url(part.body.data)
    if (part.parts) for (const p of part.parts) { const r = pick(p); if (r) return r }
    if (part.mimeType === 'text/html' && part.body?.data) {
      return decodeB64Url(part.body.data)
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|tr)>/gi, '\n')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
        .replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim()
    }
    return null
  }
  return pick(msg.payload) ?? ''
}

export function splitFrom(raw: string): { name: string; email: string } {
  const m = raw.match(/^\s*"?([^"<]*)"?\s*<([^>]+)>\s*$/)
  if (m) return { name: m[1].trim() || m[2].split('@')[0], email: m[2].trim().toLowerCase() }
  return { name: raw.split('@')[0] ?? raw, email: raw.trim().toLowerCase() }
}

// ---- Reading ----------------------------------------------------------------

/** The signed-in account's email address (shown after connecting). */
export async function getProfile(): Promise<{ emailAddress: string }> {
  return api<{ emailAddress: string }>('gmail/v1/users/me/profile')
}

/** Latest inbox messages, newest first (default 25). */
export async function listInbox(max = 25): Promise<GmailMessage[]> {
  const list = await api<{ messages?: Array<{ id: string }> }>(`gmail/v1/users/me/messages?maxResults=${max}&labelIds=INBOX`)
  const out: GmailMessage[] = []
  for (const m of list.messages ?? []) {
    const msg = await api<any>(`gmail/v1/users/me/messages/${m.id}?format=full&metadataHeaders=none`)
    const { name, email } = splitFrom(header(msg, 'From'))
    out.push({
      id: msg.id,
      threadId: msg.threadId,
      messageId: header(msg, 'Message-ID') || header(msg, 'Message-Id') || undefined,
      from: email,
      fromName: name,
      subject: header(msg, 'Subject') || '(no subject)',
      body: extractBody(msg),
      at: new Date(Number(msg.internalDate ?? Date.now())).toISOString(),
    })
  }
  return out
}

/**
 * Read a Gmail conversation. Used to detect whether the customer has replied
 * on the same thread after our quote (24h follow-up gating).
 */
export async function listThread(threadId: string): Promise<GmailMessage[]> {
  const th = await api<any>(`gmail/v1/users/me/threads/${threadId}?format=full`)
  const out: GmailMessage[] = []
  for (const msg of th?.messages ?? []) {
    const { name, email } = splitFrom(header(msg, 'From'))
    out.push({
      id: msg.id,
      threadId: msg.threadId,
      messageId: header(msg, 'Message-ID') || header(msg, 'Message-Id') || undefined,
      from: email,
      fromName: name,
      subject: header(msg, 'Subject') || '(no subject)',
      body: extractBody(msg),
      at: new Date(Number(msg.internalDate ?? Date.now())).toISOString(),
    })
  }
  return out
}

// ---- Sending ----------------------------------------------------------------

/**
 * Send a plain-text email from the connected account. When `thread` is given
 * (from the original inbound mail), the message is sent as a REPLY on the same
 * Gmail conversation — In-Reply-To/References headers set, subject "Re: …".
 * Returns the Gmail message id.
 */
export async function sendViaGmail(
  to: string,
  subject: string,
  body: string,
  thread?: { threadId?: string; messageId?: string; subject?: string },
): Promise<string> {
  const isReply = !!(thread?.threadId || thread?.messageId)
  const subj = isReply && thread?.subject && !/^re:\s*/i.test(thread.subject)
    ? `Re: ${thread.subject}`
    : isReply && thread?.subject ? thread.subject : subject
  const headers = [
    `To: ${to}`,
    `Subject: ${subj}`,
    thread?.messageId ? `In-Reply-To: ${thread.messageId}` : '',
    thread?.messageId ? `References: ${thread.messageId}` : '',
    'Content-Type: text/plain; charset="UTF-8"',
    'MIME-Version: 1.0',
  ].filter(Boolean)
  const mime = [...headers, '', body].join('\r\n')
  const b64 = btoa(unescape(encodeURIComponent(mime))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  const res = await api<{ id: string }>('gmail/v1/users/me/messages/send', {
    method: 'POST',
    body: JSON.stringify(isReply ? { raw: b64, threadId: thread!.threadId } : { raw: b64 }),
  })
  return res.id
}

// ---- Auto-scan loop ---------------------------------------------------------
// Runs CONSTANTLY once the user has connected: polls the inbox every two
// minutes, refreshes an expired token silently (never pops the Google chooser
// after the first consent), and sweeps immediately when the tab regains
// focus — so new RFQ mail appears without anyone pressing Fetch. The loop
// lives in this module (not the React tree) so it survives SPA navigations.

let scanTimer: ReturnType<typeof setInterval> | null = null
let scanMs = 0
let scanning = false
let scanFn: ((msgs: GmailMessage[]) => void | Promise<void>) | null = null
let scanErrFn: ((e: string) => void) | null = null
/** Set on the first successful token — enables silent self-healing below. */
let everConnected = false
/** Set while auto-scan is enabled — allows ONE silent reconnect attempt after
 *  a page reload (module state resets, but the browser still holds the Google
 *  session, so a prompt:'' refresh silently re-arms scanning). */
let autoScanArmed = false
let silentAttempted = false
let visHandler: (() => void) | null = null

/** Register the callback that processes freshly scanned mail (idempotent). */
export function onAutoScan(fn: (msgs: GmailMessage[]) => void | Promise<void>, onErr?: (e: string) => void) {
  scanFn = fn
  scanErrFn = onErr ?? null
}

/** Silent (no-UI) token refresh via GIS. Resolves false if it can't. */
function silentRefresh(): Promise<boolean> {
  if (!tokenClient) return Promise.resolve(false)
  return new Promise(res => {
    let settled = false
    const done = (ok: boolean) => { if (!settled) { settled = true; res(ok) } }
    const prevResolve = pendingResolve
    const prevReject = pendingReject
    pendingResolve = t => { prevResolve?.(t); done(true) }
    pendingReject = e => { prevReject?.(e); done(false) }
    try { tokenClient.requestAccessToken({ prompt: '' }) } catch { done(false) }
    setTimeout(() => done(false), 15_000) // GIS never answers? treat as failure
  })
}

async function tick() {
  if (scanning || !scanFn) return
  if (!isTokenLive()) {
    // Self-heal WITHOUT ever popping sign-in UI:
    //  • everConnected → the token expired mid-session; GIS refreshes silently.
    //  • autoScanArmed + not yet attempted → a page reload happened; one
    //    silent attempt re-arms scanning if the browser still holds the
    //    Google session. If it can't, the Inbox simply shows “not signed in”.
    if (!everConnected) {
      if (!autoScanArmed || silentAttempted) return
      silentAttempted = true
    }
    const ok = await silentRefresh()
    if (!ok || !isTokenLive()) return
  }
  scanning = true
  try {
    const msgs = await listInbox(25)
    await scanFn(msgs)
  } catch (e: any) {
    scanErrFn?.(String(e?.message ?? e))
    if (/401|expired/i.test(String(e?.message ?? e))) emit(null) // will self-heal next tick
  } finally {
    scanning = false
  }
}

/** Start the constant background scanner (safe to call repeatedly; only
 *  restarts when the tick rate changes). Default 2 min; ?scanMs=<ms> overrides
 *  for demos/testing (clamped to ≥ 2 s). */
export function startAutoScan() {
  const q = Number(new URLSearchParams(window.location.search).get('scanMs'))
  const ms = Number.isFinite(q) && q >= 2000 ? q : 120_000
  autoScanArmed = true
  if (scanTimer && scanMs === ms) return
  if (scanTimer) clearInterval(scanTimer)
  scanMs = ms
  scanTimer = setInterval(tick, ms)
  // Sweep instantly when the tab becomes visible again (laptops sleep, browsers
  // throttle background timers — one catch-up scan on focus keeps it constant).
  if (!visHandler) {
    visHandler = () => { if (document.visibilityState === 'visible') tick() }
    document.addEventListener('visibilitychange', visHandler)
  }
  // First sweep right away — connecting starts scanning immediately.
  setTimeout(tick, 1_500)
}

export function stopAutoScan() {
  if (scanTimer) { clearInterval(scanTimer); scanTimer = null; scanMs = 0 }
  if (visHandler) { document.removeEventListener('visibilitychange', visHandler); visHandler = null }
  autoScanArmed = false
  silentAttempted = false
}
