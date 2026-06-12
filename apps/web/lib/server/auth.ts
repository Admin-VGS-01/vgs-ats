import type { NextRequest } from 'next/server';
import type {
    AssignedTenantRole,
    ModulePermission,
    PermissionModule,
    SessionUser,
    TenantAuthorization,
    TenantMembership,
    TenantMembershipRole,
} from '@/lib/supabase/types';
import { readJson, supabaseAdminFetch, supabaseAnonFetch } from '@/lib/server/supabase';

type TeamRole = 'master_admin' | 'owner' | 'admin' | 'manager' | 'recruiter' | 'viewer' | 'user';
export type AuthenticatedSessionUser = SessionUser & { accessToken: string; role?: string };

interface SupabaseProfileRow {
    id: string;
    email: string;
    first_name: string;
    last_name: string;
    system_role: 'master_admin' | 'user';
    created_at: string;
}

interface MembershipRow {
    tenant_id: string;
    role: TenantMembershipRole;
    tenants?: {
        name: string;
        slug: string;
        status: string;
    } | null;
}

interface UserRoleRow {
    tenant_id: string;
    tenant_roles?: {
        id: string;
        slug: string;
        name: string;
        description: string | null;
        based_on_template_id: string | null;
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
                description: string | null;
                sort_order: number;
            } | null;
        }>;
    } | null;
}

function forbidden(message = 'Forbidden') {
    throw new Response(JSON.stringify({ message }), {
        status: 403,
        headers: { 'content-type': 'application/json' },
    });
}

function unauthorized(message = 'Unauthorized') {
    throw new Response(JSON.stringify({ message }), {
        status: 401,
        headers: { 'content-type': 'application/json' },
    });
}

function bearerToken(request: Request) {
    const authorization = request.headers.get('authorization') || '';
    return authorization.toLowerCase().startsWith('bearer ')
        ? authorization.slice(7)
        : null;
}

function mapPermission(moduleRow: NonNullable<NonNullable<UserRoleRow['tenant_roles']>['tenant_role_permissions']>[number]): ModulePermission | null {
    if (!moduleRow.permission_modules) return null;

    const permissionModule: PermissionModule = {
        id: moduleRow.permission_modules.id,
        slug: moduleRow.permission_modules.slug,
        name: moduleRow.permission_modules.name,
        description: moduleRow.permission_modules.description,
        sortOrder: moduleRow.permission_modules.sort_order,
    };

    return {
        module: permissionModule,
        canCreate: moduleRow.can_create,
        canRead: moduleRow.can_read,
        canUpdate: moduleRow.can_update,
        canDelete: moduleRow.can_delete,
    };
}

function mapAssignedRole(roleRow: NonNullable<UserRoleRow['tenant_roles']>): AssignedTenantRole {
    return {
        id: roleRow.id,
        slug: roleRow.slug,
        name: roleRow.name,
        description: roleRow.description,
        basedOnTemplateId: roleRow.based_on_template_id,
        isCustom: roleRow.is_custom,
    };
}

async function fetchUserContext(userId: string) {
    const [profiles, memberships, userRoles] = await Promise.all([
        readJson<SupabaseProfileRow[]>(
            await supabaseAdminFetch(`/rest/v1/profiles?id=eq.${userId}&select=id,email,first_name,last_name,system_role,created_at`)
        ),
        readJson<MembershipRow[]>(
            await supabaseAdminFetch(`/rest/v1/tenant_memberships?user_id=eq.${userId}&select=tenant_id,role,tenants(name,slug,status)`)
        ),
        readJson<UserRoleRow[]>(
            await supabaseAdminFetch(
                `/rest/v1/tenant_user_roles?user_id=eq.${userId}&select=tenant_id,tenant_roles(id,slug,name,description,based_on_template_id,is_custom,tenant_role_permissions(can_create,can_read,can_update,can_delete,permission_modules(id,slug,name,description,sort_order)))`
            )
        ),
    ]);

    const profile = profiles[0] || null;
    if (!profile) return null;

    const membershipMap = new Map<string, TenantMembership>();
    memberships.forEach((membership) => {
        membershipMap.set(membership.tenant_id, {
            tenantId: membership.tenant_id,
            tenantName: membership.tenants?.name || 'Organization',
            tenantSlug: membership.tenants?.slug || membership.tenant_id,
            tenantStatus: membership.tenants?.status || 'active',
            membershipRole: membership.role,
        });
    });

    const authorizationMap = new Map<string, TenantAuthorization>();
    userRoles.forEach((row) => {
        if (!row.tenant_roles) return;
        const membership = membershipMap.get(row.tenant_id);
        const permissions = (row.tenant_roles.tenant_role_permissions || [])
            .map(mapPermission)
            .filter((permission): permission is ModulePermission => Boolean(permission))
            .sort((left, right) => left.module.sortOrder - right.module.sortOrder);

        authorizationMap.set(row.tenant_id, {
            tenantId: row.tenant_id,
            membershipRole: membership?.membershipRole || 'viewer',
            assignedRole: mapAssignedRole(row.tenant_roles),
            permissions,
        });
    });

    const membershipList = Array.from(membershipMap.values());
    const fallbackMembership = membershipList[0];
    const primaryAuthorization = fallbackMembership ? authorizationMap.get(fallbackMembership.tenantId) : null;

    return {
        id: profile.id,
        uid: profile.id,
        email: profile.email,
        firstName: profile.first_name || '',
        lastName: profile.last_name || '',
        displayName: `${profile.first_name || ''} ${profile.last_name || ''}`.trim() || profile.email,
        systemRole: profile.system_role,
        teamId: fallbackMembership?.tenantId,
        teamName: fallbackMembership?.tenantName,
        memberships: membershipList,
        authorizations: membershipList.map((membership) => authorizationMap.get(membership.tenantId) || {
            tenantId: membership.tenantId,
            membershipRole: membership.membershipRole,
            assignedRole: null,
            permissions: [],
        }),
        createdAt: profile.created_at,
        primaryAuthorization,
    };
}

export function randomId(prefix = '') {
    return `${prefix}${crypto.randomUUID()}`;
}

export async function verifySupabaseAccessToken(accessToken?: string | null) {
    if (!accessToken) return null;

    const response = await supabaseAnonFetch('/auth/v1/user', {
        headers: {
            authorization: `Bearer ${accessToken}`,
        },
    });

    if (!response.ok) return null;
    const user = await readJson<{ id: string; email?: string }>(response);
    return {
        user,
        accessToken,
    };
}

export async function getSessionUser(userId: string): Promise<(SessionUser & { role?: string }) | null> {
    const context = await fetchUserContext(userId);
    if (!context) return null;

    const primaryAuthorization = context.primaryAuthorization;
    const primaryMembership = context.memberships[0];

    const sessionUser: SessionUser & { role?: string } = {
        id: context.id,
        uid: context.uid,
        email: context.email,
        firstName: context.firstName,
        lastName: context.lastName,
        displayName: context.displayName,
        systemRole: context.systemRole,
        teamId: primaryMembership?.tenantId,
        teamName: primaryMembership?.tenantName,
        memberships: context.memberships,
        authorizations: context.authorizations,
        createdAt: context.createdAt,
    };

    if (context.systemRole === 'master_admin') {
        sessionUser.role = 'master_admin';
    } else {
        sessionUser.role = primaryAuthorization?.assignedRole?.slug || primaryAuthorization?.membershipRole || 'user';
    }

    return sessionUser;
}

export async function requireUser(request: Request | NextRequest): Promise<AuthenticatedSessionUser> {
    const verified = await verifySupabaseAccessToken(bearerToken(request));
    if (!verified) {
        unauthorized();
    }
    const verifiedSession = verified as NonNullable<typeof verified>;

    const sessionUser = await getSessionUser(verifiedSession.user.id);
    if (!sessionUser) {
        unauthorized();
    }
    const resolvedSessionUser = sessionUser as NonNullable<typeof sessionUser>;

    return {
        ...resolvedSessionUser,
        accessToken: verifiedSession.accessToken,
    };
}

export function hasSystemRole(user: SessionUser, roles: TeamRole[]) {
    return roles.includes(user.systemRole as TeamRole);
}

export function hasTeamRole(user: SessionUser, teamId: string, roles: TeamRole[]) {
    if (user.systemRole === 'master_admin') return true;
    return user.memberships.some(
        (membership) => membership.tenantId === teamId && roles.includes(membership.membershipRole as TeamRole)
    );
}

export function requireSystemRole(user: SessionUser, roles: TeamRole[]) {
    if (!hasSystemRole(user, roles)) {
        forbidden('You do not have permission to access this area');
    }
}

export function requireTeamRole(user: SessionUser, teamId: string, roles: TeamRole[]) {
    if (!hasTeamRole(user, teamId, roles)) {
        forbidden('You do not have permission to manage this organization');
    }
}

export function getBearerToken(request: Request) {
    return bearerToken(request);
}
