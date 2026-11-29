import { withRoute, created, readJson, privateCache } from '@/lib/http';
import { requireUser } from '@/lib/auth/guards';
import { requestAccountClosure } from '@/lib/services/account-closure';
import { accountClosureRequestSchema } from '@/lib/validation/auth';

export const POST = withRoute(async (request: Request) => {
  const user = await requireUser();
  const { reason } = await readJson(request, accountClosureRequestSchema);
  return created(await requestAccountClosure(user.id, reason), privateCache());
});

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
