'use client';

import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/lib/firebase/AuthContext';
import { canAccessModule } from '@/lib/authorization';
import { Button } from '@/components/ui/button';

interface AdminUser {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
    systemRole: string;
    memberships: Array<{ tenant_id: string; role: string; tenants?: { name: string } | null }>;
    assignedRoles: Array<{ tenantId: string; roleId?: string; slug?: string; name?: string }>;
}

interface ModuleOption {
    id: string;
    slug: string;
    name: string;
    description?: string | null;
}

interface TenantRole {
    id: string;
    slug: string;
    name: string;
    description?: string | null;
    is_custom?: boolean;
    tenant_role_permissions?: Array<{
        can_create: boolean;
        can_read: boolean;
        can_update: boolean;
        can_delete: boolean;
        permission_modules?: ModuleOption | null;
    }>;
}

interface RoleDraftPermission {
    moduleId: string;
    moduleName: string;
    moduleSlug: string;
    canCreate: boolean;
    canRead: boolean;
    canUpdate: boolean;
    canDelete: boolean;
}

function apiRequest<T>(body: Record<string, unknown>) {
    const token = window.localStorage.getItem('token') || '';
    return fetch('/api/admin/rbac', {
        method: 'POST',
        headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body),
    }).then(async (response) => {
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
            throw new Error(data.message || 'Request failed');
        }
        return data as T;
    });
}

function permissionDrafts(modules: ModuleOption[], role?: TenantRole | null): RoleDraftPermission[] {
    return modules.map((module) => {
        const existing = role?.tenant_role_permissions?.find((permission) => permission.permission_modules?.id === module.id);
        return {
            moduleId: module.id,
            moduleName: module.name,
            moduleSlug: module.slug,
            canCreate: existing?.can_create || false,
            canRead: existing?.can_read || false,
            canUpdate: existing?.can_update || false,
            canDelete: existing?.can_delete || false,
        };
    });
}

export default function SettingsPage() {
    const { userData, refreshSession } = useAuth();
    const tenantId = userData?.teamId || '';
    const membership = useMemo(() => userData?.memberships.find((item) => item.tenantId === tenantId) || null, [tenantId, userData]);
    const canManageUsers = canAccessModule(userData, 'users', 'read');
    const canManageRoles = canAccessModule(userData, 'roles', 'read');

    const [activeTab, setActiveTab] = useState<'general' | 'users' | 'roles'>('general');
    const [notice, setNotice] = useState('');
    const [users, setUsers] = useState<AdminUser[]>([]);
    const [roles, setRoles] = useState<TenantRole[]>([]);
    const [modules, setModules] = useState<ModuleOption[]>([]);
    const [loadingUsers, setLoadingUsers] = useState(false);
    const [loadingRoles, setLoadingRoles] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [editingRoleId, setEditingRoleId] = useState<string | null>(null);
    const [roleName, setRoleName] = useState('');
    const [roleDescription, setRoleDescription] = useState('');
    const [rolePermissions, setRolePermissions] = useState<RoleDraftPermission[]>([]);
    const [newUser, setNewUser] = useState({
        firstName: '',
        lastName: '',
        email: '',
        password: '',
        membershipRole: 'viewer',
        roleId: '',
    });

    const loadUsers = async () => {
        if (!tenantId || !canManageUsers) return;
        setLoadingUsers(true);
        try {
            const data = await apiRequest<{ users: AdminUser[] }>({ action: 'listUsers', tenantId });
            setUsers(data.users);
        } catch (error) {
            setNotice(error instanceof Error ? error.message : 'Failed to load organization users');
        } finally {
            setLoadingUsers(false);
        }
    };

    const loadRoles = async () => {
        if (!tenantId || !canManageRoles) return;
        setLoadingRoles(true);
        try {
            const data = await apiRequest<{ roles: TenantRole[]; modules: ModuleOption[] }>({ action: 'listTenantRoles', tenantId });
            setRoles(data.roles);
            setModules(data.modules);
            setRolePermissions((current) => current.length > 0 ? current : permissionDrafts(data.modules));
        } catch (error) {
            setNotice(error instanceof Error ? error.message : 'Failed to load tenant roles');
        } finally {
            setLoadingRoles(false);
        }
    };

    useEffect(() => {
        if (activeTab === 'users') {
            void loadUsers();
            if (canManageRoles && roles.length === 0) {
                void loadRoles();
            }
        }
        if (activeTab === 'roles') {
            void loadRoles();
        }
    }, [activeTab, tenantId, canManageRoles, roles.length]);

    const resetRoleForm = () => {
        setEditingRoleId(null);
        setRoleName('');
        setRoleDescription('');
        setRolePermissions(permissionDrafts(modules));
    };

    const startEditRole = (role: TenantRole) => {
        setEditingRoleId(role.id);
        setRoleName(role.name);
        setRoleDescription(role.description || '');
        setRolePermissions(permissionDrafts(modules, role));
        setActiveTab('roles');
    };

    const handleCreateUser = async () => {
        if (!tenantId) return;
        setSubmitting(true);
        setNotice('');
        try {
            await apiRequest({
                action: 'createUser',
                tenantId,
                ...newUser,
            });
            setNewUser({
                firstName: '',
                lastName: '',
                email: '',
                password: '',
                membershipRole: 'viewer',
                roleId: '',
            });
            await loadUsers();
            await refreshSession();
            setNotice('User created successfully.');
        } catch (error) {
            setNotice(error instanceof Error ? error.message : 'Unable to create user');
        } finally {
            setSubmitting(false);
        }
    };

    const handleAssignRole = async (userId: string, roleId: string) => {
        if (!tenantId || !roleId) return;
        try {
            await apiRequest({ action: 'assignUserRole', tenantId, userId, roleId });
            await loadUsers();
            setNotice('Role assignment updated.');
        } catch (error) {
            setNotice(error instanceof Error ? error.message : 'Unable to update role assignment');
        }
    };

    const handleResetPassword = async (userId: string) => {
        const password = window.prompt('Enter a new temporary password for this user');
        if (!password || !tenantId) return;
        try {
            await apiRequest({ action: 'resetUserPassword', tenantId, userId, password });
            setNotice('Password reset completed.');
        } catch (error) {
            setNotice(error instanceof Error ? error.message : 'Unable to reset password');
        }
    };

    const handleSaveRole = async () => {
        if (!tenantId || !roleName.trim()) return;
        setSubmitting(true);
        setNotice('');
        try {
            const payload = {
                tenantId,
                name: roleName,
                description: roleDescription,
                permissions: rolePermissions,
            };

            if (editingRoleId) {
                await apiRequest({ action: 'updateTenantRole', roleId: editingRoleId, ...payload });
                setNotice('Role updated successfully.');
            } else {
                await apiRequest({ action: 'createTenantRole', ...payload });
                setNotice('Role created successfully.');
            }

            resetRoleForm();
            await loadRoles();
        } catch (error) {
            setNotice(error instanceof Error ? error.message : 'Unable to save role');
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="container p-6 max-w-6xl">
            <div className="mb-8 flex items-start justify-between gap-6">
                <div>
                    <h1 className="text-3xl font-bold text-gray-900">Organization Settings</h1>
                    <p className="mt-2 text-sm text-gray-500">Manage your organization, users, and custom roles from one place.</p>
                </div>
                <div className="rounded-xl border bg-white px-4 py-3 text-sm shadow-sm">
                    <div className="font-semibold text-gray-900">{membership?.tenantName || 'Organization'}</div>
                    <div className="text-gray-500">Membership: {membership?.membershipRole || 'viewer'}</div>
                    <div className="text-gray-500">Assigned role: {userData?.authorizations.find((item) => item.tenantId === tenantId)?.assignedRole?.name || 'None'}</div>
                </div>
            </div>

            {notice && (
                <div className="mb-6 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                    {notice}
                </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
                <div className="md:col-span-3">
                    <div className="border rounded-xl bg-white shadow-sm overflow-hidden">
                        <button
                            onClick={() => setActiveTab('general')}
                            className={`w-full px-4 py-3 text-left text-sm font-medium ${activeTab === 'general' ? 'bg-primary/5 text-primary border-l-4 border-primary' : 'hover:bg-gray-50 border-l-4 border-transparent'}`}
                        >
                            General
                        </button>
                        {canManageUsers && (
                            <button
                                onClick={() => setActiveTab('users')}
                                className={`w-full px-4 py-3 text-left text-sm font-medium ${activeTab === 'users' ? 'bg-primary/5 text-primary border-l-4 border-primary' : 'hover:bg-gray-50 border-l-4 border-transparent'}`}
                            >
                                User Management
                            </button>
                        )}
                        {canManageRoles && (
                            <button
                                onClick={() => setActiveTab('roles')}
                                className={`w-full px-4 py-3 text-left text-sm font-medium ${activeTab === 'roles' ? 'bg-primary/5 text-primary border-l-4 border-primary' : 'hover:bg-gray-50 border-l-4 border-transparent'}`}
                            >
                                Roles & Permissions
                            </button>
                        )}
                    </div>
                </div>

                <div className="md:col-span-9">
                    <div className="rounded-xl border bg-white p-6 shadow-sm">
                        {activeTab === 'general' && (
                            <div className="space-y-4">
                                <h2 className="text-xl font-semibold text-gray-900">General</h2>
                                <div className="grid gap-4 md:grid-cols-2">
                                    <div className="rounded-lg border p-4">
                                        <div className="text-sm text-gray-500">Organization</div>
                                        <div className="mt-1 font-medium text-gray-900">{membership?.tenantName || '-'}</div>
                                    </div>
                                    <div className="rounded-lg border p-4">
                                        <div className="text-sm text-gray-500">Organization ID</div>
                                        <div className="mt-1 font-mono text-sm text-gray-900">{tenantId || '-'}</div>
                                    </div>
                                    <div className="rounded-lg border p-4">
                                        <div className="text-sm text-gray-500">Signed-in user</div>
                                        <div className="mt-1 font-medium text-gray-900">{userData?.firstName} {userData?.lastName}</div>
                                        <div className="text-sm text-gray-500">{userData?.email}</div>
                                    </div>
                                    <div className="rounded-lg border p-4">
                                        <div className="text-sm text-gray-500">Active permissions</div>
                                        <div className="mt-1 text-sm text-gray-900">
                                            {(userData?.authorizations.find((item) => item.tenantId === tenantId)?.permissions || [])
                                                .filter((permission) => permission.canRead || permission.canCreate || permission.canUpdate || permission.canDelete)
                                                .map((permission) => permission.module.name)
                                                .join(', ') || 'None'}
                                        </div>
                                    </div>
                                </div>
                            </div>
                        )}

                        {activeTab === 'users' && canManageUsers && (
                            <div className="space-y-6">
                                <div className="flex items-center justify-between">
                                    <h2 className="text-xl font-semibold text-gray-900">User Management</h2>
                                    <Button onClick={() => void loadUsers()} disabled={loadingUsers}>Refresh</Button>
                                </div>

                                <div className="grid gap-3 rounded-xl border p-4 md:grid-cols-2">
                                    <input className="rounded-lg border px-3 py-2" placeholder="First name" value={newUser.firstName} onChange={(event) => setNewUser((current) => ({ ...current, firstName: event.target.value }))} />
                                    <input className="rounded-lg border px-3 py-2" placeholder="Last name" value={newUser.lastName} onChange={(event) => setNewUser((current) => ({ ...current, lastName: event.target.value }))} />
                                    <input className="rounded-lg border px-3 py-2" placeholder="Email" value={newUser.email} onChange={(event) => setNewUser((current) => ({ ...current, email: event.target.value }))} />
                                    <input className="rounded-lg border px-3 py-2" placeholder="Temporary password" value={newUser.password} onChange={(event) => setNewUser((current) => ({ ...current, password: event.target.value }))} />
                                    <select className="rounded-lg border px-3 py-2" value={newUser.membershipRole} onChange={(event) => setNewUser((current) => ({ ...current, membershipRole: event.target.value }))}>
                                        <option value="viewer">Viewer membership</option>
                                        <option value="recruiter">Recruiter membership</option>
                                        <option value="manager">Manager membership</option>
                                        <option value="admin">Organization admin membership</option>
                                    </select>
                                    <select className="rounded-lg border px-3 py-2" value={newUser.roleId} onChange={(event) => setNewUser((current) => ({ ...current, roleId: event.target.value }))}>
                                        <option value="">Choose role</option>
                                        {roles.map((role) => (
                                            <option key={role.id} value={role.id}>{role.name}</option>
                                        ))}
                                    </select>
                                    <div className="md:col-span-2">
                                        <Button onClick={() => void handleCreateUser()} disabled={submitting || !newUser.email || !newUser.password}>
                                            Create User
                                        </Button>
                                    </div>
                                </div>

                                <div className="space-y-3">
                                    {loadingUsers && <div className="text-sm text-gray-500">Loading organization users...</div>}
                                    {!loadingUsers && users.map((entry) => {
                                        const assignedRole = entry.assignedRoles.find((role) => role.tenantId === tenantId);
                                        return (
                                            <div key={entry.id} className="rounded-xl border p-4">
                                                <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                                                    <div>
                                                        <div className="font-medium text-gray-900">{entry.firstName} {entry.lastName}</div>
                                                        <div className="text-sm text-gray-500">{entry.email}</div>
                                                        <div className="mt-1 text-xs text-gray-500">
                                                            Membership: {entry.memberships.find((membershipItem) => membershipItem.tenant_id === tenantId)?.role || '-'}
                                                        </div>
                                                    </div>
                                                    <div className="flex flex-col gap-2 md:items-end">
                                                        <select
                                                            className="rounded-lg border px-3 py-2 text-sm"
                                                            value={assignedRole?.roleId || ''}
                                                            onChange={(event) => void handleAssignRole(entry.id, event.target.value)}
                                                        >
                                                            <option value="">Select role</option>
                                                            {roles.map((role) => (
                                                                <option key={role.id} value={role.id}>{role.name}</option>
                                                            ))}
                                                        </select>
                                                        <Button variant="outline" onClick={() => handleResetPassword(entry.id)}>
                                                            Reset Password
                                                        </Button>
                                                    </div>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        )}

                        {activeTab === 'roles' && canManageRoles && (
                            <div className="space-y-6">
                                <div className="flex items-center justify-between">
                                    <h2 className="text-xl font-semibold text-gray-900">Roles & Permissions</h2>
                                    <Button variant="outline" onClick={resetRoleForm}>New Role</Button>
                                </div>

                                <div className="grid gap-4 rounded-xl border p-4">
                                    <div className="grid gap-3 md:grid-cols-2">
                                        <input className="rounded-lg border px-3 py-2" placeholder="Role name" value={roleName} onChange={(event) => setRoleName(event.target.value)} />
                                        <input className="rounded-lg border px-3 py-2" placeholder="Description" value={roleDescription} onChange={(event) => setRoleDescription(event.target.value)} />
                                    </div>

                                    <div className="overflow-x-auto rounded-lg border">
                                        <table className="w-full text-sm">
                                            <thead className="bg-gray-50">
                                                <tr>
                                                    <th className="px-4 py-3 text-left">Module</th>
                                                    <th className="px-4 py-3 text-left">Create</th>
                                                    <th className="px-4 py-3 text-left">Read</th>
                                                    <th className="px-4 py-3 text-left">Update</th>
                                                    <th className="px-4 py-3 text-left">Delete</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {rolePermissions.map((permission, index) => (
                                                    <tr key={permission.moduleId} className="border-t">
                                                        <td className="px-4 py-3 font-medium text-gray-900">{permission.moduleName}</td>
                                                        {(['canCreate', 'canRead', 'canUpdate', 'canDelete'] as const).map((field) => (
                                                            <td key={field} className="px-4 py-3">
                                                                <input
                                                                    type="checkbox"
                                                                    checked={permission[field]}
                                                                    onChange={(event) => setRolePermissions((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, [field]: event.target.checked } : item))}
                                                                />
                                                            </td>
                                                        ))}
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>

                                    <Button onClick={() => void handleSaveRole()} disabled={submitting || !roleName.trim()}>
                                        {editingRoleId ? 'Update Role' : 'Create Role'}
                                    </Button>
                                </div>

                                <div className="space-y-3">
                                    {loadingRoles && <div className="text-sm text-gray-500">Loading tenant roles...</div>}
                                    {!loadingRoles && roles.map((role) => (
                                        <div key={role.id} className="rounded-xl border p-4">
                                            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                                                <div>
                                                    <div className="font-medium text-gray-900">{role.name}</div>
                                                    <div className="text-sm text-gray-500">{role.description || 'No description'}</div>
                                                    <div className="mt-2 text-xs text-gray-500">
                                                        {(role.tenant_role_permissions || [])
                                                            .filter((permission) => permission.can_read || permission.can_create || permission.can_update || permission.can_delete)
                                                            .map((permission) => {
                                                                const actions = [
                                                                    permission.can_create && 'C',
                                                                    permission.can_read && 'R',
                                                                    permission.can_update && 'U',
                                                                    permission.can_delete && 'D',
                                                                ].filter(Boolean).join('/');
                                                                return `${permission.permission_modules?.name || 'Module'} (${actions})`;
                                                            })
                                                            .join(', ')}
                                                    </div>
                                                </div>
                                                <Button variant="outline" onClick={() => startEditRole(role)}>Edit</Button>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}
