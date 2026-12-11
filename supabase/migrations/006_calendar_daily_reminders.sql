-- Calendar events and opt-in daily email reminder delivery.
create table if not exists public.calendar_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 160),
  description text not null default '',
  location text not null default '',
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  timezone text not null default 'UTC',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint calendar_events_valid_range check (ends_at > starts_at)
);
create index if not exists calendar_events_user_start_idx
  on public.calendar_events(user_id, starts_at);

alter table public.calendar_events enable row level security;
drop policy if exists "users manage own calendar events" on public.calendar_events;
create policy "users manage own calendar events" on public.calendar_events
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create table if not exists public.daily_reminder_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default false,
  timezone text not null default 'UTC',
  updated_at timestamptz not null default now()
);
alter table public.daily_reminder_preferences enable row level security;
drop policy if exists "users manage own daily reminder preferences" on public.daily_reminder_preferences;
create policy "users manage own daily reminder preferences" on public.daily_reminder_preferences
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create table if not exists public.daily_reminder_deliveries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  local_date date not null,
  status text not null default 'sending' check (status in ('sending','sent','failed')),
  message_id text,
  error_message text,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  constraint daily_reminder_delivery_once unique(user_id, local_date)
);
create index if not exists daily_reminder_deliveries_user_date_idx
  on public.daily_reminder_deliveries(user_id, local_date desc);
alter table public.daily_reminder_deliveries enable row level security;
drop policy if exists "users read own reminder deliveries" on public.daily_reminder_deliveries;
create policy "users read own reminder deliveries" on public.daily_reminder_deliveries
  for select to authenticated
  using ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.calendar_events to authenticated;
grant select, insert, update, delete on public.daily_reminder_preferences to authenticated;
grant select on public.daily_reminder_deliveries to authenticated;
grant all on public.calendar_events, public.daily_reminder_preferences, public.daily_reminder_deliveries to service_role;
