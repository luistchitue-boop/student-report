import { PrismaClient } from "@prisma/client";
import { auth } from "@/auth";
import { getSchoolContext } from "@/lib/school-context";
import { isTurmaDocumentType } from "@/lib/turma-documents";
import { generateTurmaDocumentPdf } from "@/lib/turma-documents-pdf";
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
  if (!turmaId || !isTurmaDocumentType(type)) return Response.json({ error: "Selecione uma turma e um documento válidos." }, { status: 400 });
  try {
    const turma = await prisma.turma.findFirst({
      where: { id: turmaId, schoolId: school.schoolId, academicYear: school.academicYear },
      select: { name: true, educationType: true, isExamClass: true, students: { where: { active: true }, orderBy: studentRosterOrderBy, select: { name: true } } },
    });
    if (!turma) return Response.json({ error: "Turma não encontrada na escola ativa." }, { status: 404 });
    if (type === "presenca-provas" && !turma.educationType) {
      return Response.json({ error: "O tipo de ensino desta turma ainda não está definido. Peça a um administrador para o configurar na classificação da turma." }, { status: 400 });
    }
    const pdf = await generateTurmaDocumentPdf(school.school, turma, type);
    return new Response(pdf, { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${type}.pdf"`, "Cache-Control": "private, no-store, max-age=0", "X-Content-Type-Options": "nosniff" } });
  } catch (error) {
    console.error("Turma document error:", error);
    return Response.json({ error: "Não foi possível gerar o documento." }, { status: 500 });
  }
}