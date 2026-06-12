'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';

interface SeedResult {
    seededOrganizations: string[];
    demoPassword: string;
    accounts: Array<{
        organization: string;
        email: string;
        password: string;
        role: string;
    }>;
}

export default function SeedPage() {
    const [loading, setLoading] = useState(false);
    const [notice, setNotice] = useState('');
    const [result, setResult] = useState<SeedResult | null>(null);

    const runSeed = async () => {
        setLoading(true);
        setNotice('');
        try {
            const token = window.localStorage.getItem('token') || '';
            const response = await fetch('/api/admin/seed-demo', {
                method: 'POST',
                headers: {
                    authorization: `Bearer ${token}`,
                },
            });
            const data = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(data.message || 'Demo seed failed');
            setResult(data.result);
            setNotice('Demo data seeded successfully.');
        } catch (error) {
            setNotice(error instanceof Error ? error.message : 'Unable to seed demo data');
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="mx-auto max-w-5xl p-8 space-y-6">
            <div>
                <h1 className="text-3xl font-bold text-gray-900">Demo Data Provisioning</h1>
                <p className="mt-2 text-sm text-gray-500">Seed two realistic demo organizations with users, roles, and ATS records across every major module.</p>
            </div>

            {notice && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                    {notice}
                </div>
            )}

            <Button onClick={() => void runSeed()} disabled={loading}>
                {loading ? 'Seeding Demo Data...' : 'Seed Demo Data'}
            </Button>

            {result && (
                <div className="space-y-4 rounded-xl border bg-white p-6 shadow-sm">
                    <div>
                        <h2 className="text-xl font-semibold text-gray-900">Seeded Organizations</h2>
                        <p className="mt-1 text-sm text-gray-500">{result.seededOrganizations.join(', ')}</p>
                    </div>

                    <div>
                        <h3 className="font-medium text-gray-900">Demo Password</h3>
                        <p className="mt-1 font-mono text-sm text-gray-700">{result.demoPassword}</p>
                    </div>

                    <div className="space-y-3">
                        {result.accounts.map((account) => (
                            <div key={`${account.organization}-${account.email}`} className="rounded-lg border p-4">
                                <div className="font-medium text-gray-900">{account.organization}</div>
                                <div className="text-sm text-gray-500">{account.email}</div>
                                <div className="text-sm text-gray-500">Role: {account.role}</div>
                            </div>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}
