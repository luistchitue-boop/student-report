CREATE TABLE "AcademicYearClosure" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "academicYear" TEXT NOT NULL,
    "closedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedByUserId" TEXT NOT NULL,
    "reason" TEXT,

    CONSTRAINT "AcademicYearClosure_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AcademicYearClosure_schoolId_academicYear_key"
    ON "AcademicYearClosure"("schoolId", "academicYear");
CREATE INDEX "AcademicYearClosure_schoolId_closedAt_idx"
    ON "AcademicYearClosure"("schoolId", "closedAt");

ALTER TABLE "AcademicYearClosure"
    ADD CONSTRAINT "AcademicYearClosure_schoolId_fkey"
    FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AcademicYearClosure"
    ADD CONSTRAINT "AcademicYearClosure_closedByUserId_fkey"
    FOREIGN KEY ("closedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;