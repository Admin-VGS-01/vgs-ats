import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser, requireUser } from '@/lib/server/auth';
import { readJson, supabaseAnonFetch } from '@/lib/server/supabase';

function json(data: unknown, status = 200) {
    return NextResponse.json(data, { status });
}

export async function GET(request: NextRequest) {
    try {
        const session = await requireUser(request);
        return json({ user: session });
    } catch (error) {
        if (error instanceof Response) return error;
        return json({ message: error instanceof Error ? error.message : 'Authentication service failed' }, 500);
    }
}

export async function POST(request: NextRequest) {
    try {
        const body = await request.json().catch(() => ({}));

        if (body.action === 'signup') {
            const email = String(body.email || '').trim().toLowerCase();
            const password = String(body.password || '');
            const firstName = String(body.firstName || '').trim();
            const lastName = String(body.lastName || '').trim();

            if (!email || !password) {
                return json({ message: 'Email and password are required' }, 400);
            }

            const authPayload = await readJson<{
                access_token: string;
                user: { id: string };
            }>(
                await supabaseAnonFetch('/auth/v1/signup', {
                    method: 'POST',
                    body: JSON.stringify({
                        email,
                        password,
                        data: { first_name: firstName, last_name: lastName },
                    }),
                })
            );

            const user = await getSessionUser(authPayload.user.id);
            return json({ access_token: authPayload.access_token, user });
        }

        if (body.action === 'login') {
            const email = String(body.email || '').trim().toLowerCase();
            const password = String(body.password || '');
            const authPayload = await readJson<{
                access_token: string;
                user: { id: string };
            }>(
                await supabaseAnonFetch('/auth/v1/token?grant_type=password', {
                    method: 'POST',
                    body: JSON.stringify({ email, password }),
                })
            );

            const user = await getSessionUser(authPayload.user.id);
            return json({ access_token: authPayload.access_token, user });
        }

        return json({ message: 'Unsupported auth action' }, 400);
    } catch (error) {
        return json({ message: error instanceof Error ? error.message : 'Authentication service failed' }, 500);
    }
}
