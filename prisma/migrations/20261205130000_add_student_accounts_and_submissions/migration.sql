CREATE TABLE "StudentIdentity" (
    "id" TEXT NOT NULL,
    "schoolId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "passwordHash" TEXT,
    "activationTokenHash" TEXT,
    "activationExpiresAt" TIMESTAMP(3),
    "activatedAt" TIMESTAMP(3),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StudentIdentity_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "StudentIdentity_username_key" ON "StudentIdentity"("username");
CREATE UNIQUE INDEX "StudentIdentity_activationTokenHash_key" ON "StudentIdentity"("activationTokenHash");
CREATE INDEX "StudentIdentity_schoolId_name_idx" ON "StudentIdentity"("schoolId", "name");

ALTER TABLE "Student" ADD COLUMN "studentIdentityId" TEXT;
CREATE INDEX "Student_studentIdentityId_idx" ON "Student"("studentIdentityId");
ALTER TABLE "Student" ADD CONSTRAINT "Student_studentIdentityId_fkey"
FOREIGN KEY ("studentIdentityId") REFERENCES "StudentIdentity"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "StudentIdentity" ADD CONSTRAINT "StudentIdentity_schoolId_fkey"
FOREIGN KEY ("schoolId") REFERENCES "School"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "StudentAssessmentGrade" ADD COLUMN "submittedAt" TIMESTAMP(3);
