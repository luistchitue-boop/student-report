ALTER TABLE "StudentAssessmentGrade"
ADD COLUMN "answers" JSONB NOT NULL DEFAULT '[]'::jsonb,
ADD COLUMN "questionScores" JSONB NOT NULL DEFAULT '[]'::jsonb;
