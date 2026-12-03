-- =============================================================================
-- RegistrarDocs AI — Migration 0010
-- Pre-Deployment Security Hardening (Least-Privilege Grants, RLS & Functions)
--
-- Fully idempotent & non-destructive.
-- Prerequisite: Migrations 0001 through 0009 (specifically 0006 must be applied
-- before or alongside this migration; a safe IF NOT EXISTS guard for
-- `profiles.must_change_password` is included below for resilience).
--
-- Architecture Note:
--   Verified across `src/` that 100% of application database queries execute
--   server-side through Next.js API routes / Server Components using the
--   `service_role` client (`createSupabaseAdminClient()`). No browser or
--   authenticated-user PostgREST queries exist. Revoking unnecessary direct
--   `authenticated` table privileges eliminates PostgREST bypass vectors while
--   preserving all legitimate application workflows.
-- =============================================================================

-- 0. Safe idempotent column guard (matches 0006_staff_onboarding_and_password_change.sql)
alter table public.profiles
  add column if not exists must_change_password boolean not null default false;

-- =============================================================================
-- 1. DOCUMENT REQUESTS: Block direct PostgREST SELECT exposure of staff-only
--    columns (`internal_staff_notes`, `prepared_document_path`, etc.)
-- =============================================================================
revoke select, insert, update, delete on table public.document_requests from anon, authenticated;
grant all on table public.document_requests to service_role;

-- =============================================================================
-- 2. CALENDAR REMINDERS & EVENTS: Block direct PostgREST writes so users cannot
--    attach reminders to unauthorized events or bypass API validation/audit logs
-- =============================================================================
revoke select, insert, update, delete on table public.calendar_event_reminders from anon, authenticated;
grant all on table public.calendar_event_reminders to service_role;

revoke insert, update, delete on table public.calendar_events from anon, authenticated;
grant select on table public.calendar_events to authenticated;
grant all on table public.calendar_events to service_role;

-- =============================================================================
-- 3. DATABASE FUNCTION PERMISSIONS: Lock down `generate_request_reference_number()`
--    so `PUBLIC`, `anon`, and `authenticated` cannot burn sequence values via RPC
-- =============================================================================
revoke all on function public.generate_request_reference_number() from public, anon, authenticated;
grant execute on function public.generate_request_reference_number() to service_role;

-- =============================================================================
-- 4. ACCOUNT ELIGIBILITY & `must_change_password` ENFORCEMENT IN RLS HELPERS
-- =============================================================================
create or replace function public.is_active_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.role = 'admin'
      and p.status = 'active'
      and coalesce(p.must_change_password, false) = false
  );
$$;

create or replace function public.is_active_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.role = 'staff'
      and p.status = 'active'
      and coalesce(p.must_change_password, false) = false
  );
$$;

create or replace function public.is_eligible_user()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and (
        (p.role = 'requester' and p.status = 'approved')
        or (
          p.role in ('staff', 'admin')
          and p.status = 'active'
          and coalesce(p.must_change_password, false) = false
        )
      )
  );
$$;

revoke all on function public.is_active_admin() from public, anon;
revoke all on function public.is_active_staff() from public, anon;
revoke all on function public.is_eligible_user() from public, anon;

grant execute on function public.is_active_admin() to authenticated, service_role;
grant execute on function public.is_active_staff() to authenticated, service_role;
grant execute on function public.is_eligible_user() to authenticated, service_role;

-- =============================================================================
-- 5. HARDEN REMAINING AUTHENTICATED RLS POLICIES WITH ELIGIBILITY CHECKS
-- =============================================================================

-- Profiles: own profile readable only if account is eligible
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
  on public.profiles
  for select
  to authenticated
  using (auth.uid() = id and public.is_eligible_user());

-- Notifications: own notifications readable only if account is eligible
drop policy if exists "notifications_select_own" on public.notifications;
create policy "notifications_select_own"
  on public.notifications
  for select
  to authenticated
  using (auth.uid() = recipient_id and public.is_eligible_user());

-- Calendar events: public events readable only by eligible users
drop policy if exists "calendar_events_requester_select" on public.calendar_events;
create policy "calendar_events_requester_select"
  on public.calendar_events
  for select
  to authenticated
  using (
    public.is_eligible_user()
    and is_active = true
    and visibility = 'public'
    and (expires_at is null or expires_at > now())
  );

-- Calendar reminders: defense-in-depth policy (even with direct grants revoked)
drop policy if exists "calendar_reminders_own_all" on public.calendar_event_reminders;
create policy "calendar_reminders_own_all"
  on public.calendar_event_reminders
  for select
  to authenticated
  using (
    (user_id = auth.uid() and (public.is_active_staff() or public.is_active_admin()))
    or public.is_active_admin()
  );

-- User feedback: revoke direct authenticated INSERT (app writes via server-side API)
revoke insert on table public.user_feedback from anon, authenticated;
grant all on table public.user_feedback to service_role;
