import 'server-only';
import type { NextAuthOptions, User as NextAuthUser } from 'next-auth';
import CredentialsProvider from 'next-auth/providers/credentials';
import type { UserRole } from '../prisma';
import { prisma } from '../prisma';
import { env } from '../env';
import { isBannedHash } from './device-identity';
import { consumeTwoFactorChallenge } from '../services/two-factor';

/**
 * Both sign-in paths prove a primary credential first, then spend an emailed second-factor
 * challenge before NextAuth mints a JWT. The challenge is bound to the browser device so a
 * copied code cannot complete a sign-in from another device.
 */

export type BemzSessionUser = {
  id: string;
  role: UserRole;
  name: string | null;
  phone: string | null;
  email: string | null;
  deviceHash?: string;
  fingerprintHash?: string | null;
};

type ChallengeCredentials = {
  challengeId?: string;
  code?: string;
  deviceId?: string;
  deviceFingerprint?: string;
};

export function isAccessRevoked(status: string): boolean {
  return status === 'PENDING_VERIFICATION' || status === 'SUSPENDED' || status === 'BANNED' || status === 'DELETED';
}

async function authorizeChallenge(provider: 'phone-otp' | 'password', credentials: ChallengeCredentials | undefined) {
  if (!credentials) return null;
  const challengeId = credentials.challengeId?.trim();
  const code = credentials.code?.trim();
  const deviceId = credentials.deviceId?.trim();
  if (!challengeId || !code || !deviceId) return null;

  const verified = await consumeTwoFactorChallenge({
    provider,
    challengeId,
    code,
    device: { deviceId, deviceFingerprint: credentials.deviceFingerprint?.trim() || undefined },
  });
  return {
    id: verified.id,
    role: verified.role,
    name: verified.name,
    phone: verified.phone,
    email: verified.email,
    deviceHash: verified.deviceHash,
    fingerprintHash: verified.fingerprintHash,
  } satisfies NextAuthUser & BemzSessionUser;
}

const challengeFields = {
  challengeId: { label: 'Second-factor challenge', type: 'text' },
  code: { label: 'Second-factor code', type: 'text' },
  deviceId: { label: 'Device', type: 'text' },
  deviceFingerprint: { label: 'Device fingerprint', type: 'text' },
};

export const authOptions: NextAuthOptions = {
  secret: env().NEXTAUTH_SECRET,
  session: { strategy: 'jwt', maxAge: 60 * 60 * 24 * 30, updateAge: 60 * 60 },
  pages: {
    signIn: '/login',
    error: '/login',
    verifyRequest: '/login',
  },
  providers: [
    CredentialsProvider({
      id: 'phone-otp',
      name: 'Phone code',
      credentials: challengeFields,
      authorize: (credentials) => authorizeChallenge('phone-otp', credentials),
    }),
    CredentialsProvider({
      id: 'password',
      name: 'Password',
      credentials: challengeFields,
      authorize: (credentials) => authorizeChallenge('password', credentials),
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        const signedIn = user as NextAuthUser & BemzSessionUser;
        token.uid = signedIn.id;
        token.role = signedIn.role;
        token.deviceHash = signedIn.deviceHash;
        token.fingerprintHash = signedIn.fingerprintHash;
      }
      return token;
    },
    async session({ session, token }) {
      const deviceHash = typeof token.deviceHash === 'string' ? token.deviceHash : null;
      const fingerprintHash = typeof token.fingerprintHash === 'string' ? token.fingerprintHash : null;
      if (deviceHash && (await isBannedHash('DEVICE', deviceHash))) {
        return { ...session, expires: new Date(0).toISOString() };
      }
      if (token.uid) {
        const account = await prisma.user.findUnique({
          where: { id: String(token.uid) },
          select: { status: true },
        });
        if (!account || isAccessRevoked(account.status)) {
          return { ...session, expires: new Date(0).toISOString() };
        }
        session.user.id = String(token.uid);
        (session.user as BemzSessionUser).role = token.role as UserRole;
        (session.user as BemzSessionUser).deviceHash = deviceHash ?? undefined;
        (session.user as BemzSessionUser).fingerprintHash = fingerprintHash;
      }
      return session;
    },
  },
};
