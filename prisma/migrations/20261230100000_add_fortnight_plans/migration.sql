CREATE TABLE "FortnightPlan" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "turmaId" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "nextPlanningDate" TIMESTAMP(3),
    "analysisItems" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "week1Summary" TEXT NOT NULL,
    "week1Objective" TEXT NOT NULL,
    "week1Methodology" TEXT NOT NULL,
    "week1Homework" TEXT NOT NULL DEFAULT '',
    "week2Summary" TEXT NOT NULL,
    "week2Objective" TEXT NOT NULL,
    "week2Methodology" TEXT NOT NULL,
    "week2Homework" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FortnightPlan_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "FortnightPlan_schoolId_userId_updatedAt_idx" ON "FortnightPlan"("schoolId", "userId", "updatedAt");
CREATE INDEX "FortnightPlan_turmaId_idx" ON "FortnightPlan"("turmaId");

ALTER TABLE "FortnightPlan" ADD CONSTRAINT "FortnightPlan_schoolId_fkey"
FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "FortnightPlan" ADD CONSTRAINT "FortnightPlan_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "FortnightPlan" ADD CONSTRAINT "FortnightPlan_turmaId_fkey"
FOREIGN KEY ("turmaId") REFERENCES "Turma"("id") ON DELETE CASCADE ON UPDATE CASCADE;