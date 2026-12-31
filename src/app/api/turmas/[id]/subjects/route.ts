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
    select: { subjects: { orderBy: { name: "asc" }, select: { id: true, name: true, teacherAssignments: { select: { teacher: { select: { id: true, name: true } } } } } } },
  });

  if (!turma) {
    return NextResponse.json({ error: "Turma not found" }, { status: 404 });
  }

  const teachers = isAdmin ? await prisma.teacher.findMany({
    where: { user: { schoolMemberships: { some: { schoolId: schoolContext.schoolId, role: { not: "ADMIN" } } } } },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  }) : [];

  return NextResponse.json({
    subjects: turma.subjects.map(({ teacherAssignments, ...subject }) => ({ ...subject, teachers: teacherAssignments.map(({ teacher }) => teacher) })),
    teachers,
  });
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });

  const schoolContext = await getSchoolContext(session.user.id);
  if (!schoolContext || schoolContext.role !== "ADMIN") return NextResponse.json({ error: "Acesso não autorizado" }, { status: 403 });

  const { id } = await params;
  if (await isTurmaAcademicYearClosed(prisma, schoolContext.schoolId, id)) return NextResponse.json({ error: ACADEMIC_YEAR_CLOSED_MESSAGE }, { status: 423 });

  try {
    const body = await request.json();
    const subjectId = typeof body.subjectId === "string" ? body.subjectId : "";
    const teacherId = typeof body.teacherId === "string" ? body.teacherId : "";
    if (!subjectId || !teacherId || typeof body.assigned !== "boolean") return NextResponse.json({ error: "A disciplina, o docente e o estado da atribuição são obrigatórios." }, { status: 400 });

    const [turma, subject, teacher] = await Promise.all([
      prisma.turma.findFirst({ where: { id, schoolId: schoolContext.schoolId, academicYear: schoolContext.academicYear }, select: { id: true } }),
      prisma.subject.findFirst({ where: { id: subjectId, turmaId: id }, select: { id: true } }),
      prisma.teacher.findFirst({ where: { id: teacherId, user: { schoolMemberships: { some: { schoolId: schoolContext.schoolId, role: { not: "ADMIN" } } } } }, select: { id: true } }),
    ]);
    if (!turma || !subject) return NextResponse.json({ error: "Turma ou disciplina não encontrada." }, { status: 404 });
    if (!teacher) return NextResponse.json({ error: "Docente não encontrado nesta escola." }, { status: 404 });

    if (body.assigned) {
      const currentOwner = await prisma.teacherSubjectAssignment.findFirst({ where: { subjectId, teacherId: { not: teacherId } }, select: { teacher: { select: { name: true } } } });
      if (currentOwner) return NextResponse.json({ error: `Esta disciplina já está atribuída a ${currentOwner.teacher.name}.` }, { status: 409 });
      await prisma.$transaction(async (transaction) => {
        await transaction.teacherTurma.createMany({ data: [{ teacherId, turmaId: id }], skipDuplicates: true });
        await transaction.teacherSubjectAssignment.createMany({ data: [{ teacherId, subjectId }], skipDuplicates: true });
      });
    } else {
      await prisma.teacherSubjectAssignment.deleteMany({ where: { teacherId, subjectId } });
    }

    return NextResponse.json({ success: true, assigned: body.assigned });
  } catch (error) {
    console.error("Turma subject teacher assignment error:", error);
    return NextResponse.json({ error: "Não foi possível actualizar a atribuição do docente." }, { status: 500 });
  }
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
