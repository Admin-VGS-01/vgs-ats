'use client';

import AuthGuard from '@/components/auth-guard';

export default function TimesheetCreateLayout({ children }: { children: React.ReactNode }) {
    return <AuthGuard module="timesheets" action="create">{children}</AuthGuard>;
}
