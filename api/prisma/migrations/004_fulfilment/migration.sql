ALTER TABLE "Item"
  ADD "soldOut" BOOLEAN NOT NULL DEFAULT FALSE,
  ADD "dailyLimit" INTEGER CHECK ("dailyLimit" >= 0),
  ADD "sold" INTEGER NOT NULL DEFAULT 0 CHECK ("sold" >= 0),
  ADD "businessDate" TEXT,
  ADD "startMinute" INTEGER NOT NULL DEFAULT 0 CHECK ("startMinute" BETWEEN 0 AND 1439),
  ADD "endMinute" INTEGER NOT NULL DEFAULT 1440 CHECK ("endMinute" BETWEEN 1 AND 1440);

ALTER TABLE "Ticket"
  ADD "source" TEXT NOT NULL DEFAULT 'CAPTAIN' CHECK ("source" IN ('CAPTAIN','COUNTER','TABLE_QR','ORDER_DESK')),
  ADD "status" TEXT NOT NULL DEFAULT 'SENT' CHECK ("status" IN ('SENT','PREPARING','READY','SERVED'));
CREATE UNIQUE INDEX "Ticket_id_outletId_key" ON "Ticket"("id","outletId");
CREATE TABLE "StationSlip" (
  "id" TEXT PRIMARY KEY, "ticketId" TEXT NOT NULL, "stationId" TEXT NOT NULL,
  "outletId" TEXT NOT NULL, "lines" JSONB NOT NULL,
  "ready" BOOLEAN NOT NULL DEFAULT FALSE, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("ticketId","outletId") REFERENCES "Ticket"("id","outletId") ON UPDATE CASCADE ON DELETE CASCADE,
  FOREIGN KEY ("stationId","outletId") REFERENCES "Station"("id","outletId") ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "StationSlip_ticketId_stationId_key" ON "StationSlip"("ticketId","stationId");
CREATE INDEX "StationSlip_stationId_ready_createdAt_idx" ON "StationSlip"("stationId","ready","createdAt");
INSERT INTO "StationSlip"("id","ticketId","stationId","outletId","lines","createdAt")
  SELECT "id","id","stationId","outletId","lines","createdAt" FROM "Ticket";
CREATE TABLE "TableLink" (
  "digest" TEXT PRIMARY KEY, "tableNo" INTEGER NOT NULL CHECK ("tableNo" BETWEEN 1 AND 60),
  "outletId" TEXT NOT NULL, "staffId" TEXT NOT NULL, "expires" TIMESTAMP(3) NOT NULL,
  FOREIGN KEY ("staffId","outletId") REFERENCES "Staff"("id","outletId") ON UPDATE CASCADE ON DELETE CASCADE
);
CREATE UNIQUE INDEX "TableLink_outletId_tableNo_key" ON "TableLink"("outletId","tableNo");
