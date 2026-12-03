import { NextResponse } from "next/server";
import { PrismaClient } from "@prisma/client";
import { auth } from "@/auth";
import { getSchoolContext } from "@/lib/school-context";
import { academicYearAccessFilter } from "@/lib/academic-year-access";

const prisma = new PrismaClient();

export async function GET(_request: Request, { params }: { params: Promise<{ absenceId: string }> }) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  const schoolContext = await getSchoolContext(session.user.id);
  if (!schoolContext) return NextResponse.json({ error: "Selecione uma escola autorizada." }, { status: 403 });

  const { absenceId } = await params;
  const isAdmin = schoolContext.role === "ADMIN";
  const turmaAccess = schoolContext.role === "DIRECCAO"
    ? { OR: [{ teacherAssignments: { some: { teacher: { userId: session.user.id } } } }, { direccaoAssignments: { some: { teacher: { userId: session.user.id } } } }] }
    : isAdmin ? {} : { teacherAssignments: { some: { teacher: { userId: session.user.id } } } };
  const absence = await prisma.absence.findFirst({
    where: isAdmin
      ? { id: absenceId, student: { turma: { schoolId: schoolContext.schoolId, ...academicYearAccessFilter(schoolContext.role, schoolContext.academicYear, schoolContext.closedAcademicYears) } } }
      : { id: absenceId, student: { turma: { schoolId: schoolContext.schoolId, ...academicYearAccessFilter(schoolContext.role, schoolContext.academicYear, schoolContext.closedAcademicYears), ...turmaAccess } } },
    select: { attachmentUrl: true, attachmentName: true, attachmentContentType: true },
  });

  if (!absence) return NextResponse.json({ error: "Justificativo não encontrado." }, { status: 404 });
  if (!absence.attachmentUrl) return NextResponse.json({ error: "Este justificativo não tem comprovativo." }, { status: 404 });

  const blobResponse = await fetch(absence.attachmentUrl, {
    headers: { Authorization: `Bearer ${process.env.BLOB_READ_WRITE_TOKEN ?? ""}` },
  });
  if (!blobResponse.ok || !blobResponse.body) {
    return NextResponse.json({ error: "Não foi possível obter o comprovativo." }, { status: 502 });
  }

  return new NextResponse(blobResponse.body, {
    headers: {
      "Content-Type": absence.attachmentContentType ?? "application/octet-stream",
      "Content-Disposition": `inline; filename="${(absence.attachmentName ?? "comprovativo").replace(/["\\\r\n]/g, "_")}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
