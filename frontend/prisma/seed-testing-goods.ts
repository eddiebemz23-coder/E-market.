import { createHash } from 'node:crypto';
import {
  PrismaClient,
  ProductStatus,
  StockMovementReason,
  type CurrencyCode,
} from '@prisma/client';

const prisma = new PrismaClient();
const dryRun = process.argv.includes('--dry-run');

type PriceSet = { UGX: number; KES: number; USD: number };

type TestingGood = {
  slug: string;
  title: string;
  subtitle: string;
  description: string;
  brand: string;
  categorySlug: string;
  imageBase: string;
  imageAlts: string[];
  weightGrams: number;
  prices: PriceSet;
  variants: {
    name: string;
    attributes: Record<string, string>;
    factor: number;
    compareFactor?: number;
    stock: number;
  }[];
};

const TESTING_GOODS: TestingGood[] = [
  {
    slug: 'tecno-spark-30c-android-smartphone',
    title: 'TEST — Tecno Spark 30C Android Smartphone',
    subtitle: 'Sample catalog item · 6.67-inch HD+ · 5000mAh',
    description:
      'A sample smartphone listing for testing the catalog, variants, stock, cart, checkout, and moderation flows. Replace these testing details before publishing a real offer.',
    brand: 'Tecno',
    categorySlug: 'smartphones',
    imageBase: '/images/products/tecno-spark-30c-android-smartphone',
    imageAlts: ['Sample Tecno Spark 30C, front view', 'Sample Tecno Spark 30C, rear view', 'Sample Tecno Spark 30C package'],
    weightGrams: 450,
    prices: { UGX: 649_000, KES: 6_500, USD: 65 },
    variants: [
      { name: '64GB / Black', attributes: { Storage: '64GB', Colour: 'Black' }, factor: 1, compareFactor: 1.12, stock: 24 },
      { name: '128GB / Blue', attributes: { Storage: '128GB', Colour: 'Blue' }, factor: 1.23, compareFactor: 1.1, stock: 11 },
    ],
  },
  {
    slug: 'hisense-43a4g-43-inch-smart-tv',
    title: 'TEST — Hisense 43A4G 43-inch Smart TV',
    subtitle: 'Sample catalog item · Full HD · VIDAA',
    description:
      'A sample television listing for testing product options, delivery estimates, stock reservations, and order totals. This is testing data and must be edited before publication.',
    brand: 'Hisense',
    categorySlug: 'tvs',
    imageBase: '/images/products/hisense-43a4g-43-inch-smart-tv',
    imageAlts: ['Sample Hisense smart TV, front view', 'Sample Hisense smart TV, rear view'],
    weightGrams: 7_500,
    prices: { UGX: 1_240_000, KES: 12_500, USD: 125 },
    variants: [
      { name: 'TV only', attributes: { Bundle: 'TV only' }, factor: 0.94, stock: 9 },
      { name: 'With wall mount', attributes: { Bundle: 'With wall mount' }, factor: 1, compareFactor: 1.15, stock: 6 },
    ],
  },
  {
    slug: 'sunmini-solar-home-kit-20w',
    title: 'TEST — Sunmini 20W Solar Home Kit',
    subtitle: 'Sample catalog item · Panel, power box and 3 bulbs',
    description:
      'A sample solar-kit listing for testing inventory, product attributes, category filters, and checkout. Replace the testing copy and confirm real specifications before publishing.',
    brand: 'Sunmini',
    categorySlug: 'power-solutions',
    imageBase: '/images/products/sunmini-solar-home-kit-20w',
    imageAlts: ['Sample 20W solar home kit with panel, bulbs and cables'],
    weightGrams: 3_200,
    prices: { UGX: 285_000, KES: 2_850, USD: 28.5 },
    variants: [
      { name: '20W / 3 bulbs', attributes: { Panel: '20W', Bulbs: '3' }, factor: 1, compareFactor: 1.1, stock: 40 },
    ],
  },
  {
    slug: 'kitenge-office-dress-made-to-order',
    title: 'TEST — Kitenge Office Dress',
    subtitle: 'Sample catalog item · Made to order',
    description:
      'A sample clothing listing for testing size variants, stock, filters, and seller editing. This record is deliberately marked as testing data and is not a real made-to-order offer.',
    brand: 'Maji Mpya Designs',
    categorySlug: 'kitenge-ankara',
    imageBase: '/images/products/kitenge-office-dress-made-to-order',
    imageAlts: ['Sample Kitenge office dress, full length', 'Sample Kitenge office dress, collar detail'],
    weightGrams: 350,
    prices: { UGX: 95_000, KES: 2_450, USD: 24.5 },
    variants: [
      { name: 'Small', attributes: { Size: 'S' }, factor: 1, stock: 14 },
      { name: 'Medium', attributes: { Size: 'M' }, factor: 1, stock: 22 },
      { name: 'Large', attributes: { Size: 'L' }, factor: 1.08, stock: 17 },
      { name: 'Extra Large', attributes: { Size: 'XL' }, factor: 1.16, stock: 8 },
    ],
  },
  {
    slug: 'premium-mitumba-oxford-shirt-men',
    title: 'TEST — Premium Mitumba Oxford Shirt',
    subtitle: 'Sample catalog item · Grade A second-hand',
    description:
      'A sample fashion listing for testing variant selection, stock, reviews, and seller tools. The condition and copy are fixtures for testing and must be replaced before publication.',
    brand: 'Unbranded',
    categorySlug: 'shirts-men',
    imageBase: '/images/products/premium-mitumba-oxford-shirt-men-1',
    imageAlts: ['Sample pale blue Oxford shirt on a hanger'],
    weightGrams: 250,
    prices: { UGX: 35_000, KES: 850, USD: 8.5 },
    variants: [
      { name: 'Medium', attributes: { Size: 'M' }, factor: 1, compareFactor: 1.35, stock: 30 },
      { name: 'Large', attributes: { Size: 'L' }, factor: 1, stock: 26 },
      { name: 'Extra Large', attributes: { Size: 'XL' }, factor: 1.12, stock: 12 },
    ],
  },
];

function marker(shopId: string, slug: string) {
  return createHash('sha256').update(`${shopId}:${slug}`).digest('hex').slice(0, 12).toUpperCase();
}

export function selectTestingGoods(shopId: string, existingSlugs: string[]): TestingGood[] {
  const existing = new Set(existingSlugs);
  const selected = TESTING_GOODS.filter((good) => existing.has(`testing-${good.slug}`));
  if (selected.length >= 3) return selected;

  const start = Number.parseInt(createHash('sha256').update(shopId).digest('hex').slice(0, 8), 16) % TESTING_GOODS.length;
  for (let offset = 0; offset < TESTING_GOODS.length && selected.length < 3; offset += 1) {
    const good = TESTING_GOODS[(start + offset) % TESTING_GOODS.length]!;
    if (!selected.includes(good)) selected.push(good);
  }
  return selected;
}

function minor(major: number) {
  return Math.round(major * 100);
}

function priceFor(good: TestingGood, currency: CurrencyCode) {
  return good.prices[currency as keyof PriceSet] ?? good.prices.USD;
}

async function seedShopGood(
  shop: { id: string; name: string; country: { currency: CurrencyCode } },
  good: TestingGood,
  categoryId: string,
) {
  const key = marker(shop.id, good.slug);
  const slug = `testing-${good.slug}`;
  const productSku = `TEST-PROD-${key}`;
  const currency = shop.country.currency;
  const basePrice = priceFor(good, currency);
  const variants = good.variants.map((variant, index) => ({
    ...variant,
    sku: `TEST-${key}-${index + 1}`,
    priceMinor: minor(basePrice * variant.factor),
    compareAtPriceMinor: variant.compareFactor ? minor(basePrice * variant.compareFactor) : null,
  }));
  const startingPriceMinor = Math.min(...variants.map((variant) => variant.priceMinor));
  const compareAtPriceMinor = Math.max(
    ...variants
      .filter((variant) => variant.priceMinor === startingPriceMinor && variant.compareAtPriceMinor !== null)
      .map((variant) => variant.compareAtPriceMinor as number),
    0,
  );

  let product = await prisma.product.findUnique({
    where: { shopId_slug: { shopId: shop.id, slug } },
    select: { id: true, sku: true, startingPriceMinor: true },
  });

  if (product && product.sku !== productSku) {
    throw new Error(`Refusing to overwrite an unrelated product at ${shop.name}/${slug}`);
  }
  const productAlreadyExisted = product !== null;

  if (!product) {
    if (dryRun) {
      return { shop: shop.name, product: good.title, created: true, variants: variants.length, images: good.imageAlts.length };
    }
    product = await prisma.product.create({
      data: {
        shopId: shop.id,
        slug,
        title: good.title,
        subtitle: good.subtitle,
        description: good.description,
        brand: good.brand,
        status: ProductStatus.DRAFT,
        fulfilmentType: 'SELLER_DELIVERY',
        currency,
        startingPriceMinor,
        discountPct: compareAtPriceMinor > startingPriceMinor
          ? Math.round(((compareAtPriceMinor - startingPriceMinor) / compareAtPriceMinor) * 100)
          : null,
        sku: productSku,
        weightGrams: good.weightGrams,
        requiresModeration: true,
        categories: { create: { categoryId, isPrimary: true } },
      },
      select: { id: true, sku: true, startingPriceMinor: true },
    });
  } else if (!dryRun) {
    await prisma.productCategory.upsert({
      where: { productId_categoryId: { productId: product.id, categoryId } },
      update: {},
      create: { productId: product.id, categoryId, isPrimary: true },
    });
    if (product.startingPriceMinor === null) {
      await prisma.product.update({ where: { id: product.id }, data: { startingPriceMinor } });
    }
  }

  if (dryRun) {
    return { shop: shop.name, product: good.title, created: false, variants: 0, images: 0 };
  }

  let createdVariants = 0;
  for (const variant of variants) {
    const existing = await prisma.productVariant.findUnique({
      where: { sku: variant.sku },
      select: { id: true, productId: true },
    });
    if (existing && existing.productId !== product.id) {
      throw new Error(`Variant SKU ${variant.sku} belongs to another product`);
    }
    if (existing) continue;

    const created = await prisma.productVariant.create({
      data: {
        productId: product.id,
        sku: variant.sku,
        name: variant.name,
        attributes: variant.attributes,
        priceMinor: variant.priceMinor,
        compareAtPriceMinor: variant.compareAtPriceMinor,
        currency,
        stockQuantity: variant.stock,
        lowStockThreshold: 5,
        isPrimary: createdVariants === 0,
      },
      select: { id: true },
    });
    createdVariants += 1;
    await prisma.inventoryMovement.create({
      data: {
        variantId: created.id,
        shopId: shop.id,
        reason: StockMovementReason.PURCHASE_IN,
        delta: variant.stock,
        balanceAfter: variant.stock,
        note: 'Testing-goods opening stock',
        idempotencyKey: `testing-goods:${variant.sku}:opening`,
      },
    });
  }

  for (const variant of variants) {
    for (const [name, value] of Object.entries(variant.attributes)) {
      await prisma.productAttribute.upsert({
        where: { productId_name_value: { productId: product.id, name, value } },
        update: {},
        create: { productId: product.id, name, value },
      });
    }
  }

  let createdImages = 0;
  for (const [index, altText] of good.imageAlts.entries()) {
    const publicId = `bemz/testing-goods/${key}/${index + 1}`;
    const existing = await prisma.productImage.findFirst({
      where: { productId: product.id, publicId },
      select: { id: true },
    });
    if (existing) continue;
    await prisma.productImage.create({
      data: {
        productId: product.id,
        url: `${good.imageBase}-${index + 1}.jpg`,
        publicId,
        thumbUrl: `${good.imageBase}-${index + 1}-thumb.jpg`,
        altText,
        position: index,
        isPrimary: index === 0,
      },
    });
    createdImages += 1;
  }

  return {
    shop: shop.name,
    product: good.title,
    created: !productAlreadyExisted,
    variants: createdVariants,
    images: createdImages,
  };
}

async function main() {
  const [shopRows, categories] = await Promise.all([
    prisma.shop.findMany({
      where: { deletedAt: null },
      select: { id: true, name: true, status: true, country: { select: { currency: true } } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    }),
    prisma.category.findMany({
      where: { slug: { in: TESTING_GOODS.map((good) => good.categorySlug) }, isActive: true },
      select: { id: true, slug: true },
    }),
  ]);
  const shops = shopRows.filter((shop) => shop.status !== 'BANNED');

  if (shops.length === 0) throw new Error('No existing shops found; open a shop before seeding testing goods');
  const categoryIds = new Map(categories.map((category) => [category.slug, category.id]));
  for (const good of TESTING_GOODS) {
    if (!categoryIds.has(good.categorySlug)) {
      throw new Error(`Missing active category ${good.categorySlug}; run the base database seed first`);
    }
  }

  const testingSlugs = TESTING_GOODS.map((good) => `testing-${good.slug}`);
  const existingProducts = await prisma.product.findMany({
    where: { shopId: { in: shops.map((shop) => shop.id) }, slug: { in: testingSlugs } },
    select: { shopId: true, slug: true },
  });
  const existingByShop = new Map<string, string[]>();
  for (const product of existingProducts) {
    const slugs = existingByShop.get(product.shopId) ?? [];
    slugs.push(product.slug);
    existingByShop.set(product.shopId, slugs);
  }

  const results = [];
  for (const shop of shops) {
    const goods = selectTestingGoods(shop.id, existingByShop.get(shop.id) ?? []);
    for (const good of goods) {
      results.push(await seedShopGood(shop, good, categoryIds.get(good.categorySlug)!));
    }
  }

  console.log(JSON.stringify({
    dryRun,
    shops: shops.length,
    productsCreated: results.filter((result) => result.created).length,
    variantsCreated: results.reduce((total, result) => total + result.variants, 0),
    imagesCreated: results.reduce((total, result) => total + result.images, 0),
    results,
  }, null, 2));
}

if (require.main === module) {
  main()
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
