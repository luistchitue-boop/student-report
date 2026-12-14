import { jsPDF } from "jspdf";
import * as XLSX from "xlsx";
import type { FaseAvaliacao } from "@/lib/pauta-calculator";

export type PautaExportFormat = "pdf" | "xlsx";
export type PautaReportType = "TRIMESTRAL" | "FINAL";
export type PautaPaperSize = "a2" | "a3" | "a4";

export type PautaExportData = {
  schoolName: string;
  turmaName: string;
  academicYear: string;
  curso: string;
  classe: number;
  reportType: PautaReportType;
  trimester: "I" | "II" | "III";
  phase: FaseAvaliacao;
  paperSize: PautaPaperSize;
  students: Array<{
    name: string;
    active: boolean;
    situation: string;
    negativeCount: number;
    cfc: number | null;
    subjects: Array<{ disciplina: string; mac: number | null; npt: number | null; mt: number | null; mfd: number | null }>;
  }>;
};

const phaseLabels: Record<FaseAvaliacao, string> = {
  ANTES_EXAMES: "Antes dos exames",
  APOS_EXAMES_ORDINARIOS: "Após exames ordinários",
  APOS_EXAMES_RECURSO: "Após exames de recurso",
};
const situationLabels: Record<string, string> = {
  TRANSITA: "Transita",
  ADMITIDO_EXAME: "Admitido a exame",
  RECURSO: "Recurso",
  NAO_TRANSITA: "Não transita",
  REPROVADO_FALTAS: "Reprovado por faltas",
  CONCLUIDO: "Concluído",
};

function reportTitle(data: PautaExportData) {
  if (data.reportType === "TRIMESTRAL") return `PAUTA DO ${data.trimester}º TRIMESTRE`;
  return `PAUTA FINAL${data.classe === 12 ? ` · ${phaseLabels[data.phase].toLocaleUpperCase()}` : ""}`;
}

function worksheetRows(data: PautaExportData) {
  const subjects = data.students[0]?.subjects ?? [];
  const headings = data.reportType === "TRIMESTRAL"
    ? ["N.º", "Nome do(a) aluno(a)", ...subjects.flatMap((subject) => [`${subject.disciplina} · MAC${data.trimester}`, `${subject.disciplina} · NPT${data.trimester}`, `${subject.disciplina} · MT${data.trimester}`]), "Situação"]
    : ["N.º", "Nome do(a) aluno(a)", ...subjects.map((subject) => `${subject.disciplina} · MFD`), "Negativas", "Situação", ...(data.classe === 13 ? ["CFC"] : [])];
  const rows = data.students.map((student, index) => {
    const name = student.active ? student.name : `${student.name} (Inactivo)`;
    if (data.reportType === "TRIMESTRAL") {
      return [index + 1, name, ...student.subjects.flatMap((subject) => [subject.mac, subject.npt, subject.mt]), situationLabels[student.situation] ?? student.situation];
    }
    return [index + 1, name, ...student.subjects.map((subject) => subject.mfd), student.negativeCount, situationLabels[student.situation] ?? student.situation, ...(data.classe === 13 ? [student.cfc] : [])];
  });
  return { headings, rows };
}

export function generatePautaXlsx(data: PautaExportData) {
  const workbook = XLSX.utils.book_new();
  const { headings, rows } = worksheetRows(data);
  const sheet = XLSX.utils.aoa_to_sheet([
    ["Escola", data.schoolName],
    ["Ano lectivo", data.academicYear],
    ["Turma", data.turmaName],
    ["Curso", data.curso],
    ["Classe", `${data.classe}.ª`],
    ["Pauta", reportTitle(data)],
    [],
    headings,
    ...rows,
  ]);
  const headerRow = 7;
  const lastRow = headerRow + rows.length;
  sheet["!cols"] = headings.map((heading, index) => ({ wch: index === 0 ? 7 : index === 1 ? 34 : Math.min(24, Math.max(12, heading.length + 2)) }));
  if (rows.length) sheet["!autofilter"] = { ref: XLSX.utils.encode_range({ s: { r: headerRow, c: 0 }, e: { r: lastRow, c: headings.length - 1 } }) };
  XLSX.utils.book_append_sheet(workbook, sheet, data.reportType === "TRIMESTRAL" ? `Trimestre ${data.trimester}` : "Pauta final");
  return XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });
}

export function generatePautaPdf(data: PautaExportData) {
  const pdf = new jsPDF({ unit: "mm", format: data.paperSize, orientation: "landscape", compress: true });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 10;
  const ink = [48, 69, 92] as const;
  const paleBlue = [239, 247, 252] as const;
  const border = [159, 185, 206] as const;
  const red = [225, 165, 165] as const;
  const students = data.students;
  const subjects = students[0]?.subjects ?? [];
  const nameWidth = data.paperSize === "a4" ? 46 : 58;
  const isTrimester = data.reportType === "TRIMESTRAL";
  const trailingWidth = isTrimester ? 34 : (data.classe === 13 ? 54 : 62);
  const subjectWidth = isTrimester ? 34 : 24;
  const availableForSubjects = pageWidth - margin * 2 - nameWidth - trailingWidth;
  const subjectsPerBand = Math.max(1, Math.floor(availableForSubjects / subjectWidth));
  const subjectBands = Math.max(1, Math.ceil(subjects.length / subjectsPerBand));
  const rowsPerPage = data.paperSize === "a4" ? 24 : data.paperSize === "a3" ? 34 : 42;
  const studentPages = Math.max(1, Math.ceil(students.length / rowsPerPage));
  const totalPages = studentPages * subjectBands;
  const title = reportTitle(data);

  function header(pageNumber: number) {
    pdf.setFillColor(...paleBlue);
    pdf.rect(0, 0, pageWidth, pageHeight, "F");
    pdf.setFillColor(233, 209, 147);
    for (let row = 0; row < 3; row += 1) {
      for (let col = 0; col < 14; col += 1) pdf.circle(pageWidth - 37 + col * 2.2, 22 + row * 2.2, 0.18 + ((row * 3 + col * 5) % 4) * 0.05, "F");
    }
    pdf.setTextColor(...ink);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(13);
    pdf.text(data.schoolName, margin, 13, { maxWidth: pageWidth - 80 });
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(7.5);
    pdf.text("PAUTAS ESCOLARES", margin, 19);
    pdf.setFillColor(...red);
    pdf.rect(margin, 24, pageWidth - margin * 2, 0.8, "F");
    pdf.setTextColor(...ink);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(12);
    pdf.text(title, pageWidth / 2, 32, { align: "center", maxWidth: pageWidth - margin * 2 });
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(7.5);
    pdf.text(`Ano lectivo: ${data.academicYear}     Classe: ${data.classe}.ª     Turma: ${data.turmaName}     Curso: ${data.curso}`, margin, 39, { maxWidth: pageWidth - margin * 2 });
    if (data.classe === 12 && data.reportType === "FINAL") pdf.text(`Fase: ${phaseLabels[data.phase]}`, margin, 44);
    pdf.setFillColor(...red);
    pdf.rect(margin, pageHeight - 9, pageWidth - margin * 2, 0.65, "F");
    pdf.setTextColor(...ink);
    pdf.setFontSize(7);
    pdf.text(`${data.schoolName} · ${data.turmaName}`, margin, pageHeight - 4.5);
    pdf.text(`Página ${pageNumber} / ${totalPages}`, pageWidth - margin, pageHeight - 4.5, { align: "right" });
  }

  function drawCell(x: number, y: number, width: number, height: number, fill: boolean) {
    pdf.setDrawColor(...border);
    pdf.setLineWidth(0.18);
    const fillColor: [number, number, number] = fill ? [225, 237, 247] : [255, 255, 255];
    pdf.setFillColor(...fillColor);
    pdf.rect(x, y, width, height, "FD");
  }

  function cellText(text: string, x: number, y: number, width: number, height: number, bold = false, size = 6.5) {
    pdf.setTextColor(...ink);
    pdf.setFont("helvetica", bold ? "bold" : "normal");
    pdf.setFontSize(size);
    pdf.text(text, x + width / 2, y + height / 2 + size * 0.11, { align: "center", maxWidth: width - 1.5 });
  }

  let pageNumber = 0;
  for (let band = 0; band < subjectBands; band += 1) {
    const visibleSubjects = subjects.slice(band * subjectsPerBand, (band + 1) * subjectsPerBand);
    for (let studentPage = 0; studentPage < studentPages; studentPage += 1) {
      if (pageNumber) pdf.addPage();
      pageNumber += 1;
      header(pageNumber);
      const top = data.classe === 12 && data.reportType === "FINAL" ? 49 : 45;
      const rowHeight = data.paperSize === "a4" ? 6.6 : 7.2;
      const widths: number[] = [9, nameWidth];
      if (isTrimester) {
        const columnWidth = (pageWidth - margin * 2 - nameWidth - 9 - 34) / Math.max(1, visibleSubjects.length * 3);
        visibleSubjects.forEach(() => widths.push(columnWidth, columnWidth, columnWidth));
        widths.push(34);
      } else {
        const columnWidth = (pageWidth - margin * 2 - nameWidth - 9 - trailingWidth) / Math.max(1, visibleSubjects.length);
        visibleSubjects.forEach(() => widths.push(columnWidth));
        widths.push(18, data.classe === 13 ? 18 : 44);
        if (data.classe === 13) widths.push(18);
      }
      const headerHeight = 12;
      let x = margin;
      const labels = ["N.º", "Nome do(a) aluno(a)"];
      if (isTrimester) {
        for (const subject of visibleSubjects) labels.push(`${subject.disciplina} MAC`, `${subject.disciplina} NPT`, `${subject.disciplina} MT`);
        labels.push("Situação");
      } else {
        for (const subject of visibleSubjects) labels.push(`${subject.disciplina} MFD`);
        labels.push("Negativas", "Situação");
        if (data.classe === 13) labels.push("CFC");
      }
      for (let col = 0; col < labels.length; col += 1) {
        drawCell(x, top, widths[col], headerHeight, true);
        cellText(labels[col], x, top, widths[col], headerHeight, true, 6.2);
        x += widths[col];
      }
      const pageStudents = students.slice(studentPage * rowsPerPage, (studentPage + 1) * rowsPerPage);
      pageStudents.forEach((student, rowIndex) => {
        const y = top + headerHeight + rowIndex * rowHeight;
        x = margin;
        const displayName = student.active ? student.name : `${student.name} (Inactivo)`;
        const values: string[] = [String(studentPage * rowsPerPage + rowIndex + 1), displayName];
        if (isTrimester) {
          for (const subject of visibleSubjects) {
            const grade = student.subjects.find((entry) => entry.disciplina === subject.disciplina);
            values.push(String(grade?.mac ?? "—"), String(grade?.npt ?? "—"), String(grade?.mt ?? "—"));
          }
          values.push(situationLabels[student.situation] ?? student.situation);
        } else {
          for (const subject of visibleSubjects) values.push(String(student.subjects.find((entry) => entry.disciplina === subject.disciplina)?.mfd ?? "—"));
          values.push(String(student.negativeCount), situationLabels[student.situation] ?? student.situation);
          if (data.classe === 13) values.push(String(student.cfc ?? "—"));
        }
        values.forEach((value, col) => {
          drawCell(x, y, widths[col], rowHeight, false);
          cellText(value, x, y, widths[col], rowHeight, false, col === 1 ? 6.5 : 6.2);
          x += widths[col];
        });
      });
      const pageSubjectStart = band * subjectsPerBand + 1;
      const pageSubjectEnd = Math.min(subjects.length, pageSubjectStart + visibleSubjects.length - 1);
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(6.5);
      pdf.setTextColor(...ink);
      if (subjectBands > 1) pdf.text(`Disciplinas ${pageSubjectStart}–${pageSubjectEnd} de ${subjects.length}`, pageWidth / 2, pageHeight - 13, { align: "center" });
    }
  }
  return pdf.output("arraybuffer");
}
