import { auth } from "@/auth";
import { PrismaClient } from "@prisma/client";
import * as XLSX from "xlsx";
import { getSchoolContext } from "@/lib/school-context";
import { saveStudentRosterOrder, studentRosterOrderBy } from "@/lib/student-roster-order";
import { ACADEMIC_YEAR_CLOSED_MESSAGE, isTurmaAcademicYearClosed } from "@/lib/academic-year-closures";

const prisma = new PrismaClient();

function normalizeKey(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function normalizeName(value: string) {
  return value.trim().replace(/\s+/g, " ");
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user?.id) return Response.json({ error: "Não autorizado" }, { status: 401 });
  const schoolContext = await getSchoolContext(session.user.id);
  if (!schoolContext || schoolContext.role !== "ADMIN") return Response.json({ error: "Apenas administradores podem importar alunos." }, { status: 403 });

  try {
    const { id: turmaId } = await params;
    const turma = await prisma.turma.findFirst({ where: { id: turmaId, schoolId: schoolContext.schoolId, academicYear: schoolContext.academicYear }, select: { id: true } });
    if (!turma) return Response.json({ error: "Turma não encontrada." }, { status: 404 });
    if (await isTurmaAcademicYearClosed(prisma, schoolContext.schoolId, turmaId)) return Response.json({ error: ACADEMIC_YEAR_CLOSED_MESSAGE }, { status: 423 });

    const formData = await request.formData();
    const fileValue = formData.get("file");
    if (!fileValue || typeof fileValue !== "object" || typeof (fileValue as File).arrayBuffer !== "function") {
      return Response.json({ error: "Selecione um ficheiro .xlsx." }, { status: 400 });
    }

    const file = fileValue as File;
    if (!file.name.toLowerCase().endsWith(".xlsx")) return Response.json({ error: "O ficheiro deve estar no formato .xlsx." }, { status: 400 });

    const workbook = XLSX.read(await file.arrayBuffer(), { type: "array" });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    if (!sheet) return Response.json({ error: "A folha de cálculo está vazia." }, { status: 400 });

    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });
    if (!rows.length) return Response.json({ error: "A folha de cálculo não contém linhas de dados." }, { status: 400 });

    const students = new Map<string, { name: string; parents: Map<string, { name: string; phone: string; email: string }> }>();
    const orderedNames = new Map<string, string>();
    const ambiguousNames = new Set<string>();
    let invalid = 0;
    rows.forEach((row) => {
      const values = new Map(Object.entries(row).map(([key, value]) => [normalizeKey(key), String(value ?? "").trim()]));
      const studentName = normalizeName(values.get("aluno") ?? "");
      if (studentName) {
        const key = normalizeKey(studentName);
        const previous = orderedNames.get(key);
        if (previous && previous.toLocaleLowerCase() !== studentName.toLocaleLowerCase()) ambiguousNames.add(key);
        else if (!previous) orderedNames.set(key, studentName);
      }
      const parentName = normalizeName(values.get("nomedoencarregado") ?? "");
      const phone = values.get("telefone") ?? "";
      const email = values.get("email") ?? "";
      if (!studentName || !parentName || !phone) {
        invalid += 1;
        return;
      }

      const studentKey = normalizeKey(studentName);
      const student = students.get(studentKey) ?? { name: studentName, parents: new Map() };
      const parentKey = `${normalizeKey(parentName)}|${phone}|${email.toLowerCase()}`;
      student.parents.set(parentKey, { name: parentName, phone, email });
      students.set(studentKey, student);
    });

    if (!orderedNames.size) return Response.json({ error: "Não existem nomes de alunos válidos para importar.", invalid }, { status: 400 });

    const result = await prisma.$transaction(async (transaction) => {
      await transaction.$queryRaw`SELECT id FROM "Turma" WHERE id = ${turmaId} FOR UPDATE`;
      const existing = await transaction.student.findMany({ where: { turmaId }, orderBy: studentRosterOrderBy, select: { id: true, name: true, rosterOrder: true } });
      const hasSavedOrder = existing.some((student) => student.rosterOrder !== null);
      const newStudentIds: string[] = [];
      const existingByName = new Map<string, string[]>();
      for (const student of existing) {
        const key = normalizeKey(student.name);
        existingByName.set(key, [...(existingByName.get(key) ?? []), student.id]);
      }
      let imported = 0;
      let skipped = 0;

      for (const [studentKey, student] of students) {
        if (ambiguousNames.has(studentKey)) continue;
        if (existingByName.has(studentKey)) {
          skipped += 1;
          continue;
        }
        const created = await transaction.student.create({
          data: { turmaId, name: student.name, parents: { create: Array.from(student.parents.values()) } },
          select: { id: true },
        });
        existingByName.set(studentKey, [created.id]);
        newStudentIds.push(created.id);
        imported += 1;
      }
      if (hasSavedOrder && newStudentIds.length) {
        await saveStudentRosterOrder(transaction, turmaId, [...existing.map((student) => student.id), ...newStudentIds]);
      }
      let unmatched = 0;
      let ambiguous = 0;
      for (const key of orderedNames.keys()) {
        if (ambiguousNames.has(key)) { ambiguous += 1; continue; }
        const ids = existingByName.get(key) ?? [];
        if (ids.length > 1) ambiguous += 1;
        else if (!ids.length) unmatched += 1;
      }
      return { imported, skipped, unmatched, ambiguous };
    }, { maxWait: 10000, timeout: 60000 });

    return Response.json({ ...result, invalid });
  } catch (error) {
    console.error("Student spreadsheet import error:", error);
    return Response.json({ error: "Não foi possível importar o ficheiro." }, { status: 500 });
  }
}