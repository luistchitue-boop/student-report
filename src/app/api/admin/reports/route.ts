import { NextRequest, NextResponse } from "next/server";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { PrismaClient, ReportDeliveryType } from "@prisma/client";
import { Resend } from "resend";
import sharp from "sharp";
import twilio from "twilio";
import { put } from "@vercel/blob";
import { jsPDF } from "jspdf";
import QRCode from "qrcode";
import { PDFDocument } from "pdf-lib";
import { auth } from "@/auth";
import { proofreadCoordinatorObservation } from "@/lib/proofread-observation";
import { isSendableEmailAddress } from "@/lib/email-address";
import { hasMonthlyReportData } from "@/lib/monthly-report-data";
import { formatPeriodDate, getMonthlyCoordinationPeriods, getWeeklyCoordinationPeriods } from "@/lib/weekly-coordination";
import { getSchoolContext } from "@/lib/school-context";
import { ACADEMIC_YEAR_CLOSED_MESSAGE, isAcademicYearClosed } from "@/lib/academic-year-closures";
import { makeSchoolWebsiteQrTarget, renderSchoolEmailTemplate, schoolEmailTemplateHtml } from "@/lib/school-report-email";
import { monthlyGradeColor } from "@/lib/monthly-grade-color";
import { lastTrimesterMonthBehavior, latestRecordedBehavior, observationPeriodBounds } from "@/lib/report-observations";
import { isBulletinDebtor, normalizeDebtorName } from "@/lib/bulletin-debtors";
import { calculateStudentBulletinGrades, getBulletinTrimesterForReportMonth, trimesterCalendarBounds } from "@/lib/trimester-bulletin";
import { generateStudentTrimesterBulletinPdf } from "@/lib/student-trimester-bulletin";
import { loadPautaSignatureStamp, PautaSignatureStampError } from "@/lib/pauta-signature-stamp";
import { loadCircularAvatarDataUrl } from "@/lib/report-avatar";

declare global {
  var prismaAdminReports: PrismaClient | undefined;
}

const prisma = globalThis.prismaAdminReports ?? new PrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalThis.prismaAdminReports = prisma;
}

function safeFileName(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50) || "relatorio";
}

function escapeHtml(value: string) {
  return value.replace(/[&<>'"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[character] ?? character);
}

function normalizeAngolaPhone(value: string) {
  const trimmed = value.trim();
  const digits = trimmed.replace(/\D/g, "");
  if (!digits) return "";
  if (trimmed.startsWith("+")) return `+${digits}`;
  if (digits.startsWith("00")) return `+${digits.slice(2)}`;
  if (digits.startsWith("244")) return `+${digits}`;
  return `+244${digits.replace(/^0/, "")}`;
}

function buildReportEmailHtml({ logoUrl, reportUrl, studentName, firstName }: { logoUrl: string; reportUrl: string; studentName: string; firstName: string }) {
  const safeStudentName = escapeHtml(studentName);
  const safeFirstName = escapeHtml(firstName);
  const safeReportUrl = escapeHtml(reportUrl);
  const isAttached = reportUrl === "relatorio.pdf";
  const linkSection = isAttached 
    ? `<p style="font-size:15px;line-height:1.7;color:#405564;margin:0 0 24px">O relatório está disponível em anexo a este email.</p>`
    : `<p style="margin:0 0 24px"><a href="${safeReportUrl}" style="display:inline-block;background:#176b8b;color:#ffffff;text-decoration:none;font-weight:bold;padding:14px 22px;border-radius:6px">Abrir relatório em PDF</a></p><p style="font-size:12px;line-height:1.6;color:#607583;margin:0">Se o botão não funcionar, abra este endereço: <a href="${safeReportUrl}" style="color:#176b8b">${safeReportUrl}</a></p>`;
  return `<!doctype html><html lang="pt"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Relatório escolar</title></head><body style="margin:0;padding:0;background:#fff9df;font-family:Arial,Helvetica,sans-serif;color:#173044"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#fff9df;padding:32px 12px"><tr><td align="center"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;background:#ffffff"><tr><td style="background:#d9edf3;padding:24px 32px;border-bottom:4px solid #f3c0bd"><table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr><td valign="middle"><img src="${escapeHtml(logoUrl)}" width="56" height="56" alt="Logótipo da Nova Escola Politécnica do Huambo" style="display:block;width:56px;height:56px;object-fit:contain"></td><td valign="middle" style="padding-left:14px"><div style="font-size:18px;font-weight:bold;color:#173044;letter-spacing:.2px">Nova Escola Politécnica do Huambo</div><div style="font-size:10px;letter-spacing:2px;color:#176b8b;margin-top:4px">Garantindo um ensino de qualidade no Huambo</div></td></tr></table></td></tr><tr><td style="padding:38px 40px 34px"><div style="font-size:11px;letter-spacing:2px;color:#176b8b;font-weight:bold">RELATÓRIO ESCOLAR</div><h1 style="font-size:26px;line-height:1.25;color:#173044;margin:12px 0 18px">O seu relatório está pronto para leitura</h1><p style="font-size:15px;line-height:1.7;color:#405564;margin:0 0 18px">Estimado(a) ${safeFirstName},</p><p style="font-size:15px;line-height:1.7;color:#405564;margin:0 0 24px">Temos o prazer de partilhar o relatório escolar de <strong>${safeStudentName}</strong>. A nossa equipa preparou este documento com todo o cuidado para lhe dar uma visão clara da aprendizagem e do progresso do seu educando.</p>${linkSection}<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#fff1c2;border-left:4px solid #f3c0bd;margin:0 0 28px"><tr style="padding:20px 24px"><td style="padding:20px 24px;font-size:12px;line-height:1.5;color:#173044"><div style="margin:0 0 8px"><strong>Informações úteis</strong></div><p style="margin:0">A equipa escolar fica à sua disposição para qualquer dúvida sobre o desempenho do seu educando.</p></td></tr></table><p style="font-size:11px;line-height:1.5;color:#607583;margin:0">Com os melhores cumprimentos,<br>Nova Escola Politécnica do Huambo</p></td></tr><tr><td style="padding:24px 32px;background:#f0f0f0;font-size:10px;line-height:1.4;color:#666;text-align:center"><p style="margin:0">Mensagem automática. Por favor, não responda a este email.</p></td></tr></table></td></tr></table></body></html>`;
}

function getReportEmailOverride(options: { logoUrl: string; schoolName: string; reportUrl: string; studentName: string; firstName: string; periodLabel: string; documentTitle: string; isBulletin: boolean; emailTemplate?: string | null }): Record<string, string> {
  if (options.emailTemplate?.trim()) {
    const message = renderSchoolEmailTemplate(options.emailTemplate, {
      recipientName: options.firstName,
      studentName: options.studentName,
      period: options.periodLabel,
      schoolName: options.schoolName,
    });
    const text = options.isBulletin
      ? `${message.trim()}\n\nEm anexo: ${options.documentTitle} de ${options.studentName}.`
      : message;
    return { text, html: schoolEmailTemplateHtml(text, options.schoolName, options.logoUrl) };
  }
  if (options.isBulletin) {
    const text = `Estimado(a) ${options.firstName},\n\nSegue em anexo o ${options.documentTitle} de ${options.studentName}.\n\nCom os melhores cumprimentos,\n${options.schoolName}`;
    return { text, html: schoolEmailTemplateHtml(text, options.schoolName, options.logoUrl) };
  }
  const safeSchoolName = escapeHtml(options.schoolName);
  const safeDocumentTitle = escapeHtml(options.documentTitle);
  const html = buildReportEmailHtml(options)
    .replace(/RELATÓRIO ESCOLAR/g, safeDocumentTitle.toLocaleUpperCase("pt-AO"))
    .replace("O seu relatório está pronto para leitura", `O seu ${safeDocumentTitle} está pronto para leitura`)
    .replaceAll("relatório escolar de", `${safeDocumentTitle} de`)
    .replace("O relatório está disponível em anexo a este email.", `O ${safeDocumentTitle} está disponível em anexo a este email.`)
    .replace(/Logótipo da Nova Escola Politécnica do Huambo/g, `Logótipo de ${safeSchoolName}`)
    .replace(/Nova Escola Politécnica do Huambo/g, safeSchoolName)
    .replace("Garantindo um ensino de qualidade no Huambo", "Acompanhamento do percurso escolar");
  return { html };
}

async function generateWebsiteQrDataUrl(website?: string | null) {
  const target = makeSchoolWebsiteQrTarget(website);
  if (!target) return null;
  try {
    return {
      data: await QRCode.toDataURL(target, { errorCorrectionLevel: "M", margin: 1, width: 256, type: "image/png" }),
      format: "PNG" as const,
    };
  } catch {
    return null;
  }
}

async function loadImageDataUrl(url?: string | null, useLegacyLogo = false) {
  try {
    if (!url && !useLegacyLogo) return null;
    const response = url
      ? await fetch(url)
      : new Response(await readFile(path.join(process.cwd(), "public", "school-logo.png")), { headers: { "Content-Type": "image/png" } });
    if (!response.ok) return null;
    const bytes = Buffer.from(await response.arrayBuffer());
    const optimizedLogo = await sharp(bytes)
      .rotate()
      .resize(256, 256, { fit: "inside", withoutEnlargement: true })
      .png({ compressionLevel: 9, palette: true, quality: 90 })
      .toBuffer();
    return { data: `data:image/png;base64,${optimizedLogo.toString("base64")}`, format: "PNG" as const };
  } catch {
    return null;
  }
}

async function loadMetricCardImage(fileName: string) {
  try {
    const source = await readFile(path.join(process.cwd(), "public", fileName));
    const width = 236;
    const height = 116;
    const roundedMask = Buffer.from(`<svg width="${width}" height="${height}"><rect width="${width}" height="${height}" rx="24" ry="24" fill="white"/></svg>`);
    const readabilityGradient = Buffer.from(`<svg width="${width}" height="${height}"><defs><linearGradient id="mask" x1="0" x2="1"><stop offset="0%" stop-color="#f7f0eb" stop-opacity="0.96"/><stop offset="42%" stop-color="#e8d7cd" stop-opacity="0.82"/><stop offset="100%" stop-color="#b58470" stop-opacity="0.24"/></linearGradient></defs><rect width="${width}" height="${height}" rx="24" ry="24" fill="url(#mask)"/></svg>`);
    const cardImage = await sharp(source)
      .resize(width, height, { fit: "cover", position: "centre" })
      .composite([
        { input: roundedMask, blend: "dest-in" },
        { input: readabilityGradient, blend: "over" },
      ])
      .png({ compressionLevel: 9, palette: true, quality: 85 })
      .toBuffer();
    return { data: `data:image/png;base64,${cardImage.toString("base64")}`, format: "PNG" as const };
  } catch {
    return null;
  }
}

export async function GET(request: NextRequest) {
  const session = await auth();
  const schoolContext = session?.user?.id ? await getSchoolContext(session.user.id) : null;
  if (!session?.user || !schoolContext || schoolContext.role !== "ADMIN") return NextResponse.json({ error: "Acesso não autorizado" }, { status: 403 });

  const { searchParams } = new URL(request.url);
  const periodKey = searchParams.get("periodKey") ?? "";
  const turmaId = searchParams.get("turmaId") ?? "";
  const channel = searchParams.get("channel") === "WHATSAPP" ? "WHATSAPP" : "EMAIL";
  const reportType = searchParams.get("reportType") === "TRIMESTER_BULLETIN" ? ReportDeliveryType.TRIMESTER_BULLETIN : ReportDeliveryType.MONTHLY;
  const schoolYearStart = Number((schoolContext.academicYear ?? "2026/2027").slice(0, 4));
  const period = [...getWeeklyCoordinationPeriods(schoolYearStart), ...getMonthlyCoordinationPeriods(schoolYearStart)].find((item) => item.key === periodKey);
  if (!period || !turmaId) return NextResponse.json({ error: "Período e turma são obrigatórios." }, { status: 400 });

  const deliveries = await prisma.reportDelivery.findMany({
    where: { turmaId, turma: { schoolId: schoolContext.schoolId, academicYear: schoolContext.academicYear }, periodStart: period.start, channel, reportType: reportType === ReportDeliveryType.TRIMESTER_BULLETIN ? { in: [reportType, ReportDeliveryType.BULLETIN_PAYMENT_NOTICE] } : reportType, status: "FAILED" },
    orderBy: [{ student: { name: "asc" } }, { recipientEmail: "asc" }],
    select: { id: true, student: { select: { name: true } }, recipientName: true, recipientEmail: true, error: true, attemptedAt: true, reportType: true },
  });
  return NextResponse.json({ deliveries: deliveries.map((delivery) => ({ ...delivery, studentName: delivery.student.name, attemptedAt: delivery.attemptedAt.toISOString() })) });
}

async function generateStudentReportPdf({
  school,
  studentName,
  turmaName,
  gradeScale,
  teacherName,
  teacherPhone,
  periodType,
  periodStart,
  periodEnd,
  hasPreviousPeriod,
  avatarUrl,
  behavior,
  grades,
  weeklyGrades,
  globalGrades,
  weeklyPeriodLabels,
  weeklyPeriodTerms,
  previousGrades,
  absences,
  weeklyObservations,
}: {
  school: { id: string; name: string; logoUrl: string | null; address: string | null; website: string | null; reportEmailTemplate: string | null };
  studentName: string;
  turmaName: string;
  gradeScale: number;
  teacherName: string;
  teacherPhone?: string | null;
  periodType: "WEEKLY" | "MONTHLY";
  periodStart: Date;
  periodEnd: Date;
  hasPreviousPeriod: boolean;
  avatarUrl?: string | null;
  behavior?: string | null;
  teacherObservation?: string | null;
  grades: Array<{ subject: string; value: number; term: string }>;
  weeklyGrades: Array<{ subject: string; value: number; term: string }>;
  globalGrades: Array<{ subject: string; value: number; term: string }>;
  weeklyPeriodLabels: string[];
  weeklyPeriodTerms: string[];
  previousGrades: Array<{ subject: string; value: number; term: string }>;
  absences: Array<{ subject: string; dia: Date; tempo: string; faultType: string; justified: boolean }>;
  weeklyObservations: Array<{ weekStart: Date; weekEnd: Date; behavior?: string | null; teacherObservation?: string | null }>;
}) {
  const [logoDataUrl, avatarDataUrl, qrCodeDataUrl, behaviorImage, absenceImage, gradesImage] = await Promise.all([
    loadImageDataUrl(school.logoUrl, school.id === "legacy-neph-school"),
    loadCircularAvatarDataUrl(avatarUrl),
    generateWebsiteQrDataUrl(school.website),
    loadMetricCardImage("comportamento.jpeg"),
    loadMetricCardImage("faltas.jpeg"),
    loadMetricCardImage("notas.jpeg"),
  ]);
  const doc = new jsPDF({ unit: "pt", format: "a4", compress: true });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 40;
        const paper = [246, 229, 219] as const;
  const terracotta = [181, 132, 112] as const;
  const ink = [102, 68, 55] as const;
  const drawDotPattern = () => {
    const pageHeight = doc.internal.pageSize.getHeight();
    const bottomStart = pageHeight - 125;
    for (let row = 0; row < 13; row += 1) {
      const progress = row / 12;
      const radius = 0.45 + progress * 1.5;
      doc.setFillColor(250 - Math.round(progress * 18), 224 - Math.round(progress * 34), 208 - Math.round(progress * 42));
      for (let x = 14; x <= pageWidth - 14; x += 15) doc.circle(x, bottomStart + row * 10, radius, "F");
    }
    for (let row = 0; row < 16; row += 1) {
      const progress = row / 15;
      const radius = 0.4 + progress * 1.25;
      doc.setFillColor(249 - Math.round(progress * 16), 222 - Math.round(progress * 28), 205 - Math.round(progress * 34));
      for (let x = pageWidth - 78, i = 0; i < 2; x += 14, i += 1) doc.circle(x, 104 + row * 14, radius, "F");
      for (let x = 12, i = 0; i < 2; x += 14, i += 1) doc.circle(x, 14 + row * 14, radius, "F");
    }
  };
  const drawSchoolHeader = () => {
    if (logoDataUrl) doc.addImage(logoDataUrl.data, logoDataUrl.format, margin, 20, 50, 50);
    if (qrCodeDataUrl) doc.addImage(qrCodeDataUrl.data, qrCodeDataUrl.format, pageWidth - margin - 50, 20, 50, 50);
    doc.setTextColor(...ink);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text(school.name.toLocaleUpperCase(), 100, 42, { maxWidth: pageWidth - 220 });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    const schoolAddress = school.address ?? (school.id === "legacy-neph-school" ? "Rua Vicente Ferreira 60-64, Cidade Baixa, Huambo" : "");
    const schoolWebsite = school.website ?? (school.id === "legacy-neph-school" ? "https://www.neph.ao" : "");
    if (schoolAddress) doc.text(schoolAddress, 100, 55, { maxWidth: pageWidth - 220 });
    if (schoolWebsite) doc.text(schoolWebsite, 100, 67, { maxWidth: pageWidth - 220 });
  };

  doc.setFillColor(...paper);
  doc.rect(0, 0, pageWidth, doc.internal.pageSize.getHeight(), "F");
  drawDotPattern();
  doc.setDrawColor(225, 172, 149);
  doc.setLineWidth(2);
  doc.line(0, 90, 40, 80);
  doc.line(pageWidth - 42, 0, pageWidth, 24);
  drawSchoolHeader();
  const reportHeaderCenterX = pageWidth / 2;
  doc.setFont("times", "bold");
  doc.setFontSize(22);
  doc.text(periodType === "MONTHLY" ? "RELATÓRIO MENSAL" : "RELATÓRIO SEMANAL", reportHeaderCenterX, 112, { align: "center" });
  doc.setFont("times", "normal");
  doc.setFontSize(11);
  doc.text(`${formatPeriodDate(periodStart)} a ${formatPeriodDate(periodEnd)}`, reportHeaderCenterX, 128, { align: "center" });

  const photoCenterX = 85;
  const photoCenterY = 185;
  const photoRadius = 38;
  if (avatarDataUrl) {
    doc.setFillColor(190, 185, 178);
    doc.circle(photoCenterX, photoCenterY + 2, photoRadius + 1, "F");
    doc.setFillColor(220, 238, 224);
    doc.circle(photoCenterX, photoCenterY, photoRadius, "F");
    doc.addImage(avatarDataUrl.data, avatarDataUrl.format, photoCenterX - 37, photoCenterY - 37, 74, 74);
    doc.setDrawColor(255, 255, 255);
    doc.setLineWidth(2.5);
    doc.circle(photoCenterX, photoCenterY, photoRadius, "S");
  }
  doc.setTextColor(...ink);
  doc.setFontSize(18);
  doc.setFont("helvetica", "bold");
  doc.text(studentName, 135, 172);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(11);
  doc.text(`Turma: ${turmaName}`, 135, 190);
  doc.text(`Período ${periodType === "MONTHLY" ? "mensal" : "semanal"}`, 135, 207);

  const averageValue = grades.length ? grades.reduce((total, grade) => total + Number(grade.value), 0) / grades.length : 0;
  const average = averageValue.toFixed(1);
  const justified = absences.filter((absence) => absence.justified).length;
  const unjustified = absences.length - justified;
  const metrics: Array<[string, string, { data: string; format: "PNG" | "JPEG" } | null]> = [["Média geral", average, null], ["Notas", String(grades.length), gradesImage], ["Faltas", String(unjustified), absenceImage]];
  const behaviorLabel = behavior?.trim().replace(/^Razoavel$/, "Razoável");
  if (behaviorLabel) metrics.push(["Comportamento", behaviorLabel, behaviorImage]);
  metrics.forEach(([label, value, backgroundImage], index) => {
    const x = margin + index * 130;
    doc.setFillColor(index === 0 ? terracotta[0] : 255, index === 0 ? terracotta[1] : 248, index === 0 ? terracotta[2] : 242);
    doc.roundedRect(x, 250, 118, 58, 12, 12, "F");
    if (backgroundImage) {
      doc.addImage(backgroundImage.data, backgroundImage.format, x, 250, 118, 58);
      doc.setDrawColor(...terracotta);
      doc.setLineWidth(1.1);
      doc.roundedRect(x, 250, 118, 58, 12, 12, "S");
    }
    doc.setTextColor(index === 0 ? 255 : ink[0], index === 0 ? 255 : ink[1], index === 0 ? 255 : ink[2]);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.text(label.toUpperCase(), x + 10, 268);
    doc.setTextColor(index === 0 ? 255 : ink[0], index === 0 ? 255 : ink[1], index === 0 ? 255 : ink[2]);
    doc.setFontSize(index === 3 ? 13 : 21);
    doc.setFont("helvetica", "bold");
    doc.text(value, x + 10, 294);
    doc.setFont("helvetica", "normal");
  });

  let y = 345;
  doc.setTextColor(...ink);
  doc.setFontSize(15);
  doc.setFont("helvetica", "bold");
  doc.text("Desempenho por disciplina", margin, y);
  y += 18;
  doc.setFont("helvetica", "normal");
  const subjectAverages = Array.from(new Set(grades.map((grade) => grade.subject))).map((subject) => ({ subject, value: grades.filter((grade) => grade.subject === subject).reduce((total, grade) => total + Number(grade.value), 0) / grades.filter((grade) => grade.subject === subject).length }));
  const previousSubjectAverages = new Map(Array.from(new Set(previousGrades.map((grade) => grade.subject))).map((subject) => [subject, previousGrades.filter((grade) => grade.subject === subject).reduce((total, grade) => total + Number(grade.value), 0) / previousGrades.filter((grade) => grade.subject === subject).length]));
  const chartWidth = pageWidth - margin * 2;
  const passThreshold = gradeScale * 0.5;
  const highThreshold = gradeScale * 0.7;
  const getGradeColor = (value: number) => monthlyGradeColor(value, gradeScale);
  subjectAverages.forEach((item) => {
    const label = item.subject.length > 18 ? `${item.subject.slice(0, 17)}...` : item.subject;
    doc.setFontSize(9);
    doc.setTextColor(64, 85, 76);
    doc.text(label, margin, y + 10);
    doc.setFillColor(236, 211, 198);
    doc.roundedRect(margin + 105, y, chartWidth - 145, 14, 4, 4, "F");
    const gradeColor = getGradeColor(item.value);
    const previousValue = previousSubjectAverages.get(item.subject);
    doc.setFillColor(...gradeColor);
    doc.roundedRect(margin + 105, y, (chartWidth - 145) * Math.min(1, item.value / gradeScale), 14, 4, 4, "F");
    if (hasPreviousPeriod && previousValue !== undefined) {
      const previousX = margin + 105 + (chartWidth - 145) * Math.min(1, previousValue / gradeScale);
      doc.setFillColor(...getGradeColor(previousValue));
      doc.setDrawColor(255, 255, 255);
      doc.setLineWidth(1.2);
      doc.circle(previousX, y + 7, 8, "FD");
      doc.setTextColor(255, 255, 255);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(5.5);
      doc.text(previousValue.toFixed(1), previousX, y + 9, { align: "center" });
    }
    doc.setTextColor(...ink);
    doc.setFont("helvetica", "bold");
    doc.text(item.value.toFixed(1), pageWidth - margin - 28, y + 10);
    doc.setFont("helvetica", "normal");
    y += 23;
  });
  if (!subjectAverages.length) { doc.setTextColor(96, 113, 104); doc.text("Sem notas registadas.", margin, y + 10); y += 28; }

  doc.setFontSize(8);
  doc.setTextColor(...ink);
  doc.setFillColor(194, 74, 67);
  doc.circle(margin + 4, y + 4, 4, "F");
  doc.text(`0-${Math.max(0, passThreshold - 1).toFixed(0)}`, margin + 12, y + 7);
  doc.setFillColor(215, 139, 48);
  doc.circle(margin + 48, y + 4, 4, "F");
  doc.text(`${passThreshold.toFixed(0)}-${Math.max(0, highThreshold - 1).toFixed(0)}`, margin + 56, y + 7);
  doc.setFillColor(57, 117, 93);
  doc.circle(margin + 105, y + 4, 4, "F");
  doc.text(`${highThreshold.toFixed(0)}-${gradeScale}`, margin + 113, y + 7);
  const lowGrades = grades.filter((grade) => Number(grade.value) < passThreshold).length;
  const middleGrades = grades.filter((grade) => Number(grade.value) >= passThreshold && Number(grade.value) < highThreshold).length;
  const highGrades = grades.filter((grade) => Number(grade.value) >= highThreshold).length;
  doc.text(`Notas: ${lowGrades} abaixo de ${passThreshold.toFixed(0)} · ${middleGrades} entre ${passThreshold.toFixed(0)}-${Math.max(0, highThreshold - 1).toFixed(0)} · ${highGrades} entre ${highThreshold.toFixed(0)}-${gradeScale}`, margin + 180, y + 7);
  if (hasPreviousPeriod) {
    doc.setFillColor(120, 120, 120);
    doc.setDrawColor(255, 255, 255);
    doc.setLineWidth(1.5);
    doc.circle(margin + 5, y + 21, 5, "FD");
    doc.setTextColor(...ink);
    doc.text("círculo com contorno branco = classificação do período anterior", margin + 16, y + 24);
    y += 17;
  }
  y += 22;

  doc.addPage();
  doc.setFillColor(...paper);
  doc.rect(0, 0, pageWidth, doc.internal.pageSize.getHeight(), "F");
  drawDotPattern();
  drawSchoolHeader();
  doc.setTextColor(...ink);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.text("Detalhe do relatório", margin, 112);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(`${studentName} · ${turmaName}`, margin, 130);
  doc.text(`${formatPeriodDate(periodStart)} a ${formatPeriodDate(periodEnd)}`, margin, 146);
  const detailPhotoX = pageWidth - margin - 28;
  const detailPhotoY = 122;
  if (avatarDataUrl) {
    doc.setFillColor(190, 185, 178);
    doc.circle(detailPhotoX, detailPhotoY + 2, 29, "F");
    doc.setFillColor(220, 238, 224);
    doc.circle(detailPhotoX, detailPhotoY, 28, "F");
    doc.addImage(avatarDataUrl.data, avatarDataUrl.format, detailPhotoX - 27, detailPhotoY - 27, 54, 54);
    doc.setDrawColor(255, 255, 255);
    doc.setLineWidth(2);
    doc.circle(detailPhotoX, detailPhotoY, 28, "S");
  }

  const pageHeight = doc.internal.pageSize.getHeight();
  const detailBottom = pageHeight - 48;
  let detailY = 184;
  const tableWidth = pageWidth - margin * 2;
  const rowHeight = 23;
  const startDetailContinuation = () => {
    doc.addPage();
    doc.setFillColor(...paper);
    doc.rect(0, 0, pageWidth, pageHeight, "F");
    drawDotPattern();
    drawSchoolHeader();
    doc.setTextColor(...ink);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(14);
    doc.text("Detalhe do relatório (continuação)", margin, 112);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.text(`${studentName} · ${turmaName}`, margin, 130);
    doc.text(`${formatPeriodDate(periodStart)} a ${formatPeriodDate(periodEnd)}`, margin, 146);
    const continuationPhotoX = pageWidth - margin - 28;
    const continuationPhotoY = 122;
    if (avatarDataUrl) {
      doc.setFillColor(190, 185, 178);
      doc.circle(continuationPhotoX, continuationPhotoY + 2, 29, "F");
      doc.setFillColor(220, 238, 224);
      doc.circle(continuationPhotoX, continuationPhotoY, 28, "F");
      doc.addImage(avatarDataUrl.data, avatarDataUrl.format, continuationPhotoX - 27, continuationPhotoY - 27, 54, 54);
      doc.setDrawColor(255, 255, 255);
      doc.setLineWidth(2);
      doc.circle(continuationPhotoX, continuationPhotoY, 28, "S");
    }
    detailY = 184;
  };
  const ensureDetailSpace = (height: number, continuationColumns?: Array<{ label: string; width: number }>) => {
    if (detailY + height > detailBottom) {
      startDetailContinuation();
      if (continuationColumns) drawTableHeader(continuationColumns);
    }
  };
  const drawTableHeader = (columns: Array<{ label: string; width: number; align?: "left" | "center" }>) => {
    ensureDetailSpace(rowHeight);
    let x = margin;
    doc.setFillColor(...terracotta);
    doc.rect(margin, detailY, tableWidth, rowHeight, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    columns.forEach((column) => {
      doc.text(column.label, column.align === "center" ? x + column.width / 2 : x + 7, detailY + 15, column.align === "center" ? { align: "center" } : undefined);
      x += column.width;
    });
    detailY += rowHeight;
  };

  const subjectGrades = Array.from(new Set(weeklyGrades.map((grade) => grade.subject)));
  const weeklyColumns = weeklyPeriodLabels.length;
  const gradeValueColumnWidth = 58;
  const gradeColumns = [
    { label: "Disciplina", width: tableWidth - (weeklyColumns + 1) * gradeValueColumnWidth },
    ...weeklyPeriodLabels.map((label) => ({ label, width: gradeValueColumnWidth, align: "center" as const })),
    { label: "AC1*", width: gradeValueColumnWidth, align: "center" as const },
  ];
  const absenceColumns = [{ label: "Disciplina", width: 170 }, { label: "Data", width: 85 }, { label: "Tempo", width: 75 }, { label: "Tipo / estado", width: tableWidth - 330 }];
  doc.text("Notas registadas", margin, detailY - 14);
  drawTableHeader(gradeColumns);
  doc.setFont("helvetica", "normal");
  subjectGrades.forEach((subject, index) => {
    ensureDetailSpace(rowHeight, gradeColumns);
    doc.setFillColor(index % 2 ? 255 : 252, index % 2 ? 248 : 241, index % 2 ? 244 : 235);
    doc.rect(margin, detailY, tableWidth, rowHeight, "F");
    doc.setTextColor(...ink);
    doc.setFontSize(9);
    doc.text(subject, margin + 7, detailY + 15);
    const subjectWeeklyGrades = weeklyGrades.filter((grade) => grade.subject === subject);
    weeklyPeriodTerms.forEach((term, weekIndex) => {
      const value = subjectWeeklyGrades.find((grade) => grade.term === term)?.value;
      const columnCenter = margin + gradeColumns[0].width + weekIndex * gradeValueColumnWidth + gradeValueColumnWidth / 2;
      if (value === undefined) {
        doc.setTextColor(120, 120, 120);
        doc.text("-", columnCenter, detailY + 15, { align: "center" });
      } else {
        const numericValue = Number(value);
        const gradeColor = getGradeColor(numericValue);
        doc.setTextColor(...gradeColor);
        doc.text(numericValue.toFixed(1), columnCenter, detailY + 15, { align: "center" });
      }
    });
    const subjectGlobalGrades = globalGrades.filter((grade) => grade.subject === subject);
    const subjectAverage = subjectGlobalGrades.length ? subjectGlobalGrades.reduce((total, grade) => total + Number(grade.value), 0) / subjectGlobalGrades.length : 0;
    const averageColor = getGradeColor(subjectAverage);
    doc.setTextColor(...averageColor);
    doc.text(subjectAverage.toFixed(1), margin + tableWidth - gradeValueColumnWidth / 2, detailY + 15, { align: "center" });
    detailY += rowHeight;
  });
  if (!subjectGrades.length) {
    doc.setTextColor(96, 113, 104);
    doc.text("Sem notas registadas.", margin + 7, detailY + 15);
    detailY += rowHeight;
  }
  detailY += 8;
  doc.setFont("helvetica", "italic");
  doc.setFontSize(8);
  const ac1NoteLines = doc.splitTextToSize("* AC1: média acumulada de todas as notas semanais normais registadas até ao fim do período apresentado.", tableWidth);
  ensureDetailSpace(ac1NoteLines.length * 10 + 4);
  doc.setTextColor(96, 113, 104);
  doc.text(ac1NoteLines, margin, detailY + 9, { lineHeightFactor: 1.2 });
  detailY += ac1NoteLines.length * 10 + 40;
  ensureDetailSpace(rowHeight * 2);
  doc.setTextColor(...ink);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text(`Resumo de faltas: Justificadas: ${justified} · Injustificadas: ${unjustified}`, margin, detailY - 12);
  detailY += 18;
  doc.setTextColor(...ink);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text("Faltas registadas", margin, detailY - 12);
  drawTableHeader(absenceColumns);
  doc.setFont("helvetica", "normal");
  absences.forEach((absence, index) => {
    ensureDetailSpace(rowHeight, absenceColumns);
    doc.setFillColor(index % 2 ? 255 : 252, index % 2 ? 248 : 241, index % 2 ? 244 : 235);
    doc.rect(margin, detailY, tableWidth, rowHeight, "F");
    doc.setTextColor(...ink);
    doc.setFontSize(8);
    doc.text(absence.subject, margin + 7, detailY + 15);
    doc.text(absence.dia.toISOString().slice(0, 10), margin + 177, detailY + 15);
    doc.text(absence.tempo, margin + 262, detailY + 15);
    doc.text(`${absence.faultType === "AUSENCIA_NA_SALA" ? "Ausência na sala" : "Falta de material"} · ${absence.justified ? "Justificada" : "Injustificada"}`, margin + 337, detailY + 15);
    detailY += rowHeight;
  });
  if (!absences.length) {
    doc.setTextColor(96, 113, 104);
    doc.text("Sem faltas registadas.", margin + 7, detailY + 15);
    detailY += rowHeight;
  }

  const absencesBySubject = Array.from(absences.reduce((counts, absence) => {
    counts.set(absence.subject, (counts.get(absence.subject) ?? 0) + 1);
    return counts;
  }, new Map<string, number>()).entries())
    .sort(([, firstCount], [, secondCount]) => secondCount - firstCount)
    .slice(0, 3);
  if (absencesBySubject.length) {
    detailY += 20;
    ensureDetailSpace(23 + absencesBySubject.length * 27);
    detailY += 21;
    const topAbsenceCount = Math.max(1, absencesBySubject[0][1]);
    absencesBySubject.forEach(([subject, count]) => {
      ensureDetailSpace(27);
      const label = subject.length > 20 ? `${subject.slice(0, 19)}...` : subject;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      doc.setTextColor(...ink);
      doc.text(label, margin, detailY + 11);
      doc.setFillColor(239, 240, 234);
      doc.roundedRect(margin + 125, detailY, chartWidth - 165, 16, 5, 5, "F");
      doc.setFillColor(181, 132, 112);
      doc.roundedRect(margin + 125, detailY, (chartWidth - 165) * count / topAbsenceCount, 16, 5, 5, "F");
      doc.setTextColor(...ink);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      doc.text(String(count), pageWidth - margin - 28, detailY + 11);
      detailY += 27;
    });
  }

  const monthlyObservations = weeklyObservations
    .filter((observation) => observation.teacherObservation?.trim())
    .sort((first, second) => first.weekStart.getTime() - second.weekStart.getTime());
  const observationWidth = tableWidth - 70;
  const observationX = margin + 18;
  const observationFontSize = 10;
  const observationLineHeight = 14;
  const signatureName = teacherName.trim() || "Professor(a)";
  const signaturePhone = teacherPhone?.trim() ?? "";
  if (monthlyObservations.length) {
    ensureDetailSpace(36);
    doc.setTextColor(...ink);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    detailY += 30;
    doc.text("Observações das semanas", margin, detailY);
    detailY += 18;
    monthlyObservations.forEach((observation) => {
      const observationText = observation.teacherObservation?.trim() ?? "";
      const observationLines = doc.splitTextToSize(observationText, observationWidth) as string[];
      const intervalLabel = `${formatPeriodDate(observation.weekStart)} a ${formatPeriodDate(observation.weekEnd)}`;
      let lineIndex = 0;
      let isContinuation = false;

      while (lineIndex < observationLines.length) {
        ensureDetailSpace(36);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(9);
        doc.setTextColor(...ink);
        doc.text(`${intervalLabel}${isContinuation ? " (continuação)" : ""}`, margin, detailY + 11);
        detailY += 16;

        const availableLines = Math.max(1, Math.floor((detailBottom - detailY - 12) / observationLineHeight));
        const chunk = observationLines.slice(lineIndex, lineIndex + availableLines);
        const cardHeight = chunk.length * observationLineHeight + 12;
        doc.setFillColor(252, 241, 235);
        doc.setDrawColor(225, 172, 149);
        doc.roundedRect(margin, detailY, tableWidth, cardHeight, 7, 7, "FD");
        doc.setFont("helvetica", "normal");
        doc.setFontSize(observationFontSize);
        doc.setTextColor(...ink);
        doc.text(chunk, observationX, detailY + 12, { lineHeightFactor: 1.4, maxWidth: observationWidth });
        detailY += cardHeight + 8;
        lineIndex += chunk.length;
        isContinuation = lineIndex < observationLines.length;
      }
    });
  }
  if (monthlyObservations.length && (signatureName || signaturePhone)) {
    ensureDetailSpace(signaturePhone ? 46 : 32);
    doc.setTextColor(...ink);
    doc.setFont("helvetica", "italic");
    doc.setFontSize(11);
    detailY += 12;
    doc.text(signatureName, pageWidth - margin - 12, detailY + 11, { align: "right" });
    if (signaturePhone) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      doc.text(signaturePhone, pageWidth - margin - 12, detailY + 26, { align: "right" });
    }
    detailY += signaturePhone ? 34 : 20;
  }

  return Buffer.from(doc.output("arraybuffer"));
}

export async function POST(request: Request) {
  const session = await auth();
  const schoolContext = session?.user?.id ? await getSchoolContext(session.user.id) : null;
  const userRole = schoolContext?.role ?? "COORDENADOR";

  try {
    const body = await request.json();
    const preview = body.preview === true;
    if (!session?.user || !schoolContext || (userRole !== "ADMIN" && !(userRole === "DIRECCAO" && preview))) {
      return NextResponse.json({ error: "Acesso não autorizado" }, { status: 403 });
    }
    if (!preview && await isAcademicYearClosed(prisma, schoolContext.schoolId, schoolContext.academicYear ?? "2026/2027")) return NextResponse.json({ error: ACADEMIC_YEAR_CLOSED_MESSAGE }, { status: 423 });
    if (!schoolContext.school.reportsEnabled) {
      return NextResponse.json({ error: "A geração e o envio de relatórios estão desativados para esta escola." }, { status: 403 });
    }

    const retryDeliveryId = typeof body.retryDeliveryId === "string" ? body.retryDeliveryId : "";
    const retryDelivery = retryDeliveryId ? await prisma.reportDelivery.findFirst({
      where: { id: retryDeliveryId, turma: { schoolId: schoolContext.schoolId, academicYear: schoolContext.academicYear } },
      select: {
        turmaId: true,
        studentId: true,
        periodStart: true,
        periodEnd: true,
        reportType: true,
        recipientEmail: true,
        status: true,
        channel: true,
        student: { select: { active: true } },
      },
    }) : null;
    if (retryDeliveryId && (!retryDelivery || retryDelivery.status !== "FAILED" || retryDelivery.channel !== "EMAIL" || !retryDelivery.student.active)) {
      return NextResponse.json({ error: "Este envio não pode ser repetido. Atualize a lista e tente novamente." }, { status: 400 });
    }
    if (retryDelivery && !isSendableEmailAddress(retryDelivery.recipientEmail)) {
      return NextResponse.json({ error: "O endereço de e-mail não é válido para envio. Corrija o contacto do encarregado antes de tentar novamente." }, { status: 400 });
    }

    const channel = retryDelivery ? "EMAIL" : body.channel === "WHATSAPP" ? "WHATSAPP" : "EMAIL";
    const reportType = retryDelivery?.reportType === ReportDeliveryType.BULLETIN_PAYMENT_NOTICE ? ReportDeliveryType.TRIMESTER_BULLETIN : retryDelivery?.reportType ?? (body.reportType === "TRIMESTER_BULLETIN" ? ReportDeliveryType.TRIMESTER_BULLETIN : ReportDeliveryType.MONTHLY);
    const rawTurmaIds = Array.isArray(body.turmaIds) ? body.turmaIds : [];
    const turmaIds = retryDelivery ? [retryDelivery.turmaId] : rawTurmaIds.filter((value: unknown): value is string => typeof value === "string" && Boolean(value));
    const rawStudentIds = Array.isArray(body.studentIds) ? body.studentIds : [];
    const studentIds = retryDelivery ? [retryDelivery.studentId] : rawStudentIds.filter((value: unknown): value is string => typeof value === "string" && Boolean(value));
    const rawParentIds = Array.isArray(body.parentIds) ? body.parentIds : [];
    const hasDeliveryRecipients = Object.prototype.hasOwnProperty.call(body, "deliveryRecipients");
    if (hasDeliveryRecipients && !Array.isArray(body.deliveryRecipients)) {
      return NextResponse.json({ error: "A lista de destinatários do envio em lote é inválida." }, { status: 400 });
    }
    const rawDeliveryRecipients: unknown[] | null = hasDeliveryRecipients ? body.deliveryRecipients : null;
    const deliveryRecipients: Array<{ studentId: string; parentId: string } | null> | null = rawDeliveryRecipients?.map((value: unknown) => {
      if (!value || typeof value !== "object" || typeof (value as { studentId?: unknown }).studentId !== "string" || typeof (value as { parentId?: unknown }).parentId !== "string") return null;
      const { studentId, parentId } = value as { studentId: string; parentId: string };
      return studentId.trim() && parentId.trim() ? { studentId: studentId.trim(), parentId: parentId.trim() } : null;
    }) ?? null;
    if (deliveryRecipients && (deliveryRecipients.length === 0 || deliveryRecipients.some((recipient) => recipient === null) || deliveryRecipients.length > 10 || channel !== "EMAIL" || preview || retryDelivery)) {
      return NextResponse.json({ error: "Selecione até 10 destinatários válidos para o envio em lote." }, { status: 400 });
    }
    const selectedDeliveryRecipients = deliveryRecipients?.filter((recipient): recipient is { studentId: string; parentId: string } => recipient !== null) ?? null;
    const individualEmailSend = !preview && !retryDelivery && !selectedDeliveryRecipients && channel === "EMAIL" && studentIds.length === 1;
    if (individualEmailSend && (!rawParentIds.length || rawParentIds.some((value: unknown) => typeof value !== "string" || !value.trim()))) {
      return NextResponse.json({ error: "Selecione pelo menos um encarregado para o envio individual." }, { status: 400 });
    }
    const selectedParentIds = new Set<string>(rawParentIds.filter((value: unknown): value is string => typeof value === "string" && Boolean(value.trim())));
    const periodKey = retryDelivery
      ? `${formatPeriodDate(retryDelivery.periodStart)}|${formatPeriodDate(retryDelivery.periodEnd)}`
      : typeof body.periodKey === "string" ? body.periodKey : "";
    const scheduleYear = Number((schoolContext.academicYear ?? "2026/2027").slice(0, 4));
    const weeklyPeriods = getWeeklyCoordinationPeriods(scheduleYear);
    const monthlyPeriods = getMonthlyCoordinationPeriods(scheduleYear);
    const periods = [...weeklyPeriods, ...monthlyPeriods];
    const periodIndex = periods.findIndex((item) => item.key === periodKey);
    const period = retryDelivery
      ? { type: "MONTHLY" as const, start: retryDelivery.periodStart, end: retryDelivery.periodEnd, key: periodKey }
      : periodIndex >= 0 ? periods[periodIndex] : undefined;
    const previousPeriod = periodIndex > 0 ? periods[periodIndex - 1] : undefined;

    if (!period) {
      return NextResponse.json({ error: "Selecione um período válido." }, { status: 400 });
    }

    const bulletinTrimester = period.type === "MONTHLY" ? getBulletinTrimesterForReportMonth(period.start.getMonth()) : null;
    if (reportType === ReportDeliveryType.TRIMESTER_BULLETIN && !bulletinTrimester) {
      return NextResponse.json({ error: "O boletim trimestral só está disponível nos meses de Dezembro, Abril e Agosto." }, { status: 400 });
    }
    if (!preview && reportType === ReportDeliveryType.TRIMESTER_BULLETIN && channel !== "EMAIL") {
      return NextResponse.json({ error: "Os boletins e os avisos de pagamentos em atraso devem ser enviados por e-mail." }, { status: 400 });
    }

    if (period.start > new Date()) {
      return NextResponse.json({ error: "Não é possível enviar relatórios de um período futuro." }, { status: 400 });
    }

    if (!turmaIds.length || (body.studentIds && !studentIds.length)) {
      return NextResponse.json({ error: "Selecione pelo menos uma turma ou um aluno" }, { status: 400 });
    }
    const debtorImport = !preview && reportType === ReportDeliveryType.TRIMESTER_BULLETIN
      ? await prisma.$transaction((tx) => tx.bulletinDebtorImport.findUnique({
        where: { schoolId_academicYear_periodKey: { schoolId: schoolContext.schoolId, academicYear: schoolContext.academicYear ?? "2026/2027", periodKey } },
        include: { debtors: { select: { normalizedName: true } }, clearances: { select: { studentId: true } } },
      }), { isolationLevel: "RepeatableRead" }) : null;
    if (!preview && reportType === ReportDeliveryType.TRIMESTER_BULLETIN && !debtorImport) {
      return NextResponse.json({ error: "Carregue a lista de devedores para este período antes de enviar boletins." }, { status: 409 });
    }
    const debtorNames = new Set(debtorImport?.debtors.map((debtor) => debtor.normalizedName) ?? []);
    const clearedStudentIds = new Set(debtorImport?.clearances.map((clearance) => clearance.studentId) ?? []);
    if (preview && studentIds.length > 1) return NextResponse.json({ error: "Selecione no máximo um aluno para pré-visualizar o relatório." }, { status: 400 });

    if (userRole === "DIRECCAO") {
      const assignedTurmas = await prisma.turma.findMany({
        where: {
          id: { in: turmaIds },
          schoolId: schoolContext.schoolId,
          academicYear: schoolContext.academicYear,
          OR: [
            { teacherAssignments: { some: { teacher: { userId: session.user.id } } } },
            { direccaoAssignments: { some: { teacher: { userId: session.user.id } } } },
          ],
        },
        select: { id: true },
      });
      if (assignedTurmas.length !== new Set(turmaIds).size) {
        return NextResponse.json({ error: "Não tem acesso a uma ou mais turmas selecionadas." }, { status: 403 });
      }
    } else {
      const schoolTurmas = await prisma.turma.findMany({
        where: { id: { in: turmaIds }, schoolId: schoolContext.schoolId, academicYear: schoolContext.academicYear },
        select: { id: true },
      });
      if (schoolTurmas.length !== new Set(turmaIds).size) {
        return NextResponse.json({ error: "Uma ou mais turmas não pertencem à escola ativa." }, { status: 403 });
      }
    }

    const { RESEND_API_KEY, RESEND_FROM_EMAIL, BLOB_READ_WRITE_TOKEN, TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_WHATSAPP_FROM } = process.env;
    if (!preview && channel === "EMAIL" && (!RESEND_API_KEY || !RESEND_FROM_EMAIL)) {
      return NextResponse.json({ error: "Resend não está configurado. Adicione RESEND_API_KEY e RESEND_FROM_EMAIL." }, { status: 500 });
    }
    if (!preview && channel === "WHATSAPP" && (!TWILIO_ACCOUNT_SID || !TWILIO_AUTH_TOKEN || !TWILIO_WHATSAPP_FROM)) {
      return NextResponse.json({ error: "Twilio WhatsApp não está configurado. Adicione TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN e TWILIO_WHATSAPP_FROM." }, { status: 500 });
    }
    if (!preview && channel === "WHATSAPP" && !BLOB_READ_WRITE_TOKEN) {
      return NextResponse.json({ error: "O armazenamento de relatórios não está configurado. Adicione BLOB_READ_WRITE_TOKEN." }, { status: 500 });
    }

    const bulletinBounds = reportType === ReportDeliveryType.TRIMESTER_BULLETIN && bulletinTrimester ? trimesterCalendarBounds(schoolContext.academicYear ?? "2026/2027", bulletinTrimester) : null;
    const observationBounds = bulletinBounds ? { gte: bulletinBounds.start, lt: bulletinBounds.endExclusive } : observationPeriodBounds(period.start, period.end);
    const currentPeriodStart = formatPeriodDate(period.start);
    const currentPeriodEnd = formatPeriodDate(period.end);
    const [periodEndYear, periodEndMonth, periodEndDay] = currentPeriodEnd.split("-").map(Number);
    const monthlyAbsenceStart = new Date(`${currentPeriodStart}T00:00:00.000Z`);
    const monthlyAbsenceEndExclusive = new Date(Date.UTC(periodEndYear, periodEndMonth - 1, periodEndDay + 1));
    const absenceStartDate = bulletinBounds?.start ?? monthlyAbsenceStart;
    const absenceEndExclusive = bulletinBounds?.endExclusive ?? monthlyAbsenceEndExclusive;
    const previousPeriodStart = previousPeriod ? formatPeriodDate(previousPeriod.start) : null;
    const previousPeriodEnd = previousPeriod ? formatPeriodDate(previousPeriod.end) : null;
    const periodIndexInYear = weeklyPeriods.findIndex((item) => item.key === period.key);
    const pastWeeklyPeriods = weeklyPeriods.slice(Math.max(0, periodIndexInYear - 4), periodIndexInYear + 1);
    const futureWeeklyPeriods = weeklyPeriods.slice(periodIndexInYear + 1, periodIndexInYear + 1 + Math.max(0, 5 - pastWeeklyPeriods.length));
    const reportPeriods = period.type === "MONTHLY" ? weeklyPeriods.filter((weeklyPeriod) => weeklyPeriod.start >= period.start && weeklyPeriod.end <= period.end) : [...pastWeeklyPeriods, ...futureWeeklyPeriods];
    const weeklyPeriodTerms = reportPeriods.map((weeklyPeriod) => `Semanal:${formatPeriodDate(weeklyPeriod.start)}:${formatPeriodDate(weeklyPeriod.end)}`);
    const weeklyPeriodLabels = reportPeriods.map((weeklyPeriod) => `${String(weeklyPeriod.start.getDate()).padStart(2, "0")}/${String(weeklyPeriod.start.getMonth() + 1).padStart(2, "0")}-${String(weeklyPeriod.end.getDate()).padStart(2, "0")}/${String(weeklyPeriod.end.getMonth() + 1).padStart(2, "0")}`);
    const turmas = await prisma.turma.findMany({
      where: { id: { in: turmaIds }, schoolId: schoolContext.schoolId, academicYear: schoolContext.academicYear },
      include: {
        matrizCurricular: { select: { curso: true, classe: true, signatureStampUrl: true, disciplinas: { orderBy: { disciplina: "asc" }, select: { id: true, disciplina: true, componente: true, temExameFinal: true } } } },
        subjects: { orderBy: { name: "asc" }, select: { name: true } },
        coordinator: { select: { name: true } },
        teacherAssignments: {
          where: { isMain: true, teacher: { user: { schoolMemberships: { some: { schoolId: schoolContext.schoolId, role: "COORDENADOR" } } } } },
          select: { teacher: { select: { name: true, phone: true } } },
          take: 1,
        },
        students: {
          where: { active: true },
          include: {
            parents: { select: { id: true, name: true, email: true, phone: true } },
            weeklyObservations: { where: { weekStart: observationBounds }, orderBy: { weekStart: "asc" }, select: { weekStart: true, weekEnd: true, behavior: true, teacherObservation: true } },
            grades: { where: { OR: [{ term: { startsWith: "Semanal:" } }, { assessmentType: { in: ["AC2", "NPP", "NPT"] } }] }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { subject: true, value: true, term: true, assessmentType: true, trimester: true, createdAt: true } },
            avaliacoesPauta: { select: { matrizDisciplinaId: true, mac1: true, npt1: true, mac2: true, npt2: true, mac3: true, npt3: true } },
            absences: { where: { dia: { gte: absenceStartDate, lt: absenceEndExclusive } } },
          },
        },
      },
    });
    const previouslySentBulletins = !preview && !retryDelivery && reportType === ReportDeliveryType.TRIMESTER_BULLETIN
      ? await prisma.reportDelivery.findMany({
        where: {
          periodStart: period.start,
          channel: "EMAIL",
          reportType: ReportDeliveryType.TRIMESTER_BULLETIN,
          status: { in: ["SENT", "DELIVERED", "DELAYED"] },
          turma: { schoolId: schoolContext.schoolId, academicYear: schoolContext.academicYear },
          studentId: { in: turmas.flatMap((turma) => turma.students.map((student) => student.id)) },
        },
        select: { studentId: true, recipientEmail: true },
      })
      : [];
    const previouslySentBulletinRecipients = new Set(previouslySentBulletins.map((delivery) => `${delivery.studentId}:${delivery.recipientEmail.trim().toLowerCase()}`));
    if (preview && reportType === ReportDeliveryType.TRIMESTER_BULLETIN && turmas.some((turma) => !turma.matrizCurricular || ![10, 11, 12].includes(turma.matrizCurricular.classe))) {
      return NextResponse.json({ error: "Configure a matriz curricular trimestral de todas as turmas seleccionadas antes de emitir o boletim." }, { status: 409 });
    }

    // Load only observations for the validated turmas and their active students, once per request.
    const bulletinStudentIds = turmas.flatMap((turma) => turma.students.filter((student) => student.active && (!studentIds.length || studentIds.includes(student.id))).map((student) => student.id));
    const councilNotes = bulletinTrimester && reportType === ReportDeliveryType.TRIMESTER_BULLETIN && bulletinStudentIds.length
      ? await prisma.conselhoNotaAluno.findMany({
        where: { studentId: { in: bulletinStudentIds }, conselho: { turmaId: { in: turmas.map((turma) => turma.id) }, periodKey: `TRIMESTRAL-${bulletinTrimester}` } },
        select: { studentId: true, observacao: true, conselho: { select: { turmaId: true } } },
      }) : [];
    const councilNotesByTurma = new Map<string, Map<string, string>>();
    for (const note of councilNotes) {
      const byStudent = councilNotesByTurma.get(note.conselho.turmaId) ?? new Map<string, string>();
      byStudent.set(note.studentId, note.observacao);
      councilNotesByTurma.set(note.conselho.turmaId, byStudent);
    }

    if (individualEmailSend) {
      const selectedStudent = turmas.flatMap((turma) => turma.students).find((student) => student.id === studentIds[0]);
      if (!selectedStudent) {
        return NextResponse.json({ error: "O aluno selecionado não pertence à turma indicada ou não está ativo." }, { status: 400 });
      }
      const studentParentIds = new Set(selectedStudent.parents.map((parent) => parent.id));
      if ([...selectedParentIds].some((parentId) => !studentParentIds.has(parentId))) {
        return NextResponse.json({ error: "Um ou mais encarregados selecionados não pertencem ao aluno." }, { status: 400 });
      }
    }
    if (selectedDeliveryRecipients) {
      const selectedStudents = new Map(turmas.flatMap((turma) => turma.students).map((student) => [student.id, student]));
      const validPairs = selectedDeliveryRecipients.every(({ studentId, parentId }) => selectedStudents.get(studentId)?.parents.some((parent) => parent.id === parentId));
      if (!validPairs || selectedDeliveryRecipients.some(({ studentId }) => !studentIds.includes(studentId))) {
        return NextResponse.json({ error: "Um ou mais destinatários não pertencem aos alunos selecionados." }, { status: 400 });
      }
    }

    const recipients: Array<{ email: string; phone: string; reportUrl: string; studentName: string; firstName: string; studentId: string; turmaId: string; recipientName: string; paymentNotice?: boolean; pdfBuffer?: Buffer }> = [];
    const previewPdfs: Buffer[] = [];
    const skippedStudents: Array<{ studentId: string; studentName: string; reason: string }> = [];
    let alreadySentBulletins = 0;
    const noticePreparationFailures: Array<{ email: string; studentName: string; success: false; error: string; paymentNotice: true }> = [];
    const signatureStamps = new Map<string, Awaited<ReturnType<typeof loadPautaSignatureStamp>>>();
    const saveDelivery = (data: { turmaId: string; studentId: string; recipientName?: string; recipientEmail: string; reportUrl?: string; providerEmailId?: string; status: "SENT" | "FAILED"; error?: string }, deliveryType: ReportDeliveryType = reportType) => prisma.reportDelivery.upsert({
      where: { studentId_periodStart_recipientEmail_channel_reportType: { studentId: data.studentId, periodStart: period.start, recipientEmail: data.recipientEmail, channel, reportType: deliveryType } },
      update: { turmaId: data.turmaId, periodEnd: period.end, recipientName: data.recipientName, reportUrl: data.reportUrl, providerEmailId: data.providerEmailId, status: data.status, error: data.error, attemptedAt: new Date() },
      create: { ...data, channel, reportType: deliveryType, periodStart: period.start, periodEnd: period.end },
    });

    for (const turma of turmas) {
      for (const student of turma.students) {
        if (!student.active) continue;
        if (studentIds.length && !studentIds.includes(student.id)) continue;
        if (!preview && retryDelivery?.reportType === ReportDeliveryType.BULLETIN_PAYMENT_NOTICE && !isBulletinDebtor(student.name, debtorNames, student.id, clearedStudentIds)) {
          return NextResponse.json({ error: "O aluno já não consta da lista de devedores. Inicie um novo envio do boletim." }, { status: 409 });
        }
        if (!preview && reportType === ReportDeliveryType.TRIMESTER_BULLETIN && isBulletinDebtor(student.name, debtorNames, student.id, clearedStudentIds)) {
          if (!student.parents.length) {
            await saveDelivery({ turmaId: turma.id, studentId: student.id, recipientEmail: "(sem email)", status: "FAILED", error: "Aluno com pagamentos em atraso sem encarregado registado." }, ReportDeliveryType.BULLETIN_PAYMENT_NOTICE);
            noticePreparationFailures.push({ email: "(sem email)", studentName: student.name, success: false, error: "Aluno sem encarregado registado para receber o aviso.", paymentNotice: true });
          }
          const seenEmails = new Set<string>();
          for (const parent of student.parents) {
            if (individualEmailSend && !selectedParentIds.has(parent.id)) continue;
            if (selectedDeliveryRecipients && !selectedDeliveryRecipients.some((recipient) => recipient.studentId === student.id && recipient.parentId === parent.id)) continue;
            const email = parent.email?.trim().toLowerCase() ?? "";
            if (retryDelivery && email !== retryDelivery.recipientEmail.toLowerCase()) continue;
            if (!isSendableEmailAddress(email)) {
              await saveDelivery({ turmaId: turma.id, studentId: student.id, recipientName: parent.name, recipientEmail: email || `(sem email ${parent.name})`, status: "FAILED", error: "O encarregado não tem um endereço de e-mail válido para o aviso de pagamento." }, ReportDeliveryType.BULLETIN_PAYMENT_NOTICE);
              noticePreparationFailures.push({ email: email || `(sem email ${parent.name})`, studentName: student.name, success: false, error: "Endereço de e-mail inválido para o aviso de pagamento.", paymentNotice: true });
              continue;
            }
            if (seenEmails.has(email)) continue;
            seenEmails.add(email);
            recipients.push({ email, phone: "", reportUrl: "", studentName: student.name, firstName: parent.name.trim().split(/\s+/)[0] || "encarregado", studentId: student.id, turmaId: turma.id, recipientName: parent.name, paymentNotice: true });
          }
          continue;
        }
        if (!preview && reportType === ReportDeliveryType.TRIMESTER_BULLETIN && (!turma.matrizCurricular || ![10, 11, 12].includes(turma.matrizCurricular.classe))) {
          skippedStudents.push({ studentId: student.id, studentName: student.name, reason: "A turma não tem uma matriz curricular trimestral configurada." });
          continue;
        }
        const currentTerm = `Semanal:${currentPeriodStart}:${currentPeriodEnd}`;
        const previousTerm = previousPeriodStart && previousPeriodEnd ? `Semanal:${previousPeriodStart}:${previousPeriodEnd}` : "";
        const currentPeriodGrades = period.type === "MONTHLY"
          ? student.grades.filter((grade) => weeklyPeriodTerms.includes(grade.term))
          : student.grades.filter((grade) => grade.term === currentTerm);
        const currentGrades = currentPeriodGrades.filter((grade) => grade.assessmentType === null);
        const previousGrades = previousPeriod
          ? student.grades.filter((grade) => period.type === "MONTHLY"
            ? weeklyPeriods
              .filter((weeklyPeriod) => weeklyPeriod.start >= previousPeriod.start && weeklyPeriod.end <= previousPeriod.end)
              .some((weeklyPeriod) => grade.term === `Semanal:${formatPeriodDate(weeklyPeriod.start)}:${formatPeriodDate(weeklyPeriod.end)}`)
            : grade.term === previousTerm).filter((grade) => grade.assessmentType === null)
          : [];
        const weeklyGrades = student.grades.filter((grade) => grade.assessmentType === null && weeklyPeriodTerms.includes(grade.term));
        const globalGrades = student.grades.filter((grade) => {
          if (grade.assessmentType !== null) return false;
          const termMatch = /^Semanal:(\d{4}-\d{2}-\d{2}):(\d{4}-\d{2}-\d{2})$/.exec(grade.term);
          if (!termMatch) return false;
          return termMatch[2] <= currentPeriodEnd;
        });
        const currentAbsences = student.absences;
        const reportTeacherName = turma.teacherAssignments[0]?.teacher.name ?? turma.coordinator?.name ?? "";
        const reportTeacherPhone = turma.teacherAssignments[0]?.teacher.phone ?? null;
        const teacherObservation = await proofreadCoordinatorObservation(student.weeklyObservations[0]?.teacherObservation);
        const behavior = bulletinBounds
          ? lastTrimesterMonthBehavior(student.weeklyObservations, bulletinBounds.endExclusive)
          : latestRecordedBehavior(student.weeklyObservations);
        if (!preview && reportType === ReportDeliveryType.MONTHLY && period.type === "MONTHLY" && !hasMonthlyReportData({ grades: currentPeriodGrades, absences: currentAbsences, weeklyObservations: student.weeklyObservations })) {
          skippedStudents.push({ studentId: student.id, studentName: student.name, reason: "Não existem dados registados para este mês." });
          continue;
        }
        const bulletinGrades = reportType === ReportDeliveryType.TRIMESTER_BULLETIN && bulletinTrimester && turma.matrizCurricular
          ? calculateStudentBulletinGrades({ grades: student.grades, savedAssessments: student.avaliacoesPauta, academicYear: schoolContext.academicYear ?? "2026/2027", trimester: bulletinTrimester, educationType: turma.educationType, classe: turma.matrizCurricular.classe as 10 | 11 | 12, disciplines: turma.matrizCurricular.disciplinas, subjectNames: turma.subjects.map(({ name }) => name) })
          : null;
        const councilNote = councilNotesByTurma.get(turma.id)?.get(student.id);
        if (!preview && reportType === ReportDeliveryType.TRIMESTER_BULLETIN && !individualEmailSend && bulletinGrades) {
          const missingMtDisciplines = bulletinGrades.filter((grade) => grade.mt == null).map((grade) => grade.disciplina);
          if (missingMtDisciplines.length) {
            skippedStudents.push({ studentId: student.id, studentName: student.name, reason: `Não é possível calcular a MT nas disciplinas: ${missingMtDisciplines.join(", ")}. Complete as classificações necessárias antes do envio em lote.` });
            continue;
          }
        }
        if (!preview && reportType === ReportDeliveryType.TRIMESTER_BULLETIN && bulletinGrades && !bulletinGrades.some((grade) => grade.mac != null || grade.npt != null || grade.mt != null || grade.npp != null || grade.ac1 != null || grade.ac2 != null || grade.monthlyAc1?.some((value) => value != null)) && currentAbsences.length === 0 && !councilNote?.trim() && !student.weeklyObservations.some((observation) => observation.teacherObservation?.trim() || observation.behavior?.trim())) {
          skippedStudents.push({ studentId: student.id, studentName: student.name, reason: "Não existem classificações, faltas nem observações registadas no trimestre." });
          continue;
        }
        const generatePdf = async () => {
          if (reportType === ReportDeliveryType.TRIMESTER_BULLETIN && bulletinTrimester && bulletinBounds && bulletinGrades) {
            const matrix = turma.matrizCurricular;
            if (!matrix) throw new Error("Configure a matriz curricular antes de emitir o boletim.");
            if (!signatureStamps.has(turma.id)) signatureStamps.set(turma.id, await loadPautaSignatureStamp(matrix.signatureStampUrl, schoolContext.schoolId, turma.id));
            const [logo, avatar, qrCode] = await Promise.all([
              loadImageDataUrl(schoolContext.school.logoUrl, schoolContext.school.id === "legacy-neph-school"),
              loadCircularAvatarDataUrl(student.avatarUrl),
              generateWebsiteQrDataUrl(schoolContext.school.website),
            ]);
            return Buffer.from(generateStudentTrimesterBulletinPdf({
              schoolName: schoolContext.school.name,
              schoolAddress: schoolContext.school.address,
              schoolWebsite: schoolContext.school.website,
              academicYear: schoolContext.academicYear ?? "2026/2027",
              turmaName: turma.name,
              studentName: student.name,
              educationType: turma.educationType,
              gradeScale: turma.gradeScale,
              trimester: bulletinTrimester,
              start: bulletinBounds.start,
              end: new Date(bulletinBounds.endExclusive.getTime() - 1),
              grades: bulletinGrades,
              absences: currentAbsences.map(({ dia, subject, tempo, faultType, justified }) => ({ dia, subject, tempo, faultType, justified })),
              weeklyObservations: student.weeklyObservations,
              councilNote,
              behavior,
              teacherName: reportTeacherName,
              teacherPhone: reportTeacherPhone,
              logo, avatar, qrCode, signatureStamp: signatureStamps.get(turma.id),
            }));
          }
          return generateStudentReportPdf({
            school: schoolContext.school,
            studentName: student.name,
            turmaName: turma.name,
            gradeScale: turma.gradeScale,
            teacherName: reportTeacherName,
            teacherPhone: reportTeacherPhone,
            periodType: period.type,
            periodStart: period.start,
            periodEnd: period.end,
            hasPreviousPeriod: Boolean(previousPeriod),
            avatarUrl: student.avatarUrl,
            behavior,
            teacherObservation,
            grades: currentGrades.map((grade) => ({ subject: grade.subject, value: Number(grade.value), term: grade.term })),
            weeklyGrades: weeklyGrades.map((grade) => ({ subject: grade.subject, value: Number(grade.value), term: grade.term })),
            globalGrades: globalGrades.map((grade) => ({ subject: grade.subject, value: Number(grade.value), term: grade.term })),
            weeklyPeriodLabels,
            weeklyPeriodTerms,
            previousGrades: previousGrades.map((grade) => ({ subject: grade.subject, value: Number(grade.value), term: grade.term })),
            absences: currentAbsences.map((absence) => ({ subject: absence.subject, dia: absence.dia, tempo: absence.tempo, faultType: absence.faultType, justified: absence.justified })),
            weeklyObservations: student.weeklyObservations.map((observation) => ({ weekStart: observation.weekStart, weekEnd: observation.weekEnd, behavior: observation.behavior, teacherObservation: observation.teacherObservation })),
          });
        };
        if (preview) {
          const pdf = await generatePdf();
          previewPdfs.push(pdf);
          continue;
        }
        if (!student.parents.length) {
          await saveDelivery({ turmaId: turma.id, studentId: student.id, recipientEmail: "(sem email)", status: "FAILED", error: "Aluno sem encarregado registado." });
          continue;
        }

        const approvedParents = new Map<string, { firstName: string; phone: string; email: string }>();
        for (const parent of student.parents) {
          if (individualEmailSend && !selectedParentIds.has(parent.id)) continue;
          if (selectedDeliveryRecipients && !selectedDeliveryRecipients.some((recipient) => recipient.studentId === student.id && recipient.parentId === parent.id)) continue;
          const email = parent.email?.trim().toLowerCase();
          if (retryDelivery && email !== retryDelivery.recipientEmail.toLowerCase()) continue;
          const phone = parent.phone ? normalizeAngolaPhone(parent.phone) : "";
          const recipient = channel === "EMAIL" ? email : phone;
          if (!recipient || (channel === "EMAIL" ? !isSendableEmailAddress(recipient) : recipient.length < 8)) {
            const error = channel === "EMAIL"
              ? email && !isSendableEmailAddress(email)
                ? "Endereço de e-mail de teste/reservado; envio ignorado. Atualize o contacto do encarregado com um e-mail real."
                : "O encarregado não tem um endereço de e-mail válido."
              : "O encarregado não tem um número de WhatsApp válido.";
            await saveDelivery({ turmaId: turma.id, studentId: student.id, recipientName: parent.name, recipientEmail: recipient || `(sem ${channel === "EMAIL" ? "email" : "telefone"} ${parent.name})`, status: "FAILED", error });
            continue;
          }
          if (reportType === ReportDeliveryType.TRIMESTER_BULLETIN && previouslySentBulletinRecipients.has(`${student.id}:${recipient.toLowerCase()}`)) {
            alreadySentBulletins++;
            continue;
          }
          const firstName = parent.name.trim().split(/\s+/)[0] || "encarregado";
          approvedParents.set(recipient, { firstName, phone, email: email ?? "" });
        }

        if (!approvedParents.size) continue;

        const pdf = await generatePdf();

        // For WhatsApp, upload to blob storage. For email, store PDF buffer for direct attachment.
        let reportUrl = "";
        if (channel === "WHATSAPP") {
          const blob = await put(`schools/${schoolContext.schoolId}/reports/${period.key}/${crypto.randomUUID()}-${safeFileName(student.name)}-${safeFileName(turma.name)}.pdf`, pdf, {
            access: "public",
            addRandomSuffix: true,
            contentType: "application/pdf",
            token: BLOB_READ_WRITE_TOKEN,
          });
          reportUrl = blob.url;
        }

        approvedParents.forEach(({ firstName, phone }, recipient) => {
          recipients.push({
            email: recipient,
            phone: channel === "WHATSAPP" ? recipient : phone,
            reportUrl,
            studentName: student.name,
            firstName,
            studentId: student.id,
            turmaId: turma.id,
            recipientName: firstName,
            pdfBuffer: channel === "EMAIL" ? pdf : undefined,
          });
        });
      }
    }

    if (preview) {
      if (!previewPdfs.length) return NextResponse.json({ error: "Não foram encontrados alunos ativos nas turmas selecionadas." }, { status: 404 });
      const mergedPdf = await PDFDocument.create();
      for (const pdf of previewPdfs) {
        const sourcePdf = await PDFDocument.load(pdf);
        const pages = await mergedPdf.copyPages(sourcePdf, sourcePdf.getPageIndices());
        pages.forEach((page) => mergedPdf.addPage(page));
      }
      const mergedBytes = await mergedPdf.save();
      return new NextResponse(new Uint8Array(mergedBytes), { headers: { "Content-Type": "application/pdf", "Content-Disposition": "inline; filename=relatorios-preview.pdf" } });
    }

    if (skippedStudents.length && studentIds.length === 1 && !selectedDeliveryRecipients) {
      return NextResponse.json({ error: `Envio bloqueado para ${skippedStudents[0].studentName}: ${skippedStudents[0].reason}` }, { status: 409 });
    }

    if (!recipients.length) {
      if (retryDelivery) {
        return NextResponse.json({ error: "O contacto de e-mail associado a este envio já foi alterado ou removido. Atualize o contacto e envie o relatório novamente." }, { status: 409 });
      }
      const onlyPreviouslySentBulletins = alreadySentBulletins > 0 && noticePreparationFailures.length === 0;
      return NextResponse.json({ success: onlyPreviouslySentBulletins, sent: 0, noticesSent: 0, noticesFailed: noticePreparationFailures.length, failed: noticePreparationFailures.length, total: noticePreparationFailures.length, alreadySentBulletins, results: noticePreparationFailures, skippedStudents, message: onlyPreviouslySentBulletins ? "Todos os destinatários válidos já receberam o boletim deste trimestre." : `Nenhum encarregado com ${channel === "EMAIL" ? "email" : "número de WhatsApp"} válido encontrado nas turmas selecionadas.` });
    }

    const resend = channel === "EMAIL" ? new Resend(RESEND_API_KEY) : null;
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin;
    const logoUrl = schoolContext.school.logoUrl
      ?? (schoolContext.schoolId === "legacy-neph-school" ? `${appUrl.replace(/\/$/, "")}/school-logo.png` : "");
    const periodLabel = reportType === ReportDeliveryType.TRIMESTER_BULLETIN && bulletinTrimester
      ? `${bulletinTrimester} trimestre`
      : `${formatPeriodDate(period.start)} a ${formatPeriodDate(period.end)}`;
    const reportTitle = reportType === ReportDeliveryType.TRIMESTER_BULLETIN ? `boletim trimestral do ${bulletinTrimester} trimestre` : "relatório escolar";
    let sent = 0;
    let noticesSent = 0;
    let noticesFailed = noticePreparationFailures.length;
    const results: Array<{ email: string; studentName: string; success: boolean; error?: string; paymentNotice?: boolean }> = [...noticePreparationFailures];

    for (const recipient of recipients) {
      const currentSchool = await prisma.school.findUnique({
        where: { id: schoolContext.schoolId },
        select: { isActive: true, reportsEnabled: true },
      });
      if (!currentSchool?.isActive || !currentSchool.reportsEnabled) {
        return NextResponse.json({ error: "A escola ou o envio de relatórios foi desativado durante o processamento.", sent, results }, { status: 403 });
      }
      if (reportType === ReportDeliveryType.TRIMESTER_BULLETIN) {
        const latestImport = await prisma.$transaction((tx) => tx.bulletinDebtorImport.findUnique({
          where: { schoolId_academicYear_periodKey: { schoolId: schoolContext.schoolId, academicYear: schoolContext.academicYear ?? "2026/2027", periodKey } },
          select: { debtors: { where: { normalizedName: normalizeDebtorName(recipient.studentName) }, select: { id: true } }, clearances: { where: { studentId: recipient.studentId }, select: { id: true } } },
        }), { isolationLevel: "RepeatableRead" });
        if (!latestImport) return NextResponse.json({ error: "Lista de devedores indisponível; envios interrompidos por segurança.", sent, noticesSent, results }, { status: 409 });
        const isDebtor = latestImport.debtors.length > 0 && latestImport.clearances.length === 0;
        if (recipient.paymentNotice && !isDebtor) {
          results.push({ email: recipient.email, studentName: recipient.studentName, success: false, error: "A lista de devedores mudou; inicie o envio novamente." });
          continue;
        }
        if (isDebtor) {
          const text = `Estimado(a) ${recipient.firstName},\n\nDevido a pagamentos em atraso, o boletim trimestral de ${recipient.studentName} não pode ser enviado. Por favor, contacte a escola para regularizar a situação.\n\nCom os melhores cumprimentos,\n${schoolContext.school.name}`;
          try {
            const notice = await resend!.emails.send({ from: RESEND_FROM_EMAIL!, to: recipient.email, subject: `Boletim trimestral indisponível | ${recipient.studentName}`, text, html: schoolEmailTemplateHtml(text, schoolContext.school.name, logoUrl) });
            if (notice.error) throw new Error(notice.error.message);
            noticesSent++;
            await saveDelivery({ turmaId: recipient.turmaId, studentId: recipient.studentId, recipientName: recipient.recipientName, recipientEmail: recipient.email, providerEmailId: notice.data?.id, status: "SENT" }, ReportDeliveryType.BULLETIN_PAYMENT_NOTICE);
            results.push({ email: recipient.email, studentName: recipient.studentName, success: true, paymentNotice: true });
          } catch (error) {
            noticesFailed++;
            const message = error instanceof Error ? error.message : "Não foi possível enviar o aviso de pagamento.";
            await saveDelivery({ turmaId: recipient.turmaId, studentId: recipient.studentId, recipientName: recipient.recipientName, recipientEmail: recipient.email, status: "FAILED", error: message }, ReportDeliveryType.BULLETIN_PAYMENT_NOTICE);
            results.push({ email: recipient.email, studentName: recipient.studentName, success: false, error: message, paymentNotice: true });
          }
          continue;
        }
      }
      if (channel === "WHATSAPP") {
        try {
          await twilio(TWILIO_ACCOUNT_SID!, TWILIO_AUTH_TOKEN!).messages.create({
            from: TWILIO_WHATSAPP_FROM!.startsWith("whatsapp:") ? TWILIO_WHATSAPP_FROM! : `whatsapp:${TWILIO_WHATSAPP_FROM}`,
            to: `whatsapp:${recipient.phone}`,
            body: `Saudações, Sr.(a) ${recipient.firstName}.\n\nO ${reportTitle} de ${recipient.studentName}, referente ao período ${periodLabel}, está disponível neste link:\n${recipient.reportUrl}\n\nCom os melhores cumprimentos,\n${schoolContext.school.name}`,
          });
          sent += 1;
          await saveDelivery({ turmaId: recipient.turmaId, studentId: recipient.studentId, recipientName: recipient.recipientName, recipientEmail: recipient.email, reportUrl: recipient.reportUrl, status: "SENT" });
          results.push({ email: recipient.email, studentName: recipient.studentName, success: true });
        } catch (error) {
          const errorMessage = error instanceof Error ? error.message : "Erro desconhecido";
          await saveDelivery({ turmaId: recipient.turmaId, studentId: recipient.studentId, recipientName: recipient.recipientName, recipientEmail: recipient.email, reportUrl: recipient.reportUrl, status: "FAILED", error: errorMessage });
          results.push({ email: recipient.email, studentName: recipient.studentName, success: false, error: errorMessage });
        }
        continue;
      }
      const safeStudentName = escapeHtml(recipient.studentName);
      try {
      const result = await resend!.emails.send({
        from: RESEND_FROM_EMAIL!,
        to: recipient.email,
        subject: `O seu ${reportTitle} está pronto | ${recipient.studentName}`,
        text: `Estimado(a) ${recipient.firstName},\n\nO ${reportTitle} de ${recipient.studentName}, referente ao período ${periodLabel}, está disponível em anexo.\n\nCom os melhores cumprimentos,\n${schoolContext.school.name}`,
        html: `<!doctype html><html lang="pt"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Relatório escolar</title></head><body style="margin:0;padding:0;background:#fff9df;font-family:Arial,Helvetica,sans-serif;color:#173044"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#fff9df;padding:32px 12px"><tr><td align="center"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;background:#ffffff"><tr><td style="background:#d9edf3;padding:24px 32px;border-bottom:4px solid #f3c0bd"><table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr><td valign="middle"><img src="${logoUrl}" width="56" height="56" alt="Logótipo da Nova Escola Politécnica do Huambo" style="display:block;width:56px;height:56px;object-fit:contain"></td><td valign="middle" style="padding-left:14px"><div style="font-size:18px;font-weight:bold;color:#173044;letter-spacing:.2px">Nova Escola Politécnica do Huambo</div><div style="font-size:10px;letter-spacing:2px;color:#176b8b;margin-top:4px">Garantindo um ensino de qualidade no Huambo</div></td></tr></table></td></tr><tr><td style="padding:38px 40px 34px"><div style="font-size:11px;letter-spacing:2px;color:#176b8b;font-weight:bold">RELATÓRIO ESCOLAR</div><h1 style="font-size:26px;line-height:1.25;color:#173044;margin:12px 0 18px">O seu relatório está pronto para leitura</h1><p style="font-size:15px;line-height:1.7;color:#405564;margin:0 0 18px">Caro encarregado de educação,</p><p style="font-size:15px;line-height:1.7;color:#405564;margin:0 0 24px">Temos o prazer de partilhar o relatório escolar de <strong>${safeStudentName}</strong>. A nossa equipa preparou este documento com todo o cuidado para lhe dar uma visão clara da aprendizagem e do progresso do seu educando.</p><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#fff1c2;border-left:4px solid #f3c0bd;margin:0 0 28px"><tr><td style="padding:16px 18px;color:#405564;font-size:14px;line-height:1.6"><strong style="color:#173044">Período avaliado:</strong> ${periodLabel}<br><strong style="color:#173044">Documento:</strong> relatório escolar em anexo</td></tr></table><p style="font-size:15px;line-height:1.7;color:#405564;margin:0 0 24px">Consulte o ficheiro PDF anexado a esta mensagem.</p><p style="font-size:15px;line-height:1.7;color:#405564;margin:0">Com os melhores cumprimentos,<br><strong>Nova Escola Politécnica do Huambo</strong></p></td></tr><tr><td style="background:#173044;padding:18px 40px;color:#d9edf3;font-size:11px;line-height:1.5">Este é um envio automático. Para esclarecimentos, contacte a escola.</td></tr></table></td></tr></table></body></html>`,
        ...getReportEmailOverride({ logoUrl, schoolName: schoolContext.school.name, reportUrl: "relatorio.pdf", studentName: recipient.studentName, firstName: recipient.firstName, periodLabel, documentTitle: reportTitle, isBulletin: reportType === ReportDeliveryType.TRIMESTER_BULLETIN, emailTemplate: schoolContext.school.reportEmailTemplate }),
        attachments: recipient.pdfBuffer ? [{ content: recipient.pdfBuffer, filename: `${reportType === ReportDeliveryType.TRIMESTER_BULLETIN ? `boletim-${bulletinTrimester?.toLowerCase()}` : "relatorio"}-${safeFileName(recipient.studentName)}.pdf` }] : undefined,
      });

      if (!result.error) {
        sent += 1;
        await saveDelivery({ turmaId: recipient.turmaId, studentId: recipient.studentId, recipientName: recipient.recipientName, recipientEmail: recipient.email, reportUrl: "attached", providerEmailId: result.data?.id, status: "SENT" });
        results.push({ email: recipient.email, studentName: recipient.studentName, success: true });
      } else {
        await saveDelivery({ turmaId: recipient.turmaId, studentId: recipient.studentId, recipientName: recipient.recipientName, recipientEmail: recipient.email, reportUrl: "attached", status: "FAILED", error: result.error.message });
        results.push({ email: recipient.email, studentName: recipient.studentName, success: false, error: result.error.message });
      }
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : "Erro desconhecido";
        await saveDelivery({ turmaId: recipient.turmaId, studentId: recipient.studentId, recipientName: recipient.recipientName, recipientEmail: recipient.email, reportUrl: "attached", status: "FAILED", error: errorMessage });
        results.push({ email: recipient.email, studentName: recipient.studentName, success: false, error: errorMessage });
      }
    }

    const failed = results.filter((result) => !result.success).length;
    return NextResponse.json({ success: failed === 0 && skippedStudents.length === 0, sent, noticesSent, noticesFailed, failed, total: recipients.length + noticePreparationFailures.length, alreadySentBulletins, skippedStudents, successRate: results.length ? Math.round(((sent + noticesSent) / results.length) * 100) : 0, results });
  } catch (error) {
    console.error("Admin report dispatch error:", error);
    if (error instanceof PautaSignatureStampError) return NextResponse.json({ error: error.message }, { status: 502 });
    return NextResponse.json({ error: "Não foi possível enviar os relatórios." }, { status: 500 });
  }
}
