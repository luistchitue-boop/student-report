import { createHash, randomBytes } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { auth } from "@/auth";
import { DEFAULT_ACADEMIC_YEAR } from "@/lib/academic-years";
import { getSchoolContext } from "@/lib/school-context";
import { ACADEMIC_YEAR_CLOSED_MESSAGE, isTurmaAcademicYearClosed } from "@/lib/academic-year-closures";

export const runtime = "nodejs";

declare global { var studentAccountsPrisma: PrismaClient | undefined; }
const prisma = globalThis.studentAccountsPrisma ?? new PrismaClient();
if (process.env.NODE_ENV !== "production") globalThis.studentAccountsPrisma = prisma;

function createActivationToken() {
  const token = randomBytes(32).toString("base64url");
  return { token, tokenHash: createHash("sha256").update(token).digest("hex") };
}

function createUsername() {
  return `aluno-${randomBytes(4).toString("hex")}`;
}

export async function GET(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return Response.json({ error: "Inicie sessão para consultar contas de alunos." }, { status: 401 });
  const schoolContext = await getSchoolContext(session.user.id);
  if (!schoolContext || schoolContext.role !== "ADMIN") return Response.json({ error: "Apenas um administrador pode consultar contas de alunos." }, { status: 403 });
  if (schoolContext.academicYear !== DEFAULT_ACADEMIC_YEAR) return Response.json({ error: "As contas de alunos só podem ser geridas no ano letivo atual." }, { status: 400 });
  const studentId = new URL(request.url).searchParams.get("studentId") ?? "";
  const student = await prisma.student.findFirst({
    where: { id: studentId, turma: { schoolId: schoolContext.schoolId, academicYear: schoolContext.academicYear } },
    select: { studentIdentity: { select: { username: true, activatedAt: true } } },
  });
  if (!student) return Response.json({ error: "Aluno não encontrado no ano letivo atual." }, { status: 404 });
  return Response.json({ account: student.studentIdentity ? { username: student.studentIdentity.username, activated: Boolean(student.studentIdentity.activatedAt) } : null });
}

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return Response.json({ error: "Inicie sessão para gerir contas de alunos." }, { status: 401 });
  const schoolContext = await getSchoolContext(session.user.id);
  if (!schoolContext || schoolContext.role !== "ADMIN") return Response.json({ error: "Apenas um administrador pode criar contas de alunos." }, { status: 403 });
  if (schoolContext.academicYear !== DEFAULT_ACADEMIC_YEAR) return Response.json({ error: "As contas de alunos só podem ser geridas no ano letivo atual." }, { status: 400 });

  try {
    const body = await request.json();
    const studentId = typeof body.studentId === "string" ? body.studentId : "";
    const requestedUsername = typeof body.username === "string" ? body.username.trim().toLowerCase() : "";
    const resetPassword = body.resetPassword === true;
    if (!studentId) return Response.json({ error: "Selecione um aluno válido." }, { status: 400 });

    const student = await prisma.student.findFirst({
      where: {
        id: studentId,
        active: true,
        turma: { schoolId: schoolContext.schoolId, academicYear: schoolContext.academicYear },
      },
      select: { id: true, name: true, studentIdentityId: true, turmaId: true },
    });
    if (!student) return Response.json({ error: "Aluno ativo não encontrado no ano letivo atual." }, { status: 404 });
    if (await isTurmaAcademicYearClosed(prisma, schoolContext.schoolId, student.turmaId)) return Response.json({ error: ACADEMIC_YEAR_CLOSED_MESSAGE }, { status: 423 });

    if (requestedUsername) {
      const existingIdentity = await prisma.studentIdentity.findFirst({
        where: { username: requestedUsername, schoolId: schoolContext.schoolId, active: true },
        select: { id: true, username: true, activatedAt: true },
      });
      if (!existingIdentity) return Response.json({ error: "Não foi encontrada uma conta ativa com esse nome de utilizador nesta escola." }, { status: 404 });
      if (student.studentIdentityId && student.studentIdentityId !== existingIdentity.id) return Response.json({ error: "Este aluno já está associado a outra conta." }, { status: 409 });
      const otherCurrentRosterRecord = await prisma.student.findFirst({
        where: {
          studentIdentityId: existingIdentity.id,
          active: true,
          id: { not: student.id },
          turma: { schoolId: schoolContext.schoolId, academicYear: schoolContext.academicYear },
        },
        select: { id: true },
      });
      if (otherCurrentRosterRecord) return Response.json({ error: "Esta conta já está associada a outro aluno ativo neste ano letivo." }, { status: 409 });
      await prisma.student.update({ where: { id: student.id }, data: { studentIdentityId: existingIdentity.id } });
      return Response.json({ username: existingIdentity.username, activated: Boolean(existingIdentity.activatedAt), activationUrl: null });
    }

    if (student.studentIdentityId) {
      const identity = await prisma.studentIdentity.findFirst({
        where: { id: student.studentIdentityId, schoolId: schoolContext.schoolId, active: true },
        select: { id: true, username: true, activatedAt: true },
      });
      if (!identity) return Response.json({ error: "A conta associada não está disponível. Contacte o suporte." }, { status: 409 });
      if (identity.activatedAt && !resetPassword) return Response.json({ username: identity.username, activated: true, activationUrl: null });
      const { token, tokenHash } = createActivationToken();
      await prisma.studentIdentity.update({
        where: { id: identity.id },
        data: {
          activationTokenHash: tokenHash,
          activationExpiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
          ...(resetPassword ? { passwordHash: null, activatedAt: null } : {}),
        },
      });
      return Response.json({ username: identity.username, activated: false, activationUrl: `/auth/student/activate?token=${encodeURIComponent(token)}` });
    }

    let username = createUsername();
    for (let attempt = 0; attempt < 4; attempt += 1) {
      if (!await prisma.studentIdentity.findUnique({ where: { username }, select: { id: true } })) break;
      username = createUsername();
      if (attempt === 3) throw new Error("Não foi possível gerar um nome de utilizador único. Tente novamente.");
    }
    const { token, tokenHash } = createActivationToken();
    const identity = await prisma.$transaction(async (transaction) => {
      const created = await transaction.studentIdentity.create({
        data: {
          schoolId: schoolContext.schoolId,
          name: student.name,
          username,
          activationTokenHash: tokenHash,
          activationExpiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        },
        select: { id: true, username: true },
      });
      await transaction.student.update({ where: { id: student.id }, data: { studentIdentityId: created.id } });
      return created;
    });

    return Response.json({
      username: identity.username,
      activated: false,
      activationUrl: `/auth/student/activate?token=${encodeURIComponent(token)}`,
      expiresInDays: 7,
    }, { status: 201 });
  } catch (error) {
    console.error("Student account setup error:", error);
    return Response.json({ error: "Não foi possível preparar o acesso do aluno." }, { status: 500 });
  }
}
