import { PrismaClient } from "@prisma/client";
import { auth } from "@/auth";
import { getSchoolContext } from "@/lib/school-context";
import { isTurmaDocumentType } from "@/lib/turma-documents";
import { generateTurmaDocumentPdf } from "@/lib/turma-documents-pdf";
import { generateTurmaDocumentXlsx } from "@/lib/turma-documents-xlsx";
import { studentRosterOrderBy } from "@/lib/student-roster-order";

const prisma = new PrismaClient();

export async function GET(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return Response.json({ error: "Não autenticado." }, { status: 401 });
  const school = await getSchoolContext(session.user.id);
  if (!school || (school.role !== "ADMIN" && school.role !== "DIRECCAO")) {
    return Response.json({ error: "Acesso não autorizado." }, { status: 403 });
  }
  const params = new URL(request.url).searchParams;
  const turmaId = params.get("turmaId") ?? "";
  const type = params.get("type") ?? "";
  const format = params.get("format") ?? "pdf";
  if (!turmaId || !isTurmaDocumentType(type) || !["pdf", "xlsx"].includes(format)) return Response.json({ error: "Selecione uma turma, um documento e um formato válidos." }, { status: 400 });
  try {
    const turma = await prisma.turma.findFirst({
      where: { id: turmaId, schoolId: school.schoolId, academicYear: school.academicYear },
      select: { name: true, educationType: true, isExamClass: true, students: { orderBy: studentRosterOrderBy, select: { name: true, active: true } } },
    });
    if (!turma) return Response.json({ error: "Turma não encontrada na escola ativa." }, { status: 404 });
    if (type === "presenca-provas" && !turma.educationType) {
      return Response.json({ error: "O tipo de ensino desta turma ainda não está definido. Peça a um administrador para o configurar na classificação da turma." }, { status: 400 });
    }
    if (format === "xlsx") {
      const workbook = generateTurmaDocumentXlsx({ schoolName: school.school.name, turmaName: turma.name, students: turma.students }, type);
      return new Response(new Uint8Array(workbook), { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${type}.xlsx"`, "Cache-Control": "private, no-store, max-age=0", "X-Content-Type-Options": "nosniff" } });
    }
    const pdf = await generateTurmaDocumentPdf(school.school, turma, type);
    return new Response(pdf, { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${type}.pdf"`, "Cache-Control": "private, no-store, max-age=0", "X-Content-Type-Options": "nosniff" } });
  } catch (error) {
    console.error("Turma document error:", error);
    return Response.json({ error: "Não foi possível gerar o documento." }, { status: 500 });
  }
}