import { put } from "@vercel/blob";
import { NextResponse } from "next/server";
import { PrismaClient } from "@prisma/client";
import { auth } from "@/auth";
import { getSchoolContext } from "@/lib/school-context";
import { ACADEMIC_YEAR_CLOSED_MESSAGE, isStudentAcademicYearClosed } from "@/lib/academic-year-closures";
import { academicYearAccessFilter } from "@/lib/academic-year-access";

const prisma = new PrismaClient();
const allowedContentTypes = ["application/pdf", "image/jpeg", "image/png"];

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  const schoolContext = await getSchoolContext(session.user.id);
  if (!schoolContext || (schoolContext.role !== "ADMIN" && schoolContext.role !== "COORDENADOR")) {
    return NextResponse.json({ error: "Sem permissão para anexar comprovativos." }, { status: 403 });
  }

  try {
    if (!process.env.BLOB_READ_WRITE_TOKEN) {
      return NextResponse.json({ error: "O armazenamento de comprovativos não está configurado." }, { status: 500 });
    }

    const formData = await request.formData();
    const file = formData.get("file");
    const rawAbsenceIds = formData.get("absenceIds");
    let absenceIds: unknown = [];
    try {
      absenceIds = typeof rawAbsenceIds === "string" ? JSON.parse(rawAbsenceIds) as unknown : [];
    } catch {
      return NextResponse.json({ error: "A seleção de faltas é inválida." }, { status: 400 });
    }
    const validAbsenceIds = Array.isArray(absenceIds) ? absenceIds.filter((id): id is string => typeof id === "string") : [];

    if (!file || typeof file !== "object" || typeof (file as File).arrayBuffer !== "function") return NextResponse.json({ error: "Selecione um comprovativo." }, { status: 400 });
    const uploadedFile = file as File;
    if (!allowedContentTypes.includes(uploadedFile.type)) return NextResponse.json({ error: "Formato não suportado. Use PDF, JPG ou PNG." }, { status: 400 });
    if (uploadedFile.size > 10 * 1024 * 1024) return NextResponse.json({ error: "O comprovativo não pode exceder 10 MB." }, { status: 400 });
    if (!validAbsenceIds.length) return NextResponse.json({ error: "Selecione pelo menos uma falta." }, { status: 400 });

    const isAdmin = schoolContext.role === "ADMIN";
    const accessibleCount = await prisma.absence.count({
      where: isAdmin
        ? { id: { in: validAbsenceIds }, student: { turma: { schoolId: schoolContext.schoolId, ...academicYearAccessFilter(schoolContext.role, schoolContext.academicYear, schoolContext.closedAcademicYears) } } }
        : { id: { in: validAbsenceIds }, student: { turma: { schoolId: schoolContext.schoolId, ...academicYearAccessFilter(schoolContext.role, schoolContext.academicYear, schoolContext.closedAcademicYears), teacherAssignments: { some: { teacher: { userId: session.user.id } } } } } },
    });
    if (accessibleCount !== new Set(validAbsenceIds).size) throw new Error("Uma ou mais faltas não foram encontradas.");
    const closedStudentIds = await prisma.absence.findMany({ where: { id: { in: validAbsenceIds } }, select: { studentId: true } });
    if (await Promise.all(closedStudentIds.map(({ studentId }) => isStudentAcademicYearClosed(prisma, schoolContext.schoolId, studentId))).then((results) => results.some(Boolean))) {
      return NextResponse.json({ error: ACADEMIC_YEAR_CLOSED_MESSAGE }, { status: 423 });
    }

    const safeName = uploadedFile.name.replace(/[^a-zA-Z0-9._-]+/g, "-");
    const result = await put(`schools/${schoolContext.schoolId}/justifications/${validAbsenceIds[0]}/${crypto.randomUUID()}-${safeName}`, uploadedFile, {
      access: "public",
      addRandomSuffix: true,
      contentType: uploadedFile.type,
      token: process.env.BLOB_READ_WRITE_TOKEN,
    });

    return NextResponse.json(result);
  } catch (error) {
    console.error("Justification attachment upload error:", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Não foi possível preparar o upload." }, { status: 500 });
  }
}
