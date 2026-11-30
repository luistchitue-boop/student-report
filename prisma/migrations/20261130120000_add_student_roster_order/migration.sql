ALTER TABLE "Student" ADD COLUMN "rosterOrder" INTEGER;

CREATE INDEX "Student_turmaId_rosterOrder_idx" ON "Student"("turmaId", "rosterOrder");