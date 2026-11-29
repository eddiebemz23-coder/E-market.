import { withRoute, jsonBody, readJson, privateCache } from '@/lib/http';
import { requireUser } from '@/lib/auth/guards';
import { loadMe, updateProfile } from '@/lib/services/accounts';
import { updateProfileSchema } from '@/lib/validation/auth';

/**
 * `GET /api/me`
 *
 * The app hydrates from here after sign-in: profile, market defaults, the seller's own
 * shops and the address the checkout form will pre-fill. Kept as one call so a phone on
 * 2G does not make six round trips to render a dashboard.
 */
export const GET = withRoute(async () => {
  const user = await requireUser();
  const me = await loadMe(user.id);
  return jsonBody(me, 200, privateCache());
});

/**
 * `PATCH /api/me`
 *
 * `preferredCurrency` is a display default only: prices are stored in the seller's
 * currency and converted at checkout, so changing it never rewrites anyone's totals.
 */
export const PATCH = withRoute(async (request: Request) => {
  const user = await requireUser();
  const patch = await readJson(request, updateProfileSchema);
  const updated = await updateProfile(user.id, patch);
  return jsonBody(updated, 200, privateCache());
});

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
