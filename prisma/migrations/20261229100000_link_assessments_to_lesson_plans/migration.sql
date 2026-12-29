ALTER TABLE "Assessment" ADD COLUMN "lessonPlanId" TEXT;

CREATE INDEX "Assessment_lessonPlanId_idx" ON "Assessment"("lessonPlanId");

ALTER TABLE "Assessment"
ADD CONSTRAINT "Assessment_lessonPlanId_fkey"
FOREIGN KEY ("lessonPlanId") REFERENCES "LessonPlan"("id") ON DELETE SET NULL ON UPDATE CASCADE;
