import { NextRequest, NextResponse } from "next/server";
import { PrismaClient } from "@prisma/client";
import { auth } from "@/auth";
import { generateInternshipReportPdf } from "@/lib/internship-report-pdf";
import { isValidInternshipReportShare } from "@/lib/internship-report-share";
import { getSchoolContext } from "@/lib/school-context";

declare global {
  var prismaAdminInternshipReportPdf: PrismaClient | undefined;
}

const prisma = globalThis.prismaAdminInternshipReportPdf ?? new PrismaClient();
if (process.env.NODE_ENV !== "production") globalThis.prismaAdminInternshipReportPdf = prisma;

function safeFileName(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "estagiario";
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const reportId = searchParams.get("reportId") ?? "";
  if (!reportId) return NextResponse.json({ error: "Relatório obrigatório." }, { status: 400 });

  let validShare = false;
  try {
    validShare = isValidInternshipReportShare(reportId, searchParams.get("expires"), searchParams.get("signature"));
  } catch {
    validShare = false;
  }
  if (!validShare) {
    const session = await auth();
    const schoolContext = session?.user?.id ? await getSchoolContext(session.user.id) : null;
    if (!session?.user || !schoolContext || schoolContext.role !== "ADMIN") {
      return NextResponse.json({ error: "Acesso não autorizado." }, { status: 403 });
    }
    if (!schoolContext.school.reportsEnabled) return NextResponse.json({ error: "Os relatórios estão desativados para esta escola." }, { status: 403 });
    const report = await prisma.internshipPerformanceReport.findFirst({
      where: { id: reportId, student: { turma: { isInternship: true, schoolId: schoolContext.schoolId, academicYear: schoolContext.academicYear } } },
      include: {
        student: {
          select: {
            name: true,
            avatarUrl: true,
            turma: { select: { name: true, school: { select: { id: true, name: true, logoUrl: true, address: true, website: true, reportEmailTemplate: true } } } },
          },
        },
        teacher: { select: { name: true } },
      },
    });
    if (!report) return NextResponse.json({ error: "Relatório de estágio não encontrado." }, { status: 404 });
    const pdf = await generateInternshipReportPdf(report);
    const disposition = searchParams.get("download") === "1" ? "attachment" : "inline";
    const filename = `relatorio-estagio-${safeFileName(report.student.name)}.pdf`;
    return new NextResponse(new Uint8Array(pdf), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `${disposition}; filename="${filename}"`, "Cache-Control": "private, no-store, max-age=0", "X-Content-Type-Options": "nosniff" },
    });
  }

  try {
    const report = await prisma.internshipPerformanceReport.findFirst({
      where: { id: reportId, student: { turma: { isInternship: true, school: { isActive: true, reportsEnabled: true } } } },
      include: {
        student: {
          select: {
            name: true,
            avatarUrl: true,
            turma: { select: { name: true, school: { select: { id: true, name: true, logoUrl: true, address: true, website: true, reportEmailTemplate: true } } } },
          },
        },
        teacher: { select: { name: true } },
      },
    });
    if (!report) return NextResponse.json({ error: "Relatório de estágio não encontrado." }, { status: 404 });

    const pdf = await generateInternshipReportPdf(report);
    const disposition = searchParams.get("download") === "1" ? "attachment" : "inline";
    const filename = `relatorio-estagio-${safeFileName(report.student.name)}.pdf`;
    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${disposition}; filename="${filename}"`,
        "Cache-Control": "private, no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("Internship PDF generation error:", error);
    return NextResponse.json({ error: "Não foi possível gerar o PDF do relatório de estágio." }, { status: 500 });
  }
}
