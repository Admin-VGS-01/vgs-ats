import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/server/auth';
import { requireTenantAdmin } from '@/lib/server/rbac';
import {
    adminDelete,
    adminInsert,
    adminPatch,
    adminSelect,
    assignTenantRole,
    createTenantSettings,
    eq,
    order,
    provisionTenantRoles,
    slugify,
} from '@/lib/server/tenant-api';
import { readJson, supabaseAdminFetch } from '@/lib/server/supabase';

function json(data: unknown, status = 200) {
    return NextResponse.json(data, { status });
}

function requireMasterAdmin(systemRole: string) {
    if (systemRole !== 'master_admin') {
        throw new Response(JSON.stringify({ message: 'Platform administration is restricted to the master admin' }), {
            status: 403,
            headers: { 'content-type': 'application/json' },
        });
    }
}

async function createAuthUser(email: string, password: string, firstName: string, lastName: string, systemRole: 'master_admin' | 'user' = 'user') {
    return readJson<{
        id: string;
        email: string;
    }>(
        await supabaseAdminFetch('/auth/v1/admin/users', {
            method: 'POST',
            body: JSON.stringify({
                email,
                password,
                email_confirm: true,
                user_metadata: {
                    first_name: firstName,
                    last_name: lastName,
                },
                app_metadata: {
                    system_role: systemRole,
                },
            }),
        })
    );
}

async function updateAuthUserPassword(userId: string, password: string) {
    return readJson<unknown>(
        await supabaseAdminFetch(`/auth/v1/admin/users/${userId}`, {
            method: 'PUT',
            body: JSON.stringify({
                password,
            }),
        })
    );
}

async function listOrganizations() {
    const [tenants, memberships, recordCounts] = await Promise.all([
        adminSelect<Array<{
            id: string;
            name: string;
            slug: string;
            industry: string | null;
            description: string | null;
            status: string;
            is_discoverable: boolean;
            suspended_at: string | null;
            suspended_reason: string | null;
            created_at: string;
        }>>('/rest/v1/tenants?select=id,name,slug,industry,description,status,is_discoverable,suspended_at,suspended_reason,created_at&order=created_at.desc'),
        adminSelect<Array<{ tenant_id: string; user_id: string; role: string }>>('/rest/v1/tenant_memberships?select=tenant_id,user_id,role'),
        adminSelect<Array<{ tenant_id: string }>>('/rest/v1/records?select=tenant_id'),
    ]);

    return tenants.map((tenant) => {
        const tenantMemberships = memberships.filter((membership) => membership.tenant_id === tenant.id);
        const tenantRecords = recordCounts.filter((row) => row.tenant_id === tenant.id);
        return {
            id: tenant.id,
            name: tenant.name,
            slug: tenant.slug,
            industry: tenant.industry,
            description: tenant.description,
            status: tenant.status,
            isDiscoverable: tenant.is_discoverable,
            suspendedAt: tenant.suspended_at,
            suspendedReason: tenant.suspended_reason,
            createdAt: tenant.created_at,
            userCount: tenantMemberships.length,
            adminCount: tenantMemberships.filter((membership) => ['owner', 'admin'].includes(membership.role)).length,
            recordCount: tenantRecords.length,
        };
    });
}

async function listUsers(tenantId?: string) {
    const tenantFilter = tenantId ? `&${eq('tenant_memberships.tenant_id', tenantId)}` : '';
    const users = await adminSelect<Array<{
        id: string;
        email: string;
        first_name: string;
        last_name: string;
        system_role: string;
        tenant_memberships?: Array<{
            tenant_id: string;
            role: string;
            tenants?: { name: string } | null;
        }>;
        tenant_user_roles?: Array<{
            tenant_id: string;
            tenant_roles?: { id: string; slug: string; name: string } | null;
        }>;
    }>>(
        `/rest/v1/profiles?select=id,email,first_name,last_name,system_role,tenant_memberships!inner(tenant_id,role,tenants(name)),tenant_user_roles(tenant_id,tenant_roles(id,slug,name))${tenantFilter}&${order('created_at')}`
    );

    return users.map((user) => ({
        id: user.id,
        email: user.email,
        firstName: user.first_name,
        lastName: user.last_name,
        systemRole: user.system_role,
        memberships: user.tenant_memberships || [],
        assignedRoles: (user.tenant_user_roles || []).map((item) => ({
            tenantId: item.tenant_id,
            roleId: item.tenant_roles?.id,
            slug: item.tenant_roles?.slug,
            name: item.tenant_roles?.name,
        })),
    }));
}

async function listRoleTemplates() {
    return adminSelect<Array<{
        id: string;
        slug: string;
        name: string;
        description: string | null;
        role_template_permissions?: Array<{
            can_create: boolean;
            can_read: boolean;
            can_update: boolean;
            can_delete: boolean;
            permission_modules?: {
                slug: string;
                name: string;
            } | null;
        }>;
    }>>(
        '/rest/v1/role_templates?select=id,slug,name,description,role_template_permissions(can_create,can_read,can_update,can_delete,permission_modules(slug,name))&is_active=eq.true&order=name.asc'
    );
}

async function listTenantRoles(tenantId: string) {
    return adminSelect<Array<{
        id: string;
        slug: string;
        name: string;
        description: string | null;
        is_custom: boolean;
        tenant_role_permissions?: Array<{
            can_create: boolean;
            can_read: boolean;
            can_update: boolean;
            can_delete: boolean;
            permission_modules?: {
                id: string;
                slug: string;
                name: string;
            } | null;
        }>;
    }>>(
        `/rest/v1/tenant_roles?select=id,slug,name,description,is_custom,tenant_role_permissions(can_create,can_read,can_update,can_delete,permission_modules(id,slug,name))&${eq('tenant_id', tenantId)}&order=name.asc`
    );
}

async function listPermissionModules() {
    return adminSelect<Array<{ id: string; slug: string; name: string; description: string | null }>>(
        '/rest/v1/permission_modules?select=id,slug,name,description&is_active=eq.true&order=sort_order.asc'
    );
}

export async function POST(request: NextRequest) {
    try {
        const user = await requireUser(request);
        const body = await request.json().catch(() => ({}));

        if (body.action === 'listOverview') {
            requireMasterAdmin(user.systemRole);
            const [organizations, users, roleTemplates, modules] = await Promise.all([
                listOrganizations(),
                listUsers(),
                listRoleTemplates(),
                listPermissionModules(),
            ]);
            return json({
                organizations,
                totalUsers: users.length,
                totalRoleTemplates: roleTemplates.length,
                totalModules: modules.length,
            });
        }

        if (body.action === 'listOrganizations') {
            requireMasterAdmin(user.systemRole);
            return json({ organizations: await listOrganizations() });
        }

        if (body.action === 'createOrganization') {
            requireMasterAdmin(user.systemRole);
            const tenantId = crypto.randomUUID();
            const tenants = await adminInsert<Array<{ id: string; name: string; slug: string; status: string }>>(
                '/rest/v1/tenants',
                {
                    id: tenantId,
                    slug: slugify(String(body.slug || body.name || tenantId)),
                    name: String(body.name || 'Untitled Organization'),
                    industry: body.industry || null,
                    description: body.description || null,
                    is_discoverable: body.isDiscoverable ?? false,
                    created_by: user.id,
                }
            );
            await createTenantSettings(tenantId);
            await provisionTenantRoles(tenantId, user.id);
            return json({ organization: tenants[0] }, 201);
        }

        if (body.action === 'updateOrganization') {
            requireMasterAdmin(user.systemRole);
            const rows = await adminPatch<Array<{
                id: string;
                name: string;
                slug: string;
                status: string;
                suspended_at: string | null;
            }>>(
                `/rest/v1/tenants?${eq('id', String(body.tenantId))}`,
                {
                    name: body.name,
                    industry: body.industry,
                    description: body.description,
                    status: body.status,
                    is_discoverable: body.isDiscoverable,
                    suspended_at: body.status === 'suspended' ? new Date().toISOString() : null,
                    suspended_reason: body.status === 'suspended' ? (body.suspendedReason || 'Suspended by platform admin') : null,
                }
            );
            return json({ organization: rows[0] });
        }

        if (body.action === 'listUsers') {
            if (body.tenantId) {
                requireTenantAdmin(user, String(body.tenantId));
            } else {
                requireMasterAdmin(user.systemRole);
            }
            return json({ users: await listUsers(body.tenantId ? String(body.tenantId) : undefined) });
        }

        if (body.action === 'createUser') {
            const tenantId = String(body.tenantId);
            requireTenantAdmin(user, tenantId);

            const created = await createAuthUser(
                String(body.email).trim().toLowerCase(),
                String(body.password),
                String(body.firstName || ''),
                String(body.lastName || '')
            );

            await adminInsert('/rest/v1/tenant_memberships', {
                user_id: created.id,
                tenant_id: tenantId,
                role: body.membershipRole || 'viewer',
            }, 'resolution=merge-duplicates,return=minimal');

            if (body.roleId) {
                await assignTenantRole(tenantId, created.id, String(body.roleId), user.id);
            }

            return json({ user: created }, 201);
        }

        if (body.action === 'resetUserPassword') {
            const tenantId = String(body.tenantId);
            requireTenantAdmin(user, tenantId);
            await updateAuthUserPassword(String(body.userId), String(body.password));
            return json({ ok: true });
        }

        if (body.action === 'listRoleTemplates') {
            requireMasterAdmin(user.systemRole);
            return json({ templates: await listRoleTemplates(), modules: await listPermissionModules() });
        }

        if (body.action === 'listTenantRoles') {
            const tenantId = String(body.tenantId);
            requireTenantAdmin(user, tenantId);
            return json({ roles: await listTenantRoles(tenantId), modules: await listPermissionModules() });
        }

        if (body.action === 'createTenantRole') {
            const tenantId = String(body.tenantId);
            requireTenantAdmin(user, tenantId);

            const createdRoles = await adminInsert<Array<{ id: string; slug: string; name: string }>>(
                '/rest/v1/tenant_roles',
                {
                    tenant_id: tenantId,
                    slug: slugify(String(body.slug || body.name)),
                    name: String(body.name),
                    description: body.description || null,
                    based_on_template_id: body.basedOnTemplateId || null,
                    is_custom: true,
                    created_by: user.id,
                }
            );

            const role = createdRoles[0];
            const permissions = Array.isArray(body.permissions) ? body.permissions : [];
            if (permissions.length > 0) {
                await adminInsert(
                    '/rest/v1/tenant_role_permissions',
                    permissions.map((permission: Record<string, unknown>) => ({
                        role_id: role.id,
                        module_id: permission.moduleId,
                        can_create: Boolean(permission.canCreate),
                        can_read: Boolean(permission.canRead),
                        can_update: Boolean(permission.canUpdate),
                        can_delete: Boolean(permission.canDelete),
                    })),
                    'resolution=merge-duplicates,return=minimal'
                );
            }

            return json({ role }, 201);
        }

        if (body.action === 'updateTenantRole') {
            const tenantId = String(body.tenantId);
            const roleId = String(body.roleId);
            requireTenantAdmin(user, tenantId);

            const roleRows = await adminPatch<Array<{ id: string; name: string; description: string | null }>>(
                `/rest/v1/tenant_roles?${eq('id', roleId)}&${eq('tenant_id', tenantId)}`,
                {
                    name: body.name,
                    slug: slugify(String(body.slug || body.name)),
                    description: body.description || null,
                }
            );

            await adminDelete(`/rest/v1/tenant_role_permissions?${eq('role_id', roleId)}`);
            const permissions = Array.isArray(body.permissions) ? body.permissions : [];
            if (permissions.length > 0) {
                await adminInsert(
                    '/rest/v1/tenant_role_permissions',
                    permissions.map((permission: Record<string, unknown>) => ({
                        role_id: roleId,
                        module_id: permission.moduleId,
                        can_create: Boolean(permission.canCreate),
                        can_read: Boolean(permission.canRead),
                        can_update: Boolean(permission.canUpdate),
                        can_delete: Boolean(permission.canDelete),
                    })),
                    'resolution=merge-duplicates,return=minimal'
                );
            }

            return json({ role: roleRows[0] });
        }

        if (body.action === 'assignUserRole') {
            const tenantId = String(body.tenantId);
            requireTenantAdmin(user, tenantId);
            await assignTenantRole(tenantId, String(body.userId), String(body.roleId), user.id);
            return json({ ok: true });
        }

        return json({ message: 'Unsupported admin action' }, 400);
    } catch (error) {
        if (error instanceof Response) return error;
        return json({ message: error instanceof Error ? error.message : 'Admin request failed' }, 500);
    }
}
