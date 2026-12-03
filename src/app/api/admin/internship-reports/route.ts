import { NextResponse } from "next/server";
import { PrismaClient } from "@prisma/client";
import { auth } from "@/auth";
import { getSchoolContext } from "@/lib/school-context";

declare global {
  var prismaAdminInternshipReports: PrismaClient | undefined;
}

const prisma = globalThis.prismaAdminInternshipReports ?? new PrismaClient();
if (process.env.NODE_ENV !== "production") globalThis.prismaAdminInternshipReports = prisma;

export async function GET() {
  const session = await auth();
  const schoolContext = session?.user?.id ? await getSchoolContext(session.user.id) : null;
  if (!session?.user || !schoolContext || schoolContext.role !== "ADMIN") {
    return NextResponse.json({ error: "Acesso não autorizado" }, { status: 403 });
  }

  try {
    const [turmas, students] = await Promise.all([
      prisma.turma.findMany({ where: { isInternship: true, schoolId: schoolContext.schoolId, academicYear: schoolContext.academicYear }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
      prisma.student.findMany({
        where: { turma: { isInternship: true, schoolId: schoolContext.schoolId, academicYear: schoolContext.academicYear } },
        orderBy: [{ turma: { name: "asc" } }, { name: "asc" }],
        select: {
          id: true,
          name: true,
          active: true,
          turma: { select: { id: true, name: true } },
          parents: { orderBy: { name: "asc" }, select: { id: true, name: true, email: true, phone: true } },
          internshipPerformanceReports: {
            orderBy: { periodStart: "desc" },
            include: {
              teacher: { select: { name: true } },
              deliveries: {
                orderBy: { attemptedAt: "desc" },
                select: { id: true, recipientName: true, recipientContact: true, channel: true, status: true, error: true, attemptedAt: true },
              },
            },
          },
        },
      }),
    ]);
    return NextResponse.json({ turmas, students });
  } catch (error) {
    console.error("Admin internship reports load error:", error);
    return NextResponse.json({ error: "Não foi possível carregar os relatórios de estágio." }, { status: 500 });
  }
}
