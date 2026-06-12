import type {
    ModulePermission,
    PermissionAction,
    SessionUser,
    TenantAuthorization,
} from '@/lib/supabase/types';

export type ModuleSlug =
    | 'dashboard'
    | 'candidates'
    | 'jobs'
    | 'submissions'
    | 'interviews'
    | 'clients'
    | 'vendors'
    | 'talent-bench'
    | 'projects'
    | 'onboarding'
    | 'immigration'
    | 'timesheets'
    | 'invoices'
    | 'settings'
    | 'users'
    | 'roles'
    | 'organizations'
    | 'reports'
    | 'activities'
    | 'notes'
    | 'admin';

export interface NavigationModule {
    slug: ModuleSlug;
    label: string;
    href: string;
}

export const NAVIGATION_MODULES: NavigationModule[] = [
    { slug: 'dashboard', label: 'Dashboard', href: '/dashboard' },
    { slug: 'jobs', label: 'Jobs', href: '/jobs' },
    { slug: 'candidates', label: 'Candidates', href: '/candidates' },
    { slug: 'clients', label: 'Clients', href: '/clients' },
    { slug: 'talent-bench', label: 'Talent Bench', href: '/talent-bench' },
    { slug: 'vendors', label: 'Vendors', href: '/vendors' },
    { slug: 'projects', label: 'Placements', href: '/projects' },
    { slug: 'onboarding', label: 'Onboarding', href: '/onboarding' },
    { slug: 'immigration', label: 'Immigration', href: '/immigration' },
    { slug: 'timesheets', label: 'Timesheets', href: '/timesheets' },
    { slug: 'invoices', label: 'Invoices', href: '/invoices' },
    { slug: 'submissions', label: 'Submissions', href: '/submissions' },
    { slug: 'interviews', label: 'Interviews', href: '/interviews' },
    { slug: 'settings', label: 'Settings', href: '/settings' },
];

export function findTenantAuthorization(user: SessionUser | null | undefined, tenantId?: string | null) {
    if (!user) return null;
    const resolvedTenantId = tenantId || user.teamId;
    if (!resolvedTenantId) return null;
    return user.authorizations.find((authorization) => authorization.tenantId === resolvedTenantId) || null;
}

export function findModulePermission(
    authorization: TenantAuthorization | null | undefined,
    moduleSlug: ModuleSlug
): ModulePermission | null {
    if (!authorization) return null;
    return authorization.permissions.find((permission) => permission.module.slug === moduleSlug) || null;
}

export function canAccessModule(
    user: SessionUser | null | undefined,
    moduleSlug: ModuleSlug,
    action: PermissionAction = 'read',
    tenantId?: string | null
) {
    if (!user) return false;
    if (user.systemRole === 'master_admin') return true;

    const permission = findModulePermission(findTenantAuthorization(user, tenantId), moduleSlug);
    if (!permission) return false;

    if (action === 'create') return permission.canCreate;
    if (action === 'read') return permission.canRead;
    if (action === 'update') return permission.canUpdate;
    return permission.canDelete;
}

export function accessibleNavigation(user: SessionUser | null | undefined) {
    return NAVIGATION_MODULES.filter((item) => canAccessModule(user, item.slug, 'read'));
}

export function firstAccessibleRoute(user: SessionUser | null | undefined) {
    if (!user) return '/login';
    if (user.systemRole === 'master_admin') return '/admin';

    const accessible = accessibleNavigation(user);
    return accessible[0]?.href || '/dashboard';
}
