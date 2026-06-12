import { NextRequest, NextResponse } from 'next/server';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { requireUser } from '@/lib/server/auth';

const execFileAsync = promisify(execFile);

export async function POST(request: NextRequest) {
    try {
        const user = await requireUser(request);
        if (user.systemRole !== 'master_admin') {
            return NextResponse.json({ message: 'Only the master admin can seed demo data' }, { status: 403 });
        }

        const scriptPath = path.join(process.cwd(), 'scripts', 'seed-demo-data.mjs');
        const { stdout } = await execFileAsync(process.execPath, [scriptPath], {
            cwd: process.cwd(),
            env: process.env,
        });

        return NextResponse.json({ ok: true, result: JSON.parse(stdout) });
    } catch (error) {
        return NextResponse.json(
            { message: error instanceof Error ? error.message : 'Unable to seed demo data' },
            { status: 500 }
        );
    }
}
