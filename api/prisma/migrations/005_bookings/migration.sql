CREATE TABLE "Booking" (
  "companyId" TEXT NOT NULL REFERENCES "Company"("id"),
  "clientId" TEXT NOT NULL,
  "outletId" TEXT NOT NULL,
  "staffId" TEXT NOT NULL,
  "operator" TEXT NOT NULL,
  "bus" TEXT NOT NULL,
  "passengers" INTEGER NOT NULL CHECK ("passengers" > 0),
  "meals" INTEGER NOT NULL CHECK ("meals" > 0),
  "originalEta" TIMESTAMP(3) NOT NULL,
  "eta" TIMESTAMP(3) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'EXPECTED' CHECK ("status" IN ('EXPECTED','ARRIVED','CANCELLED')),
  "revision" INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY ("companyId","clientId"),
  FOREIGN KEY ("staffId","outletId") REFERENCES "Staff"("id","outletId") ON UPDATE CASCADE
);
CREATE INDEX "Booking_outletId_status_eta_idx" ON "Booking" ("outletId","status","eta");
