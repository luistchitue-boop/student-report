import { NextResponse } from "next/server";
import { PrismaClient } from "@prisma/client";
import { auth } from "@/auth";
import { getSchoolContext } from "@/lib/school-context";
import { ACADEMIC_YEAR_CLOSED_MESSAGE, isTurmaAcademicYearClosed } from "@/lib/academic-year-closures";
import { academicYearAccessFilter } from "@/lib/academic-year-access";

const prisma = new PrismaClient();

function normalizeSubjectName(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();

  if (!session?.user?.id) {
    return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  }
  const schoolContext = await getSchoolContext(session.user.id);
  if (!schoolContext) return NextResponse.json({ error: "Selecione uma escola autorizada." }, { status: 403 });

  const { id } = await params;
  const isAdmin = schoolContext.role === "ADMIN";
  const assignmentFilter = schoolContext.role === "DIRECCAO"
    ? { OR: [{ teacherAssignments: { some: { teacher: { userId: session.user.id } } } }, { direccaoAssignments: { some: { teacher: { userId: session.user.id } } } }] }
    : isAdmin ? {} : { teacherAssignments: { some: { teacher: { userId: session.user.id } } } };

  const turma = await prisma.turma.findFirst({
    where: { id, schoolId: schoolContext.schoolId, ...academicYearAccessFilter(schoolContext.role, schoolContext.academicYear, schoolContext.closedAcademicYears), ...assignmentFilter },
    select: { subjects: { orderBy: { name: "asc" }, select: { name: true } } },
  });

  if (!turma) {
    return NextResponse.json({ error: "Turma not found" }, { status: 404 });
  }

  return NextResponse.json({ subjects: turma.subjects.map((subject) => subject.name) });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();

  if (!session?.user?.id) {
    return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  }

  const schoolContext = await getSchoolContext(session.user.id);
  if (!schoolContext || schoolContext.role !== "ADMIN") {
    return NextResponse.json({ error: "Acesso não autorizado" }, { status: 403 });
  }

  const { id } = await params;
  const body = await request.json();
  const name = normalizeSubjectName(body.name);

  if (!name) {
    return NextResponse.json({ error: "O nome da disciplina é obrigatório." }, { status: 400 });
  }

  const turma = await prisma.turma.findFirst({ where: { id, schoolId: schoolContext.schoolId, academicYear: schoolContext.academicYear }, select: { id: true } });

  if (!turma) {
    return NextResponse.json({ error: "Turma not found" }, { status: 404 });
  }
  if (await isTurmaAcademicYearClosed(prisma, schoolContext.schoolId, id)) return NextResponse.json({ error: ACADEMIC_YEAR_CLOSED_MESSAGE }, { status: 423 });

  const existing = await prisma.subject.findUnique({
    where: { turmaId_name: { turmaId: id, name } },
  });

  if (existing) {
    return NextResponse.json({ error: "Essa disciplina já existe nesta turma." }, { status: 409 });
  }

  const subject = await prisma.subject.create({
    data: { turmaId: id, name },
  });

  return NextResponse.json({ success: true, subject }, { status: 201 });
}

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();

  if (!session?.user?.id) {
    return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  }

  const schoolContext = await getSchoolContext(session.user.id);
  if (!schoolContext || schoolContext.role !== "ADMIN") {
    return NextResponse.json({ error: "Acesso não autorizado" }, { status: 403 });
  }

  const { id } = await params;
  const body = await request.json();
  const oldName = normalizeSubjectName(body.oldName);
  const newName = normalizeSubjectName(body.newName);
  const turma = await prisma.turma.findFirst({ where: { id, schoolId: schoolContext.schoolId, academicYear: schoolContext.academicYear }, select: { id: true } });
  if (!turma) return NextResponse.json({ error: "Turma not found" }, { status: 404 });
  if (await isTurmaAcademicYearClosed(prisma, schoolContext.schoolId, id)) return NextResponse.json({ error: ACADEMIC_YEAR_CLOSED_MESSAGE }, { status: 423 });


  if (!oldName || !newName) {
    return NextResponse.json({ error: "Nome da disciplina inválido." }, { status: 400 });
  }

  const existing = await prisma.subject.findUnique({
    where: { turmaId_name: { turmaId: id, name: newName } },
  });

  if (existing && existing.name !== oldName) {
    return NextResponse.json({ error: "Essa disciplina já existe nesta turma." }, { status: 409 });
  }

  const subject = await prisma.subject.update({
    where: { turmaId_name: { turmaId: id, name: oldName } },
    data: { name: newName },
  });

  return NextResponse.json({ success: true, subject });
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });

  const schoolContext = await getSchoolContext(session.user.id);
  if (!schoolContext || schoolContext.role !== "ADMIN") return NextResponse.json({ error: "Acesso não autorizado" }, { status: 403 });

  const { id } = await params;
  const body = await request.json();
  const name = normalizeSubjectName(body.name);
  const turma = await prisma.turma.findFirst({ where: { id, schoolId: schoolContext.schoolId, academicYear: schoolContext.academicYear }, select: { id: true } });
  if (!turma) return NextResponse.json({ error: "Turma not found" }, { status: 404 });
  if (await isTurmaAcademicYearClosed(prisma, schoolContext.schoolId, id)) return NextResponse.json({ error: ACADEMIC_YEAR_CLOSED_MESSAGE }, { status: 423 });

  if (!name) return NextResponse.json({ error: "O nome da disciplina é obrigatório." }, { status: 400 });

  await prisma.$transaction(async (tx) => {
    await tx.subject.delete({ where: { turmaId_name: { turmaId: id, name } } });
    const matriz = await tx.matrizCurricular.findUnique({ where: { turmaId: id }, select: { id: true } });
    if (matriz) await tx.matrizDisciplina.deleteMany({ where: { matrizId: matriz.id, disciplina: name } });
  });

  return NextResponse.json({ success: true });
}
