import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { auth } from "@/auth";
import { createActivityLog, describeActorName } from "@/lib/activity-log";
import { getSchoolContext } from "@/lib/school-context";
import { isReservedRootEmail } from "@/lib/root-admin";
import { ACADEMIC_YEAR_CLOSED_MESSAGE, isAcademicYearClosed } from "@/lib/academic-year-closures";

declare global {
  var prismaAdminTeachers: PrismaClient | undefined;
}

const prisma = globalThis.prismaAdminTeachers ?? new PrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalThis.prismaAdminTeachers = prisma;
}

async function requireAdmin() {
  const session = await auth();
  if (!session?.user?.id) return null;
  const schoolContext = await getSchoolContext(session.user.id);
  if (!schoolContext || schoolContext.role !== "ADMIN") return null;
  return { session, schoolContext };
}

export async function GET() {
  const admin = await requireAdmin();
  if (!admin) return NextResponse.json({ error: "Acesso não autorizado" }, { status: 403 });
  const { schoolContext } = admin;

  const [teachers, turmas] = await Promise.all([
    prisma.teacher.findMany({
      where: { user: { schoolMemberships: { some: { schoolId: schoolContext.schoolId, role: { not: "ADMIN" } } } } },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        phone: true,
        user: { select: { email: true, schoolMemberships: { where: { schoolId: schoolContext.schoolId }, select: { role: true } } } },
        turmaAssignments: { where: { turma: { schoolId: schoolContext.schoolId, academicYear: schoolContext.academicYear } }, select: { turmaId: true, isMain: true } },
        subjectAssignments: { where: { subject: { turma: { schoolId: schoolContext.schoolId, academicYear: schoolContext.academicYear } } }, select: { subjectId: true, subject: { select: { id: true, name: true, turmaId: true } } } },
      },
    }),
    prisma.turma.findMany({ where: { schoolId: schoolContext.schoolId, academicYear: schoolContext.academicYear }, orderBy: { name: "asc" }, select: { id: true, name: true, coordinatorId: true, subjects: { orderBy: { name: "asc" }, select: { id: true, name: true } } } }),
  ]);

  return NextResponse.json(
    { teachers: teachers.map(({ user, ...teacher }) => ({ ...teacher, role: user.schoolMemberships[0]?.role ?? "COORDENADOR", user })), turmas },
    { headers: { "Cache-Control": "private, no-store, max-age=0" } },
  );
}

export async function PATCH(request: Request) {
  const admin = await requireAdmin();
  if (!admin) return NextResponse.json({ error: "Acesso não autorizado" }, { status: 403 });
  const { session, schoolContext } = admin;
  if (await isAcademicYearClosed(prisma, schoolContext.schoolId, schoolContext.academicYear ?? "2026/2027")) return NextResponse.json({ error: ACADEMIC_YEAR_CLOSED_MESSAGE }, { status: 423 });

  try {
    const body = await request.json();
    const teacherId = typeof body.teacherId === "string" ? body.teacherId : "";

    if (body.action === "generatePasswordResetLink") {
      const teacher = await prisma.teacher.findFirst({
        where: { id: teacherId, user: { schoolMemberships: { some: { schoolId: schoolContext.schoolId, role: { not: "ADMIN" } } } } },
        select: { id: true, name: true, userId: true, user: { select: { email: true } } },
      });
      if (!teacher) return NextResponse.json({ error: "Conta não encontrada nesta escola." }, { status: 404 });
      if (teacher.userId === session.user.id) return NextResponse.json({ error: "Não pode gerar uma ligação para redefinir a sua própria palavra-passe." }, { status: 400 });

      const token = randomBytes(32).toString("base64url");
      const tokenHash = createHash("sha256").update(token).digest("hex");
      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
      await prisma.$transaction(async (transaction) => {
        await transaction.staffPasswordResetToken.updateMany({ where: { userId: teacher.userId, usedAt: null }, data: { usedAt: new Date() } });
        await transaction.staffPasswordResetToken.create({
          data: { userId: teacher.userId, schoolId: schoolContext.schoolId, createdById: session.user.id, tokenHash, expiresAt },
        });
        await transaction.user.update({ where: { id: teacher.userId }, data: { password: null } });
      });
      try {
        await createActivityLog({
          actorId: session.user.id,
          actorName: describeActorName(session.user),
          action: "Gerou uma ligação de redefinição de palavra-passe",
          entity: "Teacher",
          entityId: teacher.id,
          details: { userId: teacher.userId, email: teacher.user.email, expiresAt: expiresAt.toISOString() },
        });
      } catch (error) {
        console.error("Staff password-reset audit log error:", error);
      }
      return NextResponse.json({ email: teacher.user.email, name: teacher.name, resetUrl: `/auth/staff/reset-password?token=${encodeURIComponent(token)}`, expiresAt: expiresAt.toISOString() }, { headers: { "Cache-Control": "no-store" } });
    }

    if (body.action === "resetPassword") {
      const newPassword = typeof body.newPassword === "string" ? body.newPassword : "";
      const teacher = await prisma.teacher.findFirst({
        where: { id: teacherId, user: { schoolMemberships: { some: { schoolId: schoolContext.schoolId, role: { not: "ADMIN" } } } } },
        include: { user: { select: { id: true, name: true, email: true } } },
      });

      if (!teacher) return NextResponse.json({ error: "Conta não encontrada" }, { status: 404 });
      if (teacher.userId === session.user.id) return NextResponse.json({ error: "Use as definições da sua conta para alterar a sua palavra-passe" }, { status: 400 });
      if (newPassword.length < 6) return NextResponse.json({ error: "A palavra-passe deve ter pelo menos 6 caracteres" }, { status: 400 });

      return NextResponse.json({ error: "A palavra-passe pertence à conta global do utilizador e não pode ser redefinida por uma escola." }, { status: 403 });
    }

    const requestedRole = ["ADMIN", "DIRECCAO", "COORDENADOR", "PROFESSOR"].includes(body.role) ? body.role as "ADMIN" | "DIRECCAO" | "COORDENADOR" | "PROFESSOR" : "";
    const phone = typeof body.phone === "string" ? body.phone.trim().slice(0, 30) || null : undefined;
    const requestedTurmaIds: unknown[] = Array.isArray(body.turmaIds) ? body.turmaIds : [];
    const turmaIds = [...new Set(requestedTurmaIds.filter((id): id is string => typeof id === "string"))];
    const requestedMainTurmaIds: string[] | null = Array.isArray(body.mainTurmaIds)
      ? Array.from(new Set<string>(body.mainTurmaIds.filter((id: unknown): id is string => typeof id === "string")))
      : null;
    const hasSubjectAssignments = Object.prototype.hasOwnProperty.call(body, "subjectIds");
    const requestedSubjectIds: string[] = Array.isArray(body.subjectIds)
      ? Array.from(new Set<string>(body.subjectIds.filter((id: unknown): id is string => typeof id === "string" && Boolean(id.trim())).map((id: string) => id.trim())))
      : [];
    if (hasSubjectAssignments && (!Array.isArray(body.subjectIds) || body.subjectIds.some((id: unknown) => typeof id !== "string"))) return NextResponse.json({ error: "A lista de disciplinas atribuídas é inválida." }, { status: 400 });
    const teacher = await prisma.teacher.findFirst({
      where: { id: teacherId, user: { schoolMemberships: { some: { schoolId: schoolContext.schoolId, role: { not: "ADMIN" } } } } },
      include: { turmaAssignments: { where: { turma: { schoolId: schoolContext.schoolId, academicYear: schoolContext.academicYear } }, select: { turmaId: true, isMain: true } } },
    });
    if (!teacher) return NextResponse.json({ error: "Conta não encontrada" }, { status: 404 });
    if (!requestedRole) return NextResponse.json({ error: "Perfil inválido" }, { status: 400 });

    const validTurmas = await prisma.turma.findMany({ where: { id: { in: turmaIds }, schoolId: schoolContext.schoolId, academicYear: schoolContext.academicYear }, select: { id: true } });
    if (validTurmas.length !== turmaIds.length) return NextResponse.json({ error: "Uma ou mais turmas não foram encontradas" }, { status: 400 });
    const conflictingAssignments = hasSubjectAssignments && requestedSubjectIds.length ? await prisma.teacherSubjectAssignment.findMany({
      where: {
        subjectId: { in: requestedSubjectIds },
        teacherId: { not: teacher.id },
        subject: { turma: { schoolId: schoolContext.schoolId, academicYear: schoolContext.academicYear } },
      },
      select: { teacher: { select: { name: true } }, subject: { select: { name: true } } },
    }) : [];
    if (conflictingAssignments.length) {
      const conflicts = conflictingAssignments.map(({ subject, teacher: assignedTeacher }) => `${subject.name} (${assignedTeacher.name})`).join(", ");
      return NextResponse.json({ error: `Estas disciplinas já estão atribuídas a outro docente: ${conflicts}.` }, { status: 409 });
    }
    const validSubjects = hasSubjectAssignments ? await prisma.subject.findMany({ where: { id: { in: requestedSubjectIds }, turmaId: { in: turmaIds }, turma: { schoolId: schoolContext.schoolId, academicYear: schoolContext.academicYear } }, select: { id: true } }) : [];
    if (hasSubjectAssignments && validSubjects.length !== requestedSubjectIds.length) return NextResponse.json({ error: "Uma ou mais disciplinas não pertencem às turmas atribuídas nesta escola e ano lectivo." }, { status: 400 });
    if (requestedMainTurmaIds?.some((turmaId) => !turmaIds.includes(turmaId)) || (requestedMainTurmaIds?.length && requestedRole !== "COORDENADOR")) return NextResponse.json({ error: "Os coordenadores principais devem estar atribuídos às turmas" }, { status: 400 });

    const existingMainTurmaIds = teacher.turmaAssignments.filter((assignment) => assignment.isMain).map((assignment) => assignment.turmaId);
    const mainTurmaIds = requestedMainTurmaIds ?? existingMainTurmaIds.filter((turmaId) => turmaIds.includes(turmaId));

    await prisma.$transaction(async (transaction) => {
      await transaction.schoolMembership.update({
        where: { schoolId_userId: { schoolId: schoolContext.schoolId, userId: teacher.userId } },
        data: { role: requestedRole },
      });
      if (requestedRole !== "COORDENADOR") {
        await transaction.presentationAccess.deleteMany({ where: { schoolId: schoolContext.schoolId, userId: teacher.userId } });
      }
      await transaction.teacher.update({ where: { id: teacher.id }, data: { role: requestedRole, ...(phone !== undefined ? { phone } : {}) } });
      await transaction.teacherTurma.deleteMany({ where: { teacherId: teacher.id, turma: { schoolId: schoolContext.schoolId, academicYear: schoolContext.academicYear }, turmaId: { notIn: turmaIds } } });
      await transaction.teacherTurma.updateMany({ where: { teacherId: teacher.id, turmaId: { in: turmaIds } }, data: { isMain: false } });
      const existingTurmaIds = new Set(teacher.turmaAssignments.map((assignment) => assignment.turmaId));
      const newTurmaIds = turmaIds.filter((turmaId) => !existingTurmaIds.has(turmaId));
      if (newTurmaIds.length) await transaction.teacherTurma.createMany({ data: newTurmaIds.map((turmaId) => ({ teacherId: teacher.id, turmaId, isMain: false })) });
      if (requestedRole === "COORDENADOR" && mainTurmaIds.length) {
        await transaction.teacherTurma.updateMany({ where: { teacherId: teacher.id, turmaId: { in: mainTurmaIds } }, data: { isMain: true } });
      }
      if (hasSubjectAssignments) {
        await transaction.teacherSubjectAssignment.deleteMany({ where: { teacherId: teacher.id, subject: { turma: { schoolId: schoolContext.schoolId, academicYear: schoolContext.academicYear } } } });
        if (requestedSubjectIds.length) await transaction.teacherSubjectAssignment.createMany({ data: requestedSubjectIds.map((subjectId) => ({ teacherId: teacher.id, subjectId })) });
      }
    });

    await createActivityLog({
      actorId: session.user.id,
      actorName: describeActorName(session.user),
      action: "Atualizou o perfil e as atribuições",
      entity: "Teacher",
      entityId: teacher.id,
      details: { role: requestedRole, mainTurmaIds, previousRole: teacher.role, turmaIds, previousTurmaIds: teacher.turmaAssignments.map((assignment) => assignment.turmaId), subjectIds: hasSubjectAssignments ? requestedSubjectIds : undefined },
    });

    return NextResponse.json({ success: true, role: requestedRole, turmaIds, ...(hasSubjectAssignments ? { subjectIds: requestedSubjectIds } : {}) });
  } catch (error) {
    console.error("Admin teacher assignment error:", error);
    return NextResponse.json({ error: "Não foi possível atualizar as atribuições" }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const admin = await requireAdmin();
  if (!admin) return NextResponse.json({ error: "Acesso não autorizado" }, { status: 403 });
  const { session, schoolContext } = admin;
  if (await isAcademicYearClosed(prisma, schoolContext.schoolId, schoolContext.academicYear ?? "2026/2027")) return NextResponse.json({ error: ACADEMIC_YEAR_CLOSED_MESSAGE }, { status: 423 });

  try {
    const body = await request.json();
    const teacherId = typeof body.teacherId === "string" ? body.teacherId : "";
    const teacher = await prisma.teacher.findUnique({
      where: { id: teacherId },
      include: { user: { select: { id: true, name: true, email: true } } },
    });

    if (!teacher) return NextResponse.json({ error: "Conta não encontrada" }, { status: 404 });
    const membership = await prisma.schoolMembership.findUnique({ where: { schoolId_userId: { schoolId: schoolContext.schoolId, userId: teacher.userId } } });
    if (!membership) return NextResponse.json({ error: "Conta não encontrada nesta escola" }, { status: 404 });
    if (teacher.userId === session.user.id) return NextResponse.json({ error: "Não pode remover a sua própria conta" }, { status: 400 });

    if (membership.role === "ADMIN") {
      const adminCount = await prisma.schoolMembership.count({ where: { schoolId: schoolContext.schoolId, role: "ADMIN" } });
      if (adminCount <= 1) return NextResponse.json({ error: "Não pode remover o último administrador" }, { status: 400 });
    }

    await createActivityLog({
      actorId: session.user.id,
      actorName: describeActorName(session.user),
      action: "Removeu uma conta",
      entity: "User",
      entityId: teacher.user.id,
      details: { name: teacher.user.name, email: teacher.user.email, role: membership.role },
    });
    await prisma.$transaction([
      prisma.teacherTurma.deleteMany({ where: { teacherId: teacher.id, turma: { schoolId: schoolContext.schoolId, academicYear: schoolContext.academicYear } } }),
      prisma.direccaoTurma.deleteMany({ where: { teacherId: teacher.id, turma: { schoolId: schoolContext.schoolId, academicYear: schoolContext.academicYear } } }),
      prisma.internshipStudentAssignment.deleteMany({ where: { teacherId: teacher.id, student: { turma: { schoolId: schoolContext.schoolId, academicYear: schoolContext.academicYear } } } }),
      prisma.schoolMembership.delete({ where: { schoolId_userId: { schoolId: schoolContext.schoolId, userId: teacher.userId } } }),
    ]);

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Admin user removal error:", error);
    return NextResponse.json({ error: "Não foi possível remover a conta" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const admin = await requireAdmin();
  if (!admin) {
    return NextResponse.json({ error: "Acesso não autorizado" }, { status: 403 });
  }
  const { schoolContext } = admin;
  if (await isAcademicYearClosed(prisma, schoolContext.schoolId, schoolContext.academicYear ?? "2026/2027")) return NextResponse.json({ error: ACADEMIC_YEAR_CLOSED_MESSAGE }, { status: 423 });

  try {
    const body = await request.json();
    const name = String(body.name || "").trim();
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    const requestedTurmaNames: unknown[] = Array.isArray(body.turmaNames) ? body.turmaNames : [];
    const turmaNames = [...new Set(
      requestedTurmaNames
        .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
        .map((value) => value.trim()),
    )];
    const requestedRole = body.role === undefined || body.role === null || body.role === "" ? "PROFESSOR" : ["ADMIN", "DIRECCAO", "COORDENADOR", "PROFESSOR"].includes(body.role) ? body.role as "ADMIN" | "DIRECCAO" | "COORDENADOR" | "PROFESSOR" : "";

    if (!name || !email || !password) {
      return NextResponse.json({ error: "Nome, email e senha são obrigatórios" }, { status: 400 });
    }
    if (!requestedRole) return NextResponse.json({ error: "Perfil inválido" }, { status: 400 });

    if (requestedRole !== "ADMIN" && turmaNames.length === 0) {
      return NextResponse.json({ error: "Selecione pelo menos uma turma" }, { status: 400 });
    }

    const turmas = turmaNames.length ? await prisma.turma.findMany({
      where: { schoolId: schoolContext.schoolId, academicYear: schoolContext.academicYear, name: { in: turmaNames } },
      select: { id: true, name: true },
    }) : [];
    if (turmas.length !== turmaNames.length) {
      return NextResponse.json({ error: "Uma ou mais turmas não pertencem à escola ativa." }, { status: 400 });
    }

    let user = await prisma.user.findUnique({ where: { email } });

    if (!user) {
      if (isReservedRootEmail(email)) return NextResponse.json({ error: "Não é possível criar esta conta." }, { status: 403 });
      user = await prisma.user.create({
        data: {
          email,
          name,
          password: await bcrypt.hash(password, 10),
        },
      });
    }

    const existingMembership = await prisma.schoolMembership.findUnique({
      where: { schoolId_userId: { schoolId: schoolContext.schoolId, userId: user.id } },
    });
    if (existingMembership) return NextResponse.json({ error: "Este utilizador já pertence a esta escola." }, { status: 409 });

    let teacher = await prisma.teacher.findUnique({ where: { userId: user.id } });

    if (!teacher) {
      teacher = await prisma.teacher.create({
        data: {
          userId: user.id,
          name,
          role: requestedRole,
        },
      });
    }

    await prisma.schoolMembership.create({ data: { schoolId: schoolContext.schoolId, userId: user.id, role: requestedRole } });

    if (requestedRole !== "ADMIN") {
      for (const turma of turmas) {
        await prisma.teacherTurma.upsert({ where: { teacherId_turmaId: { teacherId: teacher.id, turmaId: turma.id } }, create: { teacherId: teacher.id, turmaId: turma.id }, update: {} });
      }
    }

    return NextResponse.json({
      message: requestedRole === "ADMIN" ? "Administrador criado com sucesso" : requestedRole === "COORDENADOR" ? "Coordenador criado com sucesso" : requestedRole === "DIRECCAO" ? "Conta de direção criada com sucesso" : "Professor criado com sucesso",
      teacher: {
        id: teacher.id,
        name: teacher.name,
        email: user.email,
        role: teacher.role,
      },
      turmas: turmaNames,
    });
  } catch (error) {
    console.error("Admin teacher creation error:", error);
    return NextResponse.json({ error: "Não foi possível criar o professor" }, { status: 500 });
  }
}
