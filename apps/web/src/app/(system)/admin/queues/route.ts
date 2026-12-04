import { notFound, redirect } from 'next/navigation';
import { z } from 'zod';

import { publicEnv } from '@/env';
import { ApiError } from '@/lib/api/errors';
import { getServerApi } from '@/lib/api/server';

/**
 * `/admin/queues` (P14): bookmarkable entry to the API's queue dashboard for `ADMIN_USER_IDS`.
 * The signed-in user's JWT asks the API for a single-use ticket (60 s), then the browser goes to
 * the API, which swaps it for a dashboard cookie on the API origin. Everyone else gets a 404.
 */
export const dynamic = 'force-dynamic';

const AdminSession = z.object({ url: z.string().startsWith('/api/admin/queues/enter?ticket=') });

export async function GET() {
  let url: string;
  try {
    const api = await getServerApi();
    ({ url } = await api.post('/admin/session', { schema: AdminSession }));
  } catch (error) {
    if (error instanceof ApiError) notFound();
    throw error;
  }
  redirect(new URL(url, new URL(publicEnv.NEXT_PUBLIC_API_URL).origin).toString());
}
