-- Dayflow automation: recurring workflow schedules and explicit task dependencies.
create table if not exists public.scheduled_workflows (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  workflow_id uuid not null references public.workflow_templates(id) on delete cascade,
  repeat_interval text not null check (repeat_interval in ('once','daily','weekly')),
  timezone text not null default 'UTC',
  next_run_at timestamptz not null,
  last_run_at timestamptz,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists scheduled_workflows_due_idx
  on public.scheduled_workflows(next_run_at) where active = true;
create index if not exists scheduled_workflows_user_idx
  on public.scheduled_workflows(user_id, created_at desc);
alter table public.scheduled_workflows enable row level security;
drop policy if exists "users manage own scheduled workflows" on public.scheduled_workflows;
create policy "users manage own scheduled workflows" on public.scheduled_workflows
for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

create table if not exists public.task_dependencies (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  task_id uuid not null references public.tasks(id) on delete cascade,
  depends_on_task_id uuid not null references public.tasks(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint task_dependencies_not_self check (task_id <> depends_on_task_id),
  constraint task_dependencies_unique unique(task_id, depends_on_task_id)
);
create index if not exists task_dependencies_task_idx on public.task_dependencies(task_id);
alter table public.task_dependencies enable row level security;
drop policy if exists "users manage own task dependencies" on public.task_dependencies;
create policy "users manage own task dependencies" on public.task_dependencies
for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Explicitly expose only these RLS-protected tables to authenticated API users.
grant select, insert, update, delete on public.scheduled_workflows to authenticated;
grant select, insert, update, delete on public.task_dependencies to authenticated;
grant all on public.scheduled_workflows to service_role;
grant all on public.task_dependencies to service_role;
