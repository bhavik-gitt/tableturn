-- AlterTable
ALTER TABLE "Ticket" ADD COLUMN     "originalLines" JSONB,
ADD COLUMN     "stockDay" TEXT;

-- AlterTable
ALTER TABLE "StationSlip" ADD COLUMN     "startedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "Cancellation" (
    "id" TEXT NOT NULL,
    "outletId" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "managerId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "qty" INTEGER NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "note" TEXT NOT NULL,
    "unused" BOOLEAN NOT NULL,
    "restored" BOOLEAN NOT NULL,
    "started" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Cancellation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Cancellation_outletId_createdAt_idx" ON "Cancellation"("outletId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Cancellation_outletId_clientId_key" ON "Cancellation"("outletId", "clientId");

-- AddForeignKey
ALTER TABLE "Cancellation" ADD CONSTRAINT "Cancellation_managerId_outletId_fkey" FOREIGN KEY ("managerId", "outletId") REFERENCES "Staff"("id", "outletId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Cancellation" ADD CONSTRAINT "Cancellation_ticketId_outletId_fkey" FOREIGN KEY ("ticketId", "outletId") REFERENCES "Ticket"("id", "outletId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Ticket" DROP CONSTRAINT "Ticket_status_check",
  ADD CONSTRAINT "Ticket_status_check" CHECK ("status" IN ('SENT','PREPARING','READY','SERVED','CANCELLED'));
ALTER TABLE "Cancellation" ADD CHECK ("qty">0 AND "amountPaise">=0),
  ADD CHECK ("reason" IN ('Guest changed mind','Wrong entry','Item not available','Delay','Other')),
  ADD CHECK ("reason"<>'Other' OR length(trim("note"))>0),
  ADD CHECK (NOT "restored" OR ("unused" AND NOT "started"));
