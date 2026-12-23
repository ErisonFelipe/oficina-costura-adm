-- Sessões revogáveis: família de refresh tokens + limite absoluto da sessão.
-- Idempotente (pode rodar de novo sem erro). Tokens já existentes viram uma
-- família de um token só (familyId = id), então ninguém é deslogado no deploy.

ALTER TABLE "RefreshToken"
  ADD COLUMN IF NOT EXISTS "familyId"        TEXT,
  ADD COLUMN IF NOT EXISTS "familyExpiresAt" TIMESTAMP(3);

UPDATE "RefreshToken" SET "familyId" = "id" WHERE "familyId" IS NULL;

ALTER TABLE "RefreshToken" ALTER COLUMN "familyId" SET NOT NULL;

CREATE INDEX IF NOT EXISTS "RefreshToken_familyId_idx" ON "RefreshToken"("familyId");
