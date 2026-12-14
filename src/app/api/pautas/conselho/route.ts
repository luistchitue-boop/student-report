import { NextRequest, NextResponse } from "next/server";
import { ConselhoTipo, PrismaClient, Trimester } from "@prisma/client";
import { auth } from "@/auth";
import { getSchoolContext } from "@/lib/school-context";
import { DEFAULT_ACADEMIC_YEAR } from "@/lib/academic-years";
import { ACADEMIC_YEAR_CLOSED_MESSAGE, isTurmaAcademicYearClosed } from "@/lib/academic-year-closures";

const prisma = new PrismaClient();
const roles = ["ADMIN", "DIRECCAO"];
const trimesterDecisions = ["PENDENTE", "MANTER_RESULTADO", "ACOMPANHAMENTO", "PLANO_APOIO", "REAVALIAR"];
const finalDecisions = ["PENDENTE", "MANTER_RESULTADO", "TRANSITA", "ADMITIDO_EXAME", "RECURSO", "NAO_TRANSITA", "REPROVADO_FALTAS", "CONCLUIDO"];

async function getAccess() {
  const session = await auth();
  if (!session?.user?.id) return { response: NextResponse.json({ error: "Não autenticado." }, { status: 401 }) } as const;
  const school = await getSchoolContext(session.user.id);
  if (!school || !roles.includes(school.role)) return { response: NextResponse.json({ error: "Acesso reservado à Administração e à Direção." }, { status: 403 }) } as const;
  return { userId: session.user.id, school } as const;
}

async function findAccessibleTurma(turmaId: string, userId: string, schoolId: string, academicYear: string, role: string) {
  return prisma.turma.findFirst({
    where: { id: turmaId, schoolId, academicYear, ...(role === "DIRECCAO" ? { direccaoAssignments: { some: { teacher: { userId } } } } : {}) },
    select: { id: true },
  });
}

function isPeriodKeyValid(tipo: ConselhoTipo, periodKey: string, trimester: unknown, fase: unknown) {
  if (tipo === ConselhoTipo.TRIMESTRAL) return ["I", "II", "III"].includes(String(trimester)) && periodKey === `TRIMESTRAL-${String(trimester)}`;
  return typeof fase === "string" && ["ANTES_EXAMES", "APOS_EXAMES_ORDINARIOS", "APOS_EXAMES_RECURSO"].includes(fase) && periodKey === `FINAL-${fase}`;
}

export async function GET(request: NextRequest) {
  const access = await getAccess();
  if ("response" in access) return access.response;
  const { searchParams } = request.nextUrl;
  const turmaId = searchParams.get("turmaId") ?? "";
  const periodKey = searchParams.get("periodKey") ?? "";
  if (!turmaId || !periodKey || periodKey.length > 40) return NextResponse.json({ error: "Turma e período do conselho são obrigatórios." }, { status: 400 });
  const turma = await findAccessibleTurma(turmaId, access.userId, access.school.schoolId, access.school.academicYear ?? DEFAULT_ACADEMIC_YEAR, access.school.role);
  if (!turma) return NextResponse.json({ error: "Turma não encontrada ou sem permissão." }, { status: 404 });
  const conselho = await prisma.conselhoNotas.findUnique({
    where: { turmaId_periodKey: { turmaId, periodKey } },
    include: { deliberacoes: { include: { student: { select: { id: true, name: true, active: true } } }, orderBy: { student: { rosterOrder: "asc" } } } },
  });
  return NextResponse.json({ conselho }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function PUT(request: NextRequest) {
  const access = await getAccess();
  if ("response" in access) return access.response;
  if (access.school.role !== "ADMIN") return NextResponse.json({ error: "Apenas administradores podem registar as deliberações do conselho." }, { status: 403 });
  try {
    const body = await request.json();
    const turmaId = typeof body.turmaId === "string" ? body.turmaId : "";
    const tipo = body.tipo;
    const periodKey = typeof body.periodKey === "string" ? body.periodKey : "";
    const trimester = body.trimester;
    const fase = body.fase;
    if (!turmaId || !Object.values(ConselhoTipo).includes(tipo) || !isPeriodKeyValid(tipo, periodKey, trimester, fase)) return NextResponse.json({ error: "O período do conselho é inválido." }, { status: 400 });
    const turma = await findAccessibleTurma(turmaId, access.userId, access.school.schoolId, access.school.academicYear ?? DEFAULT_ACADEMIC_YEAR, access.school.role);
    if (!turma) return NextResponse.json({ error: "Turma não encontrada." }, { status: 404 });
    if (await isTurmaAcademicYearClosed(prisma, access.school.schoolId, turmaId)) return NextResponse.json({ error: ACADEMIC_YEAR_CLOSED_MESSAGE }, { status: 423 });
    const meetingDate = typeof body.meetingDate === "string" ? new Date(`${body.meetingDate}T12:00:00.000Z`) : new Date(Number.NaN);
    if (Number.isNaN(meetingDate.getTime())) return NextResponse.json({ error: "Informe uma data válida para o conselho." }, { status: 400 });
    const participantes = typeof body.participantes === "string" ? body.participantes.trim().slice(0, 4000) : "";
    const ata = typeof body.ata === "string" ? body.ata.trim().slice(0, 12000) : "";
    const decisions = Array.isArray(body.deliberacoes) ? body.deliberacoes : [];
    if (decisions.length > 1000) return NextResponse.json({ error: "A lista de deliberações excede o limite." }, { status: 400 });
    const validDecisions = decisions.filter((entry: unknown) => {
      if (!entry || typeof entry !== "object") return false;
      const decision = entry as Record<string, unknown>;
      return typeof decision.studentId === "string" && decision.studentId.length <= 64
        && typeof decision.situacaoCalculada === "string" && decision.situacaoCalculada.length <= 40
        && typeof decision.decisao === "string" && ((tipo === ConselhoTipo.TRIMESTRAL ? trimesterDecisions : finalDecisions) as string[]).includes(decision.decisao)
        && typeof decision.observacao === "string" && decision.observacao.length <= 2000;
    });
    if (validDecisions.length !== decisions.length || new Set(validDecisions.map((entry: { studentId: string }) => entry.studentId)).size !== validDecisions.length) return NextResponse.json({ error: "Uma ou mais deliberações são inválidas." }, { status: 400 });
    const studentIds = validDecisions.map((entry: { studentId: string }) => entry.studentId);
    const students = await prisma.student.findMany({ where: { id: { in: studentIds }, turmaId, active: true }, select: { id: true } });
    if (students.length !== studentIds.length) return NextResponse.json({ error: "As deliberações só podem incluir alunos ativos desta turma." }, { status: 400 });

    const conselho = await prisma.$transaction(async (tx) => {
      const record = await tx.conselhoNotas.upsert({
        where: { turmaId_periodKey: { turmaId, periodKey } },
        create: { turmaId, periodKey, tipo, trimester: tipo === ConselhoTipo.TRIMESTRAL ? trimester as Trimester : null, fase: tipo === ConselhoTipo.FINAL ? fase : null, meetingDate, participantes, ata },
        update: { tipo, trimester: tipo === ConselhoTipo.TRIMESTRAL ? trimester as Trimester : null, fase: tipo === ConselhoTipo.FINAL ? fase : null, meetingDate, participantes, ata },
        select: { id: true },
      });
      for (const entry of validDecisions as Array<{ studentId: string; situacaoCalculada: string; decisao: string; observacao: string }>) {
        await tx.conselhoNotaAluno.upsert({
          where: { conselhoId_studentId: { conselhoId: record.id, studentId: entry.studentId } },
          create: { conselhoId: record.id, studentId: entry.studentId, situacaoCalculada: entry.situacaoCalculada, decisao: entry.decisao, observacao: entry.observacao.trim() },
          update: { situacaoCalculada: entry.situacaoCalculada, decisao: entry.decisao, observacao: entry.observacao.trim() },
        });
      }
      return tx.conselhoNotas.findUnique({ where: { id: record.id }, include: { deliberacoes: { include: { student: { select: { id: true, name: true, active: true } } }, orderBy: { student: { rosterOrder: "asc" } } } } });
    });
    return NextResponse.json({ success: true, conselho });
  } catch (error) {
    console.error("Conselho de notas API error:", error);
    return NextResponse.json({ error: "Não foi possível guardar as deliberações do conselho." }, { status: 500 });
  }
}
