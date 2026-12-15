import { jsPDF } from "jspdf";
import type { PautaPaperSize, PautaComponente } from "@/lib/pauta-export";
import { calcularMAC, calcularMACComAC2, calcularMACMaisRecenteAC1, calcularMT, calcularMT3, type AvaliacaoTrimestral, type ClassePauta } from "@/lib/pauta-calculator";
import type { BoletimTrimester } from "@/lib/trimester-periods";

export { getBulletinTrimesterForReportMonth, trimesterCalendarBounds } from "@/lib/trimester-periods";
export type { BoletimTrimester } from "@/lib/trimester-periods";

export type BoletimGrade = { disciplina: string; componente: PautaComponente; mac: number | null; npp?: number | null; ac2?: number | null; npt: number | null; mt: number | null };
export type BoletimAbsence = { dia: Date | string; subject: string; tempo: string; faultType: string; justified: boolean };
export type BoletimStudent = { name: string; active: boolean; grades: BoletimGrade[]; absences: BoletimAbsence[] };
export type TrimesterBulletinData = {
  schoolName: string;
  schoolAddress?: string | null;
  academicYear: string;
  turmaName: string;
  curso: string;
  classe: number;
  educationType: "ENSINO_GERAL" | "ENSINO_TECNICO" | null;
  gradeScale: number;
  trimester: BoletimTrimester;
  start: Date;
  end: Date;
  paperSize: PautaPaperSize;
  disciplinas: Array<{ disciplina: string; componente: PautaComponente }>;
  students: BoletimStudent[];
};

export type BulletinSourceGrade = { subject: string; value: number; term: string; assessmentType: string | null; trimester: BoletimTrimester | null; createdAt: Date };

export function calculateStudentBulletinGrades(input: {
  grades: BulletinSourceGrade[];
  academicYear: string;
  trimester: BoletimTrimester;
  educationType: "ENSINO_GERAL" | "ENSINO_TECNICO" | null;
  classe: ClassePauta;
  disciplines: Array<{ disciplina: string; componente: PautaComponente; temExameFinal: boolean }>;
}): BoletimGrade[] {
  const { grades, academicYear, trimester, educationType, classe, disciplines } = input;
  const ac1 = (subject: string, selected: BoletimTrimester) => calcularMACMaisRecenteAC1(
    grades.filter((grade) => grade.subject === subject).map((grade) => ({ term: grade.term, value: grade.value, assessmentType: grade.assessmentType })),
    academicYear,
    selected,
  );
  const ac2 = (subject: string, selected: BoletimTrimester) => grades
    .filter((grade) => grade.subject === subject && grade.assessmentType === "AC2" && grade.trimester === selected)
    .sort((first, second) => second.createdAt.getTime() - first.createdAt.getTime())[0]?.value ?? null;
  const npp = (subject: string, selected: BoletimTrimester) => calcularMAC(grades.filter((grade) => grade.subject === subject && grade.assessmentType === "NPP" && grade.trimester === selected).map((grade) => grade.value));
  const npt = (subject: string, selected: BoletimTrimester) => grades
    .filter((grade) => grade.subject === subject && grade.assessmentType === "NPT" && grade.trimester === selected)
    .sort((first, second) => second.createdAt.getTime() - first.createdAt.getTime())[0]?.value ?? null;
  const assessmentsBySubject = new Map<string, { ac1: Record<BoletimTrimester, number | null>; ac2: Record<BoletimTrimester, number | null>; values: AvaliacaoTrimestral }>();
  for (const discipline of disciplines) {
    const firstAc1 = { I: ac1(discipline.disciplina, "I"), II: ac1(discipline.disciplina, "II"), III: ac1(discipline.disciplina, "III") };
    const secondAc = { I: ac2(discipline.disciplina, "I"), II: ac2(discipline.disciplina, "II"), III: ac2(discipline.disciplina, "III") };
    const mac = (selected: BoletimTrimester) => educationType === "ENSINO_GERAL" ? calcularMACComAC2(firstAc1[selected], secondAc[selected]) : firstAc1[selected];
    assessmentsBySubject.set(discipline.disciplina, {
      ac1: firstAc1,
      ac2: secondAc,
      values: {
        mac1: mac("I"), npt1: npt(discipline.disciplina, "I"),
        mac2: mac("II"), npt2: npt(discipline.disciplina, "II"),
        mac3: mac("III"), npt3: npt(discipline.disciplina, "III"),
      },
    });
  }
  return disciplines.map((discipline) => {
    const source = assessmentsBySubject.get(discipline.disciplina)!;
    const trimesterNumber = trimester === "I" ? "1" : trimester === "II" ? "2" : "3";
    const values = source.values;
    const trimesterMT = trimester === "I" ? calcularMT(values.mac1, values.npt1)
      : trimester === "II" ? calcularMT(values.mac2, values.npt2)
        : calcularMT3({ ...values, classe, temExameFinal: discipline.temExameFinal, usarNPT3: educationType === "ENSINO_GERAL" });
    const base = {
      disciplina: discipline.disciplina,
      componente: discipline.componente,
      mac: values[`mac${trimesterNumber}` as "mac1" | "mac2" | "mac3"],
      npt: values[`npt${trimesterNumber}` as "npt1" | "npt2" | "npt3"],
      mt: trimesterMT,
      ac1: source.ac1[trimester],
      ac2: source.ac2[trimester],
    };
    return educationType === "ENSINO_GERAL" ? base : { ...base, npp: npp(discipline.disciplina, trimester) };
  });
}

const pageSizes: Record<PautaPaperSize, "a2" | "a3" | "a4"> = { a2: "a2", a3: "a3", a4: "a4" };
const monthsForTrimester = (trimester: BoletimTrimester) => trimester === "I" ? [8, 9, 10] : trimester === "II" ? [0, 1, 2] : [3, 4, 5];
const dateLabel = (date: Date | string) => new Intl.DateTimeFormat("pt-AO", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" }).format(new Date(date));
const gradeText = (value: number | null | undefined) => value == null ? "—" : new Intl.NumberFormat("pt-AO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
const ink: [number, number, number] = [102, 68, 55];
const terracotta: [number, number, number] = [181, 132, 112];
const paper: [number, number, number] = [246, 229, 219];
const red: [number, number, number] = [176, 52, 48];
const orange: [number, number, number] = [205, 126, 40];
const green: [number, number, number] = [57, 117, 93];
const componentOrder: PautaComponente[] = ["SOCIOCULTURAL", "CIENTIFICA", "TECNICA_PRATICA"];

function markColor(value: number | null, scale: number): [number, number, number] {
  if (value == null) return ink;
  if (value < scale * 0.5) return red;
  if (value < scale * 0.7) return orange;
  return green;
}

function drawHeader(pdf: jsPDF, data: TrimesterBulletinData, title: string, pageNumber: number, totalPages: number) {
  const width = pdf.internal.pageSize.getWidth();
  const height = pdf.internal.pageSize.getHeight();
  pdf.setFillColor(255, 252, 248);
  pdf.rect(0, 0, width, height, "F");
  pdf.setFillColor(...paper);
  pdf.roundedRect(9, 7, width - 18, 30, 3, 3, "F");
  pdf.setTextColor(...ink);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(15);
  pdf.text(data.schoolName, 15, 16, { maxWidth: width - 30 });
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(8);
  pdf.text(data.schoolAddress?.trim() || "BOLETIM TRIMESTRAL", 15, 22, { maxWidth: width - 30 });
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(13);
  pdf.text(title, width / 2, 31, { align: "center", maxWidth: width - 35 });
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(8);
  pdf.text(`${data.turmaName} · ${data.classe}.ª classe · ${data.curso} · Ano lectivo ${data.academicYear}`, 15, 43, { maxWidth: width - 30 });
  pdf.setDrawColor(...terracotta);
  pdf.setLineWidth(0.5);
  pdf.line(10, height - 10, width - 10, height - 10);
  pdf.setFontSize(7);
  pdf.text(`${data.schoolName} · ${data.turmaName}`, 12, height - 5);
  pdf.text(`Página ${pageNumber} / ${totalPages}`, width - 12, height - 5, { align: "right" });
}

function cell(pdf: jsPDF, x: number, y: number, width: number, height: number, text: string, options: { fill?: [number, number, number]; color?: [number, number, number]; bold?: boolean; size?: number; align?: "left" | "center" | "right" } = {}) {
  pdf.setDrawColor(224, 207, 197);
  pdf.setLineWidth(0.18);
  pdf.setFillColor(...(options.fill ?? [255, 255, 255]));
  pdf.rect(x, y, width, height, "FD");
  pdf.setTextColor(...(options.color ?? ink));
  pdf.setFont("helvetica", options.bold ? "bold" : "normal");
  pdf.setFontSize(options.size ?? 7);
  const align = options.align ?? "center";
  const textX = align === "left" ? x + 1.5 : align === "right" ? x + width - 1.5 : x + width / 2;
  pdf.text(text, textX, y + height / 2 + 1.1, { align, maxWidth: width - 2.5 });
}

export function generateTrimesterBulletinPdf(data: TrimesterBulletinData): ArrayBuffer {
  const pdf = new jsPDF({ unit: "mm", format: pageSizes[data.paperSize], orientation: "landscape", compress: true });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const subjects = [...data.disciplinas].sort((a, b) => componentOrder.indexOf(a.componente) - componentOrder.indexOf(b.componente) || a.disciplina.localeCompare(b.disciplina, "pt"));
  const trimesterOrdinal = data.trimester === "I" ? "I" : data.trimester === "II" ? "II" : "III";
  const gradeTypeLabel = data.educationType === "ENSINO_GERAL" ? "AC2" : "NPP";
  const subjectWidth = 34;
  const fixedWidth = 55;
  const subjectsPerBand = Math.max(1, Math.floor((pageWidth - 20 - fixedWidth) / subjectWidth));
  const subjectBands = Math.max(1, Math.ceil(subjects.length / subjectsPerBand));
  const studentRowsPerPage = Math.max(5, Math.floor((pageHeight - 78) / 8));
  const gradePages = Math.max(1, Math.ceil(data.students.length / studentRowsPerPage)) * subjectBands;
  const monthIndexes = monthsForTrimester(data.trimester);
  const startYear = Number(data.academicYear.slice(0, 4));
  const monthDates = monthIndexes.map((month) => ({ year: month >= 8 ? startYear : startYear + 1, month }));
  const summaries = data.students.map((student) => {
    const byMonth = monthDates.map(({ year, month }) => {
      const absences = student.absences.filter((absence) => {
        const date = new Date(absence.dia);
        return date.getUTCFullYear() === year && date.getUTCMonth() === month;
      });
      return { total: absences.length, unjustified: absences.filter((absence) => !absence.justified).length, justified: absences.filter((absence) => absence.justified).length };
    });
    return { student, byMonth, total: byMonth.reduce((sum, item) => sum + item.total, 0) };
  });
  const monthSummaryRows = Math.max(1, Math.floor((pageHeight - 75) / 7));
  const attendancePages = Math.max(1, Math.ceil(summaries.length / monthSummaryRows));
  const absenceDetails = data.students.flatMap((student) => student.absences
    .filter((absence) => {
      const date = new Date(absence.dia);
      return date >= data.start && date <= data.end;
    })
    .map((absence) => ({ ...absence, studentName: student.name, active: student.active })))
    .sort((a, b) => new Date(a.dia).getTime() - new Date(b.dia).getTime() || a.studentName.localeCompare(b.studentName, "pt") || a.subject.localeCompare(b.subject, "pt"));
  const detailRowsPerPage = Math.max(1, Math.floor((pageHeight - 76) / 7));
  const detailPages = Math.ceil(absenceDetails.length / detailRowsPerPage);
  const totalPages = gradePages + attendancePages + detailPages;
  let page = 0;
  const headerTop = 49;
  const rowHeight = 7;

  for (let band = 0; band < subjectBands; band += 1) {
    const visible = subjects.slice(band * subjectsPerBand, (band + 1) * subjectsPerBand);
    for (let studentPage = 0; studentPage < Math.max(1, Math.ceil(data.students.length / studentRowsPerPage)); studentPage += 1) {
      if (page > 0) pdf.addPage();
      page += 1;
      drawHeader(pdf, data, `BOLETIM TRIMESTRAL · ${trimesterOrdinal} TRIMESTRE · CLASSIFICAÇÕES`, page, totalPages);
      pdf.setFontSize(7);
      pdf.setTextColor(...ink);
      pdf.text(`${dateLabel(data.start)} a ${dateLabel(data.end)} · ${gradeTypeLabel}: ${data.educationType === "ENSINO_GERAL" ? "segunda avaliação contínua" : "nota parcial prática"}`, 12, headerTop - 2);
      const fixed = [9, 43];
      const markWidth = (pageWidth - 20 - fixed.reduce((sum, value) => sum + value, 0)) / Math.max(1, visible.length * 4);
      const widths = [fixed[0], fixed[1], ...visible.flatMap(() => [markWidth, markWidth, markWidth, markWidth])];
      const labels = ["N.º", "Nome do(a) aluno(a)", ...visible.flatMap(() => ["MAC", gradeTypeLabel, "NPT", "MT"])];
      let x = 10;
      for (let col = 0; col < labels.length; col += 1) {
        cell(pdf, x, headerTop, widths[col], 9, labels[col], { fill: [235, 218, 207], bold: true, size: 6.5 });
        x += widths[col];
      }
      const pageStudents = data.students.slice(studentPage * studentRowsPerPage, (studentPage + 1) * studentRowsPerPage);
      pageStudents.forEach((student, studentIndex) => {
        const y = headerTop + 9 + studentIndex * rowHeight;
        const values: Array<{ text: string; grade?: number | null; left?: boolean }> = [
          { text: String(studentPage * studentRowsPerPage + studentIndex + 1) },
          { text: student.active ? student.name : `${student.name} (Inactivo)`, left: true },
        ];
        visible.forEach((configured) => {
          const grade = student.grades.find((entry) => entry.disciplina === configured.disciplina);
          values.push({ text: gradeText(grade?.mac), grade: grade?.mac }, { text: gradeText(data.educationType === "ENSINO_GERAL" ? grade?.ac2 : grade?.npp), grade: data.educationType === "ENSINO_GERAL" ? grade?.ac2 ?? null : grade?.npp ?? null }, { text: gradeText(grade?.npt), grade: grade?.npt }, { text: gradeText(grade?.mt), grade: grade?.mt });
        });
        x = 10;
        values.forEach((item, col) => {
          cell(pdf, x, y, widths[col], rowHeight, item.text, { color: item.grade === undefined ? ink : markColor(item.grade, data.gradeScale), bold: item.grade !== undefined, size: col === 1 ? 6.2 : 7, align: item.left ? "left" : "center" });
          x += widths[col];
        });
      });
      pdf.setFontSize(6);
      pdf.setTextColor(...ink);
      pdf.text(`Disciplinas ${band * subjectsPerBand + 1}–${Math.min(subjects.length, (band + 1) * subjectsPerBand)} de ${subjects.length} · MAC: média de AC1 e AC2 no Ensino Geral; AC1 do período no Ensino Técnico. MT = (MAC + NPT) / 2, excepto regra de exame do Ensino Técnico.`, 12, pageHeight - 15, { maxWidth: pageWidth - 24 });
    }
  }

  for (let pageIndex = 0; pageIndex < attendancePages; pageIndex += 1) {
    if (page > 0) pdf.addPage();
    page += 1;
    drawHeader(pdf, data, `BOLETIM TRIMESTRAL · ${trimesterOrdinal} TRIMESTRE · RESUMO DE FALTAS`, page, totalPages);
    pdf.setFontSize(7);
    pdf.setTextColor(...ink);
    pdf.text(`Faltas por mês no trimestre · Total = justificadas + injustificadas · Período: ${dateLabel(data.start)} a ${dateLabel(data.end)}`, 12, 47);
    const studentWidth = 42;
    const totalWidth = 18;
    const monthValueWidth = (pageWidth - 20 - studentWidth - totalWidth) / 9;
    const widths = [studentWidth, ...Array(9).fill(monthValueWidth), totalWidth];
    const monthShortLabels = monthDates.map(({ year, month }) => new Intl.DateTimeFormat("pt-AO", { month: "short", timeZone: "UTC" }).format(new Date(Date.UTC(year, month, 1))));
    const headings = ["Aluno(a)", ...monthShortLabels.flatMap((month) => [`${month} T`, `${month} J`, `${month} I`]), "Total"];
    let x = 10;
    let col = 0;
    headings.forEach((heading) => {
      const width = widths[col++];
      cell(pdf, x, 51, width, 10, heading, { fill: [235, 218, 207], bold: true, size: 6 });
      x += width;
    });
    const entries = summaries.slice(pageIndex * monthSummaryRows, (pageIndex + 1) * monthSummaryRows);
    entries.forEach(({ student, byMonth, total }, row) => {
      const y = 61 + row * 7;
      const values = [student.active ? student.name : `${student.name} (Inactivo)`, ...byMonth.flatMap((item) => [String(item.total), String(item.justified), String(item.unjustified)]), String(total)];
      x = 10;
      values.forEach((value, index) => {
        cell(pdf, x, y, widths[index], 7, value, { fill: row % 2 ? [255, 249, 244] : [255, 255, 255], bold: index > 0, color: index > 0 && value !== "0" ? ((index - 1) % 3 === 2 ? red : ink) : ink, size: index === 0 ? 6.2 : 6, align: index === 0 ? "left" : "center" });
        x += widths[index];
      });
    });
  }

  for (let offset = 0; offset < absenceDetails.length; offset += detailRowsPerPage) {
    if (page > 0) pdf.addPage();
    page += 1;
    drawHeader(pdf, data, `BOLETIM TRIMESTRAL · ${trimesterOrdinal} TRIMESTRE · DETALHE DAS FALTAS`, page, totalPages);
    const headings = ["Data", "Aluno(a)", "Disciplina", "Tempo", "Tipo", "Justificação"];
    const widths = [25, 55, 55, 40, 45, 50];
    let x = 10;
    headings.forEach((heading, index) => {
      cell(pdf, x, 50, widths[index], 9, heading, { fill: [235, 218, 207], bold: true, size: 7 });
      x += widths[index];
    });
    absenceDetails.slice(offset, offset + detailRowsPerPage).forEach((absence, row) => {
      const y = 59 + row * 7;
      const values = [dateLabel(absence.dia), absence.active ? absence.studentName : `${absence.studentName} (Inactivo)`, absence.subject, absence.tempo, absence.faultType.replaceAll("_", " "), absence.justified ? "Justificada" : "Injustificada"];
      x = 10;
      values.forEach((value, index) => {
        cell(pdf, x, y, widths[index], 7, value, { fill: row % 2 ? [255, 249, 244] : [255, 255, 255], color: index === 5 && !absence.justified ? red : ink, bold: index === 5, size: 6.5, align: index === 1 || index === 2 ? "left" : "center" });
        x += widths[index];
      });
    });
  }
  return pdf.output("arraybuffer");
}

