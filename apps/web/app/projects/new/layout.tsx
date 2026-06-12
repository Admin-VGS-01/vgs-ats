'use client';

import AuthGuard from '@/components/auth-guard';

export default function ProjectCreateLayout({ children }: { children: React.ReactNode }) {
    return <AuthGuard module="projects" action="create">{children}</AuthGuard>;
}
