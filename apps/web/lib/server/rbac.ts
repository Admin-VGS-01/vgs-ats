import type { PermissionAction, SessionUser } from '@/lib/supabase/types';
import type { ModuleSlug } from '@/lib/authorization';
import { findModulePermission, findTenantAuthorization } from '@/lib/authorization';

function forbidden(message: string) {
    throw new Response(JSON.stringify({ message }), {
        status: 403,
        headers: { 'content-type': 'application/json' },
    });
}

export function collectionToModuleSlug(collection: string) {
    return collection.split('/')[0] as ModuleSlug;
}

export function requireTenantAccess(user: SessionUser, tenantId?: string | null) {
    if (!tenantId) {
        forbidden('Organization is required');
    }

    if (user.systemRole === 'master_admin') {
        return findTenantAuthorization(user, tenantId) || null;
    }

    const authorization = findTenantAuthorization(user, tenantId);
    if (!authorization) {
        forbidden('You do not have access to this organization');
    }

    return authorization;
}

export function requireModulePermission(
    user: SessionUser,
    tenantId: string,
    moduleSlug: ModuleSlug,
    action: PermissionAction
) {
    if (user.systemRole === 'master_admin') return;

    const authorization = requireTenantAccess(user, tenantId);
    const permission = findModulePermission(authorization, moduleSlug);
    if (!permission) {
        forbidden(`You do not have access to ${moduleSlug}`);
    }
    const resolvedPermission = permission as NonNullable<typeof permission>;

    const allowed =
        action === 'create' ? resolvedPermission.canCreate :
        action === 'read' ? resolvedPermission.canRead :
        action === 'update' ? resolvedPermission.canUpdate :
        resolvedPermission.canDelete;

    if (!allowed) {
        forbidden(`You do not have permission to ${action} ${moduleSlug}`);
    }
}

export function requireTenantAdmin(user: SessionUser, tenantId: string) {
    if (user.systemRole === 'master_admin') return;
    const authorization = requireTenantAccess(user, tenantId);
    if (!authorization) {
        forbidden('You do not have permission to manage this organization');
    }
    const resolvedAuthorization = authorization as NonNullable<typeof authorization>;
    if (!['owner', 'admin'].includes(resolvedAuthorization.membershipRole)) {
        forbidden('You do not have permission to manage this organization');
    }
}
