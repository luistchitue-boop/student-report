CREATE TYPE "GradeClosurePeriodType" AS ENUM ('MONTHLY', 'TRIMESTER');

CREATE TYPE "GradeClosureAssessmentType" AS ENUM ('AC1', 'AC2', 'NPP', 'NPT');

CREATE TABLE "GradePeriodClosure" (
    "id" TEXT NOT NULL,
    "turmaId" TEXT NOT NULL,
    "periodType" "GradeClosurePeriodType" NOT NULL,
    "periodKey" TEXT NOT NULL,
    "assessmentType" "GradeClosureAssessmentType" NOT NULL,
    "closedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedByUserId" TEXT NOT NULL,
    "reason" TEXT,

    CONSTRAINT "GradePeriodClosure_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "GradePeriodClosure_turmaId_periodType_periodKey_assessmentType_key"
ON "GradePeriodClosure"("turmaId", "periodType", "periodKey", "assessmentType");

CREATE INDEX "GradePeriodClosure_turmaId_periodType_periodKey_idx"
ON "GradePeriodClosure"("turmaId", "periodType", "periodKey");

ALTER TABLE "GradePeriodClosure"
ADD CONSTRAINT "GradePeriodClosure_turmaId_fkey"
FOREIGN KEY ("turmaId") REFERENCES "Turma"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "GradePeriodClosure"
ADD CONSTRAINT "GradePeriodClosure_closedByUserId_fkey"
FOREIGN KEY ("closedByUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;