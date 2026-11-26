import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { Prisma, prisma, type UserRole } from '../prisma';
import { env } from '../env';
import { newOtpCode } from '../ids';
import { tryNormalisePhone } from '../phone';
import { verifyPassword } from '../auth/password';
import {
  assertNoBannedIdentifier,
  deviceHashes,
  recordAccountIdentity,
  type DeviceIdentity,
} from '../auth/device-identity';
import { notifyAccountChange, sendEmail, twoFactorEmail } from '../email';
import { ApiError, forbidden, notFound, serviceUnavailable, tooManyRequests, unauthorized } from '../http';

const MAX_FAILED_LOGINS = 8;
const LOCK_MINUTES = 15;
type ChallengeProvider = 'phone-otp' | 'password';

type UserForChallenge = {
  id: string;
  name: string | null;
  phone: string | null;
  email: string | null;
  role: UserRole;
  status: string;
  passwordHash: string | null;
  failedLoginCount: number;
  lockedUntil: Date | null;
};

export type TwoFactorTicket = {
  challengeId: string;
  emailHint: string;
  expiresInSeconds: number;
  cooldownSeconds: number;
  devCode?: string;
};

export type VerifiedTwoFactorUser = {
  id: string;
  role: UserRole;
  name: string | null;
  phone: string | null;
  email: string;
  deviceHash: string;
  fingerprintHash: string | null;
};

function accessRevoked(status: string) {
  return status === 'SUSPENDED' || status === 'BANNED' || status === 'DELETED';
}

function providerFor(challenge: { provider: string }): ChallengeProvider {
  return challenge.provider === 'phone-otp' ? 'phone-otp' : 'password';
}

async function loadEligibleUser(
  where: { id: string } | { email: string } | { phone: string },
  allowPending = false,
) {
  const user = await prisma.user.findUnique({ where });
  if (!user || accessRevoked(user.status)) return null;
  if (user.status !== 'ACTIVE' && !(allowPending && user.status === 'PENDING_VERIFICATION')) return null;
  if (user.lockedUntil && user.lockedUntil > new Date()) return null;
  return user;
}

function codeHash(userId: string, email: string, code: string) {
  return createHmac('sha256', env().NEXTAUTH_SECRET)
    .update(`2fa:${userId}:${email.toLowerCase()}:${code}`)
    .digest('hex');
}

function matches(candidate: string, expected: string) {
  const a = Buffer.from(candidate);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function maskEmail(email: string) {
  const [local, domain] = email.split('@');
  if (!local || !domain) return 'your email address';
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}${'•'.repeat(Math.max(3, local.length - visible.length))}@${domain}`;
}

function ticketFor(challenge: {
  id: string;
  email: string;
  expiresAt: Date;
  createdAt: Date;
}, devCode?: string): TwoFactorTicket {
  const config = env();
  return {
    challengeId: challenge.id,
    emailHint: maskEmail(challenge.email),
    expiresInSeconds: Math.max(0, Math.ceil((challenge.expiresAt.getTime() - Date.now()) / 1000)),
    cooldownSeconds: config.OTP_RESEND_COOLDOWN_SECONDS,
    ...(devCode ? { devCode } : {}),
  };
}

async function sendChallengeEmail(userId: string, email: string, code: string) {
  const config = env();
  try {
    await sendEmail({
      to: email,
      userId,
      template: 'two_factor',
      ...twoFactorEmail(code, config.OTP_TTL_SECONDS),
    });
  } catch (error) {
    console.error('[2fa:email] delivery failed', error);
    throw serviceUnavailable('The second-factor email could not be delivered. Try again shortly.');
  }
}

async function issueChallengeForUser(
  user: UserForChallenge,
  device: DeviceIdentity,
  provider: ChallengeProvider,
): Promise<TwoFactorTicket> {
  if (!user.email) throw unauthorized('This account cannot receive a second-factor code');
  await assertNoBannedIdentifier({ email: user.email, phone: user.phone, device });
  await recordAccountIdentity(user.id, { email: user.email, phone: user.phone, device });

  const config = env();
  const hashes = deviceHashes(device);
  const latest = await prisma.twoFactorChallenge.findFirst({
    where: { userId: user.id, provider, deviceHash: hashes.deviceHash, fingerprintHash: hashes.fingerprintHash },
    orderBy: { createdAt: 'desc' },
  });
  const cooldownMs = config.OTP_RESEND_COOLDOWN_SECONDS * 1000;
  if (
    latest &&
    !latest.consumedAt &&
    latest.expiresAt > new Date() &&
    Date.now() - latest.createdAt.getTime() < cooldownMs
  ) {
    return ticketFor(latest);
  }

  const code = newOtpCode();
  const now = new Date();
  const challenge = await prisma.twoFactorChallenge.create({
    data: {
      userId: user.id,
      provider,
      email: user.email,
      codeHash: codeHash(user.id, user.email, code),
      attempts: 0,
      maxAttempts: config.OTP_MAX_ATTEMPTS,
      deviceHash: hashes.deviceHash,
      fingerprintHash: hashes.fingerprintHash,
      expiresAt: new Date(now.getTime() + config.OTP_TTL_SECONDS * 1000),
      createdAt: now,
    },
  });
  try {
    await sendChallengeEmail(user.id, user.email, code);
  } catch (error) {
    await prisma.twoFactorChallenge.update({ where: { id: challenge.id }, data: { consumedAt: new Date() } });
    throw error;
  }
  return ticketFor(challenge, config.NODE_ENV === 'production' ? undefined : code);
}

export async function issuePasswordChallenge(input: {
  identifier: string;
  password: string;
  device: DeviceIdentity;
}): Promise<TwoFactorTicket> {
  const identifier = input.identifier.trim();
  const phone = tryNormalisePhone(identifier);
  const user = await loadEligibleUser(
    phone.ok ? { phone: phone.phone.e164 } : { email: identifier.toLowerCase() },
  );
  if (!user || !user.passwordHash || !user.email) throw unauthorized('The sign-in details did not match');
  if (user.lockedUntil && user.lockedUntil <= new Date()) {
    user.failedLoginCount = 0;
    user.lockedUntil = null;
    await prisma.user.update({ where: { id: user.id }, data: { failedLoginCount: 0, lockedUntil: null } });
  }
  await assertNoBannedIdentifier({ email: user.email, phone: user.phone, device: input.device });
  const valid = await verifyPassword(input.password, user.passwordHash);
  if (!valid) {
    const counted = await prisma.user.update({
      where: { id: user.id },
      data: { failedLoginCount: { increment: 1 } },
      select: { failedLoginCount: true },
    });
    const shouldLock = counted.failedLoginCount >= MAX_FAILED_LOGINS;
    if (shouldLock) {
      await prisma.user.update({
        where: { id: user.id },
        data: { lockedUntil: new Date(Date.now() + LOCK_MINUTES * 60_000) },
      });
    }
    if (shouldLock && (!user.lockedUntil || user.lockedUntil <= new Date())) {
      await notifyAccountChange({
        userId: user.id,
        recipients: [user.email],
        template: 'account_locked',
        subject: 'Bemz: your account was temporarily locked',
        message: `Sign-in was temporarily locked after repeated unsuccessful password attempts. Wait ${LOCK_MINUTES} minutes before trying again.`,
      });
    }
    throw unauthorized('The sign-in details did not match');
  }

  return issueChallengeForUser(user, input.device, 'password');
}

export async function issueChallengeForVerifiedUser(userId: string, device: DeviceIdentity) {
  const user = await loadEligibleUser({ id: userId }, true);
  if (!user) throw unauthorized('This account cannot sign in');
  return issueChallengeForUser(user, device, 'phone-otp');
}

export async function resendTwoFactorChallenge(input: {
  challengeId: string;
  device: DeviceIdentity;
}): Promise<TwoFactorTicket> {
  const challenge = await prisma.twoFactorChallenge.findUnique({ where: { id: input.challengeId } });
  if (!challenge) throw notFound('That second-factor challenge no longer exists');
  const hashes = deviceHashes(input.device);
  if (challenge.deviceHash !== hashes.deviceHash || challenge.fingerprintHash !== hashes.fingerprintHash) {
    throw forbidden('This second-factor challenge belongs to another device');
  }

  const config = env();
  const cooldownMs = config.OTP_RESEND_COOLDOWN_SECONDS * 1000;
  const elapsed = Date.now() - challenge.createdAt.getTime();
  if (elapsed < cooldownMs) {
    throw tooManyRequests('Please wait before requesting another second-factor code', Math.ceil((cooldownMs - elapsed) / 1000));
  }

  const user = await loadEligibleUser({ id: challenge.userId }, providerFor(challenge) === 'phone-otp');
  if (!user || !user.email || challenge.email !== user.email) throw unauthorized('This account cannot sign in');
  await assertNoBannedIdentifier({ email: user.email, phone: user.phone, device: input.device });

  const code = newOtpCode();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + config.OTP_TTL_SECONDS * 1000);
  const resent = await prisma.twoFactorChallenge.updateMany({
    where: {
      id: challenge.id,
      userId: challenge.userId,
      email: challenge.email,
      deviceHash: hashes.deviceHash,
      fingerprintHash: hashes.fingerprintHash,
      consumedAt: null,
      expiresAt: { gt: now },
      attempts: { lt: challenge.maxAttempts },
      createdAt: challenge.createdAt,
    },
    data: {
      codeHash: codeHash(challenge.userId, challenge.email, code),
      attempts: 0,
      maxAttempts: config.OTP_MAX_ATTEMPTS,
      expiresAt,
      createdAt: now,
    },
  });
  if (resent.count !== 1) throw unauthorized('This second-factor challenge has expired. Sign in again.');
  const updated = { ...challenge, codeHash: codeHash(challenge.userId, challenge.email, code), attempts: 0, maxAttempts: config.OTP_MAX_ATTEMPTS, expiresAt, createdAt: now };
  try {
    await sendChallengeEmail(user.id, challenge.email, code);
  } catch (error) {
    await prisma.twoFactorChallenge.update({ where: { id: challenge.id }, data: { consumedAt: new Date() } });
    throw error;
  }
  return ticketFor(updated, config.NODE_ENV === 'production' ? undefined : code);
}

export async function consumeTwoFactorChallenge(input: {
  provider?: ChallengeProvider;
  challengeId: string;
  code: string;
  device: DeviceIdentity;
}): Promise<VerifiedTwoFactorUser> {
  const challenge = await prisma.twoFactorChallenge.findUnique({ where: { id: input.challengeId } });
  if (!challenge) throw unauthorized('The second-factor challenge is invalid');
  if (providerFor(challenge) !== (input.provider ?? 'password')) {
    throw forbidden('This second-factor challenge belongs to another sign-in method');
  }

  const hashes = deviceHashes(input.device);
  if (challenge.deviceHash !== hashes.deviceHash || challenge.fingerprintHash !== hashes.fingerprintHash) {
    throw forbidden('This second-factor challenge belongs to another device');
  }
  if (challenge.consumedAt || challenge.expiresAt <= new Date()) {
    throw unauthorized('The second-factor code has expired');
  }
  if (challenge.attempts >= challenge.maxAttempts) {
    throw new ApiError(429, 'two_factor_attempts_exhausted', 'Too many wrong second-factor codes. Request a new one.');
  }

  const user = await loadEligibleUser({ id: challenge.userId }, providerFor(challenge) === 'phone-otp');
  if (!user || !user.email || challenge.email !== user.email) throw unauthorized('This account cannot sign in');
  await assertNoBannedIdentifier({ email: user.email, phone: user.phone, device: input.device });

  if (!matches(challenge.codeHash, codeHash(user.id, challenge.email, input.code.trim()))) {
    await prisma.twoFactorChallenge.update({
      where: { id: challenge.id },
      data: { attempts: { increment: 1 } },
    });
    throw unauthorized('The second-factor code is not correct');
  }

  const consumed = await prisma.twoFactorChallenge.updateMany({
    where: {
      id: challenge.id,
      consumedAt: null,
      expiresAt: { gt: new Date() },
      attempts: { lt: challenge.maxAttempts },
      deviceHash: hashes.deviceHash,
      fingerprintHash: hashes.fingerprintHash,
    },
    data: { consumedAt: new Date(), attempts: { increment: 1 } },
  });
  if (consumed.count !== 1) throw unauthorized('The second-factor code has already been used');

  await recordAccountIdentity(user.id, { email: user.email, phone: user.phone, device: input.device });
  try {
    await prisma.user.update({
      where: {
        id: user.id,
        status: { in: providerFor(challenge) === 'phone-otp' ? ['ACTIVE', 'PENDING_VERIFICATION'] : ['ACTIVE'] },
      },
      data: {
        status: 'ACTIVE',
        failedLoginCount: 0,
        lockedUntil: null,
        lastLoginAt: new Date(),
        emailVerified: user.emailVerified ?? new Date(),
      },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
      throw unauthorized('This account cannot sign in');
    }
    throw error;
  }

  return {
    id: user.id,
    role: user.role,
    name: user.name,
    phone: user.phone,
    email: user.email,
    deviceHash: hashes.deviceHash,
    fingerprintHash: hashes.fingerprintHash,
  };
}
