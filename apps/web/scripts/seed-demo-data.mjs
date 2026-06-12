import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

function readEnvFile(filePath) {
  const content = fs.readFileSync(filePath, 'utf8');
  for (const line of content.split(/\r?\n/)) {
    if (!line || line.trim().startsWith('#')) continue;
    const index = line.indexOf('=');
    if (index === -1) continue;
    const key = line.slice(0, index).trim();
    const value = line.slice(index + 1).trim();
    if (key && !(key in process.env)) {
      process.env[key] = value;
    }
  }
}

const root = path.resolve(process.cwd());
readEnvFile(path.join(root, '.env.local'));

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE_ROLE = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SERVICE_ROLE) {
  throw new Error('Supabase environment variables are missing.');
}

function slugify(value) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

async function request(pathname, init = {}) {
  const response = await fetch(`${SUPABASE_URL}${pathname}`, {
    ...init,
    headers: {
      apikey: SERVICE_ROLE,
      authorization: `Bearer ${SERVICE_ROLE}`,
      'content-type': 'application/json',
      ...(init.headers || {}),
    },
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(data?.message || data?.error_description || data?.msg || `Supabase request failed for ${pathname}`);
  }
  return data;
}

async function getOne(pathname) {
  const rows = await request(pathname);
  return Array.isArray(rows) ? rows[0] || null : rows;
}

async function createUser(email, password, firstName, lastName) {
  const existing = await getOne(`/rest/v1/profiles?email=eq.${encodeURIComponent(email)}&select=id,email`);
  if (existing) return existing;

  const created = await request('/auth/v1/admin/users', {
    method: 'POST',
    body: JSON.stringify({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        first_name: firstName,
        last_name: lastName,
      },
    }),
  });

  return created.user || created;
}

async function upsertTenant(organization) {
  const existing = await getOne(`/rest/v1/tenants?slug=eq.${encodeURIComponent(organization.slug)}&select=id,slug,name`);
  if (existing) {
    await request(`/rest/v1/tenants?id=eq.${existing.id}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({
        name: organization.name,
        industry: organization.industry,
        description: organization.description,
        status: 'active',
        is_discoverable: false,
        suspended_at: null,
        suspended_reason: null,
      }),
    });
    return existing.id;
  }

  const rows = await request('/rest/v1/tenants', {
    method: 'POST',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify({
      id: crypto.randomUUID(),
      slug: organization.slug,
      name: organization.name,
      industry: organization.industry,
      description: organization.description,
      status: 'active',
      is_discoverable: false,
    }),
  });
  return rows[0].id;
}

async function ensureTenantSettings(tenantId) {
  await request('/rest/v1/tenant_settings', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ tenant_id: tenantId, data: {} }),
  });
}

async function ensureTenantRoles(tenantId, createdBy) {
  const existing = await request(`/rest/v1/tenant_roles?tenant_id=eq.${tenantId}&select=id,slug`);
  if (existing.length > 0) {
    return existing;
  }

  const templates = await request('/rest/v1/role_templates?select=id,slug,name,description,role_template_permissions(module_id,can_create,can_read,can_update,can_delete)&is_active=eq.true');
  const roles = await request('/rest/v1/tenant_roles', {
    method: 'POST',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify(templates.map((template) => ({
      tenant_id: tenantId,
      slug: template.slug,
      name: template.name,
      description: template.description,
      based_on_template_id: template.id,
      is_custom: false,
      created_by: createdBy,
    }))),
  });

  const bySlug = new Map(roles.map((role) => [role.slug, role.id]));
  const permissions = templates.flatMap((template) =>
    (template.role_template_permissions || []).map((permission) => ({
      role_id: bySlug.get(template.slug),
      module_id: permission.module_id,
      can_create: permission.can_create,
      can_read: permission.can_read,
      can_update: permission.can_update,
      can_delete: permission.can_delete,
    }))
  );

  if (permissions.length > 0) {
    await request('/rest/v1/tenant_role_permissions', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify(permissions),
    });
  }

  return roles;
}

async function ensureMembershipAndRole(tenantId, userId, membershipRole, roleSlug, assignedBy) {
  await request('/rest/v1/tenant_memberships', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({
      tenant_id: tenantId,
      user_id: userId,
      role: membershipRole,
    }),
  });

  const role = await getOne(`/rest/v1/tenant_roles?tenant_id=eq.${tenantId}&slug=eq.${roleSlug}&select=id`);
  if (!role) throw new Error(`Role ${roleSlug} was not provisioned for tenant ${tenantId}`);

  await request('/rest/v1/tenant_user_roles', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({
      tenant_id: tenantId,
      user_id: userId,
      role_id: role.id,
      assigned_by: assignedBy,
    }),
  });
}

async function clearTenantRecords(tenantId) {
  await request(`/rest/v1/records?tenant_id=eq.${tenantId}`, {
    method: 'DELETE',
    headers: { Prefer: 'return=minimal' },
  });
}

function record(collection, data) {
  return {
    id: crypto.randomUUID(),
    collection,
    data,
  };
}

async function seedTenantData(tenantId, createdBy, seedName) {
  const now = new Date();
  const iso = (days) => new Date(now.getTime() + days * 86400000).toISOString();

  const candidates = [
    record('candidates', {
      firstName: 'Ava',
      lastName: seedName === 'Acme Recruiting' ? 'Patel' : 'Brooks',
      email: `ava.${slugify(seedName)}@example.com`,
      phone: '555-101-2040',
      skills: ['Java', 'Spring Boot', 'AWS'],
      status: 'screening',
      createdAt: iso(-14),
      updatedAt: iso(-2),
    }),
    record('candidates', {
      firstName: 'Noah',
      lastName: seedName === 'Acme Recruiting' ? 'Garcia' : 'Hughes',
      email: `noah.${slugify(seedName)}@example.com`,
      phone: '555-301-1188',
      skills: ['React', 'TypeScript', 'GraphQL'],
      status: 'interviewing',
      createdAt: iso(-11),
      updatedAt: iso(-1),
    }),
    record('talent-bench', {
      firstName: 'Mia',
      lastName: seedName === 'Acme Recruiting' ? 'Chen' : 'Foster',
      email: `mia.bench.${slugify(seedName)}@example.com`,
      phone: '555-404-9988',
      skills: ['Bench Sales', 'Lead Generation'],
      status: 'available',
      createdAt: iso(-10),
      updatedAt: iso(-3),
    }),
  ];

  const clients = [
    record('clients', {
      name: `${seedName.split(' ')[0]} Health`,
      location: 'Dallas, TX',
      description: 'Enterprise healthcare staffing account.',
      createdAt: iso(-12),
      updatedAt: iso(-2),
    }),
  ];

  const vendors = [
    record('vendors', {
      name: `${seedName.split(' ')[0]} Vendor Partners`,
      contactPerson: 'Jordan Wells',
      email: `vendors@${slugify(seedName)}.demo`,
      address: 'Chicago, IL',
      createdAt: iso(-8),
      updatedAt: iso(-1),
    }),
  ];

  const jobs = [
    record('jobs', {
      title: 'Senior Java Developer',
      department: 'Engineering',
      location: 'Austin, TX',
      status: 'Open',
      maxRate: 85,
      createdAt: iso(-9),
      updatedAt: iso(-1),
    }),
    record('jobs', {
      title: 'React Frontend Lead',
      department: 'Product Engineering',
      location: 'Remote',
      status: 'Open',
      maxRate: 92,
      createdAt: iso(-7),
      updatedAt: iso(-1),
    }),
  ];

  const submissions = [
    record('submissions', {
      candidateId: candidates[0].id,
      candidateName: `${candidates[0].data.firstName} ${candidates[0].data.lastName}`,
      jobId: jobs[0].id,
      jobTitle: jobs[0].data.title,
      status: 'submitted',
      submittedBy: 'Demo Recruiter',
      submittedAt: iso(-5),
      createdAt: iso(-5),
    }),
    record('submissions', {
      candidateId: candidates[1].id,
      candidateName: `${candidates[1].data.firstName} ${candidates[1].data.lastName}`,
      jobId: jobs[1].id,
      jobTitle: jobs[1].data.title,
      status: 'interview',
      submittedBy: 'Demo Recruiting Manager',
      submittedAt: iso(-3),
      createdAt: iso(-3),
    }),
  ];

  const interviews = [
    record('interviews', {
      candidateName: `${candidates[1].data.firstName} ${candidates[1].data.lastName}`,
      jobTitle: jobs[1].data.title,
      scheduledAt: iso(2),
      status: 'scheduled',
      interviewType: 'video',
      meetingLink: 'https://meet.example.com/demo-interview',
      createdAt: iso(-1),
    }),
  ];

  const projects = [
    record('projects', {
      name: `${seedName.split(' ')[0]} Digital Modernization`,
      status: 'active',
      value: 125000,
      createdAt: iso(-6),
      updatedAt: iso(-1),
    }),
  ];

  const onboarding = [
    record('onboarding', {
      candidateName: `${candidates[0].data.firstName} ${candidates[0].data.lastName}`,
      status: 'documents_pending',
      startDate: iso(7),
      createdAt: iso(-2),
      updatedAt: iso(-1),
    }),
  ];

  const immigration = [
    record('immigration', {
      candidateName: `${candidates[0].data.firstName} ${candidates[0].data.lastName}`,
      visaStatus: 'H1B Transfer',
      description: 'Awaiting attorney packet.',
      createdAt: iso(-4),
      updatedAt: iso(-2),
    }),
  ];

  const timesheets = [
    record('timesheets', {
      candidateName: `${candidates[0].data.firstName} ${candidates[0].data.lastName}`,
      projectName: projects[0].data.name,
      weekEnding: iso(-1),
      totalHours: 38,
      status: 'pending',
      createdAt: iso(-1),
      updatedAt: iso(-1),
    }),
  ];

  const invoices = [
    record('invoices', {
      invoiceNumber: `${slugify(seedName).toUpperCase().slice(0, 6)}-1001`,
      clientName: clients[0].data.name,
      amount: 18400,
      status: 'draft',
      createdAt: iso(-2),
      updatedAt: iso(-1),
    }),
  ];

  const notes = [
    record(`candidates/${candidates[0].id}/notes`, {
      text: 'Candidate is strong on backend systems and open to relocation.',
      authorName: 'Demo Recruiter',
      createdAt: iso(-4),
      updatedAt: iso(-4),
    }),
    record(`jobs/${jobs[0].id}/notes`, {
      text: 'Client wants immediate availability and strong AWS depth.',
      authorName: 'Sales Manager',
      createdAt: iso(-6),
      updatedAt: iso(-6),
    }),
  ];

  const activities = [
    record('activities', {
      action: 'candidate_created',
      label: 'Candidate added to pipeline',
      actor: 'Demo Recruiter',
      createdAt: iso(-5),
      updatedAt: iso(-5),
    }),
    record('activities', {
      action: 'submission_created',
      label: 'Candidate submitted to client',
      actor: 'Demo Recruiting Manager',
      createdAt: iso(-3),
      updatedAt: iso(-3),
    }),
  ];

  const records = [
    ...candidates,
    ...clients,
    ...vendors,
    ...jobs,
    ...submissions,
    ...interviews,
    ...projects,
    ...onboarding,
    ...immigration,
    ...timesheets,
    ...invoices,
    ...notes,
    ...activities,
  ].map((item) => ({
    id: item.id,
    tenant_id: tenantId,
    collection: item.collection,
    data: item.data,
    created_by: createdBy,
  }));

  await request('/rest/v1/records', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify(records),
  });
}

const demoPassword = 'Demo@2026!';
const organizations = [
  {
    name: 'Acme Recruiting',
    slug: 'acme-recruiting',
    industry: 'Staffing and Recruiting',
    description: 'Demo SaaS tenant focused on engineering and healthcare staffing.',
    users: [
      { email: 'admin@acmerecruiting.demo', password: demoPassword, firstName: 'Olivia', lastName: 'Stewart', membershipRole: 'admin', roleSlug: 'admin' },
      { email: 'recruiter1@acmerecruiting.demo', password: demoPassword, firstName: 'Ethan', lastName: 'Morris', membershipRole: 'recruiter', roleSlug: 'recruiter' },
      { email: 'benchsales1@acmerecruiting.demo', password: demoPassword, firstName: 'Sophia', lastName: 'Ramirez', membershipRole: 'viewer', roleSlug: 'bench-sales' },
      { email: 'salesmanager1@acmerecruiting.demo', password: demoPassword, firstName: 'Liam', lastName: 'Turner', membershipRole: 'manager', roleSlug: 'sales-manager' },
      { email: 'recruitingmanager1@acmerecruiting.demo', password: demoPassword, firstName: 'Emma', lastName: 'Diaz', membershipRole: 'manager', roleSlug: 'recruiting-manager' },
    ],
  },
  {
    name: 'NextHire Solutions',
    slug: 'nexthire-solutions',
    industry: 'IT Services',
    description: 'Demo SaaS tenant focused on digital delivery and enterprise placements.',
    users: [
      { email: 'admin@nexthire.demo', password: demoPassword, firstName: 'Mason', lastName: 'Reed', membershipRole: 'admin', roleSlug: 'admin' },
      { email: 'recruiter1@nexthire.demo', password: demoPassword, firstName: 'Avery', lastName: 'Parker', membershipRole: 'recruiter', roleSlug: 'recruiter' },
      { email: 'benchsales1@nexthire.demo', password: demoPassword, firstName: 'Harper', lastName: 'Coleman', membershipRole: 'viewer', roleSlug: 'bench-sales' },
      { email: 'salesmanager1@nexthire.demo', password: demoPassword, firstName: 'Logan', lastName: 'Price', membershipRole: 'manager', roleSlug: 'sales-manager' },
      { email: 'recruitingmanager1@nexthire.demo', password: demoPassword, firstName: 'Amelia', lastName: 'Bennett', membershipRole: 'manager', roleSlug: 'recruiting-manager' },
    ],
  },
];

const masterAdmin = await getOne('/rest/v1/profiles?system_role=eq.master_admin&select=id,email');
if (!masterAdmin) {
  throw new Error('Master admin profile not found. Create the master admin first.');
}

const createdAccounts = [];

for (const organization of organizations) {
  const tenantId = await upsertTenant(organization);
  await ensureTenantSettings(tenantId);
  await ensureTenantRoles(tenantId, masterAdmin.id);
  await clearTenantRecords(tenantId);

  for (const demoUser of organization.users) {
    const created = await createUser(demoUser.email, demoUser.password, demoUser.firstName, demoUser.lastName);
    await ensureMembershipAndRole(tenantId, created.id, demoUser.membershipRole, demoUser.roleSlug, masterAdmin.id);
    createdAccounts.push({
      organization: organization.name,
      email: demoUser.email,
      password: demoUser.password,
      role: demoUser.roleSlug,
    });
  }

  await seedTenantData(tenantId, masterAdmin.id, organization.name);
}

console.log(JSON.stringify({
  seededOrganizations: organizations.map((item) => item.name),
  demoPassword,
  accounts: createdAccounts,
}, null, 2));
