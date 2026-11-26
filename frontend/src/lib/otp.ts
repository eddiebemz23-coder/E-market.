import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { Prisma, prisma, type PhoneOtpCode } from './prisma';
import { env } from './env';
import { normalisePhone, type SupportedRegion } from './phone';
import { newOtpCode } from './ids';
import { sendSms } from './sms';
import { sendEmail, otpEmail, notifyAccountChange } from './email';
import { ApiError, tooManyRequests } from './http';
import { assertNoBannedIdentifier, type DeviceIdentity } from './auth/device-identity';

/**
 * LOGIN and REGISTER codes are sent only to the phone so they remain a distinct factor from
 * the emailed sign-in challenge. Other purposes may also copy the code to email. Codes are
 * stored as an HMAC so a database dump
 * cannot be replayed against the login endpoint, and every verification attempt is recorded
 * on the row.
 */

export type OtpPurpose = 'LOGIN' | 'REGISTER' | 'ORDER_CONFIRM' | 'SELLER_VERIFY';

const pepper = () => env().NEXTAUTH_SECRET;

function hashCode(phone: string, purpose: OtpPurpose, code: string): string {
  return createHmac('sha256', pepper()).update(`${phone}:${purpose}:${code}`).digest('hex');
}

function constantTimeEquals(a: string, b: string): boolean {
  const bufferA = Buffer.from(a);
  const bufferB = Buffer.from(b);
  if (bufferA.length !== bufferB.length) return false;
  return timingSafeEqual(bufferA, bufferB);
}

export class OtpError extends ApiError {}

type RequestOtpInput = {
  /** Raw value as typed by the user; normalised here so clients cannot inject formats. */
  phone: string;
  purpose: OtpPurpose;
  defaultRegion?: SupportedRegion;
  /** When false, an unknown number is rejected (used by ORDER_CONFIRM / SELLER_VERIFY). */
  allowNewAccount?: boolean;
  device?: DeviceIdentity;
};

export type RequestedOtp = {
  e164: string;
  expiresInSeconds: number;
  cooldownSeconds: number;
  /** Only present outside production so a developer can read the code without an SMS gateway. */
  devCode?: string;
};

export async function requestOtp(input: RequestOtpInput): Promise<RequestedOtp> {
  const config = env();
  const phone = normalisePhone(input.phone, input.defaultRegion ?? 'UG');

  const existing = await prisma.user.findUnique({ where: { phone: phone.e164 } });
  if (!existing && !input.allowNewAccount) {
    throw new OtpError(404, 'account_not_found', 'No Bemz account uses this number yet');
  }
  await assertNoBannedIdentifier({ phone: phone.e164, email: existing?.email, device: input.device });
  if (existing && ['SUSPENDED', 'BANNED', 'DELETED'].includes(existing.status)) {
    throw new OtpError(403, 'forbidden', 'This account cannot request a verification code');
  }
  if (existing?.lockedUntil && existing.lockedUntil > new Date()) {
    throw new OtpError(
      423,
      'account_locked',
      'Too many failed attempts. Try again later or contact support.',
    );
  }

  const last = await prisma.phoneOtpCode.findFirst({
    where: { phone: phone.e164, purpose: input.purpose },
    orderBy: { createdAt: 'desc' },
  });
  const cooldownMs = config.OTP_RESEND_COOLDOWN_SECONDS * 1000;
  if (last && Date.now() - last.createdAt.getTime() < cooldownMs) {
    const waitSeconds = Math.ceil((cooldownMs - (Date.now() - last.createdAt.getTime())) / 1000);
    throw tooManyRequests(`Please wait ${waitSeconds}s before requesting another code`, waitSeconds);
  }

  // A number must not accumulate live codes: revoke anything still outstanding.
  await prisma.phoneOtpCode.updateMany({
    where: { phone: phone.e164, purpose: input.purpose, consumedAt: null },
    data: { consumedAt: new Date() },
  });

  const code = newOtpCode();
  const expiresAt = new Date(Date.now() + config.OTP_TTL_SECONDS * 1000);

  await prisma.phoneOtpCode.create({
    data: {
      userId: existing?.id,
      phone: phone.e164,
      purpose: input.purpose,
      codeHash: hashCode(phone.e164, input.purpose, code),
      expiresAt,
      maxAttempts: config.OTP_MAX_ATTEMPTS,
    },
  });

  const message =
    input.purpose === 'ORDER_CONFIRM'
      ? `Bemz: confirm order with code ${code}. Valid ${Math.round(
          config.OTP_TTL_SECONDS / 60,
        )} mins. Never share this code.`
      : `Bemz: your verification code is ${code}. Valid ${Math.round(
          config.OTP_TTL_SECONDS / 60,
        )} mins. Never share this code.`;

  await sendSms({ to: phone.e164, message, userId: existing?.id });

  if (input.purpose !== 'LOGIN' && input.purpose !== 'REGISTER' && existing?.email) {
    const email = otpEmail(code, config.OTP_TTL_SECONDS);
    await sendEmail({ to: existing.email, ...email, userId: existing.id, template: 'otp' }).catch((error) => {
      console.error('[otp:email] delivery failed', error);
    });
  }

  return {
    e164: phone.e164,
    expiresInSeconds: config.OTP_TTL_SECONDS,
    cooldownSeconds: config.OTP_RESEND_COOLDOWN_SECONDS,
    devCode: config.NODE_ENV === 'production' ? undefined : code,
  };
}

export type VerifiedOtp = {
  e164: string;
  userId: string;
  isNewAccount: boolean;
};

export async function verifyOtp(params: {
  phone: string;
  purpose: OtpPurpose;
  code: string;
  defaultRegion?: SupportedRegion;
  /** Required when the flow creates an account (LOGIN for a brand-new number). */
  name?: string;
  device?: DeviceIdentity;
}): Promise<VerifiedOtp> {
  const phone = normalisePhone(params.phone, params.defaultRegion ?? 'UG');
  const hashed = hashCode(phone.e164, params.purpose, params.code.trim());

  const candidate: PhoneOtpCode | null = await prisma.phoneOtpCode.findFirst({
    where: {
      phone: phone.e164,
      purpose: params.purpose,
      consumedAt: null,
      expiresAt: { gt: new Date() },
    },
    orderBy: { createdAt: 'desc' },
  });

  if (!candidate) {
    throw new OtpError(410, 'otp_expired', 'That code has expired. Request a new one.');
  }

  if (candidate.attempts >= candidate.maxAttempts) {
    await prisma.phoneOtpCode.updateMany({
      where: { id: candidate.id, consumedAt: null },
      data: { consumedAt: new Date() },
    });
    throw new OtpError(429, 'otp_attempts_exhausted', 'Too many wrong attempts. Request a new code.');
  }

  const now = new Date();
  const user = await prisma.user.findUnique({ where: { phone: phone.e164 } });

  // Email + password are compulsory at registration, so a code can no longer mint an account
  // for an unknown number — the register form does that, then sends the first code.
  if (!user) {
    throw new OtpError(404, 'account_not_found', 'No Bemz account uses this number yet — register first');
  }
  await assertNoBannedIdentifier({ phone: phone.e164, email: user.email, device: params.device });
  if (['SUSPENDED', 'BANNED', 'DELETED'].includes(user.status)) {
    throw new OtpError(403, 'forbidden', 'This account cannot use a verification code');
  }

  if (!constantTimeEquals(candidate.codeHash, hashed)) {
    await prisma.phoneOtpCode.updateMany({
      where: {
        id: candidate.id,
        consumedAt: null,
        expiresAt: { gt: new Date() },
        attempts: { lt: candidate.maxAttempts },
      },
      data: { attempts: { increment: 1 } },
    });
    throw new OtpError(401, 'otp_invalid', 'That code is not correct.');
  }

  const consumedAt = new Date();
  const consumed = await prisma.phoneOtpCode.updateMany({
    where: {
      id: candidate.id,
      consumedAt: null,
      expiresAt: { gt: consumedAt },
      attempts: { lt: candidate.maxAttempts },
    },
    data: { consumedAt, attempts: { increment: 1 } },
  });
  if (consumed.count !== 1) {
    throw new OtpError(410, 'otp_expired', 'That code has already been used. Request a new one.');
  }

  let updated: Prisma.UserGetPayload<object>;
  try {
    updated = await prisma.user.update({
      where: { id: user.id, status: { notIn: ['SUSPENDED', 'BANNED', 'DELETED'] } },
      data: {
        phoneVerified: user.phoneVerified ?? now,
        status: user.status === 'PENDING_VERIFICATION' && params.purpose === 'REGISTER' ? 'ACTIVE' : user.status,
        failedLoginCount: 0,
      },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
      throw new OtpError(403, 'forbidden', 'This account cannot use a verification code');
    }
    throw error;
  }

  if ((!user.phoneVerified && updated.phoneVerified) || (!user.emailVerified && updated.emailVerified) || user.status !== updated.status) {
    await notifyAccountChange({
      userId: user.id,
      recipients: [updated.email],
      template: 'account_verified',
      subject: 'Bemz: your account verification changed',
      message: 'Your account verification details changed after a verification code was confirmed.',
    });
  }
  return { e164: phone.e164, userId: updated.id, isNewAccount: false };
}

/** Used by the checkout "confirm by phone" path for cash-on-delivery orders. */
export const assertOrderConfirmOtp = (params: { phone: string; code: string }) =>
  verifyOtp({ ...params, purpose: 'ORDER_CONFIRM' });
