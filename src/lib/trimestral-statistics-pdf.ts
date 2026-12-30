import { jsPDF } from "jspdf";
import QRCode from "qrcode";
import type { TrimesterSubjectStatistic } from "@/lib/trimestral-statistics";

export type StatisticsPaperSize = "a2" | "a3" | "a4";
export type StatisticsPdfData = {
  schoolName: string;
  logoDataUrl?: string | null;
  qrTarget?: string | null;
  turmaName: string;
  academicYear: string;
  trimester: string;
  classe: number | null;
  gradeScale: number;
  activeStudentCount: number;
  assessedStudentCount: number;
  assessedMarkCount: number;
  classAverage: number | null;
  positiveCount: number;
  negativeCount: number;
  negativeRate?: number | null;
  leastPerformingSubject: TrimesterSubjectStatistic | null;
  subjects: TrimesterSubjectStatistic[];
  topStudents: Array<{ id: string; name: string; average: number; assessedCount: number }>;
  paperSize: StatisticsPaperSize;
};

const ink = [102, 68, 55] as const;
const paper = [246, 229, 219] as const;
const terra = [181, 132, 112] as const;
const orange = [205, 126, 40] as const;
const positive = [57, 117, 93] as const;
const negative = [176, 52, 48] as const;
const muted = [111, 92, 82] as const;
const white = [255, 253, 250] as const;

function formatNumber(value: number | null | undefined) {
  return value == null ? "—" : new Intl.NumberFormat("pt-AO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
}

export async function generateTrimestralStatisticsPdf(input: StatisticsPdfData) {
  const pdf = new jsPDF({ unit: "mm", format: input.paperSize, orientation: "landscape", compress: true });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = pageWidth < 320 ? 12 : 18;
  const qrData = input.qrTarget ? await QRCode.toDataURL(input.qrTarget, { errorCorrectionLevel: "M", margin: 1, width: 220, type: "image/png" }).catch(() => null) : null;
  const logoFormat = input.logoDataUrl?.startsWith("data:image/jpeg") ? "JPEG" : "PNG";
  let pageNumber = 0;

  function background() {
    pdf.setFillColor(...paper);
    pdf.rect(0, 0, pageWidth, pageHeight, "F");
    // Peach halftone accents echo the school's familiar orange report template.
    for (let row = 0; row < 7; row += 1) {
      const y = 11 + row * 2.4;
      for (let col = 0; col < 14; col += 1) {
        pdf.setFillColor(245, Math.max(175, 215 - row * 4), Math.max(155, 194 - row * 4));
        pdf.circle(pageWidth - margin - 32 + col * 2.25 + (row % 2 ? 1 : 0), y, 0.18 + ((row + col) % 3) * 0.04, "F");
      }
    }
    for (let row = 0; row < 18; row += 1) {
      pdf.setFillColor(245, Math.max(185, 215 - row), Math.max(165, 195 - row));
      pdf.circle(5, 48 + row * 7.3, 0.42, "F");
      pdf.circle(pageWidth - 5, 48 + row * 7.3, 0.42, "F");
    }
    pdf.setDrawColor(...terra);
    pdf.setLineWidth(0.35);
    pdf.roundedRect(5, 5, pageWidth - 10, pageHeight - 10, 3, 3, "S");
  }

  function header(section: string) {
    if (pageNumber) pdf.addPage();
    pageNumber += 1;
    background();
    if (input.logoDataUrl) pdf.addImage(input.logoDataUrl, logoFormat, margin, 9, 18, 18, "school-logo", "FAST");
    if (qrData) pdf.addImage(qrData, "PNG", pageWidth - margin - 17, 9, 17, 17, "school-website-qr", "FAST");
    const titleX = input.logoDataUrl ? margin + 23 : margin;
    const titleWidth = pageWidth - titleX - margin - (qrData ? 22 : 0);
    pdf.setTextColor(...ink);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(12);
    pdf.text(pdf.splitTextToSize(input.schoolName, titleWidth)[0] ?? input.schoolName, titleX, 14);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(7.5);
    pdf.setTextColor(...muted);
    pdf.text(`${input.turmaName} · ${input.classe ? `${input.classe}.ª classe` : "classes variadas"} · ${input.academicYear}`, titleX, 19);
    pdf.setFont("helvetica", "bold");
    pdf.setTextColor(...ink);
    pdf.setFontSize(14);
    pdf.text("ESTATÍSTICAS TRIMESTRAIS", pageWidth / 2, 34, { align: "center" });
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8);
    pdf.setTextColor(...muted);
    pdf.text(`${input.trimester} trimestre · ${section}`, pageWidth / 2, 39, { align: "center" });
    pdf.setDrawColor(...terra);
    pdf.setLineWidth(0.8);
    pdf.line(margin, 44, pageWidth - margin, 44);
  }

  function footer() {
    pdf.setDrawColor(...terra);
    pdf.setLineWidth(0.3);
    pdf.line(margin, pageHeight - 13, pageWidth - margin, pageHeight - 13);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(7);
    pdf.setTextColor(...muted);
    pdf.text(`${input.schoolName} · ${input.turmaName}`, margin, pageHeight - 8);
    pdf.text(`Página ${pageNumber}`, pageWidth - margin, pageHeight - 8, { align: "right" });
  }

  function card(x: number, y: number, width: number, label: string, value: string, detail: string) {
    pdf.setFillColor(...white);
    pdf.setDrawColor(225, 190, 169);
    pdf.roundedRect(x, y, width, 23, 2.5, 2.5, "FD");
    pdf.setFillColor(...orange);
    pdf.roundedRect(x, y, 1.4, 23, 0.6, 0.6, "F");
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(7);
    pdf.setTextColor(...muted);
    pdf.text(label, x + 4, y + 6);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(12);
    pdf.setTextColor(...ink);
    pdf.text(value, x + 4, y + 13.5);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(6.5);
    pdf.setTextColor(...muted);
    pdf.text(detail, x + 4, y + 19);
  }

  function sectionHeading(title: string, subtitle: string, x: number, y: number) {
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(9);
    pdf.setTextColor(...ink);
    pdf.text(title, x, y);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(6.8);
    pdf.setTextColor(...muted);
    pdf.text(subtitle, x, y + 4.5);
  }

  const contentWidth = pageWidth - margin * 2;
  const metricGap = 3;
  const metricWidth = (contentWidth - metricGap * 3) / 4;
  header("visão geral");
  const least = input.leastPerformingSubject;
  const passMark = input.gradeScale / 2;
  const negativeRate = input.negativeRate ?? (input.assessedMarkCount ? input.negativeCount / input.assessedMarkCount * 100 : null);
  const topPositive = Math.max(0, ...input.subjects.map(({ positiveCount }) => positiveCount));
  const kpis = [
    ["Média da turma", formatNumber(input.classAverage), `${input.assessedMarkCount} MT calculáveis`],
    ["Alunos avaliados", `${input.assessedStudentCount} / ${input.activeStudentCount}`, "com pelo menos uma MT"],
    ["Positivas · Negativas", `${input.positiveCount} · ${input.negativeCount}`, `MT ≥ ${passMark} · MT < ${passMark}${negativeRate === null ? "" : ` · ${negativeRate.toFixed(1)}% negativas`}`],
    ["Menor média", least ? formatNumber(least.average) : "—", least?.subject ?? "sem MT disponível"],
  ] as const;
  kpis.forEach(([label, value, detail], index) => card(margin + index * (metricWidth + metricGap), 49, metricWidth, label, value, detail));

  const subjectChartX = margin;
  const subjectChartY = 82;
  sectionHeading("Positivas e negativas por disciplina", "Cada barra compara classificações MT disponíveis; valores em falta não entram na contagem.", subjectChartX, subjectChartY);
  const chartTop = subjectChartY + 13;
  const rowsPerPage = Math.max(5, Math.floor((pageHeight - chartTop - 25) / 14));
  const subjectPages = Math.max(1, Math.ceil(input.subjects.length / rowsPerPage));
  const barX = margin + Math.min(contentWidth * 0.48, 105);
  const barMaxWidth = contentWidth - (barX - margin) - 48;

  function drawSubjectRows(subjects: TrimesterSubjectStatistic[]) {
    subjects.forEach((subject, index) => {
      const y = chartTop + index * 14;
      pdf.setFillColor(index % 2 ? 255 : 252, index % 2 ? 249 : 242, index % 2 ? 245 : 233);
      pdf.roundedRect(margin, y - 4.5, contentWidth, 12, 1.5, 1.5, "F");
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(7.2);
      pdf.setTextColor(...ink);
      const subjectName = pdf.splitTextToSize(subject.subject, barX - margin - 6)[0] ?? subject.subject;
      pdf.text(subjectName, margin + 2, y);
      const halfHeight = 2.4;
      const scale = Math.max(1, topPositive, ...input.subjects.map(({ negativeCount }) => negativeCount));
      const positiveWidth = subject.positiveCount / scale * barMaxWidth;
      const negativeWidth = subject.negativeCount / scale * barMaxWidth;
      pdf.setFillColor(225, 214, 205);
      pdf.roundedRect(barX, y - 3.2, barMaxWidth, halfHeight, 1, 1, "F");
      pdf.setFillColor(...positive);
      if (positiveWidth > 0) pdf.roundedRect(barX, y - 3.2, positiveWidth, halfHeight, 1, 1, "F");
      pdf.setFillColor(225, 214, 205);
      pdf.roundedRect(barX, y + 0.3, barMaxWidth, halfHeight, 1, 1, "F");
      pdf.setFillColor(...negative);
      if (negativeWidth > 0) pdf.roundedRect(barX, y + 0.3, negativeWidth, halfHeight, 1, 1, "F");
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(6.8);
      pdf.setTextColor(...muted);
      pdf.text(`${subject.positiveCount}+`, barX + barMaxWidth + 2, y - 1.1);
      pdf.text(`${subject.negativeCount}−`, barX + barMaxWidth + 2, y + 3.8);
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(7);
      pdf.setTextColor(...ink);
      pdf.text(`${formatNumber(subject.average)} · ${subject.assessedCount}/${input.activeStudentCount}`, pageWidth - margin - 1, y + 1, { align: "right" });
    });
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(6.5);
    pdf.setTextColor(...positive);
    pdf.text("Positivas", barX, pageHeight - 19);
    pdf.setTextColor(...negative);
    pdf.text("Negativas", barX + 28, pageHeight - 19);
    pdf.setTextColor(...muted);
    pdf.text("Média MT · avaliados/ativos", pageWidth - margin, pageHeight - 19, { align: "right" });
  }

  drawSubjectRows(input.subjects.slice(0, rowsPerPage));
  footer();
  for (let pageIndex = 1; pageIndex < subjectPages; pageIndex += 1) {
    header("positivas e negativas · continuação");
    drawSubjectRows(input.subjects.slice(pageIndex * rowsPerPage, (pageIndex + 1) * rowsPerPage));
    footer();
  }

  header("classificação dos alunos");
  sectionHeading("Top 5 alunos", "Ordenado pela média das MT disponíveis; cada aluno é comparado apenas nas disciplinas com nota.", margin, 58);
  if (!input.topStudents.length) {
    pdf.setFillColor(...white);
    pdf.setDrawColor(225, 190, 169);
    pdf.roundedRect(margin, 72, contentWidth, 30, 2, 2, "FD");
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(9);
    pdf.setTextColor(...muted);
    pdf.text("Não existem alunos com MT calculável para classificar neste trimestre.", pageWidth / 2, 89, { align: "center" });
  } else {
    const nameX = margin + 20;
    const barStartX = margin + Math.min(contentWidth * 0.46, 118);
    const barWidth = contentWidth - (barStartX - margin) - 34;
    const maxRows = Math.max(1, Math.floor((pageHeight - 88) / 20));
    input.topStudents.forEach((student, index) => {
      const y = 76 + index * 20;
      pdf.setFillColor(index % 2 ? 255 : 252, index % 2 ? 249 : 242, index % 2 ? 245 : 233);
      pdf.roundedRect(margin, y - 8, contentWidth, 16, 2, 2, "F");
      pdf.setFillColor(...orange);
      pdf.circle(margin + 7, y, 4, "F");
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(7);
      pdf.setTextColor(255, 255, 255);
      pdf.text(String(index + 1), margin + 7, y + 2.4, { align: "center" });
      pdf.setTextColor(...ink);
      pdf.setFontSize(8);
      pdf.text(pdf.splitTextToSize(student.name, barStartX - nameX - 4)[0] ?? student.name, nameX, y + 1);
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(6.8);
      pdf.setTextColor(...muted);
      pdf.text(`${student.assessedCount} disciplina(s)`, nameX, y + 5.5);
      pdf.setFillColor(225, 214, 205);
      pdf.roundedRect(barStartX, y - 2.2, barWidth, 4.4, 1.5, 1.5, "F");
      pdf.setFillColor(...orange);
      pdf.roundedRect(barStartX, y - 2.2, barWidth * Math.max(0, Math.min(20, student.average)) / 20, 4.4, 1.5, 1.5, "F");
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(8);
      pdf.setTextColor(...ink);
      pdf.text(formatNumber(student.average), pageWidth - margin, y + 1, { align: "right" });
    });
    if (input.topStudents.length > maxRows) {
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(6.5);
      pdf.setTextColor(...muted);
      pdf.text("Ajuste o formato do papel para mostrar todos os alunos no mesmo quadro.", margin, pageHeight - 19);
    }
  }
  footer();
  return pdf;
}
