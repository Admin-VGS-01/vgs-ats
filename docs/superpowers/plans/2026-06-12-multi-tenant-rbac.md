# Multi-Tenant RBAC Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the partial hybrid auth/data model with a complete Supabase-backed multi-tenant RBAC system, wire the frontend to permission-aware APIs, and seed realistic demo organizations and users.

**Architecture:** Supabase `public` becomes the source of truth for organizations, memberships, role templates, custom roles, permissions, ATS entities, and dashboard aggregation. RLS enforces tenant isolation and role-aware access at the database layer, while Next server routes provide a thin authorized API surface and the frontend renders navigation, pages, widgets, and actions from permission data instead of hardcoded roles.

**Tech Stack:** Next.js 16 App Router, TypeScript, Supabase Auth, Supabase Postgres + RLS, service-role admin helpers, client-side auth context, local migration files.

---

### Task 1: Audit And Stabilize Current Surfaces

**Files:**
- Create: `D:\ATS-AntiGravity\docs\superpowers\plans\2026-06-12-multi-tenant-rbac.md`
- Modify: `D:\ATS-AntiGravity\apps\web\lib\server\postgres.ts`
- Modify: `D:\ATS-AntiGravity\apps\web\lib\server\firestore-store.ts`
- Modify: `D:\ATS-AntiGravity\apps\web\app\api\postgres\firestore\route.ts`

- [ ] Inspect current Supabase tables, RLS policies, auth profile flows, and frontend auth/navigation logic
- [ ] Remove dependencies on ad hoc bootstrap schema creation for production authorization decisions
- [ ] Ensure the server data layer targets the new RBAC schema instead of the legacy `ats_*` compatibility tables

### Task 2: Introduce Supabase RBAC Schema

**Files:**
- Create: `D:\ATS-AntiGravity\supabase\migrations\20260612_complete_multi_tenant_rbac.sql`
- Modify: `D:\ATS-AntiGravity\apps\web\lib\supabase\types.ts`

- [ ] Add organization, membership, permission, role template, role, role_permission, user_role, and module tables
- [ ] Add organization-scoped ATS entity tables or a normalized tenant record table with explicit module typing
- [ ] Add helper SQL functions for current user, master-admin detection, organization membership, and permission evaluation
- [ ] Add indexes and constraints for tenant-safe reads and uniqueness

### Task 3: Enforce RLS And Database Authorization

**Files:**
- Modify: `D:\ATS-AntiGravity\supabase\migrations\20260612_complete_multi_tenant_rbac.sql`

- [ ] Enable RLS on every exposed application table
- [ ] Add policies for master admin global access
- [ ] Add policies for organization-scoped access through membership and permission functions
- [ ] Add policies that block cross-tenant reads, writes, updates, and deletes
- [ ] Add policies for role and user administration limited to organization admins or master admins

### Task 4: Replace Legacy Data API With Permission-Aware Server Utilities

**Files:**
- Create: `D:\ATS-AntiGravity\apps\web\lib\server\rbac.ts`
- Create: `D:\ATS-AntiGravity\apps\web\lib\server\tenant-api.ts`
- Modify: `D:\ATS-AntiGravity\apps\web\lib\server\auth.ts`
- Modify: `D:\ATS-AntiGravity\apps\web\lib\server\firestore-store.ts`
- Modify: `D:\ATS-AntiGravity\apps\web\app\api\postgres\firestore\route.ts`
- Modify: `D:\ATS-AntiGravity\apps\web\app\api\postgres\auth\route.ts`

- [ ] Load user profile, memberships, role assignments, and effective permissions from Supabase
- [ ] Enforce module CRUD permissions on every server-side collection action
- [ ] Enforce organization scoping for every entity query and mutation
- [ ] Add admin APIs for organizations, users, role templates, custom roles, and permission management
- [ ] Add master-admin-only flows for organization suspension, password reset, and demo seeding

### Task 5: Add Frontend Authorization Primitives

**Files:**
- Create: `D:\ATS-AntiGravity\apps\web\lib\authorization.ts`
- Create: `D:\ATS-AntiGravity\apps\web\components\permission-guard.tsx`
- Modify: `D:\ATS-AntiGravity\apps\web\lib\firebase\AuthContext.tsx`
- Modify: `D:\ATS-AntiGravity\apps\web\components\auth-guard.tsx`
- Modify: `D:\ATS-AntiGravity\apps\web\components\site-header.tsx`

- [ ] Extend the auth session shape with organizations, roles, and effective permissions
- [ ] Add helpers for `canRead`, `canCreate`, `canUpdate`, `canDelete`, and module access checks
- [ ] Support route-level authorization and graceful redirects on direct URL access
- [ ] Render navigation strictly from permissions and platform role context

### Task 6: Make Pages And Actions Permission-Aware

**Files:**
- Modify: `D:\ATS-AntiGravity\apps\web\app\dashboard\page.tsx`
- Modify: `D:\ATS-AntiGravity\apps\web\app\settings\page.tsx`
- Modify: `D:\ATS-AntiGravity\apps\web\app\admin\page.tsx`
- Modify: `D:\ATS-AntiGravity\apps\web\app\candidates\page.tsx`
- Modify: `D:\ATS-AntiGravity\apps\web\app\jobs\page.tsx`
- Modify: `D:\ATS-AntiGravity\apps\web\app\clients\page.tsx`
- Modify: `D:\ATS-AntiGravity\apps\web\app\vendors\page.tsx`
- Modify: `D:\ATS-AntiGravity\apps\web\app\submissions\page.tsx`
- Modify: `D:\ATS-AntiGravity\apps\web\app\interviews\page.tsx`
- Modify: `D:\ATS-AntiGravity\apps\web\app\talent-bench\page.tsx`
- Modify: `D:\ATS-AntiGravity\apps\web\app\projects\page.tsx`
- Modify: `D:\ATS-AntiGravity\apps\web\app\immigration\page.tsx`
- Modify: `D:\ATS-AntiGravity\apps\web\app\onboarding\page.tsx`
- Modify: `D:\ATS-AntiGravity\apps\web\app\timesheets\page.tsx`
- Modify: `D:\ATS-AntiGravity\apps\web\app\invoices\page.tsx`
- Modify: `D:\ATS-AntiGravity\apps\web\components\ui\DynamicTable.tsx`

- [ ] Hide inaccessible modules from menus and landing flows
- [ ] Block inaccessible pages with friendly fallback UI
- [ ] Hide create/edit/delete actions when permissions are missing
- [ ] Prevent unauthorized data fetches and widget queries from firing

### Task 7: Build Dedicated Master Admin Experience

**Files:**
- Modify: `D:\ATS-AntiGravity\apps\web\app\admin\layout.tsx`
- Modify: `D:\ATS-AntiGravity\apps\web\app\admin\page.tsx`
- Create: `D:\ATS-AntiGravity\apps\web\app\admin\organizations\page.tsx`
- Create: `D:\ATS-AntiGravity\apps\web\app\admin\roles\page.tsx`
- Create: `D:\ATS-AntiGravity\apps\web\app\admin\users\page.tsx`

- [ ] Separate platform administration from tenant administration
- [ ] Show organizations, usage, users, role templates, and global configuration
- [ ] Ensure master admin is not limited by tenant filters while still using explicit platform authorization checks

### Task 8: Seed Realistic Demo Data

**Files:**
- Create: `D:\ATS-AntiGravity\apps\web\scripts\seed-demo-data.mjs`
- Modify: `D:\ATS-AntiGravity\apps\web\app\seed\page.tsx`
- Modify: `D:\ATS-AntiGravity\supabase\migrations\20260612_complete_multi_tenant_rbac.sql`

- [ ] Create Acme Recruiting and NextHire Solutions
- [ ] Create organization admins plus recruiter, bench sales, sales manager, and recruiting manager users
- [ ] Seed candidates, jobs, submissions, interviews, clients, vendors, talent bench, notes, and activities for each organization
- [ ] Seed role templates and custom role examples

### Task 9: Verify, Lint, Test, And Deploy

**Files:**
- Modify: `D:\ATS-AntiGravity\apps\web\package.json`
- Modify: `D:\ATS-AntiGravity\apps\web\README.md`

- [ ] Run lint and fix failures
- [ ] Run app tests or add focused coverage where missing
- [ ] Run direct authorization checks for master admin, org admin, restricted user, direct URL, and cross-tenant access
- [ ] Start the application and confirm it boots successfully
- [ ] Commit and push directly to `origin/main`
