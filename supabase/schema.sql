-- =========================================================================
-- Rivero Workspace Surabaya — Supabase Schema (Production Promo & Lead Hub)
-- Run inside Supabase SQL Editor. Keep service_role key strictly server-side.
-- =========================================================================

create extension if not exists pgcrypto;

-- 1. UTM-Attributed Leads (Workspace, Ballroom, Law & Tax, Ads Creation, /promo)
create table if not exists public.leads (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  name text not null,
  phone text not null,
  note text default '',
  campaign text default '',
  slug text default '',
  pillar text default '',
  ref_code text default '',
  event_id text unique,
  utm_source text default 'direct',
  utm_medium text default '',
  utm_campaign text default '',
  utm_content text default '',
  landing_path text default '',
  status text not null default 'new' check (status in ('new', 'contacted', 'qualified', 'won', 'lost'))
);

-- 2. Admin-Managed Promos (optional upgrade from data/site-data.json)
create table if not exists public.promos (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  slug text unique not null,
  owner_type text not null default 'own' check (owner_type in ('own', 'client')),
  pillar text not null,
  title text not null,
  subtitle text default '',
  price text default '',
  original_price text default '',
  expiry timestamptz,
  media_url text default '',
  phone_key text not null default 'main',
  ref_code text not null default 'RW',
  show_on_hub boolean not null default true,
  is_legal_sensitive boolean not null default false,
  benefits jsonb not null default '[]'::jsonb,
  client_name text default 'Rivero Workspace Surabaya'
);

-- 3. Row Level Security (RLS)
alter table public.leads enable row level security;
alter table public.promos enable row level security;

-- Public can read only promos flagged show_on_hub = true
create policy "Public read active promos"
  on public.promos for select
  using (show_on_hub = true);

-- Only authenticated admins manage promos & read leads
create policy "Admin read leads"
  on public.leads for select
  to authenticated
  using (true);

create policy "Admin manage promos"
  on public.promos for all
  to authenticated
  using (true)
  with check (true);
