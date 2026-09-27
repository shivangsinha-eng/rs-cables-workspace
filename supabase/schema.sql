-- =====================================================================
-- RS Cables — RFQ Automation Workspace · Supabase schema
-- Postgres 15+ / Supabase. Run top-to-bottom in the SQL editor.
-- Mirrors src/data/types.ts from the app one-to-one.
--
-- Design notes
--  • Every table carries created_at; financials use numeric(14,2).
--  • Quantity stays text: the app stores quantities like "90 m coil"
--    and "2x25" as typed strings.
--  • roles: 'Approver' | 'Sales Executive' | 'Viewer' — matched by RLS.
--  • auth.uid() drives ownership; role read from auth users' metadata.
-- =====================================================================

-- ---------- cleanup (idempotent re-runs) ----------
drop view if exists v_low_stock cascade;
drop table if exists audit_events cascade;
drop table if exists approvals cascade;
drop table if exists activity cascade;
drop table if exists quote_sends cascade;
drop table if exists rfq_lines cascade;
drop table if exists rfqs cascade;
drop table if exists intake_messages cascade;
drop table if exists stock_movements cascade;
drop table if exists products cascade;
drop table if exists vendors cascade;
drop table if exists user_profiles cascade;
drop table if exists app_settings cascade;

create type user_role as enum ('Approver', 'Sales Executive', 'Viewer');
create type rfq_status as enum ('New', 'In Review', 'Sourcing', 'Awaiting Approval', 'Quote Sent', 'Won', 'Lost', 'Rejected');
create type rfq_origin as enum ('Email', 'Manual', 'Website Form', 'WhatsApp');
create type credit_term as enum ('Advance', 'Net 15', 'Net 30', 'Net 45', 'Net 60');
create type vendor_status as enum ('Preferred', 'Active', 'Backup');
create type movement_type as enum ('IN', 'OUT', 'ADJUST');
create type intake_direction as enum ('inbound', 'outbound');

-- =====================================================================
-- Users & roles
-- =====================================================================
create table user_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  name text not null,
  role user_role not null default 'Sales Executive',
  active boolean not null default true,
  last_login_at timestamptz,
  created_at timestamptz not null default now()
);

-- Auto-provision a profile on sign-up; role comes from signup metadata
-- (supabase-js: supabase.auth.signUp({ options: { data: { role: 'Viewer', name } } }))
create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.user_profiles (id, email, name, role)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'name', split_part(new.email, '@', 1)),
    coalesce((new.raw_user_meta_data ->> 'role')::user_role, 'Viewer'::user_role)
  )
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function handle_new_user();

-- Stable accessor used by every RLS policy
create or replace function current_role_or_viewer() returns user_role
language sql stable security definer set search_path = public as $$
  select coalesce((select role from user_profiles where id = auth.uid() and active), 'Viewer'::user_role)
$$;

create or replace function is_actor() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from user_profiles where id = auth.uid() and active)
$$;

-- =====================================================================
-- Catalogue & stock
-- =====================================================================
create table products (
  id uuid primary key default gen_random_uuid(),
  sku text not null unique,
  name text not null,
  category text not null default 'Uncategorised',
  size text not null default '',
  unit text not null default 'unit',
  stock integer not null default 0,
  reorder_level integer not null default 0,
  list_price numeric(14,2) not null default 0,
  acquisition_cost numeric(14,2) not null default 0,
  location text not null default '',
  created_at timestamptz not null default now()
);

create table stock_movements (
  id uuid primary key default gen_random_uuid(),
  sku text not null references products(sku) on delete cascade,
  type movement_type not null,
  qty integer not null,
  balance_after integer not null,
  reason text not null default '',
  by_name text not null default '',
  at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

-- Keep product stock in sync with movements (single source of truth = movement log)
create or replace function apply_movement_stock() returns trigger
language plpgsql as $$
begin
  update products set stock =
    case new.type when 'IN' then stock + new.qty
                   when 'OUT' then stock - new.qty
                   else new.qty end
  where sku = new.sku;
  return new;
end $$;

drop trigger if exists trg_movement_stock on stock_movements;
create trigger trg_movement_stock after insert on stock_movements
  for each row execute function apply_movement_stock();

create table vendors (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  categories text not null default '',
  contact text not null default '',
  email text not null default '',
  phone text not null default '',
  indicative_price text not null default '',
  tat text not null default '',
  status vendor_status not null default 'Active',
  created_at timestamptz not null default now()
);

-- =====================================================================
-- Intake (email / WhatsApp / website form) — mirrors EmailItem
-- =====================================================================
create table intake_messages (
  id uuid primary key default gen_random_uuid(),
  from_addr text not null default '',          -- e.g. buyer@x.in, wa:+91…, webform:kvfabtech.com
  from_name text not null default '',
  subject text not null default '',
  body text not null default '',
  channel text not null default 'Email',       -- Email | WhatsApp | Website Form
  direction intake_direction not null default 'inbound',
  is_rfq boolean not null default false,
  confidence numeric(4,3) not null default 0,  -- 0..1 from detectRFQ
  converted boolean not null default false,
  rfq_ref text,                                -- set when converted
  gmail_id text unique,                        -- Gmail dedupe key
  at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index idx_intake_triage on intake_messages (direction, is_rfq, converted) where direction = 'inbound';

-- =====================================================================
-- RFQs
-- =====================================================================
create table rfqs (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique,                    -- RFQ-2401
  customer text not null,
  contact text not null default '',
  email text not null default '',
  territory text not null default '',
  origin rfq_origin not null default 'Manual',
  status rfq_status not null default 'New',
  credit_term credit_term not null default 'Advance',
  notes text not null default '',
  hold_reason text,
  reviewer text,
  review_note text,
  -- Sprint 2 pricing factors
  use_smart_pricing boolean not null default true,
  applied_slab_qty integer,
  applied_slab_pct numeric(5,2),
  credit_adj_pct numeric(5,2),
  relationship_pct numeric(5,2),
  floor_pct numeric(5,2),
  -- HITL / SLA / follow-up
  first_response_due_at timestamptz,
  first_responded_at timestamptz,
  follow_up_due_at timestamptz,
  follow_up_sent_at timestamptz,
  customer_replied_at timestamptz,
  gmail_thread_id text,
  sent_at timestamptz,
  sent_via text,
  sent_email_body text,
  outcome_reason text,
  outcome_note text,
  outcome_by text,
  outcome_at timestamptz,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);
create index idx_rfq_status on rfqs (status);
create index idx_rfq_customer on rfqs (customer);

create table rfq_lines (
  id uuid primary key default gen_random_uuid(),
  rfq_id uuid not null references rfqs(id) on delete cascade,
  line_order integer not null default 0,
  sku text not null default '',
  product_name text not null,
  category text not null default 'Uncategorised',
  quantity text not null default '0',
  unit text not null default 'unit',
  list_price numeric(14,2) not null default 0,
  discount_pct numeric(5,2) not null default 0,
  credit_adj_pct numeric(5,2) not null default 0,
  relationship_pct numeric(5,2) not null default 0,
  unit_price numeric(14,2) not null default 0,
  purchase_price numeric(14,2) not null default 0,
  stock_on_hand integer,
  created_at timestamptz not null default now()
);
create index idx_lines_rfq on rfq_lines (rfq_id, line_order);

create table quote_sends (                       -- audit of every dispatch (incl. follow-ups)
  id uuid primary key default gen_random_uuid(),
  rfq_id uuid not null references rfqs(id) on delete cascade,
  kind text not null default 'quote',            -- quote | follow-up
  via text not null default 'simulated',         -- gmail | whatsapp | simulated
  to_addr text not null default '',
  body text,
  by_user uuid references auth.users(id),
  at timestamptz not null default now()
);

-- =====================================================================
-- Trail
-- =====================================================================
create table activity (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'system',           -- rfq | stock | system
  text text not null,
  at timestamptz not null default now()
);

create table approvals (
  id uuid primary key default gen_random_uuid(),
  action text not null,
  detail text not null default '',
  by_name text not null default '',
  at timestamptz not null default now()
);

create table audit_events (                      -- per-RFQ trail (Opened/Edited/Approved/Sent…)
  id uuid primary key default gen_random_uuid(),
  rfq_id uuid not null references rfqs(id) on delete cascade,
  action text not null,
  actor text not null default '',
  detail text,
  at timestamptz not null default now()
);
create index idx_audit_rfq on audit_events (rfq_id, at);

-- =====================================================================
-- Settings (single row) — mirrors Settings in types.ts
-- =====================================================================
create table app_settings (
  id int primary key default 1 check (id = 1),
  confidence_threshold numeric(4,3) not null default 0.60,
  sla_first_response_hours int not null default 2,
  follow_up_hours int not null default 24,
  auto_no_decision_days int not null default 14,
  low_stock_alerts boolean not null default true,
  gmail_client_id text not null default '',
  gmail_auto_scan boolean not null default true,
  whatsapp_relay_url text not null default '',
  whatsapp_auto_scan boolean not null default true,
  web_form_source_url text not null default '',
  web_form_auto_scan boolean not null default false,
  web_form_rows_seen int not null default 0,
  channels_email boolean not null default true,
  channels_whatsapp boolean not null default true,
  channels_web_form boolean not null default true,
  reviewer text not null default 'Gaurav Sharma',
  follow_up_template text not null default '',
  quote_template_header text not null default '',
  quote_template_footer text not null default '',
  -- pricing sub-object flattened
  use_smart_pricing boolean not null default true,
  default_markup_pct numeric(5,2) not null default 5,
  floor_margin_pct numeric(5,2) not null default 6,
  margin_hold_threshold_pct numeric(5,2) not null default 12,
  approval_hold_enabled boolean not null default true,
  approval_value_limit_inr numeric(14,2) not null default 0,
  relationship_repeat_pct numeric(5,2) not null default 3,
  approver text not null default 'Gaurav Sharma',
  discount_slabs jsonb not null default '[{"minQty":100,"pct":2},{"minQty":250,"pct":4},{"minQty":500,"pct":7}]'::jsonb,
  credit_adj_map jsonb not null default '{"Advance":0,"Net 15":0.5,"Net 30":1.5,"Net 45":2.5,"Net 60":3.5}'::jsonb,
  updated_at timestamptz not null default now()
);

-- =====================================================================
-- Row-Level Security — mirrors the app's role rules exactly
--   Viewer          : SELECT only (read-only mirror of useCanAct()===false)
--   Sales Executive : full CRUD on operational data, NO settings writes
--   Approver        : everything incl. settings + approval actions
-- =====================================================================
alter table user_profiles   enable row level security;
alter table products        enable row level security;
alter table stock_movements enable row level security;
alter table vendors         enable row level security;
alter table intake_messages enable row level security;
alter table rfqs            enable row level security;
alter table rfq_lines       enable row level security;
alter table quote_sends     enable row level security;
alter table activity        enable row level security;
alter table approvals       enable row level security;
alter table audit_events    enable row level security;
alter table app_settings    enable row level security;

-- users: everyone signed-in reads the roster; only Approvers manage it
create policy p_profiles_read on user_profiles for select to authenticated using (true);
create policy p_profiles_admin on user_profiles for all to authenticated
  using (current_role_or_viewer() = 'Approver') with check (current_role_or_viewer() = 'Approver');

-- catalogue & stock: everyone reads; Sales Exec + Approver write
create policy p_products_read on products for select to authenticated using (is_actor());
create policy p_products_write on products for all to authenticated
  using (current_role_or_viewer() in ('Sales Executive', 'Approver'))
  with check (current_role_or_viewer() in ('Sales Executive', 'Approver'));
create policy p_movements_read on stock_movements for select to authenticated using (is_actor());
create policy p_movements_write on stock_movements for all to authenticated
  using (current_role_or_viewer() in ('Sales Executive', 'Approver'))
  with check (current_role_or_viewer() in ('Sales Executive', 'Approver'));
create policy p_vendors_read on vendors for select to authenticated using (is_actor());
create policy p_vendors_write on vendors for all to authenticated
  using (current_role_or_viewer() in ('Sales Executive', 'Approver'))
  with check (current_role_or_viewer() in ('Sales Executive', 'Approver'));

-- intake: everyone reads; staff writes (scan results, conversions)
create policy p_intake_read on intake_messages for select to authenticated using (is_actor());
create policy p_intake_write on intake_messages for all to authenticated
  using (current_role_or_viewer() in ('Sales Executive', 'Approver'))
  with check (current_role_or_viewer() in ('Sales Executive', 'Approver'));

-- rfqs: everyone reads; only staff create/edit — Viewer can never mutate
create policy p_rfq_read on rfqs for select to authenticated using (is_actor());
create policy p_rfq_write on rfqs for all to authenticated
  using (current_role_or_viewer() in ('Sales Executive', 'Approver'))
  with check (current_role_or_viewer() in ('Sales Executive', 'Approver'));
create policy p_lines_read on rfq_lines for select to authenticated using (is_actor());
create policy p_lines_write on rfq_lines for all to authenticated
  using (current_role_or_viewer() in ('Sales Executive', 'Approver'))
  with check (current_role_or_viewer() in ('Sales Executive', 'Approver'));
create policy p_sends_read on quote_sends for select to authenticated using (is_actor());
create policy p_sends_write on quote_sends for all to authenticated
  using (current_role_or_viewer() in ('Sales Executive', 'Approver'))
  with check (current_role_or_viewer() in ('Sales Executive', 'Approver'));

-- trail: everyone reads; staff write
create policy p_activity_read on activity for select to authenticated using (is_actor());
create policy p_activity_write on activity for all to authenticated
  using (current_role_or_viewer() in ('Sales Executive', 'Approver'))
  with check (current_role_or_viewer() in ('Sales Executive', 'Approver'));
create policy p_approvals_read on approvals for select to authenticated using (is_actor());
create policy p_approvals_write on approvals for all to authenticated
  using (current_role_or_viewer() in ('Sales Executive', 'Approver'))
  with check (current_role_or_viewer() in ('Sales Executive', 'Approver'));
create policy p_audit_read on audit_events for select to authenticated using (is_actor());
create policy p_audit_write on audit_events for all to authenticated
  using (current_role_or_viewer() in ('Sales Executive', 'Approver'))
  with check (current_role_or_viewer() in ('Sales Executive', 'Approver'));

-- settings: everyone reads; ONLY Approver writes (server-side gate even if UI changed)
create policy p_settings_read on app_settings for select to authenticated using (is_actor());
create policy p_settings_write on app_settings for all to authenticated
  using (current_role_or_viewer() = 'Approver') with check (current_role_or_viewer() = 'Approver');

-- =====================================================================
-- Helpful view
-- =====================================================================
create view v_low_stock as
  select id, sku, name, category, unit, stock, reorder_level, location,
         (stock <= reorder_level) as needs_reorder
  from products;

-- =====================================================================
-- Demo seed — inventory mirrors the app's seed so numbers line up.
-- Auth users are created in the dashboard (SETUP.md); app_settings row
-- is inserted below. Run seed AFTER creating auth users.
-- =====================================================================
insert into app_settings (id) values (1) on conflict (id) do nothing;

insert into products (sku, name, category, size, unit, stock, reorder_level, list_price, acquisition_cost, location) values
  ('RS-FR-15', 'FR House Wire 1.5 sq mm', 'House Wires', '90 m coil', 'coil', 340, 80, 1450, 1180, 'WH-A · Rack 3'),
  ('RS-FR-25', 'FR House Wire 2.5 sq mm', 'House Wires', '90 m coil', 'coil', 210, 60, 1980, 1620, 'WH-A · Rack 3'),
  ('RS-FR-40', 'FR House Wire 4.0 sq mm', 'House Wires', '90 m coil', 'coil', 46, 50, 3120, 2560, 'WH-A · Rack 4'),
  ('RS-SC-60', 'Flexible Single Core 6.0 sq mm', 'Industrial', '100 m drum', 'drum', 8, 25, 4680, 3900, 'WH-B · Rack 1'),
  ('RS-AR-3C', 'Armoured 3-Core 25 sq mm', 'Armoured', 'per metre', 'm', 620, 200, 890, 720, 'WH-B · Rack 6'),
  ('RS-SOL-4', 'Solar DC Cable 4 sq mm', 'Solar', '100 m drum', 'drum', 130, 40, 5450, 4480, 'WH-C · Rack 2'),
  ('RS-SPK-2X', 'Speaker Cable 2×1.5 sq mm', 'Specialty', '100 m box', 'box', 0, 25, 2210, 1840, 'WH-C · Rack 5'),
  ('RS-CAT-6', 'CAT-6 LAN Cable 305 m', 'LAN', '305 m box', 'box', 55, 20, 3890, 3210, 'WH-A · Rack 7')
on conflict (sku) do nothing;

insert into vendors (name, categories, contact, email, phone, indicative_price, tat, status) values
  ('Hindcon Industries', 'Armoured Cables', 'R. Mehta', 'sales@hindcon.in', '98300 11221', '3-core 25sqmm @ ₹34,800/100m', '5-7 days', 'Preferred'),
  ('Kalinga Wires', 'House Wires', 'S. Patro', 'kalinga@wires.co.in', '94370 22110', 'FR 2.5 @ ₹1,540/coil', '3-4 days', 'Preferred'),
  ('Sunflex Cables', 'Solar, Industrial', 'A. Bhat', 'orders@sunflex.in', '98450 77123', 'Solar DC 4sqmm @ ₹4,380/drum', '4-6 days', 'Active'),
  ('Nova Impex', 'LAN, Specialty', 'J. Thomas', 'nova@impex.in', '99000 34567', 'CAT-6 @ ₹3,640/box', '2-3 days', 'Active'),
  ('Metro Cable Co.', 'All categories', 'Desk', 'metro@cable.co', '98111 22334', 'Indicative on request', '7-10 days', 'Backup')
on conflict (name) do nothing;
