CREATE TYPE "PautaComponente" AS ENUM ('SOCIOCULTURAL', 'CIENTIFICA', 'TECNICA_PRATICA');
CREATE TYPE "PautaTipoExame" AS ENUM ('NENHUM', 'ESCRITO', 'PRATICO', 'COMBINADO');
CREATE TYPE "PautaEpocaExame" AS ENUM ('ORDINARIA', 'RECURSO');
CREATE TYPE "PautaAvaliacaoFinalTipo" AS ENUM ('MEDIA_GLOBAL_10_12', 'NEC', 'NPAP');

CREATE TABLE "MatrizCurricular" (
    "id" TEXT NOT NULL,
    "turmaId" TEXT NOT NULL,
    "curso" TEXT NOT NULL,
    "classe" INTEGER NOT NULL,
    "pesoCurricular" DOUBLE PRECISION NOT NULL DEFAULT 0.5,
    "pesoEstagio" DOUBLE PRECISION NOT NULL DEFAULT 0.2,
    "pesoPAP" DOUBLE PRECISION NOT NULL DEFAULT 0.3,
    "exameRecursoDirecto" BOOLEAN NOT NULL DEFAULT false,
    "limiteFaltasTotal" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MatrizCurricular_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MatrizDisciplina" (
    "id" TEXT NOT NULL,
    "matrizId" TEXT NOT NULL,
    "disciplina" TEXT NOT NULL,
    "componente" "PautaComponente" NOT NULL DEFAULT 'SOCIOCULTURAL',
    "isNuclear" BOOLEAN NOT NULL DEFAULT false,
    "temExameFinal" BOOLEAN NOT NULL DEFAULT false,
    "tipoExame" "PautaTipoExame" NOT NULL DEFAULT 'NENHUM',
    "pesoExameEscrito" DOUBLE PRECISION NOT NULL DEFAULT 0.4,
    "pesoExamePratico" DOUBLE PRECISION NOT NULL DEFAULT 0.6,
    "limiteFaltas" INTEGER,

    CONSTRAINT "MatrizDisciplina_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ExamePauta" (
    "id" TEXT NOT NULL,
    "matrizDisciplinaId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "epoca" "PautaEpocaExame" NOT NULL DEFAULT 'ORDINARIA',
    "nota" DOUBLE PRECISION,
    "notaEscrita" DOUBLE PRECISION,
    "notaPratica" DOUBLE PRECISION,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExamePauta_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PautaAvaliacaoTrimestral" (
    "id" TEXT NOT NULL,
    "matrizDisciplinaId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "mac1" DOUBLE PRECISION,
    "npt1" DOUBLE PRECISION,
    "mac2" DOUBLE PRECISION,
    "npt2" DOUBLE PRECISION,
    "mac3" DOUBLE PRECISION,
    "npt3" DOUBLE PRECISION,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PautaAvaliacaoTrimestral_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "NotaConclusaoPauta" (
    "id" TEXT NOT NULL,
    "turmaId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "tipo" "PautaAvaliacaoFinalTipo" NOT NULL,
    "valor" DOUBLE PRECISION NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NotaConclusaoPauta_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MatrizCurricular_turmaId_key" ON "MatrizCurricular"("turmaId");
CREATE INDEX "MatrizCurricular_classe_curso_idx" ON "MatrizCurricular"("classe", "curso");
CREATE UNIQUE INDEX "MatrizDisciplina_matrizId_disciplina_key" ON "MatrizDisciplina"("matrizId", "disciplina");
CREATE INDEX "MatrizDisciplina_matrizId_componente_idx" ON "MatrizDisciplina"("matrizId", "componente");
CREATE UNIQUE INDEX "ExamePauta_matrizDisciplinaId_studentId_epoca_key" ON "ExamePauta"("matrizDisciplinaId", "studentId", "epoca");
CREATE INDEX "ExamePauta_studentId_epoca_idx" ON "ExamePauta"("studentId", "epoca");
CREATE UNIQUE INDEX "PautaAvaliacaoTrimestral_matrizDisciplinaId_studentId_key" ON "PautaAvaliacaoTrimestral"("matrizDisciplinaId", "studentId");
CREATE INDEX "PautaAvaliacaoTrimestral_studentId_idx" ON "PautaAvaliacaoTrimestral"("studentId");
CREATE UNIQUE INDEX "NotaConclusaoPauta_turmaId_studentId_tipo_key" ON "NotaConclusaoPauta"("turmaId", "studentId", "tipo");
CREATE INDEX "NotaConclusaoPauta_studentId_tipo_idx" ON "NotaConclusaoPauta"("studentId", "tipo");

ALTER TABLE "MatrizCurricular" ADD CONSTRAINT "MatrizCurricular_turmaId_fkey" FOREIGN KEY ("turmaId") REFERENCES "Turma"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MatrizDisciplina" ADD CONSTRAINT "MatrizDisciplina_matrizId_fkey" FOREIGN KEY ("matrizId") REFERENCES "MatrizCurricular"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ExamePauta" ADD CONSTRAINT "ExamePauta_matrizDisciplinaId_fkey" FOREIGN KEY ("matrizDisciplinaId") REFERENCES "MatrizDisciplina"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ExamePauta" ADD CONSTRAINT "ExamePauta_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PautaAvaliacaoTrimestral" ADD CONSTRAINT "PautaAvaliacaoTrimestral_matrizDisciplinaId_fkey" FOREIGN KEY ("matrizDisciplinaId") REFERENCES "MatrizDisciplina"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PautaAvaliacaoTrimestral" ADD CONSTRAINT "PautaAvaliacaoTrimestral_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "NotaConclusaoPauta" ADD CONSTRAINT "NotaConclusaoPauta_turmaId_fkey" FOREIGN KEY ("turmaId") REFERENCES "Turma"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "NotaConclusaoPauta" ADD CONSTRAINT "NotaConclusaoPauta_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;
