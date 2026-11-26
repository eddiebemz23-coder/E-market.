UPDATE "users" SET "role" = 'SUPER_ADMIN' WHERE "role" = 'ADMIN';

UPDATE "shops" AS shop
SET "negativeReviewCount" = counts.negative
FROM (
  SELECT "shopId", COUNT(*)::integer AS negative
  FROM "reviews"
  WHERE "targetType" = 'SHOP' AND "status" = 'PUBLISHED' AND "rating" <= 2
  GROUP BY "shopId"
) AS counts
WHERE shop."id" = counts."shopId";

WITH newly_banned AS (
  UPDATE "shops"
  SET "status" = 'BANNED',
      "bannedAt" = CURRENT_TIMESTAMP,
      "banReason" = 'Automatically banned after reaching 10 negative reviews.',
      "vacationMode" = false
  WHERE "negativeReviewCount" >= 10 AND "status" <> 'BANNED'
  RETURNING "id", "ownerId", "negativeReviewCount", "banReason", "bannedAt"
)
INSERT INTO "audit_logs" ("id", "actorId", "action", "entity", "entityId", "before", "after", "reason", "createdAt")
SELECT
  'migration-shop-ban-' || shop."id",
  NULL,
  'SHOP_BAN',
  'SHOP',
  shop."id",
  NULL,
  jsonb_build_object('status', 'BANNED', 'negativeReviewCount', shop."negativeReviewCount"),
  shop."banReason",
  shop."bannedAt"
FROM newly_banned AS shop;

WITH newly_banned AS (
  SELECT "id", "ownerId", "bannedAt"
  FROM "shops"
  WHERE "status" = 'BANNED'
    AND "banReason" = 'Automatically banned after reaching 10 negative reviews.'
)
INSERT INTO "notifications" ("id", "userId", "channel", "status", "template", "title", "body", "data", "sentAt", "createdAt")
SELECT
  'migration-shop-ban-' || shop."id",
  shop."ownerId",
  'IN_APP',
  'SENT',
  'shop_banned',
  'Your shop has been permanently banned',
  'Your shop reached 10 published 1–2 star reviews and was permanently removed from the marketplace.',
  jsonb_build_object('shopId', shop."id"),
  shop."bannedAt",
  shop."bannedAt"
FROM newly_banned AS shop
ON CONFLICT ("id") DO NOTHING;
