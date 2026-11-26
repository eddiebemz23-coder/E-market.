DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "users"
    WHERE "email" IS NULL AND "status" NOT IN ('BANNED', 'DELETED')
  ) THEN
    RAISE EXCEPTION 'Mandatory email 2FA requires an email address for every non-deleted, non-banned user';
  END IF;
END $$;

ALTER TYPE "UserRole" ADD VALUE IF NOT EXISTS 'SUPER_ADMIN';
ALTER TYPE "ShopStatus" ADD VALUE IF NOT EXISTS 'BANNED';
ALTER TYPE "AdminAction" ADD VALUE IF NOT EXISTS 'SHOP_BAN';

CREATE TYPE "AccountIdentifierKind" AS ENUM ('EMAIL', 'PHONE', 'DEVICE');

ALTER TABLE "users"
  ADD COLUMN "bannedAt" TIMESTAMPTZ(6),
  ADD COLUMN "banReason" TEXT;

ALTER TABLE "shops"
  ADD COLUMN "negativeReviewCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "bannedAt" TIMESTAMPTZ(6),
  ADD COLUMN "banReason" TEXT;

CREATE TABLE "account_identifiers" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "kind" "AccountIdentifierKind" NOT NULL,
  "valueHash" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "account_identifiers_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "account_identifiers_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE
);

CREATE UNIQUE INDEX "account_identifiers_userId_kind_valueHash_key"
  ON "account_identifiers"("userId", "kind", "valueHash");
CREATE INDEX "account_identifiers_kind_valueHash_idx"
  ON "account_identifiers"("kind", "valueHash");

CREATE TABLE "user_devices" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "deviceHash" TEXT NOT NULL,
  "fingerprintHash" TEXT,
  "firstSeenAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastSeenAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "user_devices_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "user_devices_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE
);

CREATE UNIQUE INDEX "user_devices_userId_deviceHash_key"
  ON "user_devices"("userId", "deviceHash");
CREATE INDEX "user_devices_deviceHash_idx" ON "user_devices"("deviceHash");
CREATE INDEX "user_devices_fingerprintHash_idx" ON "user_devices"("fingerprintHash");

CREATE TABLE "banned_identifiers" (
  "id" TEXT NOT NULL,
  "kind" "AccountIdentifierKind" NOT NULL,
  "valueHash" TEXT NOT NULL,
  "reason" TEXT,
  "sourceUserId" TEXT,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "banned_identifiers_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "banned_identifiers_kind_valueHash_key"
  ON "banned_identifiers"("kind", "valueHash");
CREATE INDEX "banned_identifiers_sourceUserId_idx" ON "banned_identifiers"("sourceUserId");

CREATE TABLE "two_factor_challenges" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "provider" TEXT NOT NULL DEFAULT 'password',
  "email" TEXT NOT NULL,
  "codeHash" TEXT NOT NULL,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "maxAttempts" INTEGER NOT NULL DEFAULT 5,
  "deviceHash" TEXT NOT NULL,
  "fingerprintHash" TEXT,
  "expiresAt" TIMESTAMPTZ(6) NOT NULL,
  "consumedAt" TIMESTAMPTZ(6),
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "two_factor_challenges_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "two_factor_challenges_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE
);

CREATE INDEX "two_factor_challenges_userId_createdAt_idx"
  ON "two_factor_challenges"("userId", "createdAt");
CREATE INDEX "two_factor_challenges_expiresAt_idx" ON "two_factor_challenges"("expiresAt");

ALTER TABLE "audit_logs" ALTER COLUMN "actorId" DROP NOT NULL;
ALTER TABLE "audit_logs" DROP CONSTRAINT IF EXISTS "audit_logs_actorId_fkey";
ALTER TABLE "audit_logs"
  ADD CONSTRAINT "audit_logs_actorId_fkey"
  FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE SET NULL;

CREATE UNIQUE INDEX "reviews_active_product_per_user_idx"
  ON "reviews"("userId", "productId")
  WHERE "targetType" = 'PRODUCT' AND "status" <> 'REMOVED';

CREATE UNIQUE INDEX "reviews_active_shop_per_user_idx"
  ON "reviews"("userId", "shopId")
  WHERE "targetType" = 'SHOP' AND "status" <> 'REMOVED';
