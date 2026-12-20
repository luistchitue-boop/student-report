import { jsPDF } from "jspdf";

export type CouncilMinutesSubject = {
  name: string;
  mt: number | null;
};

export type CouncilMinutesStudent = {
  name: string;
  subjects: CouncilMinutesSubject[];
};

export type CouncilMinutesPdfInput = {
  schoolName: string;
  schoolAddress?: string | null;
  turmaName: string;
  academicYear: string;
  periodLabel: string;
  /** Data já formatada para apresentação, ou no formato AAAA-MM-DD. */
  meetingDate?: string | null;
  participants: string[];
  strugglingStudents: CouncilMinutesStudent[];
  exceptionalStudents: CouncilMinutesStudent[];
  scale: number;
  /** Imagem PNG ou JPEG em data URL; o chamador é responsável pelo carregamento. */
  logo?: string | null;
  autoPrint?: boolean;
};

/** Gera a acta em memória, sem efectuar pedidos de rede. */
export function generateCouncilMinutesPdf(input: CouncilMinutesPdfInput): ArrayBuffer {
  const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait", compress: true });
  const ink = [48, 69, 92] as const;
  const blue = [239, 247, 252] as const;
  const border = [159, 185, 206] as const;
  const red = [225, 165, 165] as const;
  const yellow = [233, 209, 147] as const;
  const width = pdf.internal.pageSize.getWidth();
  const height = pdf.internal.pageSize.getHeight();
  const margin = 12;
  const contentWidth = width - 2 * margin;
  const bottom = height - 19;
  let y = 0;
  let schoolNameTruncated = false;

  function header() {
    pdf.setFillColor(...blue);
    pdf.rect(0, 0, width, height, "F");
    pdf.setFillColor(...yellow);
    for (let row = 0; row < 5; row += 1) {
      for (let col = 0; col < 12; col += 1) {
        pdf.circle(width - 35 + col * 2.4, 30 + row * 2.4, 0.14 + ((row * 3 + col * 5) % 4) * 0.07, "F");
      }
    }
    if (input.logo) pdf.addImage(input.logo, input.logo.startsWith("data:image/jpeg") ? "JPEG" : "PNG", margin, 7, 15, 15, "school-logo", "FAST");
    pdf.setTextColor(...ink);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(12);
    const schoolX = input.logo ? 30 : margin;
    const schoolWidth = width - margin - schoolX;
    let size = 12;
    while (size > 8 && pdf.getTextWidth(input.schoolName) > schoolWidth) pdf.setFontSize(size -= 0.5);
    let schoolLabel = input.schoolName;
    while (schoolLabel.length > 1 && pdf.getTextWidth(schoolLabel) > schoolWidth) {
      schoolLabel = `${schoolLabel.slice(0, -4).trimEnd()}...`;
      schoolNameTruncated = true;
    }
    pdf.text(schoolLabel, schoolX, 14);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8);
    pdf.text("DOCUMENTOS DA TURMA", schoolX, 20);
    pdf.setFillColor(...red);
    pdf.rect(margin, 26, contentWidth, 0.9, "F");
    pdf.setTextColor(...ink);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(14);
    pdf.text("ACTA DO CONSELHO DE NOTAS", width / 2, 35, { align: "center", maxWidth: contentWidth });
    y = 43;
  }

  function ensureSpace(required: number) {
    if (y + required > bottom) {
      pdf.addPage();
      header();
    }
  }

  // Render each line separately so even a single very long name can span pages.
  function paragraph(text: string, options: { indent?: number; bold?: boolean; size?: number; after?: number } = {}) {
    const indent = options.indent ?? 0;
    const size = options.size ?? 9;
    const lineHeight = size <= 8 ? 4 : 4.8;
    pdf.setFont("helvetica", options.bold ? "bold" : "normal");
    pdf.setFontSize(size);
    const lines: string[] = pdf.splitTextToSize(text, contentWidth - indent);
    for (const line of lines) {
      ensureSpace(lineHeight);
      // A new page's header changes the active font and size.
      pdf.setFont("helvetica", options.bold ? "bold" : "normal");
      pdf.setFontSize(size);
      pdf.setTextColor(...ink);
      pdf.text(line, margin + indent, y + lineHeight - 1);
      y += lineHeight;
    }
    y += options.after ?? 1.5;
  }

  function section(title: string) {
    ensureSpace(14);
    pdf.setFillColor(225, 237, 247);
    pdf.setDrawColor(...border);
    pdf.setLineWidth(0.18);
    pdf.rect(margin, y, contentWidth, 8, "FD");
    pdf.setTextColor(...ink);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(9);
    pdf.text(title, margin + 2, y + 5.4);
    y += 10;
  }

  function students(items: CouncilMinutesStudent[], emptyMessage: string) {
    if (!items.length) {
      paragraph(emptyMessage, { after: 3 });
      return;
    }
    items.forEach((student, index) => {
      ensureSpace(10);
      paragraph(`${index + 1}. ${student.name}`, { bold: true, after: 0.5 });
      if (!student.subjects.length) {
        paragraph("Sem disciplinas indicadas.", { indent: 5 });
      } else {
        for (const subject of student.subjects) {
          const grade = subject.mt == null || !Number.isFinite(subject.mt) ? "sem nota" : subject.mt.toFixed(2);
          paragraph(`${subject.name} — MT: ${grade}`, { indent: 5, after: 0.5 });
        }
      }
      y += 2;
    });
  }

  header();
  if (schoolNameTruncated) paragraph(input.schoolName, { bold: true, size: 11, after: 1 });
  if (input.schoolAddress) paragraph(input.schoolAddress, { size: 8, after: 2 });
  paragraph(`Turma: ${input.turmaName}`);
  paragraph(`Ano lectivo: ${input.academicYear}`);
  paragraph(`Período: ${input.periodLabel}`);
  const date = input.meetingDate?.trim();
  const isoDate = date?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  paragraph(`Data da reunião: ${isoDate ? `${isoDate[3]}/${isoDate[2]}/${isoDate[1]}` : date || "Não indicada"}`, { after: 4 });

  section("PARTICIPANTES");
  if (!input.participants.length) paragraph("Nenhum participante indicado.", { after: 3 });
  else input.participants.forEach((participant, index) => paragraph(`${index + 1}. ${participant}`, { after: 1 }));

  section("ALUNOS COM DIFICULDADES");
  paragraph(`Duas ou mais disciplinas com MT inferior a ${input.scale / 2} na escala de 0 a ${input.scale}.`, { size: 8 });
  students(input.strugglingStudents, "Nenhum aluno com dificuldades indicado.");

  if (input.scale === 20) {
    section("ALUNOS COM APROVEITAMENTO EXCEPCIONAL");
    paragraph("Todas as disciplinas com MT superior a 14.", { size: 8 });
    students(input.exceptionalStudents, "Nenhum aluno com aproveitamento excepcional indicado.");
  }

  paragraph("Nota: As classificações em falta podem afectar a identificação dos alunos e a análise dos resultados.", { size: 8, after: 4 });
  section("ASSINATURAS");
  paragraph("Presidente: __________________________________________________________", { after: 4 });
  paragraph("Secretário(a): _________________________________________________________");

  const pages = pdf.getNumberOfPages();
  for (let page = 1; page <= pages; page += 1) {
    pdf.setPage(page);
    pdf.setFillColor(...red);
    pdf.rect(margin, height - 11, contentWidth, 0.7, "F");
    pdf.setTextColor(...ink);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(7);
    pdf.text("CONSELHO DE NOTAS", margin, height - 6);
    pdf.text(`Página ${page} / ${pages}`, width - margin, height - 6, { align: "right" });
  }
  if (input.autoPrint) pdf.autoPrint();
  return pdf.output("arraybuffer");
}