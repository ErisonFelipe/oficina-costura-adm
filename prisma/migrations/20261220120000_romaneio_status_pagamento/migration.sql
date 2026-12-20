-- Status de produção e de pagamento do romaneio.
-- Idempotente (pode rodar de novo sem erro): só ADICIONA tipos, colunas e índices.

DO $$ BEGIN
  CREATE TYPE "RomaneioStatus" AS ENUM ('RECEBIDO', 'EM_CORTE', 'PRONTO', 'ENTREGUE');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "PagamentoStatus" AS ENUM ('A_RECEBER', 'PARCIAL', 'PAGO');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "Romaneio"
  ADD COLUMN IF NOT EXISTS "status"          "RomaneioStatus"  NOT NULL DEFAULT 'RECEBIDO',
  ADD COLUMN IF NOT EXISTS "statusEm"        TIMESTAMP(3)      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN IF NOT EXISTS "pagamentoStatus" "PagamentoStatus" NOT NULL DEFAULT 'A_RECEBER',
  ADD COLUMN IF NOT EXISTS "valorPago"       DOUBLE PRECISION  NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "vencimento"      TEXT,
  ADD COLUMN IF NOT EXISTS "pagoEm"          TEXT,
  ADD COLUMN IF NOT EXISTS "formaPagamento"  TEXT;

CREATE INDEX IF NOT EXISTS "Romaneio_status_idx" ON "Romaneio"("status");
CREATE INDEX IF NOT EXISTS "Romaneio_pagamentoStatus_idx" ON "Romaneio"("pagamentoStatus");
