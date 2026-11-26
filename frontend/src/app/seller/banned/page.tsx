import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSessionUser, getSellerShopContext } from '@/lib/auth/guards';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Shop permanently banned' };

export default async function BannedShopPage() {
  const user = await getSessionUser();
  if (!user) redirect('/login?callbackUrl=%2Fseller');

  const context = await getSellerShopContext(user);
  if (!context) redirect('/seller/open');
  if (context.shop.status !== 'BANNED') redirect('/seller');

  return (
    <section className="card mx-auto max-w-2xl space-y-4 p-6">
      <p className="text-xs font-semibold uppercase tracking-wide text-clay-800">Seller access ended</p>
      <h1 className="text-2xl font-bold text-ink-950">This shop is permanently banned</h1>
      <p className="text-sm text-ink-600">
        Repeated negative shop reviews or an administrator decision permanently closed this stall.
        Its listings, seller tools and order-management access are disabled.
      </p>
      <Link href="/account" className="inline-flex text-sm font-medium text-bemz-700 hover:underline">
        Return to your account
      </Link>
    </section>
  );
}
