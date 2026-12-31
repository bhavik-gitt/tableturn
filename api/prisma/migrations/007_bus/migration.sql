-- AlterTable
ALTER TABLE "Ticket" ADD COLUMN     "groupId" TEXT;

-- AlterTable
ALTER TABLE "Bill" ADD COLUMN     "groupId" TEXT;

-- CreateTable
CREATE TABLE "BusGroup" (
    "id" TEXT NOT NULL,
    "outletId" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "operator" TEXT NOT NULL,
    "vehicle" TEXT NOT NULL,
    "passengers" INTEGER NOT NULL,
    "drivers" INTEGER NOT NULL,
    "cleaners" INTEGER NOT NULL,
    "deal" TEXT NOT NULL,
    "terms" TEXT NOT NULL,
    "tables" INTEGER[],
    "arrivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMP(3),

    CONSTRAINT "BusGroup_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BusGroup_outletId_closedAt_idx" ON "BusGroup"("outletId", "closedAt");

-- CreateIndex
CREATE UNIQUE INDEX "BusGroup_id_outletId_key" ON "BusGroup"("id", "outletId");

-- CreateIndex
CREATE UNIQUE INDEX "Bill_groupId_outletId_key" ON "Bill"("groupId", "outletId");

-- AddForeignKey
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_groupId_outletId_fkey" FOREIGN KEY ("groupId", "outletId") REFERENCES "BusGroup"("id", "outletId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_groupId_outletId_fkey" FOREIGN KEY ("groupId", "outletId") REFERENCES "BusGroup"("id", "outletId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusGroup" ADD CONSTRAINT "BusGroup_staffId_outletId_fkey" FOREIGN KEY ("staffId", "outletId") REFERENCES "Staff"("id", "outletId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "BusGroup" ALTER COLUMN "tables" SET NOT NULL,
  ADD CHECK (cardinality("tables") BETWEEN 1 AND 60 AND 0 < ALL("tables") AND 61 > ALL("tables")),
  ADD CHECK ("passengers" > 0 AND "drivers" >= 0 AND "cleaners" >= 0);
CREATE UNIQUE INDEX "BusGroup_active_vehicle" ON "BusGroup" ("outletId","vehicle") WHERE "closedAt" IS NULL;
CREATE INDEX "Ticket_group" ON "Ticket" ("outletId","groupId") WHERE "groupId" IS NOT NULL;
