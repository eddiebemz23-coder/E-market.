import { withRoute, jsonBody, readJson, tooManyRequests } from '@/lib/http';
import { authLimiter } from '@/lib/rate-limit';
import { twoFactorResendSchema } from '@/lib/validation/auth';
import { resendTwoFactorChallenge } from '@/lib/services/two-factor';

export const POST = withRoute(async (request: Request) => {
  const limit = await authLimiter(request, 'two-factor-resend');
  if (!limit.allowed) {
    throw tooManyRequests('Too many second-factor requests from this device', limit.retryAfterSeconds);
  }

  const body = await readJson(request, twoFactorResendSchema);
  const ticket = await resendTwoFactorChallenge({
    challengeId: body.challengeId,
    device: { deviceId: body.deviceId, deviceFingerprint: body.deviceFingerprint },
  });
  return jsonBody({ ...ticket, message: 'A new second-factor code is on its way.' });
});

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
