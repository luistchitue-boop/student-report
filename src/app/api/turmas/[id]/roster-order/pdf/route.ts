import { PrismaClient } from "@prisma/client";
import { auth } from "@/auth";
import { getSchoolContext } from "@/lib/school-context";
import { extractPdfLines, matchPdfRoster } from "@/lib/pdf-roster";

const prisma = new PrismaClient();
const maxBytes = 4 * 1024 * 1024;

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user?.id) return Response.json({ error: "Não autenticado." }, { status: 401 });
  const context = await getSchoolContext(session.user.id);
  if (!context || context.role !== "ADMIN") return Response.json({ error: "Apenas administradores podem ordenar alunos." }, { status: 403 });
  const { id } = await params;
  const turma = await prisma.turma.findFirst({ where: { id, schoolId: context.schoolId, academicYear: context.academicYear }, select: { students: { select: { id: true, name: true, active: true }, orderBy: { name: "asc" } } } });
  if (!turma) return Response.json({ error: "Turma não encontrada." }, { status: 404 });
  if (!turma.students.some((student) => student.active)) return Response.json({ error: "A turma não tem alunos ativos." }, { status: 400 });
  try {
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File) || !file.name.toLowerCase().endsWith(".pdf") || !file.size || file.size > maxBytes) {
      return Response.json({ error: "Selecione um PDF de até 4 MB." }, { status: 400 });
    }
    const bytes = await file.arrayBuffer();
    if (new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-") return Response.json({ error: "O ficheiro não é um PDF válido." }, { status: 400 });
    const lines = await extractPdfLines(bytes);
    if (!lines.length) return Response.json({ error: "O PDF não contém texto selecionável. PDFs digitalizados ou fotografados não são suportados; utilize um PDF com texto." }, { status: 400 });
    return Response.json(matchPdfRoster(lines, turma.students.filter((student) => student.active), turma.students.filter((student) => !student.active)), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("PDF roster parsing error:", error);
    return Response.json({ error: error instanceof Error && error.message.includes("30 páginas") ? error.message : "Não foi possível ler o PDF. Verifique se o ficheiro não está protegido ou danificado." }, { status: 400 });
  }
}