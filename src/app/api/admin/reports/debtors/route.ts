import { NextResponse } from "next/server";
import { PrismaClient } from "@prisma/client";
import { auth } from "@/auth";
import { getSchoolContext } from "@/lib/school-context";
import { DEFAULT_ACADEMIC_YEAR } from "@/lib/academic-years";
import { ACADEMIC_YEAR_CLOSED_MESSAGE } from "@/lib/academic-year-closures";
import { describeActorName } from "@/lib/activity-log";
import { MAX_DEBTOR_FILE_BYTES, parseBulletinDebtors } from "@/lib/bulletin-debtors";
import { getMonthlyCoordinationPeriods } from "@/lib/weekly-coordination";
import { getBulletinTrimesterForReportMonth } from "@/lib/trimester-periods";

export const runtime = "nodejs";
const prisma = new PrismaClient();
const MAX_REQUEST_BYTES = MAX_DEBTOR_FILE_BYTES + 128 * 1024;

function validPeriod(academicYear: string, periodKey: string) {
  return getMonthlyCoordinationPeriods(Number(academicYear.slice(0, 4))).some((period) =>
    period.key === periodKey && period.start <= new Date() && Boolean(getBulletinTrimesterForReportMonth(period.start.getMonth())));
}

function response(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

async function boundedFormData(request: Request) {
  const length = request.headers.get("content-length");
  if (length && (!/^\d+$/.test(length) || Number(length) > MAX_REQUEST_BYTES)) throw new Error("Pedido demasiado grande.");
  if (!request.body) throw new Error("Pedido multipart inválido.");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_REQUEST_BYTES) {
        await reader.cancel();
        throw new Error("Pedido demasiado grande.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = Buffer.concat(chunks);
  return new Request(request.url, { method: "POST", headers: { "content-type": request.headers.get("content-type") ?? "" }, body }).formData();
}

export async function GET(request: Request) {
  const session = await auth();
  const context = session?.user?.id ? await getSchoolContext(session.user.id) : null;
  if (!context || context.role !== "ADMIN") return response({ error: "Acesso não autorizado." }, 403);
  const academicYear = context.academicYear ?? DEFAULT_ACADEMIC_YEAR;
  const periodKey = new URL(request.url).searchParams.get("periodKey") ?? "";
  if (!validPeriod(academicYear, periodKey)) return response({ error: "Selecione um período de boletim válido e não futuro." }, 400);
  try {
    const snapshot = await prisma.$transaction((tx) => tx.bulletinDebtorImport.findUnique({
      where: { schoolId_academicYear_periodKey: { schoolId: context.schoolId, academicYear, periodKey } },
      include: { debtors: { select: { name: true }, orderBy: { name: "asc" } }, clearances: { select: { studentId: true }, orderBy: { studentId: "asc" } } },
    }), { isolationLevel: "RepeatableRead" });
    return response({ periodKey, academicYear, imported: Boolean(snapshot), importedAt: snapshot?.importedAt ?? null,
      count: snapshot?.debtors.length ?? 0, names: snapshot?.debtors.map(({ name }) => name) ?? [], clearedStudentIds: snapshot?.clearances.map(({ studentId }) => studentId) ?? [] });
  } catch (error) {
    console.error("Erro ao consultar lista de devedores:", error);
    return response({ error: "Não foi possível consultar a lista de devedores." }, 500);
  }
}

export async function POST(request: Request) {
  const session = await auth();
  const context = session?.user?.id ? await getSchoolContext(session.user.id) : null;
  if (!session?.user?.id || !context || context.role !== "ADMIN") return response({ error: "Acesso não autorizado." }, 403);
  const academicYear = context.academicYear ?? DEFAULT_ACADEMIC_YEAR;
  let form: FormData;
  try { form = await boundedFormData(request); } catch { return response({ error: "Pedido multipart inválido ou demasiado grande." }, 400); }
  const periodValues = form.getAll("periodKey");
  const files = form.getAll("file");
  const periodKey = periodValues.length === 1 && typeof periodValues[0] === "string" ? periodValues[0] : "";
  if (!validPeriod(academicYear, periodKey)) return response({ error: "Selecione um período de boletim válido e não futuro." }, 400);
  const file = files[0];
  if (files.length !== 1 || typeof file === "string" || !file || !file.name.toLowerCase().endsWith(".xlsx") || file.size === 0 || file.size > MAX_DEBTOR_FILE_BYTES) {
    return response({ error: "Selecione um único ficheiro .xlsx com até 5 MB." }, 400);
  }
  let names: ReturnType<typeof parseBulletinDebtors>;
  try { names = parseBulletinDebtors(new Uint8Array(await file.arrayBuffer())); }
  catch (error) { return response({ error: error instanceof Error ? error.message : "Ficheiro XLSX inválido." }, 400); }

  try {
    const result = await prisma.$transaction(async (tx) => {
      const membership = await tx.schoolMembership.findUnique({ where: { schoolId_userId: { schoolId: context.schoolId, userId: session.user!.id! } }, select: { role: true, school: { select: { isActive: true } } } });
      if (!membership || membership.role !== "ADMIN" || !membership.school.isActive) return { error: "Acesso não autorizado.", status: 403 } as const;
      const closure = await tx.academicYearClosure.findUnique({ where: { schoolId_academicYear: { schoolId: context.schoolId, academicYear } }, select: { id: true } });
      if (closure) return { error: ACADEMIC_YEAR_CLOSED_MESSAGE, status: 409 } as const;
      // The upsert locks the unique snapshot row before replacement, serializing concurrent imports.
      const snapshot = await tx.bulletinDebtorImport.upsert({
        where: { schoolId_academicYear_periodKey: { schoolId: context.schoolId, academicYear, periodKey } },
        create: { schoolId: context.schoolId, academicYear, periodKey, importedById: session.user!.id! },
        update: { importedAt: new Date(), importedById: session.user!.id! },
      });
      await tx.bulletinDebtorClearance.deleteMany({ where: { importId: snapshot.id } });
      await tx.bulletinDebtor.deleteMany({ where: { importId: snapshot.id } });
      if (names.length) await tx.bulletinDebtor.createMany({ data: names.map((entry) => ({ importId: snapshot.id, ...entry })) });
      await tx.activityLog.create({ data: {
        schoolId: context.schoolId, actorId: session.user!.id!, actorName: describeActorName(session.user!),
        action: "Importou lista de devedores para boletins", entity: "BulletinDebtorImport", entityId: snapshot.id,
        details: { academicYear, periodKey, count: names.length },
      } });
      return { snapshot } as const;
    });
    if ("error" in result) return response({ error: result.error }, result.status);
    return response({ success: true, periodKey, academicYear, imported: true, importedAt: result.snapshot.importedAt, count: names.length, names: names.map(({ name }) => name), clearedStudentIds: [] });
  } catch (error) {
    console.error("Erro ao importar lista de devedores:", error);
    return response({ error: "Não foi possível importar a lista de devedores." }, 500);
  }
}