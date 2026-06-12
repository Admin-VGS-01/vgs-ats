'use client';

import AuthGuard from '../../components/auth-guard';

export default function InvoicesLayout({ children }: { children: React.ReactNode }) {
    return <AuthGuard module="invoices">{children}</AuthGuard>;
}
