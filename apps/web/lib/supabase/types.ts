export type AppSystemRole = 'master_admin' | 'user';
export type TenantMembershipRole = 'owner' | 'admin' | 'manager' | 'recruiter' | 'viewer';
export type PermissionAction = 'create' | 'read' | 'update' | 'delete';

export interface PermissionModule {
    id: string;
    slug: string;
    name: string;
    description?: string | null;
    sortOrder: number;
}

export interface ModulePermission {
    module: PermissionModule;
    canCreate: boolean;
    canRead: boolean;
    canUpdate: boolean;
    canDelete: boolean;
}

export interface TenantMembership {
    tenantId: string;
    tenantName: string;
    tenantSlug: string;
    tenantStatus: string;
    membershipRole: TenantMembershipRole;
}

export interface AssignedTenantRole {
    id: string;
    slug: string;
    name: string;
    description?: string | null;
    basedOnTemplateId?: string | null;
    isCustom: boolean;
}

export interface TenantAuthorization {
    tenantId: string;
    membershipRole: TenantMembershipRole;
    assignedRole: AssignedTenantRole | null;
    permissions: ModulePermission[];
}

export interface SessionUser {
    id: string;
    uid: string;
    email: string;
    firstName: string;
    lastName: string;
    displayName?: string;
    systemRole: AppSystemRole;
    teamId?: string;
    teamName?: string;
    memberships: TenantMembership[];
    authorizations: TenantAuthorization[];
    createdAt?: string;
}
