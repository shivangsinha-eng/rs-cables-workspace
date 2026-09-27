# RS Cables — RFQ Automation Workspace

Single-file RFQ workspace for RS Cables & Wires (Bengaluru): inbound enquiries from Email,
WhatsApp and the company website form are auto-classified by an RFQ detector, triaged by a
human, priced by a transparent cost-plus + smart-pricing engine, and sent only after a
human-in-the-loop approval — with SLA tracking, follow-ups, inventory-backed quoting and
win/loss reporting.

## Quick start

```bash
npm install
npm run typecheck        # tsc --noEmit
npm run build            # → rs-cables-app.html (single file, ~5 MB)
```

Open `rs-cables-app.html` directly in Chrome (works over `file://`) or serve it from any
static server.

## How it works

- **Build**: `scripts/build-inline.mjs` inlines all app modules + vendor bundles (including
  SheetJS for .xlsx import/export) into one deployable HTML file.
- **State**: React + a custom store (`src/store.tsx`), persisted to `localStorage`
  (`rs-cables-v1`) with a migration shim for schema changes.
- **Auth**: email/password sign-in against seeded user accounts; roles are
  **Approver / Sales Executive / Viewer**. Viewers are hard read-only (native disabled
  fieldset in Settings, no mutating CTAs anywhere).
- **Intake**: live Gmail (OAuth GIS), WhatsApp via a local relay (`npx rs-wa-relay@latest`),
  and website form / Google Sheets polling (`scanWebFormNow`).
- **HITL**: nothing sends automatically — every quote passes the Approve & send checkpoint.

## Supabase (cloud DB)

The database schema and row-level security for a hosted deployment live in
[`supabase/schema.sql`](supabase/schema.sql). Setup steps: [supabase/SETUP.md](supabase/SETUP.md).
Supabase auth users map 1:1 to app roles via `raw_user_meta_data.role`; Postgres RLS policies
enforce the same Viewer/Sales-Executive/Approver rules server-side.

## Deployment

- Any static host (Vercel: `node scripts/deploy-vercel.mjs <TOKEN> <project>`), or the
  served copy at `~/.advent-demo/rs-cables-app.html` for local demos.

## Status

Sprint 1 & 2 scope complete. Demo sign-ins (local build): `shweta@` / `gaurav@` /
`ravi@rscables.in`, password `rs2026` — Viewer is read-only.
