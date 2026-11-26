import { withRoute, jsonBody, readJson, tooManyRequests } from '@/lib/http';
import { authLimiter } from '@/lib/rate-limit';
import { twoFactorChallengeSchema } from '@/lib/validation/auth';
import { verifyOtp } from '@/lib/otp';
import { issueChallengeForVerifiedUser, issuePasswordChallenge } from '@/lib/services/two-factor';

export const POST = withRoute(async (request: Request) => {
  const limit = await authLimiter(request, 'two-factor-challenge');
  if (!limit.allowed) {
    throw tooManyRequests('Too many sign-in attempts from this device', limit.retryAfterSeconds);
  }

  const body = await readJson(request, twoFactorChallengeSchema);
  const device = { deviceId: body.deviceId, deviceFingerprint: body.deviceFingerprint };
  const ticket =
    body.provider === 'password'
      ? await issuePasswordChallenge({
          identifier: body.identifier,
          password: body.password,
          device,
        })
      : await (async () => {
          const verified = await verifyOtp({
            phone: body.phone,
            purpose: 'LOGIN',
            code: body.code,
            defaultRegion: body.defaultRegion,
            device,
          });
          return issueChallengeForVerifiedUser(verified.userId, device);
        })();

  return jsonBody({
    ...ticket,
    message: `Enter the second-factor code sent to ${ticket.emailHint}.`,
  });
});

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
