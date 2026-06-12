create schema if not exists app_private;

create or replace function app_private.is_master_admin()
returns boolean
language sql
stable
security definer
set search_path = public, app_private
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.system_role = 'master_admin'
  );
$$;

create or replace function app_private.is_active_tenant(target_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, app_private
as $$
  select exists (
    select 1
    from public.tenants t
    where t.id = target_tenant_id
      and t.status = 'active'
      and t.suspended_at is null
  );
$$;

create or replace function app_private.can_view_tenant(target_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, app_private
as $$
  select app_private.is_master_admin() or (
    app_private.is_active_tenant(target_tenant_id)
    and exists (
      select 1
      from public.tenant_memberships m
      where m.user_id = auth.uid()
        and m.tenant_id = target_tenant_id
    )
  );
$$;

create or replace function app_private.is_tenant_admin(target_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, app_private
as $$
  select app_private.is_master_admin() or exists (
    select 1
    from public.tenant_memberships m
    where m.user_id = auth.uid()
      and m.tenant_id = target_tenant_id
      and m.role = any (array['owner'::tenant_role, 'admin'::tenant_role])
  );
$$;

create or replace function app_private.has_tenant_role(target_tenant_id uuid, allowed_roles tenant_role[])
returns boolean
language sql
stable
security definer
set search_path = public, app_private
as $$
  select app_private.is_master_admin() or exists (
    select 1
    from public.tenant_memberships m
    where m.user_id = auth.uid()
      and m.tenant_id = target_tenant_id
      and m.role = any(allowed_roles)
  );
$$;

create or replace function app_private.has_module_permission(target_tenant_id uuid, target_module_slug text, requested_action text)
returns boolean
language sql
stable
security definer
set search_path = public, app_private
as $$
  select
    app_private.is_master_admin()
    or (
      app_private.is_active_tenant(target_tenant_id)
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

create or replace function public.is_master_admin()
returns boolean
language sql
stable
as $$
  select app_private.is_master_admin();
$$;

create or replace function public.is_active_tenant(target_tenant_id uuid)
returns boolean
language sql
stable
as $$
  select app_private.is_active_tenant(target_tenant_id);
$$;

create or replace function public.can_view_tenant(target_tenant_id uuid)
returns boolean
language sql
stable
as $$
  select app_private.can_view_tenant(target_tenant_id);
$$;

create or replace function public.is_tenant_admin(target_tenant_id uuid)
returns boolean
language sql
stable
as $$
  select app_private.is_tenant_admin(target_tenant_id);
$$;

create or replace function public.has_tenant_role(target_tenant_id uuid, allowed_roles tenant_role[])
returns boolean
language sql
stable
as $$
  select app_private.has_tenant_role(target_tenant_id, allowed_roles);
$$;

create or replace function public.has_module_permission(target_tenant_id uuid, target_module_slug text, requested_action text)
returns boolean
language sql
stable
as $$
  select app_private.has_module_permission(target_tenant_id, target_module_slug, requested_action);
$$;
