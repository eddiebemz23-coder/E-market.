import 'server-only';
import { Prisma, prisma } from '../prisma';
import { conflict, forbidden, notFound, unprocessable } from '../http';
import { notifyAccountChange } from '../email';

const closureRequestSelect = {
  id: true,
  status: true,
  reason: true,
  requestedAt: true,
  reviewedAt: true,
  reviewReason: true,
} as const;

async function assertAccountCanClose(db: Prisma.TransactionClient, userId: string) {
  const openOrders = await db.order.count({
    where: {
      OR: [{ buyerId: userId }, { shop: { ownerId: userId } }],
      status: { in: ['AWAITING_PAYMENT', 'AWAITING_CONFIRMATION', 'CONFIRMED', 'PACKED', 'OUT_FOR_DELIVERY'] },
    },
  });
  if (openOrders > 0) {
    throw unprocessable(
      `${openOrders} order${openOrders === 1 ? ' is' : 's are'} still open — finish or cancel ${openOrders === 1 ? 'it' : 'them'} before account closure`,
    );
  }

  const unresolvedShop = await db.shop.findFirst({
    where: { ownerId: userId, deletedAt: null, status: { in: ['ACTIVE', 'PENDING', 'SUSPENDED'] } },
    select: { name: true },
  });
  if (unresolvedShop) {
    throw unprocessable(`Close or resolve "${unresolvedShop.name}" first — listings and seller activity must stop before account closure`);
  }

  const unsettledPayouts = await db.payout.count({
    where: { shop: { ownerId: userId }, status: { in: ['REQUESTED', 'APPROVED'] } },
  });
  if (unsettledPayouts > 0) {
    throw unprocessable('A seller payout is still in flight — support must settle it before account closure');
  }
}

export async function requestAccountClosure(userId: string, reason?: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, status: true },
  });
  if (!user) throw notFound('Account not found');
  if (user.status !== 'ACTIVE') throw conflict('Only an active account can request closure');
  if (!user.email) throw unprocessable('Add an email address before requesting account closure');

  const existing = await prisma.accountClosureRequest.findUnique({
    where: { userId },
    select: { status: true },
  });
  if (existing?.status === 'PENDING') throw conflict('Your account closure request is already waiting for admin review');
  if (existing?.status === 'APPROVED') throw conflict('This account has already been closed');

  await assertAccountCanClose(prisma, userId);

  const data = {
    reason: reason?.trim() || null,
    status: 'PENDING' as const,
    requestedAt: new Date(),
    reviewedAt: null,
    reviewedById: null,
    reviewReason: null,
  };
  return prisma.accountClosureRequest.upsert({
    where: { userId },
    create: { userId, ...data },
    update: data,
    select: closureRequestSelect,
  });
}

export async function reviewAccountClosure(
  requestId: string,
  params: { decision: 'APPROVE' | 'REJECT'; reason: string; actorId: string },
) {
  const reviewReason = params.reason.trim();
  if (reviewReason.length < 5) throw unprocessable('Give a reason of at least 5 characters for the audit trail');

  const outcome = await prisma.$transaction(async (tx) => {
    const request = await tx.accountClosureRequest.findUnique({
      where: { id: requestId },
      include: { user: { select: { id: true, name: true, email: true, status: true } } },
    });
    if (!request) throw notFound('Account closure request not found');
    if (request.status !== 'PENDING') throw conflict('This closure request has already been decided');
    if (params.decision === 'APPROVE' && request.userId === params.actorId) {
      throw forbidden('An admin cannot approve their own account closure request');
    }
    if (request.user.status === 'BANNED') throw conflict('A permanently banned account cannot be closed through this request');
    if (request.user.status === 'DELETED') throw conflict('This account is already closed');
    if (!request.user.email) throw unprocessable('The account has no email address for the closure decision');

    const approved = params.decision === 'APPROVE';
    const reviewedAt = new Date();
    try {
      await tx.accountClosureRequest.update({
        where: { id: requestId, status: 'PENDING' },
        data: {
          status: approved ? 'APPROVED' : 'REJECTED',
          reviewedAt,
          reviewedById: params.actorId,
          reviewReason,
        },
        select: { id: true },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw conflict('This closure request has already been decided');
      }
      throw error;
    }

    if (approved) {
      await assertAccountCanClose(tx, request.userId);
      try {
        await tx.user.update({
          where: { id: request.userId, status: { notIn: ['BANNED', 'DELETED'] } },
          data: {
            status: 'DELETED',
            deletedAt: reviewedAt,
            name: null,
            email: null,
            emailVerified: null,
            phone: `deleted:${request.userId}`,
            phoneVerified: null,
            passwordHash: null,
            avatarUrl: null,
            avatarPublicId: null,
            gender: null,
            dateOfBirth: null,
            marketingOptIn: false,
            whatsappOptIn: false,
          },
          select: { id: true },
        });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
          throw conflict('The account status changed before the closure could be completed');
        }
        throw error;
      }
      await tx.twoFactorChallenge.updateMany({
        where: { userId: request.userId, consumedAt: null },
        data: { consumedAt: reviewedAt },
      });
    } else {
      await tx.notification.create({
        data: {
          userId: request.userId,
          channel: 'IN_APP',
          status: 'SENT',
          template: 'account_closure_rejected',
          title: 'Your account closure request was not approved',
          body: reviewReason,
          sentAt: reviewedAt,
        },
      });
    }

    await tx.accountClosureDecision.create({
      data: {
        requestId,
        decision: approved ? 'APPROVE' : 'REJECT',
        reason: reviewReason,
        reviewedById: params.actorId,
      },
    });

    return {
      approved,
      userId: request.userId,
      email: request.user.email,
      name: request.user.name,
      reviewReason,
    };
  });

  await notifyAccountChange({
    userId: outcome.userId,
    recipients: [outcome.email],
    template: outcome.approved ? 'account_closure_approved' : 'account_closure_rejected',
    subject: outcome.approved ? 'Bemz: your account closure request was approved' : 'Bemz: your account closure request was not approved',
    message: outcome.approved
      ? `Hello${outcome.name ? ` ${outcome.name}` : ''},\n\nAn app admin approved your request to close your Bemz Africa account. Your account is now closed and you can no longer sign in.\n\nAdmin note: ${outcome.reviewReason}\n\nOrder, payment, and audit records that must be retained are kept as described in our Privacy Policy.`
      : `Hello${outcome.name ? ` ${outcome.name}` : ''},\n\nAn app admin did not approve your request to close your Bemz Africa account. Your account remains active.\n\nAdmin note: ${outcome.reviewReason}\n\nYou can review the note and submit a new request from your account settings if circumstances change.`,
  });

  return { status: outcome.approved ? 'APPROVED' : 'REJECTED' };
}
