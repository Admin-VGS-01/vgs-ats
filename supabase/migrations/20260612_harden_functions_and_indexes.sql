create index if not exists records_created_by_idx
  on public.records (created_by);

create index if not exists tenant_access_requests_tenant_idx
  on public.tenant_access_requests (tenant_id);

create index if not exists role_template_permissions_module_idx
  on public.role_template_permissions (module_id);

create index if not exists tenant_role_permissions_module_idx
  on public.tenant_role_permissions (module_id);

create index if not exists tenant_roles_template_idx
  on public.tenant_roles (based_on_template_id);

create index if not exists tenant_roles_created_by_idx
  on public.tenant_roles (created_by);

create index if not exists tenant_user_roles_assigned_by_idx
  on public.tenant_user_roles (assigned_by);

create index if not exists tenant_user_roles_user_idx
  on public.tenant_user_roles (user_id);

create index if not exists tenants_created_by_idx
  on public.tenants (created_by);

create or replace function public.is_master_admin()
returns boolean
language sql
stable
set search_path = public, app_private
as $$
  select app_private.is_master_admin();
$$;

create or replace function public.is_active_tenant(target_tenant_id uuid)
returns boolean
language sql
stable
set search_path = public, app_private
as $$
  select app_private.is_active_tenant(target_tenant_id);
$$;

create or replace function public.can_view_tenant(target_tenant_id uuid)
returns boolean
language sql
stable
set search_path = public, app_private
as $$
  select app_private.can_view_tenant(target_tenant_id);
$$;

create or replace function public.is_tenant_admin(target_tenant_id uuid)
returns boolean
language sql
stable
set search_path = public, app_private
as $$
  select app_private.is_tenant_admin(target_tenant_id);
$$;

create or replace function public.has_tenant_role(target_tenant_id uuid, allowed_roles tenant_role[])
returns boolean
language sql
stable
set search_path = public, app_private
as $$
  select app_private.has_tenant_role(target_tenant_id, allowed_roles);
$$;

create or replace function public.has_module_permission(target_tenant_id uuid, target_module_slug text, requested_action text)
returns boolean
language sql
stable
set search_path = public, app_private
as $$
  select app_private.has_module_permission(target_tenant_id, target_module_slug, requested_action);
$$;

create or replace function public.module_slug_for_collection(collection_name text)
returns text
language sql
immutable
set search_path = public
as $$
  select split_part(coalesce(collection_name, ''), '/', 1)
$$;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create or replace function public.seed_permission_modules()
returns void
language plpgsql
set search_path = public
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

revoke all on function public.handle_new_user() from public, anon, authenticated;
