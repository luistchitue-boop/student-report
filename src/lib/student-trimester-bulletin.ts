import { jsPDF } from "jspdf";
import { monthlyGradeColor } from "@/lib/monthly-grade-color";
import type { BoletimAbsence, BoletimGrade } from "@/lib/trimester-bulletin";
import type { BoletimTrimester } from "@/lib/trimester-periods";

type PdfImage = { data: string; format: "PNG" | "JPEG" };

export type StudentTrimesterBulletinData = {
  schoolName: string;
  schoolAddress?: string | null;
  schoolWebsite?: string | null;
  studentName: string;
  turmaName: string;
  academicYear: string;
  trimester: BoletimTrimester;
  start: Date;
  end: Date;
  educationType: "ENSINO_GERAL" | "ENSINO_TECNICO" | null;
  gradeScale: number;
  grades: BoletimGrade[];
  absences: BoletimAbsence[];
  weeklyObservations?: Array<{ weekStart: Date | string; weekEnd: Date | string; teacherObservation: string | null }>;
  councilNote?: string | null;
  behavior?: string | null;
  teacherName?: string | null;
  teacherPhone?: string | null;
  logo?: PdfImage | null;
  avatar?: PdfImage | null;
  qrCode?: PdfImage | null;
  signatureStamp?: PdfImage & { width: number; height: number } | null;
};

const ink = [102, 68, 55] as const;
const paper = [246, 229, 219] as const;
const terra = [181, 132, 112] as const;
const day = (date: Date | string) => new Intl.DateTimeFormat("pt-AO", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" }).format(new Date(date));
const mark = (value: number | null | undefined) => value == null ? "—" : value.toFixed(2).padStart(5, "0");

/** A private, portrait bulletin matching the monthly report's student-focused layout. */
export function generateStudentTrimesterBulletinPdf(data: StudentTrimesterBulletinData): ArrayBuffer {
  const doc = new jsPDF({ unit: "pt", format: "a4", compress: true });
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  const margin = 40;
  const contentWidth = width - margin * 2;
  let page = 0;
  let y = 0;
  let tableRowIndex = 0;
  let currentTable: { labels: string[]; widths: number[] } | null = null;

  function header() {
    if (page) doc.addPage();
    page++;
    doc.setFillColor(...paper);
    doc.rect(0, 0, width, height, "F");
    // Keep the decorative halftone in the margins, away from report content.
    for (let row = 0; row < 12; row++) {
      doc.setFillColor(250 - row, 226 - row * 2, 211 - row * 3);
      const offset = row % 2 ? 5 : 0;
      for (let x = 12 + offset; x < width - 10; x += 10) doc.circle(x, height - 94 + row * 7.5, 0.55 + row * 0.07, "F");
    }
    for (let row = 0; row < 22; row++) {
      doc.setFillColor(245, 215 - row, 199 - row);
      for (const x of [12, 24, width - 24, width - 12]) {
        doc.circle(x, 105 + row * 11, 0.65 + (row % 4) * 0.12, "F");
      }
    }
    if (data.logo) doc.addImage(data.logo.data, data.logo.format, margin, 20, 50, 50);
    if (data.qrCode) doc.addImage(data.qrCode.data, data.qrCode.format, width - margin - 50, 20, 50, 50);
    doc.setTextColor(...ink);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text(data.schoolName.toLocaleUpperCase(), 100, 42, { maxWidth: width - 220 });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    if (data.schoolAddress) doc.text(data.schoolAddress, 100, 55, { maxWidth: width - 220 });
    if (data.schoolWebsite) doc.text(data.schoolWebsite, 100, 67, { maxWidth: width - 220 });
    doc.setDrawColor(225, 172, 149);
    doc.setLineWidth(2);
    doc.line(0, 90, 40, 80);
    doc.line(width - 42, 0, width, 24);
    doc.setFont("times", "bold");
    doc.setFontSize(22);
    doc.text("BOLETIM TRIMESTRAL", width / 2, 112, { align: "center" });
    doc.setFont("times", "normal");
    doc.setFontSize(11);
    doc.text(`${data.trimester} trimestre`, width / 2, 128, { align: "center" });
    y = 150;
    if (page > 1) {
      doc.setTextColor(...ink);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      const nameLines = doc.splitTextToSize(data.studentName, contentWidth - (data.avatar ? 80 : 0)) as string[];
      doc.text(nameLines, margin, 158, { lineHeightFactor: 1.2 });
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      doc.text(`Turma: ${data.turmaName}`, margin, 158 + nameLines.length * 12);
      if (data.avatar) {
        const photoX = width - margin - 28;
        const photoY = 171;
        doc.setFillColor(190, 185, 178);
        doc.circle(photoX, photoY + 2, 29, "F");
        doc.setFillColor(220, 238, 224);
        doc.circle(photoX, photoY, 28, "F");
        doc.addImage(data.avatar.data, data.avatar.format, photoX - 27, photoY - 27, 54, 54);
        doc.setDrawColor(255, 255, 255);
        doc.setLineWidth(2);
        doc.circle(photoX, photoY, 28, "S");
      }
      y = Math.max(212, 158 + nameLines.length * 12 + 22);
    }
  }

  function ensureSpace(required: number) {
    if (y + required <= height - 46) return false;
    header();
    return true;
  }

  function section(title: string, required = 32) {
    ensureSpace(required);
    doc.setTextColor(...ink);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(15);
    doc.text(title, margin, y);
    y += 14;
  }

  function tableHeader(labels: string[], widths: number[]) {
    currentTable = { labels, widths };
    tableRowIndex = 0;
    doc.setFillColor(...terra);
    doc.rect(margin, y, contentWidth, 23, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    let x = margin;
    labels.forEach((label, index) => {
      doc.text(label, index === 0 ? x + 7 : x + widths[index] / 2, y + 15, { align: index === 0 ? "left" : "center", maxWidth: widths[index] - 12 });
      x += widths[index];
    });
    y += 23;
  }

  function tableRow(values: string[], widths: number[], colors?: Array<readonly [number, number, number]>) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    const texts = values.map((value, index) => doc.splitTextToSize(value, widths[index] - 12) as string[]);
    const rowHeight = Math.max(23, Math.max(...texts.map((text) => text.length)) * 11 + 12);
    if (ensureSpace(rowHeight) && currentTable) tableHeader(currentTable.labels, currentTable.widths);
    const fill: readonly [number, number, number] = tableRowIndex % 2 ? [255, 248, 244] : [252, 241, 235];
    doc.setFillColor(...fill);
    doc.rect(margin, y, contentWidth, rowHeight, "F");
    let x = margin;
    texts.forEach((text, index) => {
      doc.setTextColor(...(colors?.[index] ?? ink));
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      doc.text(text, index === 0 ? x + 7 : x + widths[index] / 2, y + 15, { align: index === 0 ? "left" : "center" });
      x += widths[index];
    });
    y += rowHeight;
    tableRowIndex++;
  }

  header();
  if (data.avatar) {
    doc.setFillColor(190, 185, 178);
    doc.circle(85, 185, 39, "F");
    doc.addImage(data.avatar.data, data.avatar.format, 48, 148, 74, 74);
    doc.setDrawColor(255, 255, 255);
    doc.setLineWidth(2.5);
    doc.circle(85, 185, 38, "S");
  }
  doc.setTextColor(...ink);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  const identityX = data.avatar ? 135 : margin;
  doc.text(data.studentName, identityX, 172, { maxWidth: width - margin - identityX });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(11);
  doc.text(`Turma: ${data.turmaName}`, identityX, 190);
  doc.text(`Ano lectivo: ${data.academicYear}`, identityX, 207);
  const absences = data.absences.filter((item) => new Date(item.dia) >= data.start && new Date(item.dia) <= data.end);
  const unjustified = absences.filter((item) => !item.justified).length;
  const metrics = [["DISCIPLINAS", String(data.grades.length)], ["FALTAS", String(absences.length)], ["INJUSTIFICADAS", String(unjustified)], ["COMPORTAMENTO", data.behavior?.trim().replace(/^Razoavel$/, "Razoável") || "—"]];
  const cardWidth = (contentWidth - 24) / 4;
  metrics.forEach(([label, value], index) => {
    const x = margin + index * (cardWidth + 8);
    const fill: readonly [number, number, number] = index === 0 ? terra : [255, 248, 242];
    const textColor: readonly [number, number, number] = index === 0 ? [255, 255, 255] : ink;
    doc.setFillColor(...fill);
    doc.roundedRect(x, 245, cardWidth, 58, 12, 12, "F");
    doc.setTextColor(...textColor);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.text(label, x + 8, 262, { maxWidth: cardWidth - 16 });
    doc.setFontSize(index === 3 ? 11 : 20);
    doc.text(value, x + 8, 288, { maxWidth: cardWidth - 16 });
  });

  y = 340;
  const isGeneralEducation = data.educationType === "ENSINO_GERAL";
  const gradeHeaders = ["Disciplina", "MAC", ...(!isGeneralEducation ? ["NPP"] : []), "NPT", "MT"];
  const gradeWidths = [contentWidth - (gradeHeaders.length - 1) * 60, ...Array.from({ length: gradeHeaders.length - 1 }, () => 60)];
  section("Desempenho por disciplina", 60);
  tableHeader(gradeHeaders, gradeWidths);
  for (const grade of data.grades) {
    if (y + 35 > height - 46) { header(); section("Desempenho por disciplina (continuação)"); tableHeader(gradeHeaders, gradeWidths); }
    const values = [grade.mac, ...(!isGeneralEducation ? [grade.npp] : []), grade.npt, grade.mt];
    tableRow([grade.disciplina, ...values.map(mark)], gradeWidths, [ink, ...values.map((value) => value == null ? ink : monthlyGradeColor(value, data.gradeScale))]);
  }
  y += 28;
  section("Como são calculadas as médias", 85);
  const formulaParagraphs = data.educationType === "ENSINO_GERAL" ? [
    "AC1 = média acumulada das avaliações semanais até ao fim do último mês lectivo do trimestre.",
    "MAC = (AC1 + AC2) / 2. A MAC só é calculada quando as duas avaliações estão disponíveis.",
    "MT = (MAC + NPT) / 2. A MT só é calculada quando a MAC e a NPT estão disponíveis.",
  ] : [
    "MAC = média acumulada das avaliações semanais (AC1) até ao fim do último mês lectivo do trimestre.",
    "MT = (MAC + NPP + NPT) / 3. A MT só é calculada quando as três notas estão disponíveis.",
    ...(data.trimester === "III" ? ["Excepção: na 12.ª classe do Ensino Técnico, nas disciplinas com exame final não há NPT3. Nesses casos, MT3 = (MT1 + MT2 + MAC3) / 3."] : []),
  ];
  formulaParagraphs.push("As médias intermédias são apresentadas com duas casas decimais. Os gráficos mensais mostram a média das semanas de cada mês, não o AC1 acumulado.");
  for (const paragraph of formulaParagraphs) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    const lines = doc.splitTextToSize(paragraph, contentWidth - 24) as string[];
    const cardHeight = lines.length * 13 + 14;
    if (y + cardHeight > height - 46) { header(); section("Como são calculadas as médias (continuação)", cardHeight + 20); }
    doc.setFillColor(255, 248, 242);
    doc.roundedRect(margin, y, contentWidth, cardHeight, 7, 7, "F");
    doc.setTextColor(...ink);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.text(lines, margin + 12, y + 13, { lineHeightFactor: 1.4, maxWidth: contentWidth - 24 });
    y += cardHeight + 5;
  }
  if (data.grades.length) {
    y += 28;
    section("Evolução mensal por disciplina", 100);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...ink);
    doc.text("Média das notas semanais de cada mês (AC1); provas trimestrais apresentadas separadamente.", margin, y, { maxWidth: contentWidth });
    y += 20;
    const monthLabels = [0, 1, 2].map((offset) => new Intl.DateTimeFormat("pt-AO", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(data.start.getUTCFullYear(), data.start.getUTCMonth() + offset, 1))));
    const labelWidth = 112;
    const barX = margin + labelWidth;
    const barWidth = contentWidth - labelWidth - 48;
    const barHeight = 9;
    const lineHeight = 19;
    for (const grade of data.grades) {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      const titleLines = doc.splitTextToSize(grade.disciplina, contentWidth - 20) as string[];
      const entries: Array<{ label: string; value: number | null | undefined }> = monthLabels.map((label, index) => ({ label, value: grade.monthlyAc1?.[index] }));
      entries.push({ label: "NPT", value: grade.npt });
      entries.push(data.educationType === "ENSINO_GERAL" ? { label: "AC2", value: grade.ac2 } : { label: "NPP", value: grade.npp });
      const cardHeight = 16 + titleLines.length * 12 + entries.length * lineHeight + 10;
      if (y + cardHeight > height - 46) {
        header();
        section("Evolução mensal por disciplina (continuação)", cardHeight + 20);
      }
      doc.setFillColor(255, 248, 242);
      doc.roundedRect(margin, y, contentWidth, cardHeight, 9, 9, "F");
      doc.setTextColor(...ink);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      doc.text(titleLines, margin + 10, y + 15);
      const entriesY = y + 16 + titleLines.length * 12;
      entries.forEach(({ label, value }, index) => {
        const rowY = entriesY + index * lineHeight;
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8);
        doc.setTextColor(...ink);
        doc.text(label, margin + 10, rowY + 7, { maxWidth: labelWidth - 15 });
        doc.setFillColor(236, 211, 198);
        doc.roundedRect(barX, rowY, barWidth, barHeight, 3, 3, "F");
        if (value != null && Number.isFinite(value) && data.gradeScale > 0) {
          const filledWidth = barWidth * Math.max(0, Math.min(1, value / data.gradeScale));
          if (filledWidth > 0) {
            doc.setFillColor(...monthlyGradeColor(value, data.gradeScale));
            doc.roundedRect(barX, rowY, filledWidth, barHeight, Math.min(3, filledWidth / 2), Math.min(3, filledWidth / 2), "F");
          }
        }
        doc.setFont("helvetica", "bold");
        const valueColor: readonly [number, number, number] = value == null ? ink : monthlyGradeColor(value, data.gradeScale);
        doc.setTextColor(...valueColor);
        doc.text(mark(value), margin + contentWidth - 10, rowY + 7, { align: "right" });
      });
      y += cardHeight + 10;
    }
  }
  y += 28;
  section("Resumo de faltas por mês", 80);
  const absenceWidths = [contentWidth - 3 * 75, 75, 75, 75];
  tableHeader(["Mês", "Total", "Justificadas", "Injustificadas"], absenceWidths);
  const monthStart = new Date(data.start);
  for (let index = 0; index < 3; index++) {
    const year = monthStart.getUTCFullYear();
    const month = monthStart.getUTCMonth() + index;
    const start = new Date(Date.UTC(year, month, 1));
    const end = new Date(Date.UTC(year, month + 1, 1));
    const monthAbsences = absences.filter((absence) => new Date(absence.dia) >= start && new Date(absence.dia) < end);
    const just = monthAbsences.filter((absence) => absence.justified).length;
    const label = new Intl.DateTimeFormat("pt-AO", { month: "long", year: "numeric", timeZone: "UTC" }).format(start);
    if (y + 30 > height - 46) { header(); section("Resumo de faltas por mês (continuação)"); tableHeader(["Mês", "Total", "Justificadas", "Injustificadas"], absenceWidths); }
    tableRow([label, String(monthAbsences.length), String(just), String(monthAbsences.length - just)], absenceWidths);
  }
  y += 28;
  section("Detalhe das faltas", 60);
  const detailWidths = [72, contentWidth - 72 - 95 - 110, 95, 110];
  tableHeader(["Data", "Disciplina", "Tempo", "Estado"], detailWidths);
  for (const absence of [...absences].sort((a, b) => new Date(a.dia).getTime() - new Date(b.dia).getTime())) {
    if (y + 35 > height - 46) { header(); section("Detalhe das faltas (continuação)"); tableHeader(["Data", "Disciplina", "Tempo", "Estado"], detailWidths); }
    tableRow([day(absence.dia), `${absence.subject} · ${absence.faultType.replaceAll("_", " ")}`, absence.tempo, absence.justified ? "Justificada" : "Injustificada"], detailWidths);
  }
  if (!absences.length) tableRow(["Sem faltas registadas.", "", "", ""], detailWidths);

  const observations = (data.weeklyObservations ?? [])
    .filter((observation) => {
      const start = new Date(observation.weekStart);
      return Number.isFinite(start.getTime()) && start >= data.start && start <= data.end && observation.teacherObservation?.trim();
    })
    .sort((a, b) => new Date(a.weekStart).getTime() - new Date(b.weekStart).getTime());
  y += 28;
  section("Observações semanais do coordenador", 65);
  if (!observations.length) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(...ink);
    doc.text("Sem observações semanais registadas no trimestre.", margin, y + 10);
    y += 24;
  }
  for (const observation of observations) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    const lines = doc.splitTextToSize(observation.teacherObservation!.trim(), contentWidth - 28) as string[];
    const interval = `${day(observation.weekStart)} a ${day(observation.weekEnd)}`;
    let offset = 0;
    while (offset < lines.length) {
      if (y + 50 > height - 46) {
        header();
        section("Observações semanais do coordenador (continuação)", 65);
      }
      doc.setTextColor(...ink);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      doc.text(`${interval}${offset ? " (continuação)" : ""}`, margin, y + 11);
      y += 16;
      const lineCount = Math.min(lines.length - offset, Math.max(1, Math.floor((height - 46 - y - 16) / 14)));
      const chunk = lines.slice(offset, offset + lineCount);
      const cardHeight = lineCount * 14 + 12;
      doc.setFillColor(252, 241, 235);
      doc.setDrawColor(225, 172, 149);
      doc.setLineWidth(0.5);
      doc.roundedRect(margin, y, contentWidth, cardHeight, 7, 7, "FD");
      doc.setTextColor(...ink);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(10);
      doc.text(chunk, margin + 14, y + 14, { lineHeightFactor: 1.4, maxWidth: contentWidth - 28 });
      y += cardHeight + 10;
      offset += lineCount;
    }
  }
  const councilNote = data.councilNote?.trim();
  if (councilNote) {
    y += 28;
    section("Notas do conselho", 65);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    const lines = doc.splitTextToSize(councilNote, contentWidth - 28) as string[];
    let offset = 0;
    while (offset < lines.length) {
      if (y + 40 > height - 46) {
        header();
        section("Notas do conselho (continuação)", 65);
      }
      const lineCount = Math.min(lines.length - offset, Math.max(1, Math.floor((height - 46 - y - 16) / 14)));
      const cardHeight = lineCount * 14 + 12;
      doc.setFillColor(252, 241, 235);
      doc.setDrawColor(225, 172, 149);
      doc.setLineWidth(0.5);
      doc.roundedRect(margin, y, contentWidth, cardHeight, 7, 7, "FD");
      doc.setTextColor(...ink);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(10);
      doc.text(lines.slice(offset, offset + lineCount), margin + 14, y + 14, { lineHeightFactor: 1.4, maxWidth: contentWidth - 28 });
      y += cardHeight + 10;
      offset += lineCount;
    }
  }
  if (data.teacherName || data.teacherPhone) {
    y += 28;
    ensureSpace(40);
    doc.setFont("helvetica", "italic");
    doc.setFontSize(10);
    doc.setTextColor(...ink);
    if (data.teacherName) doc.text(data.teacherName, width - margin, y, { align: "right" });
    if (data.teacherPhone) doc.text(data.teacherPhone, width - margin, y + 14, { align: "right" });
    y += 24;
  }
  y += 24;
  ensureSpace(140);
  const signatureCenter = width / 2;
  doc.setTextColor(...ink);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(11);
  doc.text("A Direcção", signatureCenter, y + 12, { align: "center" });
  doc.setDrawColor(...ink);
  doc.setLineWidth(0.7);
  doc.line(signatureCenter - 120, y + 125, signatureCenter + 120, y + 125);
  if (data.signatureStamp && data.signatureStamp.width > 0 && data.signatureStamp.height > 0) {
    const scale = Math.min(240 / data.signatureStamp.width, 108 / data.signatureStamp.height);
    const imageWidth = data.signatureStamp.width * scale;
    const imageHeight = data.signatureStamp.height * scale;
    doc.addImage(data.signatureStamp.data, data.signatureStamp.format, signatureCenter - imageWidth / 2, y + 124 - imageHeight, imageWidth, imageHeight);
  }
  return doc.output("arraybuffer");
}