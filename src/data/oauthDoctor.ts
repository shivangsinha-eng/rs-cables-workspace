// ============ Google OAuth connection doctor ============
// Turns "Error 400: origin_mismatch" (or any Google sign-in failure) into an
// exact, staged diagnosis with the precise fix. Used by Settings and the Inbox.
//
// Why a probe is needed: Google reports errors inside the sign-in popup and
// gives JS no structured code — so we stage the failure:
//   Stage 1 — client ID format preflight (fails fast, no popup)
//   Stage 2 — GIS script load (fails on network/CDN blocks)
//   Stage 3 — a live popup probe; whatever Google says, we translate to a fix.
import { initGmail, requestToken, disconnectGmail } from './gmail'

export interface DiagStep { label: string; status: 'pass' | 'fail'; detail?: string }
export interface DiagResult { ok: boolean; steps: DiagStep[]; hint?: string }

export function pageOrigin(): string {
  return window.location.origin
}

// ---- raw error relay (written by gmail.ts error callbacks; window-global to
// avoid a circular import between gmail.ts and this module) ----
export function recordOauthError(raw: string) {
  ;(window as any).__adventOauthError = raw
}
function consumeOauthError(): string | null {
  const w = window as any
  const e = w.__adventOauthError ?? null
  w.__adventOauthError = undefined
  return e
}

/** Translate a raw Google/GIS error string into an actionable fix. */
export function hintFor(raw: string): string {
  const s = (raw || '').toLowerCase()
  if (s.includes('origin_mismatch') || s.includes("doesn't comply") || s.includes('doesn’t comply')) {
    return [
      'Google rejected this page\'s URL — it isn\'t registered on your OAuth client ID.',
      'Fix (console.cloud.google.com → APIs & Services → Credentials → your OAuth client):',
      '1. Authorized JavaScript origins → Add URI → paste the origin shown above. No trailing slash, no path.',
      '2. Confirm the client type is "Web application" — Desktop/Android clients cannot be used from a web page.',
      '3. Save, wait 1–2 minutes, reload this page, then press Connect again.',
    ].join('\n')
  }
  if (s.includes('popup_closed') || s.includes('popup failed') || s.includes('popup closed')) {
    return [
      'The Google popup closed before sign-in finished. Two usual causes:',
      '1. A pop-up blocker stopped it → allow pop-ups for this site and retry.',
      '2. The popup flashed "Error 400: origin_mismatch" → register this page\'s origin (shown above) on your OAuth client: console.cloud.google.com → Credentials → your client → Authorized JavaScript origins → Add URI → Save → wait 1–2 min.',
    ].join('\n')
  }
  if (s.includes('access_denied') || s.includes('admin_policy')) {
    return [
      'Sign-in was blocked before the consent screen — your app is in Testing mode and only explicit test users can sign in.',
      'Fix: console.cloud.google.com → APIs & Services → OAuth consent screen → Audience tab → Test users → + Add users → add the Gmail address you are signing in with → Save. Retry Connect a minute later.',
      'Then expect a "Google hasn\'t verified this app" screen once — click Advanced → Go to <your app> (unsafe) → Allow. That is normal for your own unverified test app.',
      '(Workspace accounts only: if it still fails, your admin may enforce extra policy — use a personal Gmail or ask the admin to allow the app.)',
    ].join('\n')
  }
  if (s.includes('invalid_client')) {
    return 'Google doesn\'t recognize the client ID. Paste it in full (ends in .apps.googleusercontent.com) and confirm the client exists and isn\'t deleted/disabled.'
  }
  if (s.includes('redirect_uri_mismatch')) {
    return 'Add https://accounts.google.com/gsi/status and https://accounts.google.com/gsi/client under "Authorized redirect URIs" on your OAuth client.'
  }
  if (s.includes('dismissed') || s.includes('cancelled') || s.includes('canceled')) {
    return 'Sign-in was cancelled before finishing. Press Connect again and complete the Google popup.'
  }
  return `Google sign-in failed: ${raw}. Register this page's origin on your OAuth client (Credentials → Authorized JavaScript origins) and retry.`
}

/**
 * Staged connection check. Call from a click handler so the stage-3 popup
 * counts as user-initiated. On success the probe token is revoked again so a
 * subsequent real Connect starts clean.
 */
export async function probeConnection(clientId: string): Promise<DiagResult> {
  const steps: DiagStep[] = []
  consumeOauthError() // clear any stale error from a previous attempt

  // Stage 1 — client ID sanity (no popup needed)
  const valid = /^[0-9A-Za-z\-_]+\.apps\.googleusercontent\.com$/.test(clientId.trim())
  steps.push({
    label: 'Client ID format',
    status: valid ? 'pass' : 'fail',
    detail: valid ? undefined : 'Expected something like 1234-abc123.apps.googleusercontent.com — copy the whole value from Google Console.',
  })
  if (!valid) return { ok: false, steps, hint: 'Fix the client ID in Settings → Gmail connection, then run the check again.' }

  // Stage 2 — GIS script loads?
  try {
    await initGmail(clientId)
    steps.push({ label: 'Google Identity Services loads', status: 'pass' })
  } catch (e: any) {
    steps.push({ label: 'Google Identity Services loads', status: 'fail', detail: e?.message })
    return { ok: false, steps, hint: 'The network blocked accounts.google.com — disable the blocker/VPN for this site and retry.' }
  }

  // Stage 3 — live popup probe
  try {
    await requestToken()
    disconnectGmail() // probe only — revoke so the real connect starts fresh
    steps.push({ label: 'Google accepts this client + origin', status: 'pass', detail: 'Sign-in popup completed successfully.' })
    return { ok: true, steps }
  } catch (e: any) {
    const raw = consumeOauthError() ?? e?.message ?? 'unknown error'
    steps.push({ label: 'Google accepts this client + origin', status: 'fail', detail: raw })
    return { ok: false, steps, hint: hintFor(raw) }
  }
}
