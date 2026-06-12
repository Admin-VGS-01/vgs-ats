create extension if not exists pgcrypto;

do $$
begin
  if not exists (
    select 1
    from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    where n.nspname = 'public' and t.typname = 'role_scope'
  ) then
    create type public.role_scope as enum ('global_template', 'tenant_custom');
  end if;
end $$;

alter table public.tenants
  add column if not exists suspended_at timestamptz,
  add column if not exists suspended_reason text;

create table if not exists public.permission_modules (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  description text,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.role_templates (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null unique,
  description text,
  scope public.role_scope not null default 'global_template',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.role_template_permissions (
  role_template_id uuid not null references public.role_templates(id) on delete cascade,
  module_id uuid not null references public.permission_modules(id) on delete cascade,
  can_create boolean not null default false,
  can_read boolean not null default false,
  can_update boolean not null default false,
  can_delete boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (role_template_id, module_id)
);

create table if not exists public.tenant_roles (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  slug text not null,
  name text not null,
  description text,
  based_on_template_id uuid references public.role_templates(id) on delete set null,
  is_custom boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists tenant_roles_tenant_slug_idx
  on public.tenant_roles (tenant_id, slug);

create unique index if not exists tenant_roles_tenant_name_idx
  on public.tenant_roles (tenant_id, lower(name));

create table if not exists public.tenant_role_permissions (
  role_id uuid not null references public.tenant_roles(id) on delete cascade,
  module_id uuid not null references public.permission_modules(id) on delete cascade,
  can_create boolean not null default false,
  can_read boolean not null default false,
  can_update boolean not null default false,
  can_delete boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (role_id, module_id)
);

create table if not exists public.tenant_user_roles (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role_id uuid not null references public.tenant_roles(id) on delete cascade,
  assigned_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, user_id)
);

create index if not exists tenant_user_roles_role_idx
  on public.tenant_user_roles (role_id);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create or replace function public.module_slug_for_collection(collection_name text)
returns text
language sql
immutable
as $$
  select split_part(coalesce(collection_name, ''), '/', 1)
$$;

create or replace function public.is_active_tenant(target_tenant_id uuid)
returns boolean
language sql
stable
as $$
  select exists (
    select 1
    from public.tenants t
    where t.id = target_tenant_id
      and t.status = 'active'
      and t.suspended_at is null
  );
$$;

create or replace function public.can_view_tenant(target_tenant_id uuid)
returns boolean
language sql
stable
as $$
  select public.is_master_admin() or (
    public.is_active_tenant(target_tenant_id)
    and exists (
      select 1
      from public.tenant_memberships m
      where m.user_id = auth.uid()
        and m.tenant_id = target_tenant_id
    )
  );
$$;

create or replace function public.is_tenant_admin(target_tenant_id uuid)
returns boolean
language sql
stable
as $$
  select public.is_master_admin() or exists (
    select 1
    from public.tenant_memberships m
    where m.user_id = auth.uid()
      and m.tenant_id = target_tenant_id
      and m.role = any (array['owner'::tenant_role, 'admin'::tenant_role])
  );
$$;

create or replace function public.has_tenant_role(target_tenant_id uuid, allowed_roles tenant_role[])
returns boolean
language sql
stable
as $$
  select public.is_master_admin() or exists (
    select 1
    from public.tenant_memberships m
    where m.user_id = auth.uid()
      and m.tenant_id = target_tenant_id
      and m.role = any(allowed_roles)
  );
$$;

create or replace function public.has_module_permission(target_tenant_id uuid, target_module_slug text, requested_action text)
returns boolean
language sql
stable
as $$
  select
    public.is_master_admin()
    or (
      public.is_active_tenant(target_tenant_id)
      and exists (
        select 1
        from public.tenant_memberships m
        where m.user_id = auth.uid()
          and m.tenant_id = target_tenant_id
      )
      and exists (
        select 1
        from public.tenant_user_roles tur
        join public.tenant_roles tr
          on tr.id = tur.role_id
         and tr.tenant_id = tur.tenant_id
        join public.tenant_role_permissions trp
          on trp.role_id = tr.id
        join public.permission_modules pm
          on pm.id = trp.module_id
        where tur.user_id = auth.uid()
          and tur.tenant_id = target_tenant_id
          and pm.slug = target_module_slug
          and case requested_action
            when 'create' then trp.can_create
            when 'read' then trp.can_read
            when 'update' then trp.can_update
            when 'delete' then trp.can_delete
            else false
          end
      )
    );
$$;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, first_name, last_name, system_role)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data->>'first_name', ''),
    coalesce(new.raw_user_meta_data->>'last_name', ''),
    case
      when coalesce(new.raw_app_meta_data->>'system_role', '') = 'master_admin' then 'master_admin'::system_role
      else 'user'::system_role
    end
  )
  on conflict (id) do update
    set email = excluded.email,
        first_name = excluded.first_name,
        last_name = excluded.last_name,
        updated_at = now();

  return new;
end;
$$;

do $$
begin
  if not exists (
    select 1
    from pg_trigger
    where tgname = 'on_auth_user_created'
  ) then
    create trigger on_auth_user_created
      after insert on auth.users
      for each row execute function public.handle_new_user();
  end if;
end $$;

create or replace function public.seed_permission_modules()
returns void
language plpgsql
as $$
begin
  insert into public.permission_modules (slug, name, description, sort_order)
  values
    ('dashboard', 'Dashboard', 'Access to tenant dashboards and widgets', 10),
    ('candidates', 'Candidates', 'Manage candidate records', 20),
    ('jobs', 'Jobs', 'Manage job openings', 30),
    ('submissions', 'Submissions', 'Manage candidate submissions', 40),
    ('interviews', 'Interviews', 'Manage interviews', 50),
    ('clients', 'Clients', 'Manage client accounts', 60),
    ('vendors', 'Vendors', 'Manage vendor partners', 70),
    ('talent-bench', 'Talent Bench', 'Manage bench resources', 80),
    ('projects', 'Placements', 'Manage projects and placements', 90),
    ('onboarding', 'Onboarding', 'Manage onboarding records', 100),
    ('immigration', 'Immigration', 'Manage immigration cases', 110),
    ('timesheets', 'Timesheets', 'Manage timesheets', 120),
    ('invoices', 'Invoices', 'Manage invoices', 130),
    ('settings', 'Settings', 'Access tenant settings', 140),
    ('users', 'Users', 'Manage organization users', 150),
    ('roles', 'Roles', 'Manage roles and permissions', 160),
    ('organizations', 'Organizations', 'Manage organizations', 170),
    ('reports', 'Reports', 'Access reports', 180),
    ('activities', 'Activities', 'Access activity records', 190),
    ('notes', 'Notes', 'Access notes records', 200),
    ('admin', 'Platform Admin', 'Access platform administration', 210)
  on conflict (slug) do update
    set name = excluded.name,
        description = excluded.description,
        sort_order = excluded.sort_order,
        is_active = true,
        updated_at = now();
end;
$$;

select public.seed_permission_modules();

insert into public.role_templates (slug, name, description, scope)
values
  ('recruiter', 'Recruiter', 'Recruiter workflow role', 'global_template'),
  ('bench-sales', 'Bench Sales', 'Bench sales workflow role', 'global_template'),
  ('sales-manager', 'Sales Manager', 'Sales leadership role', 'global_template'),
  ('recruiting-manager', 'Recruiting Manager', 'Recruiting leadership role', 'global_template'),
  ('account-manager', 'Account Manager', 'Client relationship role', 'global_template'),
  ('hr', 'HR', 'Human resources role', 'global_template'),
  ('operations', 'Operations', 'Operations role', 'global_template'),
  ('admin', 'Admin', 'Tenant administrator role', 'global_template')
on conflict (slug) do update
  set name = excluded.name,
      description = excluded.description,
      is_active = true,
      updated_at = now();

with template_permissions as (
  select *
  from (
    values
      ('recruiter', 'dashboard', false, true, false, false),
      ('recruiter', 'candidates', true, true, true, false),
      ('recruiter', 'jobs', false, true, false, false),
      ('recruiter', 'submissions', true, true, true, false),
      ('recruiter', 'interviews', true, true, true, false),
      ('recruiter', 'notes', true, true, true, false),
      ('recruiter', 'activities', false, true, false, false),

      ('bench-sales', 'dashboard', false, true, false, false),
      ('bench-sales', 'candidates', false, true, false, false),
      ('bench-sales', 'talent-bench', true, true, true, false),
      ('bench-sales', 'clients', true, true, true, false),
      ('bench-sales', 'vendors', true, true, true, false),
      ('bench-sales', 'submissions', true, true, true, false),
      ('bench-sales', 'notes', true, true, true, false),
      ('bench-sales', 'activities', false, true, false, false),

      ('sales-manager', 'dashboard', false, true, false, false),
      ('sales-manager', 'candidates', false, true, false, false),
      ('sales-manager', 'clients', true, true, true, false),
      ('sales-manager', 'vendors', true, true, true, false),
      ('sales-manager', 'jobs', true, true, true, false),
      ('sales-manager', 'submissions', false, true, false, false),
      ('sales-manager', 'reports', false, true, false, false),
      ('sales-manager', 'activities', false, true, false, false),

      ('recruiting-manager', 'dashboard', false, true, false, false),
      ('recruiting-manager', 'candidates', true, true, true, true),
      ('recruiting-manager', 'jobs', true, true, true, false),
      ('recruiting-manager', 'submissions', true, true, true, true),
      ('recruiting-manager', 'interviews', true, true, true, true),
      ('recruiting-manager', 'notes', true, true, true, true),
      ('recruiting-manager', 'activities', false, true, false, false),
      ('recruiting-manager', 'reports', false, true, false, false),

      ('account-manager', 'dashboard', false, true, false, false),
      ('account-manager', 'clients', true, true, true, false),
      ('account-manager', 'jobs', true, true, true, false),
      ('account-manager', 'projects', true, true, true, false),
      ('account-manager', 'invoices', true, true, true, false),
      ('account-manager', 'reports', false, true, false, false),

      ('hr', 'dashboard', false, true, false, false),
      ('hr', 'candidates', false, true, false, false),
      ('hr', 'onboarding', true, true, true, false),
      ('hr', 'immigration', true, true, true, false),
      ('hr', 'timesheets', false, true, false, false),
      ('hr', 'notes', true, true, true, false),

      ('operations', 'dashboard', false, true, false, false),
      ('operations', 'projects', true, true, true, false),
      ('operations', 'timesheets', true, true, true, true),
      ('operations', 'invoices', true, true, true, false),
      ('operations', 'reports', false, true, false, false),

      ('admin', 'dashboard', false, true, false, false),
      ('admin', 'candidates', true, true, true, true),
      ('admin', 'jobs', true, true, true, true),
      ('admin', 'submissions', true, true, true, true),
      ('admin', 'interviews', true, true, true, true),
      ('admin', 'clients', true, true, true, true),
      ('admin', 'vendors', true, true, true, true),
      ('admin', 'talent-bench', true, true, true, true),
      ('admin', 'projects', true, true, true, true),
      ('admin', 'onboarding', true, true, true, true),
      ('admin', 'immigration', true, true, true, true),
      ('admin', 'timesheets', true, true, true, true),
      ('admin', 'invoices', true, true, true, true),
      ('admin', 'settings', true, true, true, false),
      ('admin', 'users', true, true, true, true),
      ('admin', 'roles', true, true, true, true),
      ('admin', 'reports', false, true, true, false),
      ('admin', 'activities', true, true, true, true),
      ('admin', 'notes', true, true, true, true)
  ) as x(template_slug, module_slug, can_create, can_read, can_update, can_delete)
)
insert into public.role_template_permissions (
  role_template_id,
  module_id,
  can_create,
  can_read,
  can_update,
  can_delete
)
select
  rt.id,
  pm.id,
  tp.can_create,
  tp.can_read,
  tp.can_update,
  tp.can_delete
from template_permissions tp
join public.role_templates rt on rt.slug = tp.template_slug
join public.permission_modules pm on pm.slug = tp.module_slug
on conflict (role_template_id, module_id) do update
  set can_create = excluded.can_create,
      can_read = excluded.can_read,
      can_update = excluded.can_update,
      can_delete = excluded.can_delete,
      updated_at = now();

alter table public.permission_modules enable row level security;
alter table public.role_templates enable row level security;
alter table public.role_template_permissions enable row level security;
alter table public.tenant_roles enable row level security;
alter table public.tenant_role_permissions enable row level security;
alter table public.tenant_user_roles enable row level security;

drop policy if exists "tenants created by admins" on public.tenants;
drop policy if exists "tenants managed by admins" on public.tenants;
drop policy if exists "tenants visible to members" on public.tenants;

create policy "tenants visible to members"
on public.tenants
for select
using (
  public.is_master_admin()
  or public.can_view_tenant(id)
  or (is_discoverable = true and status = 'active')
);

create policy "tenants managed by platform admins"
on public.tenants
for all
using (public.is_master_admin())
with check (public.is_master_admin());

drop policy if exists "members visible to tenant" on public.tenant_memberships;
drop policy if exists "members managed by tenant admins" on public.tenant_memberships;
drop policy if exists "members updated by tenant admins" on public.tenant_memberships;
drop policy if exists "members deleted by tenant admins" on public.tenant_memberships;

create policy "members visible to tenant"
on public.tenant_memberships
for select
using (
  public.is_master_admin()
  or user_id = auth.uid()
  or public.can_view_tenant(tenant_id)
);

create policy "members inserted by tenant admins"
on public.tenant_memberships
for insert
with check (public.is_tenant_admin(tenant_id));

create policy "members updated by tenant admins"
on public.tenant_memberships
for update
using (public.is_tenant_admin(tenant_id))
with check (public.is_tenant_admin(tenant_id));

create policy "members deleted by tenant admins"
on public.tenant_memberships
for delete
using (public.is_tenant_admin(tenant_id));

drop policy if exists "requests created by self" on public.tenant_access_requests;
drop policy if exists "requests updated by tenant admins" on public.tenant_access_requests;
drop policy if exists "requests visible to tenant admins or requester" on public.tenant_access_requests;

create policy "requests visible to tenant admins or requester"
on public.tenant_access_requests
for select
using (
  public.is_master_admin()
  or user_id = auth.uid()
  or public.is_tenant_admin(tenant_id)
);

create policy "requests created by self"
on public.tenant_access_requests
for insert
with check (
  user_id = auth.uid()
  and exists (
    select 1
    from public.tenants t
    where t.id = tenant_id
      and t.status = 'active'
      and t.is_discoverable = true
  )
);

create policy "requests updated by tenant admins"
on public.tenant_access_requests
for update
using (
  public.is_master_admin()
  or public.is_tenant_admin(tenant_id)
)
with check (
  public.is_master_admin()
  or public.is_tenant_admin(tenant_id)
);

drop policy if exists "settings managed by tenant admins" on public.tenant_settings;
drop policy if exists "settings visible to members" on public.tenant_settings;

create policy "settings visible to members"
on public.tenant_settings
for select
using (
  public.is_master_admin()
  or public.can_view_tenant(tenant_id)
);

create policy "settings managed by tenant admins"
on public.tenant_settings
for all
using (
  public.is_master_admin()
  or public.is_tenant_admin(tenant_id)
)
with check (
  public.is_master_admin()
  or public.is_tenant_admin(tenant_id)
);

drop policy if exists "records created by members" on public.records;
drop policy if exists "records deleted by admins" on public.records;
drop policy if exists "records updated by members" on public.records;
drop policy if exists "records visible to members" on public.records;

create policy "records visible by permission"
on public.records
for select
using (
  public.has_module_permission(
    tenant_id,
    public.module_slug_for_collection(collection),
    'read'
  )
);

create policy "records inserted by permission"
on public.records
for insert
with check (
  public.has_module_permission(
    tenant_id,
    public.module_slug_for_collection(collection),
    'create'
  )
  and (created_by is null or created_by = auth.uid())
);

create policy "records updated by permission"
on public.records
for update
using (
  public.has_module_permission(
    tenant_id,
    public.module_slug_for_collection(collection),
    'update'
  )
)
with check (
  public.has_module_permission(
    tenant_id,
    public.module_slug_for_collection(collection),
    'update'
  )
);

create policy "records deleted by permission"
on public.records
for delete
using (
  public.has_module_permission(
    tenant_id,
    public.module_slug_for_collection(collection),
    'delete'
  )
);

drop policy if exists "profiles self read" on public.profiles;
drop policy if exists "profiles self update" on public.profiles;

create policy "profiles visible to same tenant or self"
on public.profiles
for select
using (
  id = auth.uid()
  or public.is_master_admin()
  or exists (
    select 1
    from public.tenant_memberships me
    join public.tenant_memberships other
      on other.tenant_id = me.tenant_id
    where me.user_id = auth.uid()
      and other.user_id = profiles.id
  )
);

create policy "profiles self update"
on public.profiles
for update
using (
  id = auth.uid()
  or public.is_master_admin()
)
with check (
  id = auth.uid()
  or public.is_master_admin()
);

create policy "permission modules readable"
on public.permission_modules
for select
using (auth.uid() is not null);

create policy "permission modules managed by master admin"
on public.permission_modules
for all
using (public.is_master_admin())
with check (public.is_master_admin());

create policy "role templates readable"
on public.role_templates
for select
using (auth.uid() is not null);

create policy "role templates managed by master admin"
on public.role_templates
for all
using (public.is_master_admin())
with check (public.is_master_admin());

create policy "role template permissions readable"
on public.role_template_permissions
for select
using (auth.uid() is not null);

create policy "role template permissions managed by master admin"
on public.role_template_permissions
for all
using (public.is_master_admin())
with check (public.is_master_admin());

create policy "tenant roles readable"
on public.tenant_roles
for select
using (
  public.is_master_admin()
  or public.can_view_tenant(tenant_id)
);

create policy "tenant roles managed by tenant admins"
on public.tenant_roles
for all
using (
  public.is_master_admin()
  or public.is_tenant_admin(tenant_id)
)
with check (
  public.is_master_admin()
  or public.is_tenant_admin(tenant_id)
);

create policy "tenant role permissions readable"
on public.tenant_role_permissions
for select
using (
  exists (
    select 1
    from public.tenant_roles tr
    where tr.id = tenant_role_permissions.role_id
      and (public.is_master_admin() or public.can_view_tenant(tr.tenant_id))
  )
);

create policy "tenant role permissions managed by tenant admins"
on public.tenant_role_permissions
for all
using (
  exists (
    select 1
    from public.tenant_roles tr
    where tr.id = tenant_role_permissions.role_id
      and (public.is_master_admin() or public.is_tenant_admin(tr.tenant_id))
  )
)
with check (
  exists (
    select 1
    from public.tenant_roles tr
    where tr.id = tenant_role_permissions.role_id
      and (public.is_master_admin() or public.is_tenant_admin(tr.tenant_id))
  )
);

create policy "tenant user roles readable"
on public.tenant_user_roles
for select
using (
  public.is_master_admin()
  or user_id = auth.uid()
  or public.can_view_tenant(tenant_id)
);

create policy "tenant user roles managed by tenant admins"
on public.tenant_user_roles
for all
using (
  public.is_master_admin()
  or public.is_tenant_admin(tenant_id)
)
with check (
  public.is_master_admin()
  or public.is_tenant_admin(tenant_id)
);

drop trigger if exists trg_permission_modules_updated_at on public.permission_modules;
create trigger trg_permission_modules_updated_at
before update on public.permission_modules
for each row execute function public.set_updated_at();

drop trigger if exists trg_role_templates_updated_at on public.role_templates;
create trigger trg_role_templates_updated_at
before update on public.role_templates
for each row execute function public.set_updated_at();

drop trigger if exists trg_role_template_permissions_updated_at on public.role_template_permissions;
create trigger trg_role_template_permissions_updated_at
before update on public.role_template_permissions
for each row execute function public.set_updated_at();

drop trigger if exists trg_tenant_roles_updated_at on public.tenant_roles;
create trigger trg_tenant_roles_updated_at
before update on public.tenant_roles
for each row execute function public.set_updated_at();

drop trigger if exists trg_tenant_role_permissions_updated_at on public.tenant_role_permissions;
create trigger trg_tenant_role_permissions_updated_at
before update on public.tenant_role_permissions
for each row execute function public.set_updated_at();

drop trigger if exists trg_tenant_user_roles_updated_at on public.tenant_user_roles;
create trigger trg_tenant_user_roles_updated_at
before update on public.tenant_user_roles
for each row execute function public.set_updated_at();
