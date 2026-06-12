'use client';

import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';

interface OrganizationSummary {
    id: string;
    name: string;
    slug: string;
    industry?: string | null;
    description?: string | null;
    status: string;
    isDiscoverable: boolean;
    suspendedAt?: string | null;
    suspendedReason?: string | null;
    userCount: number;
    adminCount: number;
    recordCount: number;
}

interface AdminUser {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
    memberships: Array<{ tenant_id: string; role: string }>;
    assignedRoles: Array<{ tenantId: string; roleId?: string; name?: string }>;
}

interface ModuleOption {
    id: string;
    slug: string;
    name: string;
    description?: string | null;
}

interface RoleTemplate {
    id: string;
    slug: string;
    name: string;
    description?: string | null;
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

export default function MasterAdminPage() {
    const [organizations, setOrganizations] = useState<OrganizationSummary[]>([]);
    const [templates, setTemplates] = useState<RoleTemplate[]>([]);
    const [modules, setModules] = useState<ModuleOption[]>([]);
    const [users, setUsers] = useState<AdminUser[]>([]);
    const [selectedTenantId, setSelectedTenantId] = useState('');
    const [notice, setNotice] = useState('');
    const [loading, setLoading] = useState(true);
    const [submitting, setSubmitting] = useState(false);
    const [orgDraft, setOrgDraft] = useState({
        name: '',
        slug: '',
        industry: '',
        description: '',
        isDiscoverable: false,
    });
    const [orgAdminDraft, setOrgAdminDraft] = useState({
        firstName: '',
        lastName: '',
        email: '',
        password: '',
    });

    const selectedOrganization = useMemo(
        () => organizations.find((organization) => organization.id === selectedTenantId) || null,
        [organizations, selectedTenantId]
    );

    const loadOverview = async () => {
        setLoading(true);
        try {
            const [overview, templateData] = await Promise.all([
                apiRequest<{
                    organizations: OrganizationSummary[];
                    totalUsers: number;
                    totalRoleTemplates: number;
                    totalModules: number;
                }>({ action: 'listOverview' }),
                apiRequest<{ templates: RoleTemplate[]; modules: ModuleOption[] }>({ action: 'listRoleTemplates' }),
            ]);
            setOrganizations(overview.organizations);
            setTemplates(templateData.templates);
            setModules(templateData.modules);
            if (!selectedTenantId && overview.organizations[0]) {
                setSelectedTenantId(overview.organizations[0].id);
            }
        } catch (error) {
            setNotice(error instanceof Error ? error.message : 'Failed to load platform overview');
        } finally {
            setLoading(false);
        }
    };

    const loadTenantUsers = async (tenantId: string) => {
        if (!tenantId) return;
        try {
            const data = await apiRequest<{ users: AdminUser[] }>({ action: 'listUsers', tenantId });
            setUsers(data.users);
        } catch (error) {
            setNotice(error instanceof Error ? error.message : 'Failed to load organization users');
        }
    };

    useEffect(() => {
        void loadOverview();
    }, []);

    useEffect(() => {
        if (selectedTenantId) {
            void loadTenantUsers(selectedTenantId);
        }
    }, [selectedTenantId]);

    const handleCreateOrganization = async () => {
        setSubmitting(true);
        setNotice('');
        try {
            const data = await apiRequest<{ organization: OrganizationSummary }>({
                action: 'createOrganization',
                ...orgDraft,
            });
            setOrganizations((current) => [data.organization, ...current]);
            setSelectedTenantId(data.organization.id);
            setOrgDraft({
                name: '',
                slug: '',
                industry: '',
                description: '',
                isDiscoverable: false,
            });
            setNotice('Organization created successfully.');
        } catch (error) {
            setNotice(error instanceof Error ? error.message : 'Unable to create organization');
        } finally {
            setSubmitting(false);
        }
    };

    const handleSuspendToggle = async (organization: OrganizationSummary) => {
        try {
            await apiRequest({
                action: 'updateOrganization',
                tenantId: organization.id,
                name: organization.name,
                industry: organization.industry,
                description: organization.description,
                isDiscoverable: organization.isDiscoverable,
                status: organization.status === 'suspended' ? 'active' : 'suspended',
                suspendedReason: organization.status === 'suspended' ? null : 'Suspended by platform admin',
            });
            await loadOverview();
            setNotice(`Organization ${organization.status === 'suspended' ? 'reactivated' : 'suspended'} successfully.`);
        } catch (error) {
            setNotice(error instanceof Error ? error.message : 'Unable to update organization status');
        }
    };

    const handleCreateOrgAdmin = async () => {
        if (!selectedTenantId) return;
        setSubmitting(true);
        try {
            await apiRequest({
                action: 'createUser',
                tenantId: selectedTenantId,
                membershipRole: 'admin',
                roleId: '',
                ...orgAdminDraft,
            });
            setOrgAdminDraft({
                firstName: '',
                lastName: '',
                email: '',
                password: '',
            });
            await loadTenantUsers(selectedTenantId);
            setNotice('Organization user created. Assign an admin role from tenant settings if needed.');
        } catch (error) {
            setNotice(error instanceof Error ? error.message : 'Unable to create organization admin');
        } finally {
            setSubmitting(false);
        }
    };

    const handleResetPassword = async (userId: string) => {
        if (!selectedTenantId) return;
        const password = window.prompt('Enter the new password for this organization user');
        if (!password) return;
        try {
            await apiRequest({ action: 'resetUserPassword', tenantId: selectedTenantId, userId, password });
            setNotice('Password reset completed.');
        } catch (error) {
            setNotice(error instanceof Error ? error.message : 'Unable to reset password');
        }
    };

    if (loading) {
        return <div className="p-8 text-gray-500">Loading platform administration...</div>;
    }

    return (
        <div className="min-h-screen bg-[#FAFAFA] p-6">
            <div className="mx-auto max-w-7xl space-y-8">
                <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
                    <div>
                        <h1 className="text-3xl font-bold text-gray-900">Master Admin Console</h1>
                        <p className="mt-2 text-sm text-gray-500">Organizations, users, templates, usage, and platform control.</p>
                    </div>
                    <Button onClick={() => void loadOverview()}>Refresh Platform Data</Button>
                </div>

                {notice && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                        {notice}
                    </div>
                )}

                <div className="grid gap-6 lg:grid-cols-4">
                    <div className="rounded-xl border bg-white p-5 shadow-sm">
                        <div className="text-sm text-gray-500">Organizations</div>
                        <div className="mt-2 text-3xl font-bold text-gray-900">{organizations.length}</div>
                    </div>
                    <div className="rounded-xl border bg-white p-5 shadow-sm">
                        <div className="text-sm text-gray-500">Platform Users</div>
                        <div className="mt-2 text-3xl font-bold text-gray-900">{organizations.reduce((sum, item) => sum + item.userCount, 0)}</div>
                    </div>
                    <div className="rounded-xl border bg-white p-5 shadow-sm">
                        <div className="text-sm text-gray-500">Role Templates</div>
                        <div className="mt-2 text-3xl font-bold text-gray-900">{templates.length}</div>
                    </div>
                    <div className="rounded-xl border bg-white p-5 shadow-sm">
                        <div className="text-sm text-gray-500">Permission Modules</div>
                        <div className="mt-2 text-3xl font-bold text-gray-900">{modules.length}</div>
                    </div>
                </div>

                <div className="grid gap-6 lg:grid-cols-2">
                    <div className="rounded-xl border bg-white p-6 shadow-sm">
                        <h2 className="text-xl font-semibold text-gray-900">Create Organization</h2>
                        <div className="mt-4 grid gap-3 md:grid-cols-2">
                            <input className="rounded-lg border px-3 py-2" placeholder="Organization name" value={orgDraft.name} onChange={(event) => setOrgDraft((current) => ({ ...current, name: event.target.value }))} />
                            <input className="rounded-lg border px-3 py-2" placeholder="Slug" value={orgDraft.slug} onChange={(event) => setOrgDraft((current) => ({ ...current, slug: event.target.value }))} />
                            <input className="rounded-lg border px-3 py-2" placeholder="Industry" value={orgDraft.industry} onChange={(event) => setOrgDraft((current) => ({ ...current, industry: event.target.value }))} />
                            <label className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm text-gray-700">
                                <input type="checkbox" checked={orgDraft.isDiscoverable} onChange={(event) => setOrgDraft((current) => ({ ...current, isDiscoverable: event.target.checked }))} />
                                Discoverable in join flow
                            </label>
                            <textarea className="rounded-lg border px-3 py-2 md:col-span-2" placeholder="Description" value={orgDraft.description} onChange={(event) => setOrgDraft((current) => ({ ...current, description: event.target.value }))} />
                            <div className="md:col-span-2">
                                <Button onClick={() => void handleCreateOrganization()} disabled={submitting || !orgDraft.name.trim()}>
                                    Create Organization
                                </Button>
                            </div>
                        </div>
                    </div>

                    <div className="rounded-xl border bg-white p-6 shadow-sm">
                        <h2 className="text-xl font-semibold text-gray-900">Create Organization Admin</h2>
                        <div className="mt-4 grid gap-3 md:grid-cols-2">
                            <select className="rounded-lg border px-3 py-2 md:col-span-2" value={selectedTenantId} onChange={(event) => setSelectedTenantId(event.target.value)}>
                                <option value="">Choose organization</option>
                                {organizations.map((organization) => (
                                    <option key={organization.id} value={organization.id}>{organization.name}</option>
                                ))}
                            </select>
                            <input className="rounded-lg border px-3 py-2" placeholder="First name" value={orgAdminDraft.firstName} onChange={(event) => setOrgAdminDraft((current) => ({ ...current, firstName: event.target.value }))} />
                            <input className="rounded-lg border px-3 py-2" placeholder="Last name" value={orgAdminDraft.lastName} onChange={(event) => setOrgAdminDraft((current) => ({ ...current, lastName: event.target.value }))} />
                            <input className="rounded-lg border px-3 py-2" placeholder="Email" value={orgAdminDraft.email} onChange={(event) => setOrgAdminDraft((current) => ({ ...current, email: event.target.value }))} />
                            <input className="rounded-lg border px-3 py-2" placeholder="Temporary password" value={orgAdminDraft.password} onChange={(event) => setOrgAdminDraft((current) => ({ ...current, password: event.target.value }))} />
                            <div className="md:col-span-2">
                                <Button onClick={() => void handleCreateOrgAdmin()} disabled={submitting || !selectedTenantId || !orgAdminDraft.email || !orgAdminDraft.password}>
                                    Create Organization User
                                </Button>
                            </div>
                        </div>
                    </div>
                </div>

                <div className="grid gap-6 lg:grid-cols-[1.3fr,0.7fr]">
                    <div className="rounded-xl border bg-white p-6 shadow-sm">
                        <h2 className="text-xl font-semibold text-gray-900">Organizations</h2>
                        <div className="mt-4 space-y-3">
                            {organizations.map((organization) => (
                                <div key={organization.id} className="rounded-xl border p-4">
                                    <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                                        <div>
                                            <div className="font-medium text-gray-900">{organization.name}</div>
                                            <div className="text-sm text-gray-500">{organization.slug} • {organization.industry || 'General'}</div>
                                            <div className="mt-2 text-xs text-gray-500">
                                                Users: {organization.userCount} • Admins: {organization.adminCount} • Records: {organization.recordCount}
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <span className={`rounded-full px-3 py-1 text-xs font-medium ${organization.status === 'suspended' ? 'bg-red-100 text-red-700' : 'bg-green-100 text-green-700'}`}>
                                                {organization.status}
                                            </span>
                                            <Button variant="outline" onClick={() => setSelectedTenantId(organization.id)}>Inspect</Button>
                                            <Button variant="outline" onClick={() => void handleSuspendToggle(organization)}>
                                                {organization.status === 'suspended' ? 'Reactivate' : 'Suspend'}
                                            </Button>
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>

                    <div className="rounded-xl border bg-white p-6 shadow-sm">
                        <h2 className="text-xl font-semibold text-gray-900">Role Templates</h2>
                        <div className="mt-4 space-y-3">
                            {templates.map((template) => (
                                <div key={template.id} className="rounded-lg border p-4">
                                    <div className="font-medium text-gray-900">{template.name}</div>
                                    <div className="text-sm text-gray-500">{template.description || 'No description'}</div>
                                    <div className="mt-2 text-xs text-gray-500">
                                        {(template.role_template_permissions || [])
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
                            ))}
                        </div>
                    </div>
                </div>

                {selectedOrganization && (
                    <div className="rounded-xl border bg-white p-6 shadow-sm">
                        <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
                            <div>
                                <h2 className="text-xl font-semibold text-gray-900">{selectedOrganization.name} Users</h2>
                                <p className="text-sm text-gray-500">Password resets and quick user inspection for the selected organization.</p>
                            </div>
                            <div className="text-sm text-gray-500">Status: {selectedOrganization.status}</div>
                        </div>

                        <div className="mt-4 space-y-3">
                            {users.map((entry) => (
                                <div key={entry.id} className="rounded-xl border p-4">
                                    <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                                        <div>
                                            <div className="font-medium text-gray-900">{entry.firstName} {entry.lastName}</div>
                                            <div className="text-sm text-gray-500">{entry.email}</div>
                                            <div className="mt-1 text-xs text-gray-500">
                                                Membership: {entry.memberships.find((membership) => membership.tenant_id === selectedOrganization.id)?.role || '-'}
                                                {' • '}
                                                Assigned role: {entry.assignedRoles.find((role) => role.tenantId === selectedOrganization.id)?.name || 'None'}
                                            </div>
                                        </div>
                                        <Button variant="outline" onClick={() => handleResetPassword(entry.id)}>Reset Password</Button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
