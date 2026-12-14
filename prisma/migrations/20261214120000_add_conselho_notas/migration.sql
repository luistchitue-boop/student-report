CREATE TYPE "ConselhoTipo" AS ENUM ('TRIMESTRAL', 'FINAL');

CREATE TABLE "ConselhoNotas" (
    "id" TEXT NOT NULL,
    "turmaId" TEXT NOT NULL,
    "periodKey" TEXT NOT NULL,
    "tipo" "ConselhoTipo" NOT NULL,
    "trimester" "Trimester",
    "fase" TEXT,
    "meetingDate" TIMESTAMP(3) NOT NULL,
    "participantes" TEXT NOT NULL DEFAULT '',
    "ata" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ConselhoNotas_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ConselhoNotaAluno" (
    "id" TEXT NOT NULL,
    "conselhoId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "situacaoCalculada" TEXT NOT NULL,
    "decisao" TEXT NOT NULL DEFAULT 'PENDENTE',
    "comportamento" TEXT,
    "observacao" TEXT NOT NULL DEFAULT '',
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ConselhoNotaAluno_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ConselhoNotas_turmaId_periodKey_key" ON "ConselhoNotas"("turmaId", "periodKey");
CREATE INDEX "ConselhoNotas_turmaId_tipo_meetingDate_idx" ON "ConselhoNotas"("turmaId", "tipo", "meetingDate");
CREATE UNIQUE INDEX "ConselhoNotaAluno_conselhoId_studentId_key" ON "ConselhoNotaAluno"("conselhoId", "studentId");
CREATE INDEX "ConselhoNotaAluno_studentId_updatedAt_idx" ON "ConselhoNotaAluno"("studentId", "updatedAt");

ALTER TABLE "ConselhoNotas" ADD CONSTRAINT "ConselhoNotas_turmaId_fkey" FOREIGN KEY ("turmaId") REFERENCES "Turma"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ConselhoNotaAluno" ADD CONSTRAINT "ConselhoNotaAluno_conselhoId_fkey" FOREIGN KEY ("conselhoId") REFERENCES "ConselhoNotas"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ConselhoNotaAluno" ADD CONSTRAINT "ConselhoNotaAluno_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;
