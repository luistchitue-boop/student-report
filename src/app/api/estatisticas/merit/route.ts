import { PrismaClient } from "@prisma/client";
import { auth } from "@/auth";
import { getSchoolContext } from "@/lib/school-context";
import { DEFAULT_ACADEMIC_YEAR } from "@/lib/academic-years";
import { calculateStudentBulletinGrades } from "@/lib/trimester-bulletin";
import { selectMeritStudents, type MeritStudent } from "@/lib/quadro-merito";
import { generateMeritBoardPdf, type MeritCertificate } from "@/lib/quadro-merito-pdf";
import { loadTurmaDocumentLogo } from "@/lib/turma-documents-pdf";
import { makeSchoolWebsiteQrTarget } from "@/lib/school-report-email";
import { loadCircularAvatarDataUrl } from "@/lib/report-avatar";
import QRCode from "qrcode";

export const runtime = "nodejs";
export const maxDuration = 60;

declare global { var meritBoardPrisma: PrismaClient | undefined; }
const prisma = globalThis.meritBoardPrisma ?? new PrismaClient();
if (process.env.NODE_ENV !== "production") globalThis.meritBoardPrisma = prisma;

const validTrimesters = ["I", "II", "III"] as const;

export async function GET(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return Response.json({ error: "Inicie sessão para exportar o quadro de mérito." }, { status: 401 });
  const context = await getSchoolContext(session.user.id);
  if (!context || !["ADMIN", "DIRECCAO", "COORDENADOR"].includes(context.role)) return Response.json({ error: "Acesso reservado à Administração, Direção e Coordenação." }, { status: 403 });

  const trimester = new URL(request.url).searchParams.get("trimester") ?? "";
  if (!validTrimesters.includes(trimester as (typeof validTrimesters)[number])) return Response.json({ error: "Selecione um trimestre válido." }, { status: 400 });

  const academicYear = context.role === "ADMIN" || context.role === "DIRECCAO" ? context.academicYear ?? DEFAULT_ACADEMIC_YEAR : DEFAULT_ACADEMIC_YEAR;
  if (context.role === "COORDENADOR" && context.closedAcademicYears.includes(academicYear)) return Response.json({ error: "O ano letivo está fechado para esta conta." }, { status: 423 });

  const turmas = await prisma.turma.findMany({
    where: {
      schoolId: context.schoolId,
      academicYear,
      gradeScale: 20,
      ...(context.role === "DIRECCAO" ? { direccaoAssignments: { some: { teacher: { userId: session.user.id } } } } : {}),
      ...(context.role === "COORDENADOR" ? { teacherAssignments: { some: { teacher: { userId: session.user.id } } } } : {}),
    },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      gradeScale: true,
      educationType: true,
      academicYear: true,
      matrizCurricular: { select: { classe: true, disciplinas: { orderBy: { disciplina: "asc" }, select: { id: true, disciplina: true, componente: true, temExameFinal: true } } } },
      subjects: { select: { name: true } },
      students: {
        where: { active: true },
        select: {
          id: true,
          name: true,
          avatarUrl: true,
          grades: { select: { subject: true, value: true, term: true, assessmentType: true, trimester: true, createdAt: true } },
          avaliacoesPauta: { select: { matrizDisciplinaId: true, mac1: true, npt1: true, mac2: true, npt2: true, mac3: true, npt3: true } },
        },
      },
    },
  });

  const candidates: MeritStudent[] = [];
  for (const turma of turmas) {
    if (!turma.matrizCurricular || ![10, 11, 12].includes(turma.matrizCurricular.classe)) continue;
    const classified = turma.students.map((student) => ({
      id: student.id,
      name: student.name,
      avatarUrl: student.avatarUrl,
      turmaName: turma.name,
      educationType: turma.educationType,
      subjects: calculateStudentBulletinGrades({
        grades: student.grades.map((grade) => ({ subject: grade.subject, value: Number(grade.value), term: grade.term, assessmentType: grade.assessmentType, trimester: grade.trimester, createdAt: grade.createdAt })),
        academicYear: turma.academicYear,
        trimester: trimester as (typeof validTrimesters)[number],
        educationType: turma.educationType,
        classe: turma.matrizCurricular!.classe as 10 | 11 | 12,
        disciplines: turma.matrizCurricular!.disciplinas,
        savedAssessments: student.avaliacoesPauta,
      }).map(({ disciplina, mt }) => ({ disciplina, mt })),
    }));
    const eligible = selectMeritStudents(classified, turma.gradeScale);
    candidates.push(...eligible);
  }

  if (!candidates.length) return Response.json({ error: "Não foram encontrados alunos elegíveis. É necessário ter MT superior a 14/20 em todas as disciplinas da matriz." }, { status: 404 });

  const logo = await loadTurmaDocumentLogo(context.school);
  const qrTarget = makeSchoolWebsiteQrTarget(context.school.website);
  const qrCode = qrTarget ? await QRCode.toDataURL(qrTarget, { errorCorrectionLevel: "M", margin: 1, width: 256, type: "image/png" }).catch(() => null) : null;
  const certificates: MeritCertificate[] = [];
  for (const student of candidates) {
    const avatar = await loadCircularAvatarDataUrl(student.avatarUrl);
    certificates.push({ ...student, avatar });
  }
  const bytes = generateMeritBoardPdf({
    schoolName: context.school.name,
    schoolAddress: context.school.address,
    schoolWebsite: context.school.website,
    academicYear,
    trimester: trimester as (typeof validTrimesters)[number],
    logo: logo ? { data: logo, format: "PNG" } : null,
    qrCode: qrCode ? { data: qrCode, format: "PNG" } : null,
    certificates,
  });
  const filename = `quadro-de-merito-${trimester.toLowerCase()}-${academicYear.replace("/", "-")}.pdf`;
  return new Response(new Uint8Array(bytes), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "private, no-store, max-age=0", "X-Content-Type-Options": "nosniff", "X-Merit-Students": String(candidates.length) } });
}
