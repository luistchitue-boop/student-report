import { PrismaClient } from "@prisma/client";
import { auth } from "@/auth";
import { getSchoolContext } from "@/lib/school-context";
import { DEFAULT_ACADEMIC_YEAR } from "@/lib/academic-years";
import { calculateStudentBulletinGrades } from "@/lib/trimester-bulletin";
import { aggregateTrimesterStatistics } from "@/lib/trimestral-statistics";

export const runtime = "nodejs";

declare global { var trimesterStatisticsPrisma: PrismaClient | undefined; }
const prisma = globalThis.trimesterStatisticsPrisma ?? new PrismaClient();
if (process.env.NODE_ENV !== "production") globalThis.trimesterStatisticsPrisma = prisma;

const validTrimesters = ["I", "II", "III"] as const;

export async function GET(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return Response.json({ error: "Inicie sessão para consultar as estatísticas." }, { status: 401 });
  const context = await getSchoolContext(session.user.id);
  if (!context || !["ADMIN", "DIRECCAO", "COORDENADOR"].includes(context.role)) return Response.json({ error: "Acesso reservado à Administração, Direção e Coordenação." }, { status: 403 });

  const search = new URL(request.url).searchParams;
  const turmaIds = [...new Set((search.get("turmaIds") ?? search.get("turmaId") ?? "").split(",").map((id) => id.trim()).filter(Boolean))];
  const trimester = search.get("trimester") ?? "";
  if (!turmaIds.length || turmaIds.length > 20 || !validTrimesters.includes(trimester as (typeof validTrimesters)[number])) return Response.json({ error: "Selecione até 20 turmas e um trimestre válido." }, { status: 400 });

  const academicYear = context.role === "ADMIN" || context.role === "DIRECCAO"
    ? context.academicYear ?? DEFAULT_ACADEMIC_YEAR
    : DEFAULT_ACADEMIC_YEAR;
  if (context.role === "COORDENADOR" && context.closedAcademicYears.includes(academicYear)) return Response.json({ error: "O ano letivo está fechado para esta conta." }, { status: 423 });
  const turmas = await prisma.turma.findMany({
    where: {
      id: { in: turmaIds },
      schoolId: context.schoolId,
      academicYear,
      ...(context.role === "DIRECCAO" ? { direccaoAssignments: { some: { teacher: { userId: session.user.id } } } } : {}),
      ...(context.role === "COORDENADOR" ? { teacherAssignments: { some: { teacher: { userId: session.user.id } } } } : {}),
    },
    select: {
      id: true,
      name: true,
      educationType: true,
      gradeScale: true,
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
  if (turmas.length !== turmaIds.length) return Response.json({ error: "Uma ou mais turmas não existem ou não pertencem às turmas autorizadas da sua conta." }, { status: 404 });
  if (turmas.some((turma) => !turma.matrizCurricular || ![10, 11, 12].includes(turma.matrizCurricular.classe))) {
    return Response.json({ error: "Uma ou mais turmas não têm uma matriz curricular trimestral configurada para as classes 10.ª, 11.ª ou 12.ª." }, { status: 409 });
  }
  const gradeScales = [...new Set(turmas.map(({ gradeScale }) => gradeScale))];
  if (gradeScales.length > 1) return Response.json({ error: "Não é possível calcular estatísticas colectivas para turmas com escalas de notas diferentes.", gradeScales }, { status: 409 });

  const students = turmas.flatMap((turma) => turma.students.map((student) => ({
    id: `${turma.id}:${student.id}`,
    name: student.name,
    avatarUrl: student.avatarUrl,
    subjects: calculateStudentBulletinGrades({
      grades: student.grades.map((grade) => ({ subject: grade.subject, value: Number(grade.value), term: grade.term, assessmentType: grade.assessmentType, trimester: grade.trimester, createdAt: grade.createdAt })),
      academicYear: turma.academicYear,
      trimester: trimester as (typeof validTrimesters)[number],
      educationType: turma.educationType,
      classe: turma.matrizCurricular!.classe as 10 | 11 | 12,
      disciplines: turma.matrizCurricular!.disciplinas,
      savedAssessments: student.avaliacoesPauta.map((assessment) => ({ ...assessment, mac1: assessment.mac1, mac2: assessment.mac2, mac3: assessment.mac3, npt1: assessment.npt1, npt2: assessment.npt2, npt3: assessment.npt3 })),
    }).map(({ disciplina, mt }) => ({ disciplina, mt })),
  })));

  const classes = [...new Set(turmas.map(({ matrizCurricular }) => matrizCurricular!.classe))].sort((a, b) => a - b);
  const turmaLabel = turmas.map(({ name }) => name).join(" + ");

  return Response.json({
    turma: { id: turmaIds.join(","), name: turmaLabel, academicYear, trimester, gradeScale: gradeScales[0], classe: classes.length === 1 ? classes[0] : null, classes, count: turmas.length },
    statistics: aggregateTrimesterStatistics(students, gradeScales[0]),
  }, { headers: { "Cache-Control": "private, no-store, max-age=0" } });
}
