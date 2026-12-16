import { NextResponse } from "next/server";
import { PrismaClient } from "@prisma/client";
import { auth } from "@/auth";
import { getSchoolContext } from "@/lib/school-context";
import { DEFAULT_ACADEMIC_YEAR } from "@/lib/academic-years";
import { ACADEMIC_YEAR_CLOSED_MESSAGE } from "@/lib/academic-year-closures";
import { describeActorName } from "@/lib/activity-log";
import { normalizeDebtorName } from "@/lib/bulletin-debtors";
import { getMonthlyCoordinationPeriods } from "@/lib/weekly-coordination";
import { getBulletinTrimesterForReportMonth } from "@/lib/trimester-periods";

export const runtime = "nodejs";
const prisma = new PrismaClient();

function response(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

async function changeClearance(request: Request, clear: boolean) {
  const session = await auth();
  const context = session?.user?.id ? await getSchoolContext(session.user.id) : null;
  if (!session?.user?.id || !context || context.role !== "ADMIN") return response({ error: "Acesso não autorizado." }, 403);
  const academicYear = context.academicYear ?? DEFAULT_ACADEMIC_YEAR;
  let body: unknown;
  try { body = await request.json(); } catch { return response({ error: "Pedido inválido." }, 400); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return response({ error: "Pedido inválido." }, 400);
  const { periodKey, turmaId, studentId } = body as Record<string, unknown>;
  if (typeof periodKey !== "string" || typeof turmaId !== "string" || !turmaId.trim() || typeof studentId !== "string" || !studentId.trim() ||
      !getMonthlyCoordinationPeriods(Number(academicYear.slice(0, 4))).some((period) => period.key === periodKey && period.start <= new Date() && Boolean(getBulletinTrimesterForReportMonth(period.start.getMonth())))) {
    return response({ error: "Período, turma ou aluno inválido." }, 400);
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      const membership = await tx.schoolMembership.findUnique({ where: { schoolId_userId: { schoolId: context.schoolId, userId: session.user!.id! } }, select: { role: true, school: { select: { isActive: true } } } });
      if (!membership || membership.role !== "ADMIN" || !membership.school.isActive) return { error: "Acesso não autorizado.", status: 403 } as const;
      const closure = await tx.academicYearClosure.findUnique({ where: { schoolId_academicYear: { schoolId: context.schoolId, academicYear } }, select: { id: true } });
      if (closure) return { error: ACADEMIC_YEAR_CLOSED_MESSAGE, status: 409 } as const;

      // Imports upsert this same row, so no replacement can interleave with validation or mutation.
      const rows = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "BulletinDebtorImport" WHERE "schoolId" = ${context.schoolId} AND "academicYear" = ${academicYear} AND "periodKey" = ${periodKey} FOR UPDATE`;
      if (!rows.length) return { error: "Carregue a lista de devedores para este período.", status: 409 } as const;
      const importId = rows[0].id;
      const student = await tx.student.findFirst({ where: { id: studentId, turmaId, active: true, turma: { schoolId: context.schoolId, academicYear } }, select: { id: true, name: true } });
      if (!student) return { error: "Aluno ativo não encontrado na turma e escola indicadas.", status: 404 } as const;
      const debtor = await tx.bulletinDebtor.findUnique({ where: { importId_normalizedName: { importId, normalizedName: normalizeDebtorName(student.name) } }, select: { id: true } });
      if (!debtor) return { error: "O nome do aluno não consta da lista de devedores.", status: 409 } as const;

      const changed = clear
        ? await tx.bulletinDebtorClearance.createMany({ data: [{ importId, studentId }], skipDuplicates: true })
        : await tx.bulletinDebtorClearance.deleteMany({ where: { importId, studentId } });
      if (changed.count) await tx.activityLog.create({ data: {
        schoolId: context.schoolId, actorId: session.user!.id!, actorName: describeActorName(session.user!),
        action: clear ? "Regularizou devedor para boletim" : "Reverteu regularização de devedor para boletim",
        entity: "BulletinDebtorImport", entityId: importId,
        details: { academicYear, periodKey, turmaId, studentId, studentName: student.name },
      } });
      const snapshot = await tx.bulletinDebtorImport.findUniqueOrThrow({ where: { id: importId }, include: {
        debtors: { select: { name: true }, orderBy: { name: "asc" } },
        clearances: { select: { studentId: true }, orderBy: { studentId: "asc" } },
      } });
      return { snapshot, changed: changed.count > 0 } as const;
    });
    if ("error" in result) return response({ error: result.error }, result.status);
    return response({ success: true, changed: result.changed, periodKey, academicYear, imported: true, importedAt: result.snapshot.importedAt,
      count: result.snapshot.debtors.length, names: result.snapshot.debtors.map(({ name }) => name), clearedStudentIds: result.snapshot.clearances.map(({ studentId }) => studentId) });
  } catch (error) {
    console.error("Erro ao atualizar regularização de devedor:", error);
    return response({ error: "Não foi possível atualizar a regularização do aluno." }, 500);
  }
}

export async function POST(request: Request) { return changeClearance(request, true); }
export async function DELETE(request: Request) { return changeClearance(request, false); }