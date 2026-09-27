// Deploy the built single-file app to Vercel via the REST API — no CLI, no repo needed.
//
// Usage:
//   node scripts/deploy-vercel.mjs <VERCEL_TOKEN> [project-name]
//   VERCEL_TOKEN=xxxx node scripts/deploy-vercel.mjs
//
// Token: vercel.com/account/tokens → Create Token (scope: your account).
// Creates/updates a project called "advent-chembio" (or the name you pass) and
// serves index.html at https://<project>.vercel.app — a permanent URL.
import { readFileSync } from 'fs'

const token = process.argv[2] || process.env.VERCEL_TOKEN
if (!token) {
  console.error('Usage: node scripts/deploy-vercel.mjs <VERCEL_TOKEN> [project-name]')
  console.error('Create a token at https://vercel.com/account/tokens')
  process.exit(1)
}
const projectName = process.argv[3] || 'advent-chembio'

const html = readFileSync(new URL('../advent-chembio-app.html', import.meta.url))
const b64 = html.toString('base64')
console.log(`Deploying advent-chembio-app.html (${(html.length / 1e6).toFixed(2)} MB) → project "${projectName}" …`)

const res = await fetch('https://api.vercel.com/v13/deployments?skipAutoDetectionConfirmation=1&teamId=' + (process.env.VERCEL_TEAM_ID ?? ''), {
  method: 'POST',
  headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({
    name: projectName,
    target: 'production',
    files: [{ file: 'index.html', data: b64, encoding: 'base64' }],
    projectSettings: { framework: null, buildCommand: null, outputDirectory: null, installCommand: null, devCommand: null },
  }),
})

const body = await res.json().catch(() => ({}))
if (!res.ok) {
  console.error(`Deploy failed (${res.status}):`, body.error?.message || JSON.stringify(body).slice(0, 500))
  if (res.status === 401) console.error('→ Token invalid or expired. Create a new one at vercel.com/account/tokens.')
  if (res.status === 413) console.error('→ Upload too large; run me again after the deploy script is switched to chunked file upload.')
  process.exit(1)
}

// Poll until READY so we can print the final URLs.
const id = body.id ?? body.uid
const base = `https://api.vercel.com/v13/deployments/${id}${process.env.VERCEL_TEAM_ID ? `?teamId=${process.env.VERCEL_TEAM_ID}` : ''}`
let state = body.readyState || 'QUEUED'
for (let i = 0; i < 30 && !['READY', 'ERROR', 'CANCELED'].includes(state); i++) {
  await new Promise(r => setTimeout(r, 2000))
  const poll = await fetch(base, { headers: { Authorization: `Bearer ${token}` } })
  const j = await poll.json().catch(() => ({}))
  state = j.readyState || state
  if (state === 'ERROR') { console.error('Deployment errored:', j.errorMessage || j.errorMessageCode || 'unknown'); process.exit(1) }
}
if (state !== 'READY') { console.error(`Deployment did not become READY in time (state=${state}). Check vercel.com/dashboard.`); process.exit(1) }

const url = body.url ? `https://${body.url}` : `https://${projectName}.vercel.app`
console.log(`\n✅ Live: ${url}`)
console.log(`   Alias: https://${projectName}.vercel.app`)
console.log('\nOne-time: add these to Google Console → Credentials → your OAuth client → Authorized JavaScript origins:')
console.log(`   ${url}`)
console.log(`   https://${projectName}.vercel.app`)
