import 'server-only';
import { Prisma, prisma, type AuditEntity, type CurrencyCode, type OrderStatus } from '../prisma';
import { conflict, notFound, unprocessable } from '../http';
import { notifyAccountChange } from '../email';
import { env } from '../env';
import { snapshotPermanentBan } from '../auth/device-identity';

/**
 * What the platform team does to other people's listings, shops and accounts.
 *
 * Every write here lands in `AuditLog` with a named actor and a reason. Permanent bans flip
 * `status` rather than deleting rows, and account bans also snapshot every known email, phone
 * and device hash into an immutable denylist. Existing sessions are rejected by the guards and
 * by the device denylist check in the session callback.
 */

/**
 * Every admin decision that touches a person's account or livelihood also reaches their inbox.
 * The decision itself never depends on delivery — a failed send is logged, not rolled back.
 */
function emailAccountChange(
  to: string | null,
  userId: string,
  template: string,
  subject: string,
  message: string,
) {
  return notifyAccountChange({ recipients: [to], userId, template, subject, message });
}

/**
 * `POST /api/admin/products/[id]/moderate`
 *
 * Rejection keeps the listing: the seller needs to see what was refused and fix it, and a
 * deleted listing cannot be appealed.
 */
export async function moderateProduct(
  productId: string,
  params: { decision: 'APPROVE' | 'REJECT'; reason?: string; actorId: string },
) {
  const product = await prisma.product.findUnique({
    where: { id: productId },
    select: { id: true, title: true, slug: true, status: true, shopId: true, shop: { select: { ownerId: true, name: true, slug: true, owner: { select: { email: true } } } } },
  });
  if (!product) throw notFound('Listing not found');
  if (product.status === 'ARCHIVED') throw conflict('The seller archived this listing — there is nothing to approve');

  const status = params.decision === 'APPROVE' ? 'ACTIVE' : 'REJECTED';

  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.product.update({
      where: { id: productId },
      data: {
        status,
        rejectionReason: status === 'REJECTED' ? params.reason ?? 'Does not meet our listing rules' : null,
        moderatedAt: new Date(),
        moderatedById: params.actorId,
        // Approved once, this listing no longer needs a first look on every edit. A listing that
        // is later rejected is sent back through the queue by the seller-side status check.
        ...(status === 'ACTIVE' ? { requiresModeration: false } : {}),
      },
      select: { id: true, status: true, title: true, slug: true, rejectionReason: true },
    });

    await tx.auditLog.create({
      data: {
        actorId: params.actorId,
        action: status === 'ACTIVE' ? 'PRODUCT_APPROVE' : 'PRODUCT_REJECT',
        entity: 'PRODUCT',
        entityId: productId,
        reason: params.reason,
        before: { status: product.status },
        after: { status },
      },
    });

    await tx.notification.create({
      data: {
        userId: product.shop.ownerId,
        channel: 'IN_APP',
        status: 'SENT',
        template: status === 'ACTIVE' ? 'product_approved' : 'product_rejected',
        title: status === 'ACTIVE' ? 'Your listing is live' : 'Listing needs a fix',
        body:
          status === 'ACTIVE'
            ? `${product.title} is now visible in ${product.shop.name}.`
            : params.reason ?? 'Edit the listing and submit it again.',
        data: { productId, slug: `/${product.shop.slug}/product/${product.slug}` },
        sentAt: new Date(),
      },
    });

    return row;
  });

  await emailAccountChange(
    product.shop.owner.email,
    product.shop.ownerId,
    status === 'ACTIVE' ? 'product_approved' : 'product_rejected',
    status === 'ACTIVE' ? `Bemz: "${product.title}" is live` : `Bemz: "${product.title}" needs a fix`,
    status === 'ACTIVE'
      ? `Your listing "${product.title}" in ${product.shop.name} has been approved and is now visible to buyers.`
      : `Your listing "${product.title}" in ${product.shop.name} was not approved.\n\nReason: ${params.reason ?? 'Does not meet our listing rules'}\n\nEdit the listing and submit it again.`,
  );

  return updated;
}

/**
 * `PATCH /api/admin/shops/[shopId]`
 *
 * Suspension hides the stall from discovery but leaves every order readable — a buyer who
 * ordered a mattress last week must still be able to see what they bought and who sold it.
 */
export async function setShopStatusByAdmin(
  shopId: string,
  params: { status?: 'ACTIVE' | 'SUSPENDED' | 'CLOSED' | 'BANNED'; reason?: string; verified?: boolean; actorId: string },
) {
  const shop = await prisma.shop.findUnique({
    where: { id: shopId },
    select: { id: true, name: true, slug: true, status: true, ownerId: true, isVerified: true, kycStatus: true, owner: { select: { email: true } } },
  });
  if (!shop) throw notFound('Shop not found');
  if (shop.status === 'BANNED') throw conflict('A permanently banned shop cannot be changed');
  if (params.status === 'BANNED' && !params.reason?.trim()) {
    throw unprocessable('A permanent shop ban requires a reason');
  }

  if (params.status === 'ACTIVE' && shop.kycStatus !== 'APPROVED') {
    throw unprocessable('Approve this seller’s ID documents before opening the shop');
  }

  const openOrders =
    params.status === 'CLOSED'
      ? await prisma.order.count({ where: { shopId, status: { in: ['CONFIRMED', 'PACKED', 'OUT_FOR_DELIVERY', 'AWAITING_CONFIRMATION'] } } })
      : 0;
  if (params.status === 'CLOSED' && openOrders > 0) {
    throw conflict(`${openOrders} order${openOrders === 1 ? '' : 's'} still awaiting fulfilment`);
  }

  const updated = await prisma.$transaction(async (tx) => {
    let row: Prisma.ShopGetPayload<{
      select: { id: true; name: true; slug: true; status: true; isVerified: true; vacationMode: true };
    }>;
    try {
      row = await tx.shop.update({
        where: { id: shopId, status: { not: 'BANNED' } },
        data: {
          ...(params.status ? { status: params.status } : {}),
          // A suspended or banned stall is not on holiday; clearing the flag stops a mixed signal.
          ...(params.status === 'SUSPENDED' || params.status === 'BANNED' ? { vacationMode: false } : {}),
          ...(params.status === 'BANNED' ? { bannedAt: new Date(), banReason: params.reason } : {}),
          ...(params.verified !== undefined ? { isVerified: params.verified } : {}),
        },
        select: { id: true, name: true, slug: true, status: true, isVerified: true, vacationMode: true },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw conflict('A permanently banned shop cannot be changed');
      }
      throw error;
    }

    await tx.auditLog.create({
      data: {
        actorId: params.actorId,
        action: params.status === 'BANNED'
          ? 'SHOP_BAN'
          : params.status === 'SUSPENDED'
            ? 'SHOP_SUSPEND'
            : params.status === 'CLOSED'
              ? 'SHOP_RESTORE'
              : 'SHOP_RESTORE',
        entity: 'SHOP',
        entityId: shopId,
        reason: params.reason,
        before: { status: shop.status, isVerified: shop.isVerified },
        after: { status: row.status, isVerified: row.isVerified },
      },
    });

    await tx.notification.create({
      data: {
        userId: shop.ownerId,
        channel: 'IN_APP',
        status: 'SENT',
        template: params.status ? `shop_${params.status.toLowerCase()}` : 'shop_verified',
        title:
          params.status === 'BANNED'
            ? 'Your shop is permanently banned'
            : params.status === 'SUSPENDED'
              ? 'Your shop is on hold'
              : params.status === 'CLOSED'
                ? 'Your shop is closed'
                : params.status === 'ACTIVE'
                  ? 'Your shop is open again'
                  : 'Your shop verification changed',
        body: params.reason ?? 'The platform team updated your shop status.',
        data: { shopId },
        sentAt: new Date(),
      },
    });

    return row;
  });

  const shopSubject =
    params.status === 'BANNED'
      ? `Bemz: ${shop.name} is permanently banned`
      : params.status === 'SUSPENDED'
        ? `Bemz: ${shop.name} is on hold`
        : params.status === 'CLOSED'
          ? `Bemz: ${shop.name} is closed`
          : params.status === 'ACTIVE'
            ? `Bemz: ${shop.name} is open again`
            : `Bemz: ${shop.name} verification changed`;
  await emailAccountChange(
    shop.owner.email,
    shop.ownerId,
    params.status ? `shop_${params.status.toLowerCase()}` : 'shop_verified',
    shopSubject,
    `${shopSubject.replace('Bemz: ', '')}.\n\n${params.reason ?? 'The platform team updated your shop status.'}\n\nSign in to your seller dashboard for details.`,
  );

  return updated;
}

/**
 * `PATCH /api/admin/users/[userId]`
 *
 * A ban is permanent and never a delete: orders, payouts already sent and reviews must keep
 * pointing at a real person for the dispute trail. Its email, phone and device hashes can never
 * sign in or register again.
 */
export async function setUserStatus(
  userId: string,
  params: { status: 'ACTIVE' | 'SUSPENDED' | 'BANNED'; reason?: string; actorId: string },
) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, phone: true, email: true, status: true, role: true },
  });
  if (!user) throw notFound('Account not found');
  if (user.status === 'BANNED') throw conflict('A permanently banned account cannot be restored');
  if ((user.role === 'ADMIN' || user.role === 'SUPER_ADMIN') && params.status !== 'ACTIVE') {
    throw unprocessable('A platform-team account cannot be suspended through the API');
  }
  if (params.status === 'BANNED' && !params.reason?.trim()) {
    throw unprocessable('A permanent account ban requires a reason');
  }

  const openOrders = await prisma.order.count({ where: { buyerId: userId, status: { in: ['AWAITING_PAYMENT', 'AWAITING_CONFIRMATION', 'CONFIRMED', 'PACKED', 'OUT_FOR_DELIVERY'] } } });

  const updated = await prisma.$transaction(async (tx) => {
    let row: Prisma.UserGetPayload<{
      select: {
        id: true;
        name: true;
        role: true;
        status: true;
        bannedAt: true;
        banReason: true;
        email: true;
        phone: true;
      };
    }>;
    try {
      row = await tx.user.update({
        where: { id: userId, status: { not: 'BANNED' } },
        data: {
          status: params.status,
          ...(params.status === 'BANNED'
            ? { bannedAt: new Date(), banReason: params.reason }
            : {}),
        },
        select: {
          id: true,
          name: true,
          role: true,
          status: true,
          bannedAt: true,
          banReason: true,
          email: true,
          phone: true,
        },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw conflict('A permanently banned account cannot be restored');
      }
      throw error;
    }
    if ((row.role === 'ADMIN' || row.role === 'SUPER_ADMIN') && params.status !== 'ACTIVE') {
      throw unprocessable('A platform-team account cannot be suspended through the API');
    }
    if (params.status === 'BANNED') {
      await snapshotPermanentBan(tx, userId, { email: row.email, phone: row.phone }, params.reason);
      const ownedShops = await tx.shop.findMany({
        where: { ownerId: userId, status: { not: 'BANNED' } },
        select: { id: true, name: true, status: true },
      });
      if (ownedShops.length > 0) {
        const bannedAt = new Date();
        const banReason = `Owner account permanently banned: ${params.reason}`;
        await tx.shop.updateMany({
          where: { ownerId: userId, status: { not: 'BANNED' } },
          data: { status: 'BANNED', bannedAt, banReason, vacationMode: false },
        });
        for (const shop of ownedShops) {
          await tx.auditLog.create({
            data: {
              actorId: params.actorId,
              action: 'SHOP_BAN',
              entity: 'SHOP',
              entityId: shop.id,
              reason: banReason,
              before: { status: shop.status },
              after: { status: 'BANNED' },
            },
          });
          await tx.notification.create({
            data: {
              userId,
              channel: 'IN_APP',
              status: 'SENT',
              template: 'shop_banned',
              title: `${shop.name} is permanently banned`,
              body: 'This shop closed because its owner account was permanently banned.',
              data: { shopId: shop.id },
              sentAt: bannedAt,
            },
          });
        }
      }
    }

    await tx.auditLog.create({
      data: {
        actorId: params.actorId,
        action: params.status === 'ACTIVE' ? 'USER_UNBAN' : 'USER_BAN',
        entity: 'USER',
        entityId: userId,
        reason: params.reason,
        before: { status: user.status },
        after: { status: params.status, openOrders },
      },
    });

    return row;
  });

  if (user.status === updated.status) return { ...updated, openOrders };

  const statusCopy =
    params.status === 'ACTIVE'
      ? {
          subject: 'Bemz: your account is active again',
          body: 'The platform team restored your account. You can sign in, buy and sell as before.',
        }
      : params.status === 'SUSPENDED'
        ? {
            subject: 'Bemz: your account is on hold',
            body: `The platform team suspended your account while a matter is looked into.\n\nReason: ${params.reason ?? 'Contact support for details.'}\n\nYou cannot sign in or check out until it is restored. Your orders and listings are kept.`,
          }
        : {
            subject: 'Bemz: your account has been banned',
            body: `The platform team permanently banned your account.\n\nReason: ${params.reason ?? 'Contact support for details.'}\n\nYour email, phone number and known devices cannot sign in or register again. Any shops you own are also permanently closed. Your order history and reviews are kept for the dispute trail.`,
          };

  await prisma.notification.create({
    data: {
      userId,
      channel: 'IN_APP',
      status: 'SENT',
      template: `user_${params.status.toLowerCase()}`,
      title: statusCopy.subject.replace('Bemz: ', ''),
      body: statusCopy.body,
      sentAt: new Date(),
    },
  });
  await emailAccountChange(user.email, userId, `user_${params.status.toLowerCase()}`, statusCopy.subject, statusCopy.body);

  return { ...updated, openOrders };
}

/**
 * `GET /api/admin/users`
 *
 * The verification desk: every account, newest first, with both verification stamps visible so
 * an operator can see at a glance who proved their phone and email and who has not.
 */
export async function listUsers(params: {
  q?: string;
  status?: 'ACTIVE' | 'PENDING_VERIFICATION' | 'SUSPENDED' | 'BANNED';
  role?: 'BUYER' | 'SELLER' | 'ADMIN' | 'SUPER_ADMIN';
  unverifiedOnly?: boolean;
  page: number;
  perPage: number;
}) {
  const where: Prisma.UserWhereInput = {
    deletedAt: null,
    ...(params.status ? { status: params.status } : {}),
    ...(params.role ? { role: params.role } : {}),
    ...(params.unverifiedOnly ? { OR: [{ phoneVerified: null }, { emailVerified: null }] } : {}),
    ...(params.q
      ? {
          AND: [
            {
              OR: [
                { name: { contains: params.q, mode: 'insensitive' } },
                { phone: { contains: params.q } },
                { email: { contains: params.q, mode: 'insensitive' } },
              ],
            },
          ],
        }
      : {}),
  };

  const [total, rows, pending, unverified] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      select: {
        id: true,
        name: true,
        phone: true,
        email: true,
        role: true,
        status: true,
        phoneVerified: true,
        emailVerified: true,
        createdAt: true,
        lastLoginAt: true,
        country: { select: { code: true, name: true } },
        _count: { select: { shopsOwned: true } },
      },
      orderBy: { createdAt: 'desc' },
      skip: (params.page - 1) * params.perPage,
      take: params.perPage,
    }),
    prisma.user.count({ where: { deletedAt: null, status: 'PENDING_VERIFICATION' } }),
    prisma.user.count({ where: { deletedAt: null, OR: [{ phoneVerified: null }, { emailVerified: null }] } }),
  ]);

  return {
    items: rows.map(({ _count, ...row }) => ({ ...row, shopCount: _count.shopsOwned })),
    total,
    page: params.page,
    perPage: params.perPage,
    hasMore: params.page * params.perPage < total,
    counts: { pendingVerification: pending, unverified },
  };
}

/**
 * `POST /api/admin/users/[userId]/verify`
 *
 * Manual verification for accounts whose OTP never landed (SIM swapped, email in spam). Stamps
 * whichever channel is still unproven and activates a PENDING_VERIFICATION account. A suspended
 * or banned account is refused — verification is not a back door around a restriction.
 */
export async function verifyUserByAdmin(userId: string, params: { reason?: string; actorId: string }) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, phone: true, email: true, status: true, phoneVerified: true, emailVerified: true },
  });
  if (!user) throw notFound('Account not found');
  if (user.status === 'SUSPENDED' || user.status === 'BANNED' || user.status === 'DELETED') {
    throw unprocessable('This account is restricted — restore access before verifying it');
  }
  if (user.phoneVerified && (!user.email || user.emailVerified)) {
    throw conflict('This account is already verified on every channel it has');
  }

  const now = new Date();
  const updated = await prisma.$transaction(async (tx) => {
    let row: Prisma.UserGetPayload<{
      select: { id: true; name: true; status: true; phoneVerified: true; emailVerified: true };
    }>;
    try {
      row = await tx.user.update({
        where: { id: userId, status: { notIn: ['SUSPENDED', 'BANNED', 'DELETED'] } },
        data: {
          phoneVerified: user.phoneVerified ?? now,
          ...(user.email ? { emailVerified: user.emailVerified ?? now } : {}),
          ...(user.status === 'PENDING_VERIFICATION' ? { status: 'ACTIVE' } : {}),
        },
        select: { id: true, name: true, status: true, phoneVerified: true, emailVerified: true },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw unprocessable('This account is restricted — restore access before verifying it');
      }
      throw error;
    }

    await tx.auditLog.create({
      data: {
        actorId: params.actorId,
        action: 'USER_VERIFY',
        entity: 'USER',
        entityId: userId,
        reason: params.reason,
        before: { status: user.status, phoneVerified: user.phoneVerified, emailVerified: user.emailVerified },
        after: { status: row.status, phoneVerified: row.phoneVerified, emailVerified: row.emailVerified },
      },
    });

    await tx.notification.create({
      data: {
        userId,
        channel: 'IN_APP',
        status: 'SENT',
        template: 'account_verified',
        title: 'Your account is verified',
        body: 'The platform team verified your account. You can buy and sell without limits.',
        sentAt: now,
      },
    });

    return row;
  });

  await notifyAccountChange({
    recipients: [user.email],
    userId,
    template: 'account_verified',
    subject: 'Bemz: your account is verified',
    message: `Hello${user.name ? ` ${user.name}` : ''},\n\nThe Bemz platform team has verified your account.\n\nSign in with a verification code or your password to review your account.`,
  });

  return updated;
}

/**
 * The support file on one account: who they are, what they sell, whether anything of theirs is
 * still moving, and the money trails a dispute would need.
 *
 * No password hash, no OTP rows, no session data — an admin screen that can read a credential
 * is a credential-leak surface with a nice UI.
 */
export async function adminUserCase(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      phone: true,
      email: true,
      role: true,
      status: true,
      bannedAt: true,
      banReason: true,
      phoneVerified: true,
      emailVerified: true,
      country: true,
      preferredCurrency: true,
      createdAt: true,
      lastLoginAt: true,
      closureRequest: {
        select: {
          status: true,
          reason: true,
          requestedAt: true,
          reviewedAt: true,
          reviewReason: true,
          decisions: {
            select: {
              id: true,
              decision: true,
              reason: true,
              createdAt: true,
              reviewedBy: { select: { id: true, name: true, email: true } },
            },
            orderBy: { createdAt: 'desc' },
          },
        },
      },
      shopsOwned: {
        select: { id: true, name: true, slug: true, status: true, kycStatus: true, ratingAvg: true, ratingCount: true, negativeReviewCount: true, bannedAt: true, banReason: true, totalSalesCount: true },
      },
    },
  });
  if (!user) throw notFound('Account not found');

  const [asBuyer, openAsBuyer, asSeller, recentPayments] = await Promise.all([
    prisma.order.count({ where: { buyerId: userId } }),
    prisma.order.count({ where: { buyerId: userId, status: { in: ['CONFIRMED', 'PACKED', 'OUT_FOR_DELIVERY'] } } }),
    prisma.order.count({ where: { shop: { ownerId: userId } } }),
    prisma.payment.findMany({
      where: { order: { buyerId: userId } },
      select: { id: true, provider: true, status: true, amountMinor: true, currency: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
      take: 10,
    }),
  ]);

  const { shopsOwned, ...account } = user;

  return {
    account,
    shops: shopsOwned.map((shop) => ({ ...shop, ratingAvg: shop.ratingAvg === null ? null : Number(shop.ratingAvg) })),
    orders: { placed: asBuyer, inFlight: openAsBuyer, soldAsSeller: asSeller },
    // `amountMinor` is a BigInt column and `NextResponse.json` cannot serialise one, so the
    // projection narrows it here like every other service view does.
    recentPayments: recentPayments.map((payment) => ({ ...payment, amountMinor: Number(payment.amountMinor) })),
  };
}

/** The five queues the platform team works through in the morning. */
export async function moderationQueues() {
  const [products, shops, kyc, reviews, closureRequests] = await Promise.all([
    prisma.product.findMany({
      where: { status: 'PENDING_REVIEW', deletedAt: null },
      select: {
        id: true,
        title: true,
        slug: true,
        startingPriceMinor: true,
        currency: true,
        createdAt: true,
        images: { where: { variantId: null }, orderBy: { position: 'asc' }, take: 1, select: { url: true } },
        shop: { select: { id: true, name: true, slug: true, kycStatus: true, totalSalesCount: true } },
        categories: { where: { isPrimary: true }, select: { category: { select: { name: true, requiresKyc: true } } } },
      },
      orderBy: { createdAt: 'asc' },
      take: 50,
    }),
    prisma.shop.findMany({
      where: { status: 'PENDING', deletedAt: null },
      select: {
        id: true,
        name: true,
        slug: true,
        createdAt: true,
        kycStatus: true,
        country: { select: { code: true, name: true } },
        baseDistrict: { select: { name: true } },
        owner: { select: { id: true, name: true, phone: true, phoneVerified: true } },
        _count: { select: { products: true } },
      },
      orderBy: { createdAt: 'asc' },
      take: 50,
    }),
    prisma.kycDocument.findMany({
      where: { status: 'SUBMITTED' },
      select: {
        id: true,
        type: true,
        status: true,
        createdAt: true,
        expiresAt: true,
        shopId: true,
        shop: { select: { id: true, name: true, slug: true, nationalIdNumber: true, taxPin: true } },
      },
      orderBy: { createdAt: 'asc' },
      take: 50,
    }),
    prisma.review.count({ where: { status: 'PENDING' } }),
    prisma.accountClosureRequest.findMany({
      where: { status: 'PENDING' },
      select: {
        id: true,
        userId: true,
        reason: true,
        requestedAt: true,
        user: { select: { id: true, name: true, email: true, phone: true, role: true, status: true } },
      },
      orderBy: { requestedAt: 'asc' },
      take: 50,
    }),
  ]);

  return {
    products: products.map((product) => ({
      ...product,
      imageUrl: product.images[0]?.url ?? null,
      primaryCategory: product.categories[0]?.category ?? null,
    })),
    shops,
    kycDocuments: kyc,
    pendingReviewCount: reviews,
    closureRequests,
  };
}

/**
 * `GET /api/admin/metrics`
 *
 * GMV counts money the buyer actually paid, so an unpaid basket never inflates the number in
 * a board deck. Commission is the platform fee on those same orders.
 */
export async function adminMetrics(days = 30, now = new Date()) {
  const since = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
  const previousSince = new Date(since.getTime() - days * 24 * 60 * 60 * 1000);

  // Money the platform actually holds: past payment, not cancelled or refunded.
  const paidStatuses: OrderStatus[] = ['CONFIRMED', 'PACKED', 'OUT_FOR_DELIVERY', 'DELIVERED'];

  const [current, previous, byStatus, newShops, newBuyers, rails, cancellations, refunds] = await Promise.all([
    prisma.order.aggregate({
      where: { placedAt: { gte: since }, status: { in: paidStatuses } },
      _sum: { totalMinor: true, platformFeeMinor: true, subtotalMinor: true, shippingFeeMinor: true, discountMinor: true },
      _count: { _all: true },
      _avg: { totalMinor: true },
    }),
    prisma.order.aggregate({
      where: { placedAt: { gte: previousSince, lt: since }, status: { in: paidStatuses } },
      _sum: { totalMinor: true, platformFeeMinor: true },
      _count: { _all: true },
    }),
    prisma.order.groupBy({ by: ['status'], where: { placedAt: { gte: since } }, _count: { _all: true } }),
    prisma.shop.count({ where: { createdAt: { gte: since } } }),
    prisma.user.count({ where: { createdAt: { gte: since }, role: 'BUYER' } }),
    prisma.payment.groupBy({
      by: ['provider'],
      where: { createdAt: { gte: since }, status: 'SUCCEEDED' },
      _count: { _all: true },
      _sum: { amountMinor: true },
    }),
    prisma.order.count({ where: { placedAt: { gte: since }, status: 'CANCELLED' } }),
    prisma.refund.aggregate({ where: { createdAt: { gte: since }, status: 'SUCCEEDED' }, _sum: { amountMinor: true }, _count: { _all: true } }),
  ]);

  const gmvMinor = Number(current._sum.totalMinor ?? 0n);
  const previousGmv = Number(previous._sum.totalMinor ?? 0n);

  // Currency is not stored on the metric; the dominant order currency is what the deck quotes.
  const dominant = await prisma.order.groupBy({
    by: ['currency'],
    where: { placedAt: { gte: since }, status: { in: paidStatuses } },
    _count: { _all: true },
    orderBy: { _count: { currency: 'desc' } },
    take: 1,
  });
  const currency = (dominant[0]?.currency ?? 'UGX') as CurrencyCode;

  const [topShops, topCategories, unpaidReservations] = await Promise.all([
    prisma.order.groupBy({
      by: ['shopId'],
      where: { placedAt: { gte: since }, status: { in: paidStatuses } },
      _sum: { totalMinor: true },
      _count: { _all: true },
      orderBy: { _sum: { totalMinor: 'desc' } },
      take: 10,
    }),
    prisma.orderItem.groupBy({
      by: ['productId'],
      where: { order: { placedAt: { gte: since }, status: { in: paidStatuses } } },
      _sum: { quantity: true, totalMinor: true },
      orderBy: { _sum: { totalMinor: 'desc' } },
      take: 10,
    }),
    prisma.order.count({ where: { status: 'AWAITING_PAYMENT', expiresAt: { lt: now } } }),
  ]);

  const shopRows = await prisma.shop.findMany({
    where: { id: { in: topShops.map((row) => row.shopId) } },
    select: { id: true, name: true, slug: true },
  });
  const productRows = await prisma.product.findMany({
    where: { id: { in: topCategories.map((row) => row.productId) } },
    select: { id: true, title: true, slug: true, shop: { select: { slug: true } } },
  });

  const delta = previousGmv === 0 ? null : ((gmvMinor - previousGmv) / previousGmv) * 100;

  return {
    window: { days, since, to: now, previousSince },
    currency,
    commissionBpsDefault: env().PLATFORM_COMMISSION_DEFAULT_BPS,
    gmv: {
      minor: gmvMinor,
      previousMinor: previousGmv,
      deltaPct: delta === null ? null : Math.round(delta * 10) / 10,
      orderCount: current._count._all,
      averageOrderMinor: Math.round(current._avg.totalMinor ?? 0),
      platformFeeMinor: Number(current._sum.platformFeeMinor ?? 0n),
      shippingMinor: Number(current._sum.shippingFeeMinor ?? 0n),
      discountsMinor: Number(current._sum.discountMinor ?? 0n),
    },
    ordersByStatus: byStatus.map((row) => ({ status: row.status, count: row._count._all })),
    cancellations: { count: cancellations, ratePct: current._count._all + cancellations === 0 ? 0 : Math.round((cancellations / (current._count._all + cancellations)) * 1000) / 10 },
    refunds: { count: refunds._count._all, minor: Number(refunds._sum.amountMinor ?? 0n) },
    growth: { newShops, newBuyers },
    paymentMix: rails.map((row) => ({
      provider: row.provider,
      count: row._count._all,
      minor: Number(row._sum.amountMinor ?? 0n),
    })),
    topShops: topShops.map((row) => {
      const shop = shopRows.find((candidate) => candidate.id === row.shopId);
      return shop ? { ...shop, orderCount: row._count._all, gmvMinor: Number(row._sum.totalMinor ?? 0n) } : null;
    }).filter((row): row is NonNullable<typeof row> => row !== null),
    topProducts: topCategories.map((row) => {
      const product = productRows.find((candidate) => candidate.id === row.productId);
      return product
        ? { id: product.id, title: product.title, slug: product.slug, shopSlug: product.shop.slug, sold: row._sum.quantity ?? 0, minor: Number(row._sum.totalMinor ?? 0n) }
        : null;
    }).filter((row): row is NonNullable<typeof row> => row !== null),
    alerts: {
      // Reservations that outlived their TTL still hold stock, so the job needs running.
      expiredUnpaidOrders: unpaidReservations,
      shopsAwaitingKyc: await prisma.shop.count({ where: { kycStatus: { in: ['SUBMITTED', 'UNDER_REVIEW'] }, deletedAt: null } }),
      productsAwaitingModeration: await prisma.product.count({ where: { status: 'PENDING_REVIEW', deletedAt: null } }),
    },
  };
}

/** `GET /api/admin/audit` — who changed what, newest first. */
export async function auditTrail(params: { entity?: AuditEntity; entityId?: string; actorId?: string; page: number; perPage: number }) {
  const where: Prisma.AuditLogWhereInput = {
    ...(params.entity ? { entity: params.entity } : {}),
    ...(params.entityId ? { entityId: params.entityId } : {}),
    ...(params.actorId ? { actorId: params.actorId } : {}),
  };

  const [total, rows] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({
      where,
      include: { actor: { select: { id: true, name: true, role: true } } },
      orderBy: { createdAt: 'desc' },
      skip: (params.page - 1) * params.perPage,
      take: params.perPage,
    }),
  ]);

  return {
    items: rows.map((row) => ({
      id: row.id,
      createdAt: row.createdAt,
      action: row.action,
      entity: row.entity,
      entityId: row.entityId,
      reason: row.reason,
      actor: row.actor,
      before: row.before ?? null,
      after: row.after ?? null,
    })),
    total,
    page: params.page,
    perPage: params.perPage,
    hasMore: params.page * params.perPage < total,
  };
}

/** The named accounts an admin can act as — the picker on the audit page. */
export async function adminStaff() {
  return prisma.user.findMany({
    where: { role: { in: ['ADMIN', 'SUPER_ADMIN'] } },
    select: { id: true, name: true, phone: true, status: true, lastLoginAt: true },
    orderBy: { name: 'asc' },
  });
}
