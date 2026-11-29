import { z } from 'zod';
import { withRoute, readJson, jsonBody, privateCache, type RouteContext } from '@/lib/http';
import { requireAdmin } from '@/lib/auth/guards';
import { reviewAccountClosure } from '@/lib/services/account-closure';
import { adminAccountClosureDecisionSchema } from '@/lib/validation/commerce';

const paramsSchema = z.object({ requestId: z.string().min(1).max(64) });

export const PATCH = withRoute<{ requestId: string }>(
  async (request: Request, context: RouteContext<{ requestId: string }>) => {
    const admin = await requireAdmin();
    const { requestId } = paramsSchema.parse(context.params);
    const input = await readJson(request, adminAccountClosureDecisionSchema);
    return jsonBody(await reviewAccountClosure(requestId, { ...input, actorId: admin.id }), 200, privateCache());
  },
);

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
