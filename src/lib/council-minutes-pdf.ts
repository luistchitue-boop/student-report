import { jsPDF } from "jspdf";
import type { CouncilSubjectAverage } from "@/lib/council-minutes";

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
  coordinatorName?: string | null;
  academicYear: string;
  periodLabel: string;
  participants: { professores: string[]; direccao: string[] };
  strugglingStudents: CouncilMinutesStudent[];
  exceptionalStudents: CouncilMinutesStudent[];
  lowestSubjects: CouncilSubjectAverage[];
  /** Roster order as used by turma documents; inactive students remain in the list. */
  studentRoster?: Array<{ name: string; active?: boolean }>;
  scale: number;
  /** Imagem PNG ou JPEG em data URL; o chamador é responsável pelo carregamento. */
  logo?: string | null;
  autoPrint?: boolean;
};

export function formatLuandaMeetingDate(now: Date): string {
  return new Intl.DateTimeFormat("pt-PT", { timeZone: "Africa/Luanda", day: "2-digit", month: "2-digit", year: "numeric" }).format(now);
}

export function formatCouncilTurmaName(name: string): string {
  const turmaName = name.trim();
  const match = /^(\d+)(.*)$/u.exec(turmaName);
  if (!match) return turmaName;
  const suffix = match[2].replace(/^\s*[.ºª°]+/u, "");
  return `${match[1]}ª${suffix}`;
}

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
  paragraph(`Turma: ${formatCouncilTurmaName(input.turmaName)}`);
  if (input.coordinatorName?.trim()) paragraph(`Coordenador(a) da turma: ${input.coordinatorName.trim()}`, { bold: true, size: 10, after: 2 });
  paragraph(`Ano lectivo: ${input.academicYear}`);
  paragraph(`Período: ${input.periodLabel}`);
  paragraph(`Data da reunião: ${formatLuandaMeetingDate(new Date())}`, { after: 4 });

  section("PARTICIPANTES");
  const participantGroups = [
    ["PROFESSORES", input.participants.professores],
    ["DIRECÇÃO", input.participants.direccao],
  ] as const;
  for (const [group, names] of participantGroups) {
    paragraph(group, { bold: true, size: 8, after: 1 });
    if (!names.length) {
      paragraph("Nenhum participante indicado.", { indent: 2, size: 8, after: 2 });
      continue;
    }
    for (const [index, name] of names.entries()) {
      ensureSpace(12);
      pdf.setDrawColor(...border);
      pdf.setLineWidth(0.25);
      pdf.line(margin + 2, y + 3.5, margin + 62, y + 3.5);
      paragraph(`${index + 1}. ${name}`, { indent: 64, after: 2 });
    }
  }

  section("DISCIPLINAS COM MÉDIAS MT MAIS BAIXAS");
  paragraph("Média das MT disponíveis dos alunos activos; notas em falta são excluídas.", { size: 8 });
  if (!input.lowestSubjects.length) paragraph("Não existem MT disponíveis para calcular as médias.", { after: 3 });
  else input.lowestSubjects.forEach((subject, index) => paragraph(`${index + 1}. ${subject.name} — Média MT: ${subject.average.toFixed(2)} (${subject.studentCount} aluno(s))`));

  section("ALUNOS COM DIFICULDADES");
  paragraph(`Duas ou mais disciplinas com MT inferior a ${input.scale / 2} na escala de 0 a ${input.scale}.`, { size: 8 });
  students(input.strugglingStudents, "Nenhum aluno com dificuldades indicado.");

  if (input.scale === 20) {
    section("ALUNOS COM APROVEITAMENTO EXCEPCIONAL");
    paragraph("Todas as disciplinas com MT superior a 14.", { size: 8 });
    students(input.exceptionalStudents, "Nenhum aluno com aproveitamento excepcional indicado.");
  }

  section("OBSERVAÇÕES POR ALUNO");
  if (!input.studentRoster?.length) {
    paragraph("Não há alunos registados nesta turma.");
  } else {
    for (const [index, student] of input.studentRoster.entries()) {
      paragraph(`${index + 1}. ${student.name}${student.active === false ? " (Inactivo)" : ""}`, { bold: true, after: 0.5 });
      ensureSpace(12);
      pdf.setDrawColor(...border);
      pdf.setLineWidth(0.25);
      pdf.line(margin + 3, y + 4, width - margin, y + 4);
      pdf.line(margin + 3, y + 10, width - margin, y + 10);
      y += 13;
    }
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