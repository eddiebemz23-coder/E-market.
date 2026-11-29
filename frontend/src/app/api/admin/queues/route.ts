import { withRoute, jsonBody, privateCache } from '@/lib/http';
import { requireAdmin } from '@/lib/auth/guards';
import { moderationQueues } from '@/lib/services/moderation';

/**
 * `GET /api/admin/queues`
 *
 * The five piles a platform team works through in the morning: listings, shops, KYC, reviews,
 * and account-closure requests.
 *
 * Counts are computed on read rather than denormalised — these queues are small, and a counter
 * that drifts is worse than a `COUNT` on a table with an index on `status`.
 */
export const GET = withRoute(async () => {
  await requireAdmin();
  return jsonBody(await moderationQueues(), 200, privateCache());
});

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
