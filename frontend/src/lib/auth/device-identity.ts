import 'server-only';
import { createHmac } from 'node:crypto';
import { Prisma, prisma, type AccountIdentifierKind } from '../prisma';
import { env } from '../env';
import { forbidden } from '../http';

export type DeviceIdentity = {
  deviceId: string;
  deviceFingerprint?: string;
};

type IdentityInput = {
  email?: string | null;
  phone?: string | null;
  device?: DeviceIdentity;
};

function digest(kind: AccountIdentifierKind, value: string) {
  return createHmac('sha256', env().NEXTAUTH_SECRET).update(`${kind}:${value}`).digest('hex');
}

export function deviceHashes(device: DeviceIdentity) {
  return {
    deviceHash: digest('DEVICE', device.deviceId.trim().toLowerCase()),
    fingerprintHash: device.deviceFingerprint
      ? digest('DEVICE', device.deviceFingerprint.trim().toLowerCase())
      : null,
  };
}

export async function assertNoBannedIdentifier(input: IdentityInput): Promise<void> {
  const conditions: Prisma.BannedIdentifierWhereInput[] = [];
  if (input.email) conditions.push({ kind: 'EMAIL', valueHash: digest('EMAIL', input.email.trim().toLowerCase()) });
  if (input.phone) conditions.push({ kind: 'PHONE', valueHash: digest('PHONE', input.phone.trim()) });
  if (input.device) {
    const hashes = deviceHashes(input.device);
    conditions.push({ kind: 'DEVICE', valueHash: hashes.deviceHash });
  }
  if (conditions.length === 0) return;

  const accountConditions: Prisma.UserWhereInput[] = [];
  if (input.email) accountConditions.push({ email: input.email.trim().toLowerCase() });
  if (input.phone) accountConditions.push({ phone: input.phone.trim() });

  const [banned, legacyBannedAccount] = await Promise.all([
    prisma.bannedIdentifier.findFirst({
      where: { OR: conditions },
      select: { kind: true },
    }),
    accountConditions.length > 0
      ? prisma.user.findFirst({
          where: { status: 'BANNED', OR: accountConditions },
          select: { id: true },
        })
      : null,
  ]);
  if (banned || legacyBannedAccount) {
    throw forbidden('This email, phone number, or device is permanently banned from Bemz');
  }
}

export async function isBannedHash(kind: AccountIdentifierKind, valueHash: string | null | undefined) {
  if (!valueHash) return false;
  const banned = await prisma.bannedIdentifier.findFirst({
    where: { kind, valueHash },
    select: { id: true },
  });
  return banned !== null;
}

export async function recordAccountIdentity(userId: string, input: IdentityInput): Promise<void> {
  const identifiers: Prisma.AccountIdentifierCreateManyInput[] = [];
  if (input.email) identifiers.push({ userId, kind: 'EMAIL', valueHash: digest('EMAIL', input.email.trim().toLowerCase()) });
  if (input.phone) identifiers.push({ userId, kind: 'PHONE', valueHash: digest('PHONE', input.phone.trim()) });

  await prisma.$transaction(async (tx) => {
    const [account] = await tx.$queryRaw<Array<{ status: string }>>(Prisma.sql`
      SELECT "status" FROM "users" WHERE "id" = ${userId} FOR UPDATE
    `);
    if (!account || account.status === 'BANNED' || account.status === 'DELETED') {
      throw forbidden('A permanently banned account cannot be changed');
    }
    if (identifiers.length > 0) {
      await tx.accountIdentifier.createMany({ data: identifiers, skipDuplicates: true });
    }
    if (input.device) {
      const hashes = deviceHashes(input.device);
      await tx.userDevice.upsert({
        where: { userId_deviceHash: { userId, deviceHash: hashes.deviceHash } },
        update: {
          lastSeenAt: new Date(),
          ...(hashes.fingerprintHash ? { fingerprintHash: hashes.fingerprintHash } : {}),
        },
        create: { userId, ...hashes },
      });
    }
  });
}

export async function snapshotPermanentBan(
  tx: Prisma.TransactionClient,
  userId: string,
  current: IdentityInput,
  reason: string | undefined,
): Promise<void> {
  const [identifiers, devices] = await Promise.all([
    tx.accountIdentifier.findMany({ where: { userId }, select: { kind: true, valueHash: true } }),
    tx.userDevice.findMany({ where: { userId }, select: { deviceHash: true } }),
  ]);
  const banned = new Map<string, Prisma.BannedIdentifierCreateManyInput>();
  const add = (kind: AccountIdentifierKind, valueHash: string | null | undefined) => {
    if (valueHash) banned.set(`${kind}:${valueHash}`, { kind, valueHash, reason, sourceUserId: userId });
  };

  for (const identifier of identifiers) add(identifier.kind, identifier.valueHash);
  for (const device of devices) add('DEVICE', device.deviceHash);
  if (current.email) add('EMAIL', digest('EMAIL', current.email.trim().toLowerCase()));
  if (current.phone) add('PHONE', digest('PHONE', current.phone.trim()));
  if (current.device) {
    const hashes = deviceHashes(current.device);
    add('DEVICE', hashes.deviceHash);
  }

  if (banned.size > 0) {
    await tx.bannedIdentifier.createMany({ data: [...banned.values()], skipDuplicates: true });
  }
}
