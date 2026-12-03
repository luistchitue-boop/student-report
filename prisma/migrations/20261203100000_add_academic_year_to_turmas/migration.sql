ALTER TABLE "Turma" ADD COLUMN "academicYear" TEXT NOT NULL DEFAULT '2026/2027';

DROP INDEX IF EXISTS "Turma_schoolId_code_key";
CREATE UNIQUE INDEX "Turma_schoolId_academicYear_code_key" ON "Turma"("schoolId", "academicYear", "code");

DROP INDEX IF EXISTS "Turma_schoolId_idx";
CREATE INDEX "Turma_schoolId_academicYear_idx" ON "Turma"("schoolId", "academicYear");

ALTER TABLE "ClosedWeeklyPeriod" ADD COLUMN "academicYear" TEXT NOT NULL DEFAULT '2026/2027';
DROP INDEX IF EXISTS "ClosedWeeklyPeriod_schoolId_weekStart_weekEnd_key";
CREATE UNIQUE INDEX "ClosedWeeklyPeriod_schoolId_academicYear_weekStart_weekEnd_key" ON "ClosedWeeklyPeriod"("schoolId", "academicYear", "weekStart", "weekEnd");
DROP INDEX IF EXISTS "ClosedWeeklyPeriod_schoolId_weekStart_idx";
CREATE INDEX "ClosedWeeklyPeriod_schoolId_academicYear_weekStart_idx" ON "ClosedWeeklyPeriod"("schoolId", "academicYear", "weekStart");
