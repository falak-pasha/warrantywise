-- =====================================================================
-- WarrantyWise – COMPLETE database setup (one script)
-- Paste this WHOLE file into Supabase → SQL Editor → New query → Run.
--
-- It is safe to run more than once, and safe if you already ran the
-- older Phase 1 version: it upgrades old tables instead of breaking them.
-- =====================================================================


-- ---------------------------------------------------------------------
-- 0. UPGRADE STEP (only does something if you ran the old Phase 1 script)
--    Old name "receipt_path" → new name "receipt_url"
--    Old table "alerts"       → new name "alert_log"
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'products'
               and column_name = 'receipt_path') then
    alter table public.products rename column receipt_path to receipt_url;
  end if;

  if to_regclass('public.alerts') is not null
     and to_regclass('public.alert_log') is null then
    alter table public.alerts rename to alert_log;
  end if;
end $$;


-- ---------------------------------------------------------------------
-- 1. PRODUCTS: one row for every product the user buys
-- ---------------------------------------------------------------------
create table if not exists public.products (
  id              uuid primary key default gen_random_uuid(),  -- unique id made automatically
  user_id         uuid not null default auth.uid()             -- owner = the logged-in user
                  references auth.users (id) on delete cascade,
  name            text not null,
  brand           text,
  category        text,
  purchase_date   date not null,
  price           numeric(10, 2) check (price >= 0),
  shop_name       text,
  warranty_months integer not null check (warranty_months >= 0),

  -- Expiry date is CALCULATED by the database: purchase date + warranty months.
  -- "generated always ... stored" means nobody can type it wrongly.
  expiry_date     date generated always as
                  ((purchase_date + make_interval(months => warranty_months))::date) stored,

  -- The bucket is private, so we store the file PATH here
  -- (e.g. "<user id>/<product id>/receipt.jpg") and create a
  -- short-lived signed link each time we want to show it.
  receipt_url     text,
  alerts_on       boolean not null default true,   -- email reminders on/off
  created_at      timestamptz not null default now()
);

-- Add new columns to an OLD products table (does nothing if they exist)
alter table public.products add column if not exists receipt_url text;
alter table public.products add column if not exists alerts_on boolean not null default true;


-- ---------------------------------------------------------------------
-- 2. SERVICE_RECORDS: repairs / services done on a product
-- ---------------------------------------------------------------------
create table if not exists public.service_records (
  id            uuid primary key default gen_random_uuid(),
  product_id    uuid not null
                references public.products (id) on delete cascade,  -- delete product → its records go too
  user_id       uuid not null default auth.uid()
                references auth.users (id) on delete cascade,
  service_date  date not null,
  issue         text not null,
  cost          numeric(10, 2) default 0 check (cost >= 0),
  notes         text,
  created_at    timestamptz not null default now()
);


-- ---------------------------------------------------------------------
-- 3. ALERT_LOG: remembers which reminder emails were already sent,
--    so the same email is never sent twice.
--    (user_id is kept so Row Level Security can check the owner.)
-- ---------------------------------------------------------------------
create table if not exists public.alert_log (
  id           uuid primary key default gen_random_uuid(),
  product_id   uuid not null
               references public.products (id) on delete cascade,
  user_id      uuid not null
               references auth.users (id) on delete cascade,
  days_before  integer not null check (days_before in (30, 7, 1)),  -- which reminder
  sent_at      timestamptz not null default now(),
  unique (product_id, days_before)   -- only ONE "30 days" email per product, etc.
);


-- Indexes make searches fast
create index if not exists products_user_id_idx        on public.products (user_id);
create index if not exists products_expiry_idx         on public.products (expiry_date);
create index if not exists service_records_product_idx on public.service_records (product_id);
create index if not exists alert_log_product_idx       on public.alert_log (product_id);


-- =====================================================================
-- ROW LEVEL SECURITY (RLS)
-- With RLS ON, the database blocks every row by default.
-- The "policies" below open the door ONLY to rows where
-- user_id = the id of the person who is logged in (auth.uid()).
-- =====================================================================
alter table public.products        enable row level security;
alter table public.service_records enable row level security;
alter table public.alert_log       enable row level security;

-- GRANTS: logged-in users ("authenticated") may use the tables at all;
-- RLS still limits them to their OWN rows. Visitors ("anon") get nothing.
grant select, insert, update, delete on public.products        to authenticated;
grant select, insert, update, delete on public.service_records to authenticated;
grant select                         on public.alert_log       to authenticated;
-- The email Edge Function runs on the server as "service_role"
grant all on public.products, public.service_records, public.alert_log to service_role;

-- ---- products policies ----
drop policy if exists "Users can view own products"   on public.products;
drop policy if exists "Users can add own products"    on public.products;
drop policy if exists "Users can update own products" on public.products;
drop policy if exists "Users can delete own products" on public.products;

create policy "Users can view own products"   on public.products
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Users can add own products"    on public.products
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Users can update own products" on public.products
  for update to authenticated using ((select auth.uid()) = user_id)
                              with check ((select auth.uid()) = user_id);
create policy "Users can delete own products" on public.products
  for delete to authenticated using ((select auth.uid()) = user_id);

-- ---- service_records policies ----
drop policy if exists "Users can view own services"   on public.service_records;
drop policy if exists "Users can add own services"    on public.service_records;
drop policy if exists "Users can update own services" on public.service_records;
drop policy if exists "Users can delete own services" on public.service_records;

create policy "Users can view own services"   on public.service_records
  for select to authenticated using ((select auth.uid()) = user_id);
-- When adding a record, the product must ALSO belong to this user
create policy "Users can add own services"    on public.service_records
  for insert to authenticated with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.products p
                where p.id = product_id and p.user_id = (select auth.uid()))
  );
create policy "Users can update own services" on public.service_records
  for update to authenticated using ((select auth.uid()) = user_id)
                              with check ((select auth.uid()) = user_id);
create policy "Users can delete own services" on public.service_records
  for delete to authenticated using ((select auth.uid()) = user_id);

-- ---- alert_log policies ----
-- Users may only READ their own log. Only the Edge Function
-- (service_role, on the server) writes to this table.
drop policy if exists "Users can view own alerts" on public.alert_log;
create policy "Users can view own alerts" on public.alert_log
  for select to authenticated using ((select auth.uid()) = user_id);


-- =====================================================================
-- STORAGE: private bucket "receipts"
-- Each file lives in a folder named with the owner's user id:
--   receipts/<user_id>/<product_id>/<file name>
-- The bucket itself also refuses files over 5 MB or of the wrong type.
-- =====================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('receipts', 'receipts', false,          -- false = private
        5242880,                                -- 5 MB in bytes
        array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf'])
on conflict (id) do update
  set public             = false,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Users can view own receipts"   on storage.objects;
drop policy if exists "Users can upload own receipts" on storage.objects;
drop policy if exists "Users can update own receipts" on storage.objects;
drop policy if exists "Users can delete own receipts" on storage.objects;

-- (storage.foldername(name))[1] = the first folder in the path = the user id
create policy "Users can view own receipts" on storage.objects
  for select to authenticated
  using (bucket_id = 'receipts' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Users can upload own receipts" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'receipts' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Users can update own receipts" on storage.objects
  for update to authenticated
  using (bucket_id = 'receipts' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Users can delete own receipts" on storage.objects
  for delete to authenticated
  using (bucket_id = 'receipts' and (storage.foldername(name))[1] = (select auth.uid())::text);
