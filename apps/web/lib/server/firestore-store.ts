import { randomId } from './auth';
import type { SessionUser } from '@/lib/supabase/types';
import { adminDelete, adminInsert, adminPatch, adminSelect, eq, order } from './tenant-api';
import { collectionToModuleSlug, requireModulePermission, requireTenantAccess } from './rbac';

interface Constraint {
    type: 'where' | 'orderBy' | 'limit';
    field?: string;
    op?: string;
    value?: unknown;
    direction?: 'asc' | 'desc';
    count?: number;
}

type AnyRecord = Record<string, unknown>;

interface SupabaseRecordRow {
    id: string;
    tenant_id: string;
    collection: string;
    data: AnyRecord;
    created_by: string | null;
    created_at: string;
    updated_at: string;
}

interface SupabaseTenantRow {
    id: string;
    slug: string;
    name: string;
    industry: string | null;
    description: string | null;
    is_discoverable: boolean;
    status: string;
    suspended_at: string | null;
    suspended_reason: string | null;
    created_by: string | null;
    created_at: string;
}

interface SupabaseUserRow {
    id: string;
    email: string;
    first_name: string;
    last_name: string;
    system_role: string;
    created_at: string;
    tenant_memberships?: Array<{
        tenant_id: string;
        role: string;
        tenants?: { name: string } | null;
    }>;
    tenant_user_roles?: Array<{
        tenant_id: string;
        tenant_roles?: { name: string; slug: string } | null;
    }>;
}

function normalizeDate(value: unknown): unknown {
    if (value instanceof Date) return value.toISOString();
    if (Array.isArray(value)) return value.map(normalizeDate);
    if (value && typeof value === 'object') {
        return Object.fromEntries(
            Object.entries(value as AnyRecord).map(([key, nested]) => [key, normalizeDate(nested)])
        );
    }
    return value;
}

function lastCollectionSegment(collection: string) {
    return collection.split('/').pop() || collection;
}

function stringValue(value: unknown) {
    return typeof value === 'string' ? value.trim() : '';
}

function normalizeAtsRecord(collection: string, data: AnyRecord) {
    const type = lastCollectionSegment(collection);
    const normalized = { ...data };

    if (type === 'jobs') {
        if (normalized.maxRate == null && normalized.billRateMax != null) normalized.maxRate = normalized.billRateMax;
        if (normalized.billRateMax == null && normalized.maxRate != null) normalized.billRateMax = normalized.maxRate;
    }

    if (type === 'vendors') {
        if (!normalized.contactPerson && normalized.contactName) normalized.contactPerson = normalized.contactName;
        if (!normalized.contactName && normalized.contactPerson) normalized.contactName = normalized.contactPerson;
        if (!normalized.email && normalized.contactEmail) normalized.email = normalized.contactEmail;
        if (!normalized.contactEmail && normalized.email) normalized.contactEmail = normalized.email;
        if (!normalized.address && normalized.streetAddress) normalized.address = normalized.streetAddress;
        if (!normalized.streetAddress && normalized.address) normalized.streetAddress = normalized.address;
    }

    if (type === 'clients') {
        if (!normalized.location && normalized.address) normalized.location = normalized.address;
        if (!normalized.address && normalized.location) normalized.address = normalized.location;
        if (!normalized.description && normalized.notes) normalized.description = normalized.notes;
    }

    if (type === 'projects') {
        if (normalized.value == null && normalized.budget != null) normalized.value = normalized.budget;
        if (normalized.budget == null && normalized.value != null) normalized.budget = normalized.value;
    }

    if (type === 'immigration') {
        if (!normalized.description && normalized.notes) normalized.description = normalized.notes;
        if (!normalized.notes && normalized.description) normalized.notes = normalized.description;
    }

    if (type === 'notes') {
        if (!normalized.text && normalized.content) normalized.text = normalized.content;
        if (!normalized.content && normalized.text) normalized.content = normalized.text;
        if (!normalized.userName && normalized.authorName) normalized.userName = normalized.authorName;
        if (!normalized.authorName && normalized.userName) normalized.authorName = normalized.userName;
        if (!normalized.createdAt && normalized.createAt) normalized.createdAt = normalized.createAt;
    }

    if (type === 'submissions') {
        if (!normalized.submittedAt && normalized.createdAt) normalized.submittedAt = normalized.createdAt;
        if (!normalized.createdAt && normalized.submittedAt) normalized.createdAt = normalized.submittedAt;
    }

    if (type === 'interviews') {
        if (!normalized.interviewType && normalized.mode) normalized.interviewType = normalized.mode;
        if (!normalized.mode && normalized.interviewType) normalized.mode = normalized.interviewType;
        if (!normalized.meetingLink && normalized.location) normalized.meetingLink = normalized.location;
    }

    if (type === 'candidates') {
        const firstName = stringValue(normalized.firstName);
        const lastName = stringValue(normalized.lastName);
        if (!normalized.fullName && (firstName || lastName)) {
            normalized.fullName = `${firstName} ${lastName}`.trim();
        }
    }

    return normalized;
}

function rowToRecord(row: SupabaseRecordRow, collection: string): AnyRecord & { id: string } {
    const data = normalizeAtsRecord(collection, row.data || {});
    return {
        id: row.id,
        ...data,
        createdAt: data.createdAt || row.created_at,
        updatedAt: data.updatedAt || row.updated_at,
    };
}

function getValue(item: AnyRecord, field?: string) {
    if (!field) return undefined;
    return field.split('.').reduce<unknown>((current, key) => {
        if (!current || typeof current !== 'object') return undefined;
        return (current as AnyRecord)[key];
    }, item);
}

function applyConstraints<T extends AnyRecord>(items: T[], constraints: Constraint[] = []) {
    let output = [...items];

    for (const constraint of constraints) {
        if (constraint.type === 'where') {
            output = output.filter((item) => {
                const actual = getValue(item, constraint.field);
                if (constraint.op === '==') return actual === constraint.value;
                if (constraint.op === '!=') return actual !== constraint.value;
                if (constraint.op === 'in' && Array.isArray(constraint.value)) {
                    return constraint.value.includes(actual);
                }
                return actual === constraint.value;
            });
        }

        if (constraint.type === 'orderBy') {
            const direction = constraint.direction === 'asc' ? 1 : -1;
            output.sort((a, b) => {
                const av = getValue(a, constraint.field);
                const bv = getValue(b, constraint.field);
                if (av == null && bv == null) return 0;
                if (av == null) return 1;
                if (bv == null) return -1;
                return String(av).localeCompare(String(bv)) * direction;
            });
        }

        if (constraint.type === 'limit' && constraint.count) {
            output = output.slice(0, constraint.count);
        }
    }

    return output;
}

function pathKind(path: string[]) {
    if (path[0] === 'users') return 'users';
    if (path[0] === 'teams' && path.length <= 2) return 'teams';
    if (path[0] === 'teams' && path.length >= 3) return 'records';
    return 'records';
}

function teamIdFromPath(path: string[]) {
    return path[0] === 'teams' ? path[1] : undefined;
}

function collectionFromPath(path: string[]) {
    if (path[0] === 'teams' && path.length >= 3) return path[2];
    return path[0];
}

function idFromPath(path: string[]) {
    if (path[0] === 'teams' && path.length >= 4) return path[3];
    if (path.length >= 2) return path[path.length - 1];
    return undefined;
}

function recordCollectionFromPath(path: string[]) {
    if (path[0] !== 'teams') return collectionFromPath(path);
    const rest = path.slice(2);
    const collectionSegments = rest.length % 2 === 0 ? rest.slice(0, -1) : rest;
    return collectionSegments.join('/');
}

function recordIdFromPath(path: string[]) {
    if (path[0] !== 'teams') return idFromPath(path);
    const rest = path.slice(2);
    return rest.length % 2 === 0 ? rest[rest.length - 1] : undefined;
}

function recordDocPath(path: string[], id: string) {
    if (path[0] !== 'teams') return path.length >= 2 ? [...path.slice(0, -1), id] : [...path, id];
    const rest = path.slice(2);
    return rest.length % 2 === 0 ? [...path.slice(0, -1), id] : [...path, id];
}

function mapUserRow(row: SupabaseUserRow) {
    const primaryMembership = row.tenant_memberships?.[0];
    const primaryRole = row.tenant_user_roles?.find((item) => item.tenant_id === primaryMembership?.tenant_id)?.tenant_roles;

    return {
        id: row.id,
        uid: row.id,
        email: row.email,
        firstName: row.first_name || '',
        lastName: row.last_name || '',
        role: primaryRole?.name || primaryMembership?.role || row.system_role || 'user',
        roleSlug: primaryRole?.slug || primaryMembership?.role || 'user',
        systemRole: row.system_role || 'user',
        teamId: primaryMembership?.tenant_id,
        teamName: primaryMembership?.tenants?.name || '',
        createdAt: row.created_at,
    };
}

async function listUsersForTenant(tenantId: string) {
    const path = `/rest/v1/profiles?select=id,email,first_name,last_name,system_role,created_at,tenant_memberships!inner(tenant_id,role,tenants(name)),tenant_user_roles(tenant_id,tenant_roles(name,slug))&${eq('tenant_memberships.tenant_id', tenantId)}`;
    return adminSelect<SupabaseUserRow[]>(path);
}

export async function listPath(user: SessionUser, path: string[], constraints: Constraint[] = []) {
    const kind = pathKind(path);

    if (kind === 'users') {
        let rows: SupabaseUserRow[] = [];
        if (user.systemRole === 'master_admin') {
            rows = await adminSelect<SupabaseUserRow[]>(
                '/rest/v1/profiles?select=id,email,first_name,last_name,system_role,created_at,tenant_memberships(tenant_id,role,tenants(name)),tenant_user_roles(tenant_id,tenant_roles(name,slug))'
            );
        } else if (user.teamId) {
            requireTenantAccess(user, user.teamId);
            rows = await listUsersForTenant(user.teamId);
        }

        return applyConstraints(rows.map(mapUserRow), constraints);
    }

    if (kind === 'teams') {
        const teamRows = await adminSelect<SupabaseTenantRow[]>(
            '/rest/v1/tenants?select=id,slug,name,industry,description,is_discoverable,status,suspended_at,suspended_reason,created_by,created_at'
        );

        const teams = teamRows
            .filter((row) => user.systemRole === 'master_admin' || user.memberships.some((membership: { tenantId: string }) => membership.tenantId === row.id) || (row.is_discoverable && row.status === 'active'))
            .map((row) => ({
                id: row.id,
                slug: row.slug,
                name: row.name,
                industry: row.industry,
                description: row.description,
                isDiscoverable: row.is_discoverable,
                status: row.status,
                suspendedAt: row.suspended_at,
                suspendedReason: row.suspended_reason,
                createdBy: row.created_by,
                createdAt: row.created_at,
            }));

        return applyConstraints(teams, constraints);
    }

    const teamId = teamIdFromPath(path);
    const collection = recordCollectionFromPath(path);
    requireTenantAccess(user, teamId);
    requireModulePermission(user, teamId!, collectionToModuleSlug(collection), 'read');

    const rows = await adminSelect<SupabaseRecordRow[]>(
        `/rest/v1/records?select=id,tenant_id,collection,data,created_by,created_at,updated_at&${eq('tenant_id', teamId!)}&${eq('collection', collection)}&${order('updated_at')}`
    );

    const items = rows.map((row) => rowToRecord(row, collection));
    return applyConstraints(items, constraints);
}

export async function getPath(user: SessionUser, path: string[]) {
    const kind = pathKind(path);
    const id = idFromPath(path);
    if (!id) return null;

    if (kind === 'users') {
        const rows = await adminSelect<SupabaseUserRow[]>(
            `/rest/v1/profiles?select=id,email,first_name,last_name,system_role,created_at,tenant_memberships(tenant_id,role,tenants(name)),tenant_user_roles(tenant_id,tenant_roles(name,slug))&${eq('id', id)}`
        );
        const row = rows[0];
        if (!row) return null;
        if (user.systemRole !== 'master_admin' && id !== user.id && user.teamId) {
            requireTenantAccess(user, user.teamId);
            const inSameTenant = row.tenant_memberships?.some((membership) => membership.tenant_id === user.teamId);
            if (!inSameTenant) {
                throw new Response(JSON.stringify({ message: 'You do not have permission to view this user' }), {
                    status: 403,
                    headers: { 'content-type': 'application/json' },
                });
            }
        }
        return mapUserRow(row);
    }

    if (kind === 'teams') {
        const rows = await adminSelect<SupabaseTenantRow[]>(
            `/rest/v1/tenants?select=id,slug,name,industry,description,is_discoverable,status,suspended_at,suspended_reason,created_by,created_at&${eq('id', id)}`
        );
        const row = rows[0];
        if (!row) return null;
        requireTenantAccess(user, row.id);
        return {
            id: row.id,
            slug: row.slug,
            name: row.name,
            industry: row.industry,
            description: row.description,
            isDiscoverable: row.is_discoverable,
            status: row.status,
            suspendedAt: row.suspended_at,
            suspendedReason: row.suspended_reason,
            createdBy: row.created_by,
            createdAt: row.created_at,
        };
    }

    const teamId = teamIdFromPath(path);
    const collection = recordCollectionFromPath(path);
    const recordId = recordIdFromPath(path);
    if (!teamId || !recordId) return null;

    requireTenantAccess(user, teamId);
    requireModulePermission(user, teamId, collectionToModuleSlug(collection), 'read');

    const rows = await adminSelect<SupabaseRecordRow[]>(
        `/rest/v1/records?select=id,tenant_id,collection,data,created_by,created_at,updated_at&${eq('tenant_id', teamId)}&${eq('collection', collection)}&${eq('id', recordId)}`
    );

    return rows[0] ? rowToRecord(rows[0], collection) : null;
}

export async function setPath(user: SessionUser, path: string[], data: AnyRecord, providedId?: string) {
    const kind = pathKind(path);
    const collection = kind === 'records' ? recordCollectionFromPath(path) : collectionFromPath(path);
    const normalized = normalizeAtsRecord(collection, normalizeDate(data) as AnyRecord);
    const id = providedId || (kind === 'records' ? recordIdFromPath(path) : idFromPath(path)) || randomId();

    if (kind === 'records') {
        const teamId = teamIdFromPath(path);
        if (!teamId) return null;
        requireTenantAccess(user, teamId);
        requireModulePermission(user, teamId, collectionToModuleSlug(collection), 'create');

        const rows = await adminInsert<SupabaseRecordRow[]>(
            '/rest/v1/records',
            {
                id,
                tenant_id: teamId,
                collection,
                data: normalized,
                created_by: user.id,
            },
            'resolution=merge-duplicates,return=representation'
        );

        return rows[0] ? rowToRecord(rows[0], collection) : getPath(user, recordDocPath(path, id));
    }

    return null;
}

export async function updatePath(user: SessionUser, path: string[], data: AnyRecord) {
    const existing = await getPath(user, path);
    if (!existing) return null;

    const kind = pathKind(path);
    if (kind !== 'records') return null;

    const teamId = teamIdFromPath(path);
    const collection = recordCollectionFromPath(path);
    const recordId = recordIdFromPath(path);
    if (!teamId || !recordId) return null;

    requireTenantAccess(user, teamId);
    requireModulePermission(user, teamId, collectionToModuleSlug(collection), 'update');

    const merged = normalizeAtsRecord(collection, normalizeDate({ ...existing, ...data }) as AnyRecord);
    const rows = await adminPatch<SupabaseRecordRow[]>(
        `/rest/v1/records?${eq('tenant_id', teamId)}&${eq('collection', collection)}&${eq('id', recordId)}`,
        {
            data: merged,
            updated_at: new Date().toISOString(),
        }
    );

    return rows[0] ? rowToRecord(rows[0], collection) : null;
}

export async function deletePath(user: SessionUser, path: string[]) {
    const kind = pathKind(path);
    const id = idFromPath(path);
    if (!id || kind !== 'records') return false;

    const teamId = teamIdFromPath(path);
    const collection = recordCollectionFromPath(path);
    const recordId = recordIdFromPath(path);
    if (!teamId || !recordId) return false;

    requireTenantAccess(user, teamId);
    requireModulePermission(user, teamId, collectionToModuleSlug(collection), 'delete');

    await adminDelete(`/rest/v1/records?${eq('tenant_id', teamId)}&${eq('collection', collection)}&${eq('id', recordId)}`);
    return true;
}
