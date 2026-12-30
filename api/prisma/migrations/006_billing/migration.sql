-- AlterTable
ALTER TABLE "Ticket" ADD COLUMN     "billId" TEXT;

-- CreateTable
CREATE TABLE "Bill" (
    "id" TEXT NOT NULL,
    "outletId" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "tableNo" INTEGER NOT NULL,
    "payment" TEXT NOT NULL,
    "totalPaise" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Bill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Reversal" (
    "billId" TEXT NOT NULL,
    "outletId" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Reversal_pkey" PRIMARY KEY ("billId")
);

-- CreateIndex
CREATE INDEX "Bill_outletId_createdAt_idx" ON "Bill"("outletId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Bill_id_outletId_key" ON "Bill"("id", "outletId");

-- CreateIndex
CREATE UNIQUE INDEX "Bill_outletId_clientId_key" ON "Bill"("outletId", "clientId");

-- CreateIndex
CREATE INDEX "Reversal_outletId_createdAt_idx" ON "Reversal"("outletId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Reversal_billId_outletId_key" ON "Reversal"("billId", "outletId");

-- AddForeignKey
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_billId_outletId_fkey" FOREIGN KEY ("billId", "outletId") REFERENCES "Bill"("id", "outletId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_staffId_outletId_fkey" FOREIGN KEY ("staffId", "outletId") REFERENCES "Staff"("id", "outletId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reversal" ADD CONSTRAINT "Reversal_billId_outletId_fkey" FOREIGN KEY ("billId", "outletId") REFERENCES "Bill"("id", "outletId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reversal" ADD CONSTRAINT "Reversal_staffId_outletId_fkey" FOREIGN KEY ("staffId", "outletId") REFERENCES "Staff"("id", "outletId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Bill" ADD CHECK ("totalPaise" >= 0 AND "payment" IN ('CASH','CARD','UPI'));
ALTER TABLE "Reversal" ADD CHECK (length(trim("reason")) BETWEEN 1 AND 300);
CREATE INDEX "Ticket_open_table" ON "Ticket" ("outletId","tableNo") WHERE "billId" IS NULL;
CREATE FUNCTION refuse_billing_edit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Issued records cannot be edited';
END;
$$;
CREATE TRIGGER issued_bill BEFORE UPDATE ON "Bill" FOR EACH ROW EXECUTE FUNCTION refuse_billing_edit();
CREATE TRIGGER issued_reversal BEFORE UPDATE ON "Reversal" FOR EACH ROW EXECUTE FUNCTION refuse_billing_edit();
