CREATE TABLE "BulletinDebtorClearance" (
    "id" TEXT NOT NULL,
    "importId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BulletinDebtorClearance_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "BulletinDebtorClearance_importId_studentId_key" ON "BulletinDebtorClearance"("importId", "studentId");
CREATE INDEX "BulletinDebtorClearance_studentId_idx" ON "BulletinDebtorClearance"("studentId");
ALTER TABLE "BulletinDebtorClearance" ADD CONSTRAINT "BulletinDebtorClearance_importId_fkey" FOREIGN KEY ("importId") REFERENCES "BulletinDebtorImport"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BulletinDebtorClearance" ADD CONSTRAINT "BulletinDebtorClearance_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;