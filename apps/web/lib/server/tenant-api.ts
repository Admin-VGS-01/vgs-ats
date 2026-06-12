import { readJson, supabaseAdminFetch } from '@/lib/server/supabase';

type JsonRecord = Record<string, unknown>;

function encode(value: string) {
    return encodeURIComponent(value);
}

export async function adminSelect<T>(path: string) {
    return readJson<T>(await supabaseAdminFetch(path));
}

export async function adminInsert<T>(path: string, payload: JsonRecord | JsonRecord[], prefer = 'return=representation') {
    return readJson<T>(
        await supabaseAdminFetch(path, {
            method: 'POST',
            headers: {
                Prefer: prefer,
            },
            body: JSON.stringify(payload),
        })
    );
}

export async function adminPatch<T>(path: string, payload: JsonRecord, prefer = 'return=representation') {
    return readJson<T>(
        await supabaseAdminFetch(path, {
            method: 'PATCH',
            headers: {
                Prefer: prefer,
            },
            body: JSON.stringify(payload),
        })
    );
}

export async function adminDelete(path: string) {
    return readJson<unknown>(
        await supabaseAdminFetch(path, {
            method: 'DELETE',
            headers: {
                Prefer: 'return=representation',
            },
        })
    );
}

export function eq(column: string, value: string) {
    return `${column}=eq.${encode(value)}`;
}

export function order(column: string, ascending = false) {
    return `order=${column}.${ascending ? 'asc' : 'desc'}`;
}

export function slugify(value: string) {
    return value
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 64);
}

interface TemplateRow {
    id: string;
    slug: string;
    name: string;
    description: string | null;
    role_template_permissions?: Array<{
        can_create: boolean;
        can_read: boolean;
        can_update: boolean;
        can_delete: boolean;
        module_id: string;
    }>;
}

export async function createTenantSettings(tenantId: string) {
    await adminInsert('/rest/v1/tenant_settings', { tenant_id: tenantId, data: {} }, 'resolution=merge-duplicates,return=minimal');
}

export async function provisionTenantRoles(tenantId: string, createdBy: string) {
    const templates = await adminSelect<TemplateRow[]>(
        '/rest/v1/role_templates?select=id,slug,name,description,role_template_permissions(module_id,can_create,can_read,can_update,can_delete)&is_active=eq.true'
    );

    const roles = await adminInsert<Array<{ id: string; slug: string }>>(
        '/rest/v1/tenant_roles',
        templates.map((template) => ({
            tenant_id: tenantId,
            slug: template.slug,
            name: template.name,
            description: template.description,
            based_on_template_id: template.id,
            is_custom: false,
            created_by: createdBy,
        }))
    );

    const roleBySlug = new Map(roles.map((role) => [role.slug, role.id]));
    const permissionRows = templates.flatMap((template) =>
        (template.role_template_permissions || []).map((permission) => ({
            role_id: roleBySlug.get(template.slug),
            module_id: permission.module_id,
            can_create: permission.can_create,
            can_read: permission.can_read,
            can_update: permission.can_update,
            can_delete: permission.can_delete,
        }))
    ).filter((row) => row.role_id);

    if (permissionRows.length > 0) {
        await adminInsert('/rest/v1/tenant_role_permissions', permissionRows as JsonRecord[], 'resolution=merge-duplicates,return=minimal');
    }

    return roles;
}

export async function assignTenantRole(tenantId: string, userId: string, roleId: string, assignedBy: string) {
    await adminInsert(
        '/rest/v1/tenant_user_roles',
        {
            tenant_id: tenantId,
            user_id: userId,
            role_id: roleId,
            assigned_by: assignedBy,
        },
        'resolution=merge-duplicates,return=minimal'
    );
}
