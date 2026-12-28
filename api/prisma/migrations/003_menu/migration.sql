ALTER TABLE "Item"
  ADD COLUMN "acPaise" INTEGER,
  ADD COLUMN "mrpPaise" INTEGER,
  ADD COLUMN "category" TEXT NOT NULL DEFAULT 'Other',
  ADD COLUMN "portion" TEXT NOT NULL DEFAULT 'Regular',
  ADD COLUMN "sourceCode" TEXT,
  ADD COLUMN "active" BOOLEAN NOT NULL DEFAULT TRUE,
  ADD CONSTRAINT "Item_rates" CHECK (
    "pricePaise" >= 0 AND ("acPaise" IS NULL OR "acPaise" >= 0)
    AND (lower(trim("category")) <> 'mrp items' OR "mrpPaise" IS NOT NULL)
    AND ("mrpPaise" IS NULL OR ("mrpPaise" > 0 AND "pricePaise" = "mrpPaise"
      AND COALESCE("acPaise","pricePaise") = "mrpPaise"))
  );

CREATE TABLE "Operator" (
  "outletId" TEXT NOT NULL REFERENCES "Outlet"("id") ON UPDATE CASCADE,
  "key" TEXT NOT NULL, "name" TEXT NOT NULL, "route" TEXT NOT NULL,
  "deal" TEXT NOT NULL, "payment" TEXT NOT NULL,
  PRIMARY KEY ("outletId", "key")
);
CREATE TABLE "MenuImport" (
  "id" TEXT PRIMARY KEY,
  "outletId" TEXT NOT NULL REFERENCES "Outlet"("id") ON UPDATE CASCADE,
  "staffId" TEXT NOT NULL, "apply" BOOLEAN NOT NULL,
  "workbook" BYTEA, "report" JSONB, "state" TEXT NOT NULL DEFAULT 'queued',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "MenuImport_outletId_createdAt_idx" ON "MenuImport"("outletId","createdAt");
