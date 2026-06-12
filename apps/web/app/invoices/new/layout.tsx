'use client';

import AuthGuard from '@/components/auth-guard';

export default function InvoiceCreateLayout({ children }: { children: React.ReactNode }) {
    return <AuthGuard module="invoices" action="create">{children}</AuthGuard>;
}
