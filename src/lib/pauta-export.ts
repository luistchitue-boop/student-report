import { jsPDF } from "jspdf";
import * as XLSX from "xlsx-js-style";
import type { FaseAvaliacao } from "@/lib/pauta-calculator";

export type PautaExportFormat = "pdf" | "xlsx";
export type PautaReportType = "TRIMESTRAL" | "FINAL";
export type PautaPaperSize = "a2" | "a3" | "a4";
export type PautaComponente = "SOCIOCULTURAL" | "CIENTIFICA" | "TECNICA_PRATICA";
export type PautaDisciplinaExport = { disciplina: string; componente: PautaComponente };

export type PautaExportData = {
  schoolName: string;
  schoolAddress?: string | null;
  schoolLogo?: string | null;
  schoolQrCode?: string | null;
  turmaName: string;
  academicYear: string;
  curso: string;
  classe: number;
  gradeScale: number;
  educationType?: "ENSINO_GERAL" | "ENSINO_TECNICO" | null;
  reportType: PautaReportType;
  trimester: "I" | "II" | "III";
  phase: FaseAvaliacao;
  paperSize: PautaPaperSize;
  disciplinas?: PautaDisciplinaExport[];
  students: Array<{
    name: string;
    active: boolean;
    situation: string;
    negativeCount: number;
    cfc: number | null;
    comportamento?: string;
    subjects: Array<{ disciplina: string; componente: PautaComponente; mac: number | null; npp?: number | null; ac1?: number | null; ac2?: number | null; npt: number | null; mt: number | null; mfd: number | null }>;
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
const componentOrder: PautaComponente[] = ["SOCIOCULTURAL", "CIENTIFICA", "TECNICA_PRATICA"];
const componentLabels: Record<PautaComponente, string> = {
  SOCIOCULTURAL: "SOCIOCULTURAL",
  CIENTIFICA: "CIENTÍFICA",
  TECNICA_PRATICA: "TÉCNICA-PRÁTICA",
};

function orderedSubjects(data: PautaExportData) {
  const configured = data.disciplinas ?? data.students[0]?.subjects.map(({ disciplina, componente }) => ({ disciplina, componente })) ?? [];
  return [...configured].sort((a, b) => componentOrder.indexOf(a.componente) - componentOrder.indexOf(b.componente) || a.disciplina.localeCompare(b.disciplina, "pt"));
}

function componentSummary(subjects: PautaDisciplinaExport[]) {
  return componentOrder.map((component) => `${componentLabels[component]}: ${subjects.filter((subject) => subject.componente === component).length}`).join(" · ");
}

export function isFailingPautaGrade(value: number | null | undefined, gradeScale: number) {
  return typeof value === "number" && Number.isFinite(value) && value < gradeScale / 2;
}

function reportTitle(data: PautaExportData) {
  if (data.reportType === "TRIMESTRAL") {
    const ordinal = data.trimester === "I" ? "1º" : data.trimester === "II" ? "2º" : "3º";
    return `MAPA DE AVALIAÇÃO — ${ordinal} TRIMESTRE`;
  }
  return `PAUTA FINAL${data.classe === 12 ? ` · ${phaseLabels[data.phase].toLocaleUpperCase()}` : ""}`;
}

function worksheetRows(data: PautaExportData) {
  const subjects = orderedSubjects(data);
  const continuousMark = data.educationType === "ENSINO_GERAL" ? "AC2" : "NPP";
  const componentHeadings = data.reportType === "TRIMESTRAL"
              ? ["N.º ord.", "Nome do(a) aluno(a)", ...subjects.flatMap((subject) => Array(4).fill(componentLabels[subject.componente])), "Comport.", "N.º ord."]
    : [];
  const disciplineHeadings = data.reportType === "TRIMESTRAL"
              ? ["N.º ord.", "Nome do(a) aluno(a)", ...subjects.flatMap((subject) => Array(4).fill(subject.disciplina)), "Comport.", "N.º ord."]
    : [];
  const headings = data.reportType === "TRIMESTRAL"
    ? ["N.º ord.", "Nome do(a) aluno(a)", ...subjects.flatMap(() => ["MAC", continuousMark, "NPT", `MT${data.trimester}`]), "Comport.", "N.º ord."]
    : ["N.º", "Nome do(a) aluno(a)", ...subjects.map((subject) => `${componentLabels[subject.componente]} · ${subject.disciplina} · MFD`), "Negativas", "Situação", ...(data.classe === 13 ? ["CFC"] : [])];
  const rows = data.students.map((student, index) => {
            const name = student.active ? student.name : `${student.name} (Inactivo)`;
    if (data.reportType === "TRIMESTRAL") {
      return [index + 1, name, ...subjects.flatMap((configured) => {
        const subject = student.subjects.find((entry) => entry.disciplina === configured.disciplina);
              return [subject?.mac ?? null, data.educationType === "ENSINO_GERAL" ? subject?.ac2 ?? null : subject?.npp ?? null, subject?.npt ?? null, subject?.mt ?? null];
      }), student.comportamento ?? "", index + 1];
    }
    return [index + 1, name, ...subjects.map((configured) => student.subjects.find((subject) => subject.disciplina === configured.disciplina)?.mfd ?? null), student.negativeCount, situationLabels[student.situation] ?? student.situation, ...(data.classe === 13 ? [student.cfc] : [])];
  });
  return { subjects, componentHeadings, disciplineHeadings, headings, rows };
}

export function generatePautaXlsx(data: PautaExportData) {
  const workbook = XLSX.utils.book_new();
  const continuousMark = data.educationType === "ENSINO_GERAL" ? "AC2" : "NPP";
  const { subjects, componentHeadings, disciplineHeadings, headings, rows } = worksheetRows(data);
  const metadata: unknown[][] = [
    ["Escola", data.schoolName],
    ["Ano lectivo", data.academicYear],
    ["Turma", data.turmaName],
    ["Curso", data.curso],
    ["Classe", `${data.classe}.ª`],
    ["N.º de disciplinas", subjects.length],
    ["Componente curricular", componentSummary(subjects)],
    ["Pauta", reportTitle(data)],
    ...(data.reportType === "TRIMESTRAL" ? [["Estrutura", `N.º ord. | Nome do Aluno | (MAC, ${continuousMark}, NPT, MT por disciplina) | Comport. | N.º ord.`]] : []),
    [],
  ];
  const groupedHeaderRow = metadata.length;
  const secondHeaderRow = groupedHeaderRow + 1;
  const headerRow = data.reportType === "TRIMESTRAL" ? groupedHeaderRow + 2 : groupedHeaderRow;
  const tableRows = data.reportType === "TRIMESTRAL" ? [componentHeadings, disciplineHeadings, headings, ...rows] : [headings, ...rows];
  const sheet = XLSX.utils.aoa_to_sheet([...metadata, ...tableRows]);
  const lastRow = headerRow + rows.length;
  sheet["!cols"] = headings.map((heading, index) => ({ wch: index === 0 ? 7 : index === 1 ? 34 : Math.min(24, Math.max(12, heading.length + 2)) }));
  if (rows.length) sheet["!autofilter"] = { ref: XLSX.utils.encode_range({ s: { r: headerRow, c: 0 }, e: { r: lastRow, c: headings.length - 1 } }) };
  if (data.reportType === "TRIMESTRAL") {
    const merges: XLSX.Range[] = [
      { s: { r: groupedHeaderRow, c: 0 }, e: { r: headerRow, c: 0 } },
      { s: { r: groupedHeaderRow, c: 1 }, e: { r: headerRow, c: 1 } },
    ];
    for (let subjectIndex = 0; subjectIndex < subjects.length; subjectIndex += 1) {
      const start = 2 + subjectIndex * 4;
      merges.push({ s: { r: secondHeaderRow, c: start }, e: { r: secondHeaderRow, c: start + 3 } });
      if (subjectIndex === 0 || subjects[subjectIndex].componente !== subjects[subjectIndex - 1].componente) {
        const endSubject = subjects.findIndex((subject, index) => index > subjectIndex && subject.componente !== subjects[subjectIndex].componente);
        const finalSubjectIndex = endSubject < 0 ? subjects.length - 1 : endSubject - 1;
        merges.push({ s: { r: groupedHeaderRow, c: start }, e: { r: groupedHeaderRow, c: 2 + finalSubjectIndex * 4 + 3 } });
      }
    }
    const trailingStart = headings.length - 2;
    merges.push({ s: { r: groupedHeaderRow, c: trailingStart }, e: { r: headerRow, c: trailingStart } });
    merges.push({ s: { r: groupedHeaderRow, c: trailingStart + 1 }, e: { r: headerRow, c: trailingStart + 1 } });
    sheet["!merges"] = merges;
  }
  const dataStartRow = headerRow + 1;
  const subjectColumnStart = 2;
  for (let studentIndex = 0; studentIndex < data.students.length; studentIndex += 1) {
    const student = data.students[studentIndex];
    const ordered = subjects.map((configured) => student.subjects.find((subject) => subject.disciplina === configured.disciplina));
    ordered.forEach((subject, subjectIndex) => {
      const marks = data.reportType === "TRIMESTRAL"
        ? [subject?.mac, data.educationType === "ENSINO_GERAL" ? subject?.ac2 : subject?.npp, subject?.npt, subject?.mt]
        : [subject?.mfd];
      marks.forEach((mark, markIndex) => {
        if (!isFailingPautaGrade(mark, data.gradeScale)) return;
        const column = subjectColumnStart + (data.reportType === "TRIMESTRAL" ? subjectIndex * 4 + markIndex : subjectIndex);
        const cell = sheet[XLSX.utils.encode_cell({ r: dataStartRow + studentIndex, c: column })];
        if (cell) cell.s = { font: { sz: 14, color: { rgb: "FFFF0000" }, bold: true } };
      });
      marks.forEach((mark, markIndex) => {
        if (typeof mark !== "number" || isFailingPautaGrade(mark, data.gradeScale)) return;
        const column = subjectColumnStart + (data.reportType === "TRIMESTRAL" ? subjectIndex * 4 + markIndex : subjectIndex);
        const cell = sheet[XLSX.utils.encode_cell({ r: dataStartRow + studentIndex, c: column })];
        if (cell) cell.s = { font: { sz: 14, color: { rgb: "FF263445" }, bold: true } };
      });
    });
    if (data.reportType === "FINAL" && data.classe === 13 && isFailingPautaGrade(student.cfc, data.gradeScale)) {
      const cfcColumn = subjectColumnStart + subjects.length + 2;
      const cell = sheet[XLSX.utils.encode_cell({ r: dataStartRow + studentIndex, c: cfcColumn })];
      if (cell) cell.s = { font: { sz: 14, color: { rgb: "FFFF0000" }, bold: true } };
    }
  }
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
  const subjects = orderedSubjects(data);
  const continuousMark = data.educationType === "ENSINO_GERAL" ? "AC2" : "NPP";
  const nameWidth = data.paperSize === "a4" ? 42 : 52;
  const isTrimester = data.reportType === "TRIMESTRAL";
  const behaviorWidth = data.paperSize === "a4" ? 15 : 19;
  const trailingWidth = isTrimester ? behaviorWidth + 18 : (data.classe === 13 ? 54 : 62);
  // Four marks must remain individually legible on A4/A3. Split subjects into
  // additional bands rather than compressing each grade into a tiny column.
  const subjectWidth = isTrimester ? 37 : 24;
  const availableForSubjects = pageWidth - margin * 2 - nameWidth - trailingWidth;
  const subjectsPerBand = Math.max(1, Math.floor(availableForSubjects / subjectWidth));
  const subjectBands = Math.max(1, Math.ceil(subjects.length / subjectsPerBand));
  const rowsPerPage = isTrimester ? data.paperSize === "a4" ? 20 : data.paperSize === "a3" ? 29 : 38 : data.paperSize === "a4" ? 24 : data.paperSize === "a3" ? 34 : 42;
  const studentPages = Math.max(1, Math.ceil(students.length / rowsPerPage));
  const totalPages = studentPages * subjectBands;
  const title = reportTitle(data);
  const formatMark = (value: number | null | undefined) => value == null ? "—" : new Intl.NumberFormat("pt-AO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
  const failingColor = [190, 45, 45] as const;
  const trimesterFinalColor = [25, 82, 150] as const;

  function header(pageNumber: number) {
    pdf.setFillColor(...paleBlue);
    pdf.rect(0, 0, pageWidth, pageHeight, "F");
    pdf.setFillColor(233, 209, 147);
    for (let row = 0; row < 3; row += 1) {
      for (let col = 0; col < 14; col += 1) pdf.circle(pageWidth - 37 + col * 2.2, 22 + row * 2.2, 0.18 + ((row * 3 + col * 5) % 4) * 0.05, "F");
    }
    if (data.schoolLogo) pdf.addImage(data.schoolLogo, data.schoolLogo.startsWith("data:image/jpeg") ? "JPEG" : "PNG", margin, 7, 17, 17, "school-logo", "FAST");
    if (data.schoolQrCode) pdf.addImage(data.schoolQrCode, "PNG", pageWidth - margin - 17, 7, 17, 17, "school-website-qr", "FAST");
    pdf.setTextColor(...ink);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(13);
    const schoolNameX = data.schoolLogo ? margin + 21 : margin;
    const schoolNameWidth = pageWidth - schoolNameX - margin - (data.schoolQrCode ? 22 : 0);
    pdf.text(data.schoolName, schoolNameX, 13, { maxWidth: schoolNameWidth });
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(7.5);
    pdf.text(data.schoolAddress?.trim() || "PAUTAS ESCOLARES", schoolNameX, 19, { maxWidth: schoolNameWidth });
    pdf.setFillColor(...red);
    pdf.rect(margin, 24, pageWidth - margin * 2, 0.8, "F");
    pdf.setTextColor(...ink);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(12);
    pdf.text(title, pageWidth / 2, 32, { align: "center", maxWidth: pageWidth - margin * 2 });
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(7.5);
    pdf.text(`Ano lectivo: ${data.academicYear}     Classe: ${data.classe}.ª     Turma: ${data.turmaName}     Curso: ${data.curso}`, margin, 39, { maxWidth: pageWidth - margin * 2 });
    if (isTrimester) {
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(7);
      pdf.text(`${data.schoolAddress?.split(",")[0] ?? "________________"}, aos ____ de ______________ de ______`, pageWidth - margin, 19, { align: "right", maxWidth: 105 });
      pdf.text("A Direcção: ______________________________", pageWidth - margin, 40, { align: "right", maxWidth: 105 });
    }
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

  function cellText(text: string, x: number, y: number, width: number, height: number, bold = false, size = 6.5, color: readonly [number, number, number] = ink) {
    pdf.setTextColor(...color);
    pdf.setFont("helvetica", bold ? "bold" : "normal");
    const availableWidth = Math.max(1, width - 1.2);
    let fittedSize = size;
    pdf.setFontSize(fittedSize);
    while (fittedSize > 4.5 && pdf.getTextWidth(text) > availableWidth) pdf.setFontSize(fittedSize = Math.max(4.5, fittedSize - 0.5));
    pdf.text(text, x + width / 2, y + height / 2 + fittedSize * 0.11, { align: "center", maxWidth: availableWidth });
  }

  let pageNumber = 0;
  for (let band = 0; band < subjectBands; band += 1) {
    const visibleSubjects = subjects.slice(band * subjectsPerBand, (band + 1) * subjectsPerBand);
    for (let studentPage = 0; studentPage < studentPages; studentPage += 1) {
      if (pageNumber) pdf.addPage();
      pageNumber += 1;
      header(pageNumber);
      const top = isTrimester ? 48 : data.classe === 12 && data.reportType === "FINAL" ? 49 : 45;
      const rowHeight = isTrimester ? 6.5 : data.paperSize === "a4" ? 6.6 : 7.2;
      const widths: number[] = [9, nameWidth];
      if (isTrimester) {
        const fixed = margin * 2 + 9 + nameWidth + behaviorWidth + 9;
        const columnWidth = (pageWidth - fixed) / Math.max(1, visibleSubjects.length * 4);
        visibleSubjects.forEach(() => widths.push(columnWidth, columnWidth, columnWidth, columnWidth));
        widths.push(behaviorWidth, 9);
      } else {
        const columnWidth = (pageWidth - margin * 2 - nameWidth - 9 - trailingWidth) / Math.max(1, visibleSubjects.length);
        visibleSubjects.forEach(() => widths.push(columnWidth));
        widths.push(18, data.classe === 13 ? 18 : 44);
        if (data.classe === 13) widths.push(18);
      }
      const headerHeight = isTrimester ? 21 : 12;
      let x = margin;
      if (isTrimester) {
        const fixedColumns = [0, 1, widths.length - 2, widths.length - 1];
        const fixedLabels = ["N.º ord.", "Nome do(a) aluno(a)", "Comport.", "N.º ord."];
        fixedColumns.forEach((column, index) => {
          const fixedX = margin + widths.slice(0, column).reduce((sum, width) => sum + width, 0);
          drawCell(fixedX, top, widths[column], headerHeight, true);
          cellText(fixedLabels[index], fixedX, top, widths[column], headerHeight, true, 6.2);
        });
        let subjectX = margin + widths[0] + widths[1];
        const subLabels = ["MAC", continuousMark, "NPT", `MT${data.trimester}`];
        for (let subjectIndex = 0; subjectIndex < visibleSubjects.length;) {
          const subject = visibleSubjects[subjectIndex];
          let componentEnd = subjectIndex;
          while (componentEnd + 1 < visibleSubjects.length && visibleSubjects[componentEnd + 1].componente === subject.componente) componentEnd += 1;
          const componentStartColumn = 2 + subjectIndex * 4;
          const componentEndColumn = 2 + componentEnd * 4 + 3;
          const componentWidth = widths.slice(componentStartColumn, componentEndColumn + 1).reduce((sum, width) => sum + width, 0);
          drawCell(subjectX, top, componentWidth, 7, true);
          cellText(componentLabels[subject.componente], subjectX, top, componentWidth, 7, true, 6.2);
          let disciplineX = subjectX;
          for (let currentSubject = subjectIndex; currentSubject <= componentEnd; currentSubject += 1) {
            const current = visibleSubjects[currentSubject];
            const start = 2 + currentSubject * 4;
            const disciplineWidth = widths.slice(start, start + 4).reduce((sum, width) => sum + width, 0);
            drawCell(disciplineX, top + 7, disciplineWidth, 7, true);
            cellText(current.disciplina, disciplineX, top + 7, disciplineWidth, 7, true, 6.2);
            let subX = disciplineX;
            for (let column = 0; column < 4; column += 1) {
              drawCell(subX, top + 14, widths[start + column], 7, true);
              cellText(subLabels[column], subX, top + 14, widths[start + column], 7, true, 6.2);
              subX += widths[start + column];
            }
            disciplineX += disciplineWidth;
          }
          subjectX += componentWidth;
          subjectIndex = componentEnd + 1;
        }
      } else {
        const labels = ["N.º", "Nome do(a) aluno(a)"];
        for (const subject of visibleSubjects) labels.push(`${componentLabels[subject.componente].slice(0, 3)} · ${subject.disciplina} MFD`);
        labels.push("Negativas", "Situação");
        if (data.classe === 13) labels.push("CFC");
        for (let col = 0; col < labels.length; col += 1) {
          drawCell(x, top, widths[col], headerHeight, true);
          cellText(labels[col], x, top, widths[col], headerHeight, true, 6.2);
          x += widths[col];
        }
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
            values.push(formatMark(grade?.mac), formatMark(data.educationType === "ENSINO_GERAL" ? grade?.ac2 : grade?.npp), formatMark(grade?.npt), formatMark(grade?.mt));
          }
          values.push(student.comportamento ?? "", String(studentPage * rowsPerPage + rowIndex + 1));
        } else {
          for (const subject of visibleSubjects) values.push(String(student.subjects.find((entry) => entry.disciplina === subject.disciplina)?.mfd ?? "—"));
          values.push(String(student.negativeCount), situationLabels[student.situation] ?? student.situation);
          if (data.classe === 13) values.push(String(student.cfc ?? "—"));
        }
        values.forEach((value, col) => {
          drawCell(x, y, widths[col], rowHeight, false);
          const finalSubject = !isTrimester && col >= 2 && col < 2 + visibleSubjects.length ? visibleSubjects[col - 2] : null;
          const subjectMark = finalSubject ? student.subjects.find((entry) => entry.disciplina === finalSubject.disciplina)?.mfd : null;
          const missingTrimesterResult = value === "—" || value === "S.E.A.";
          const gradeValue = isTrimester
            ? student.subjects.find((entry) => entry.disciplina === visibleSubjects[Math.floor((col - 2) / 4)]?.disciplina)?.[(["mac", data.educationType === "ENSINO_GERAL" ? "ac2" : "npp", "npt", "mt"] as const)[(col - 2) % 4]]
            : finalSubject ? subjectMark : data.classe === 13 && col === 2 + visibleSubjects.length + 2 ? student.cfc : null;
          const isGradeCell = col >= 2 && col < 2 + visibleSubjects.length * (isTrimester ? 4 : 1) || (!isTrimester && data.classe === 13 && col === 2 + visibleSubjects.length + 2);
          const isTrimesterMark = isTrimester && col >= 2 && col < 2 + visibleSubjects.length * 4;
          const isTrimesterFinalMark = isTrimesterMark && (col - 2) % 4 === 3;
          const color = isGradeCell && !missingTrimesterResult && isFailingPautaGrade(gradeValue, data.gradeScale)
            ? failingColor
            : isTrimesterFinalMark && !missingTrimesterResult ? trimesterFinalColor : ink;
          cellText(value, x, y, widths[col], rowHeight, isGradeCell && !missingTrimesterResult, isGradeCell ? 8.5 : col === 1 ? 7.5 : 7, color);
          x += widths[col];
        });
      });
      {
        pdf.setFont("helvetica", "normal");
        pdf.setFontSize(6);
        pdf.setTextColor(...ink);
        pdf.text(`Disciplinas: ${subjects.length} · ${componentSummary(subjects)}`, margin, pageHeight - 19, { maxWidth: pageWidth - margin * 2 });
        if (isTrimester) pdf.text(data.educationType === "ENSINO_GERAL" ? "MAC: média entre AC1 e AC2 · AC2: avaliação contínua 2 · NPT: Nota da Prova Trimestral · MT: Média Trimestral · S.E.A. = Sem Elementos de Avaliação" : "MAC: AC1 acumulado do último relatório mensal do trimestre · NPP: Nota Parcial · NPT: Nota da Prova Trimestral · MT: Média Trimestral · S.E.A. = Sem Elementos de Avaliação", margin, pageHeight - 14, { maxWidth: pageWidth - margin * 2 });
      }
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
