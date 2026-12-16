ALTER TYPE "ReportDeliveryType" ADD VALUE 'BULLETIN_PAYMENT_NOTICE';

CREATE TABLE "BulletinDebtorImport" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "academicYear" TEXT NOT NULL,
    "periodKey" TEXT NOT NULL,
    "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "importedById" TEXT NOT NULL,
    CONSTRAINT "BulletinDebtorImport_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "BulletinDebtor" (
    "id" TEXT NOT NULL,
    "importId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "normalizedName" TEXT NOT NULL,
    CONSTRAINT "BulletinDebtor_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "BulletinDebtorImport_schoolId_academicYear_periodKey_key" ON "BulletinDebtorImport"("schoolId", "academicYear", "periodKey");
CREATE UNIQUE INDEX "BulletinDebtor_importId_normalizedName_key" ON "BulletinDebtor"("importId", "normalizedName");
ALTER TABLE "BulletinDebtorImport" ADD CONSTRAINT "BulletinDebtorImport_schoolId_fkey" FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BulletinDebtor" ADD CONSTRAINT "BulletinDebtor_importId_fkey" FOREIGN KEY ("importId") REFERENCES "BulletinDebtorImport"("id") ON DELETE CASCADE ON UPDATE CASCADE;