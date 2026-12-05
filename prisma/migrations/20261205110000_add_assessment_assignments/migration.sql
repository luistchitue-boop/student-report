CREATE TABLE "AssessmentAssignment" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "assessmentId" TEXT NOT NULL,
    "turmaId" TEXT NOT NULL,
    "maxScore" DOUBLE PRECISION NOT NULL,
    "dueAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AssessmentAssignment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "StudentAssessmentGrade" (
    "id" TEXT NOT NULL,
    "assignmentId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "score" DOUBLE PRECISION,
    "feedback" TEXT NOT NULL DEFAULT '',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StudentAssessmentGrade_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AssessmentAssignment_assessmentId_turmaId_key" ON "AssessmentAssignment"("assessmentId", "turmaId");
CREATE INDEX "AssessmentAssignment_schoolId_userId_updatedAt_idx" ON "AssessmentAssignment"("schoolId", "userId", "updatedAt");
CREATE UNIQUE INDEX "StudentAssessmentGrade_assignmentId_studentId_key" ON "StudentAssessmentGrade"("assignmentId", "studentId");
CREATE INDEX "StudentAssessmentGrade_studentId_idx" ON "StudentAssessmentGrade"("studentId");

ALTER TABLE "AssessmentAssignment" ADD CONSTRAINT "AssessmentAssignment_schoolId_fkey"
FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AssessmentAssignment" ADD CONSTRAINT "AssessmentAssignment_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AssessmentAssignment" ADD CONSTRAINT "AssessmentAssignment_assessmentId_fkey"
FOREIGN KEY ("assessmentId") REFERENCES "Assessment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AssessmentAssignment" ADD CONSTRAINT "AssessmentAssignment_turmaId_fkey"
FOREIGN KEY ("turmaId") REFERENCES "Turma"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StudentAssessmentGrade" ADD CONSTRAINT "StudentAssessmentGrade_assignmentId_fkey"
FOREIGN KEY ("assignmentId") REFERENCES "AssessmentAssignment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StudentAssessmentGrade" ADD CONSTRAINT "StudentAssessmentGrade_studentId_fkey"
FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;
