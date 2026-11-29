CREATE TYPE "AccountClosureStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');
CREATE TYPE "AccountClosureDecisionValue" AS ENUM ('APPROVE', 'REJECT');

CREATE TABLE "account_closure_requests" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "reason" TEXT,
  "status" "AccountClosureStatus" NOT NULL DEFAULT 'PENDING',
  "requestedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reviewedAt" TIMESTAMPTZ(6),
  "reviewedById" TEXT,
  "reviewReason" TEXT,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "account_closure_requests_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "account_closure_requests_userId_key" ON "account_closure_requests"("userId");
CREATE INDEX "account_closure_requests_status_requestedAt_idx" ON "account_closure_requests"("status", "requestedAt");

ALTER TABLE "account_closure_requests"
  ADD CONSTRAINT "account_closure_requests_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE;

ALTER TABLE "account_closure_requests"
  ADD CONSTRAINT "account_closure_requests_reviewedById_fkey"
  FOREIGN KEY ("reviewedById") REFERENCES "users"("id") ON DELETE SET NULL;

CREATE TABLE "account_closure_decisions" (
  "id" TEXT NOT NULL,
  "requestId" TEXT NOT NULL,
  "decision" "AccountClosureDecisionValue" NOT NULL,
  "reason" TEXT NOT NULL,
  "reviewedById" TEXT,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "account_closure_decisions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "account_closure_decisions_requestId_createdAt_idx"
  ON "account_closure_decisions"("requestId", "createdAt");

ALTER TABLE "account_closure_decisions"
  ADD CONSTRAINT "account_closure_decisions_requestId_fkey"
  FOREIGN KEY ("requestId") REFERENCES "account_closure_requests"("id") ON DELETE CASCADE;

ALTER TABLE "account_closure_decisions"
  ADD CONSTRAINT "account_closure_decisions_reviewedById_fkey"
  FOREIGN KEY ("reviewedById") REFERENCES "users"("id") ON DELETE SET NULL;
