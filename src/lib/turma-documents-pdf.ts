import { readFile } from "node:fs/promises";
import path from "node:path";
import { jsPDF } from "jspdf";
import QRCode from "qrcode";
import sharp from "sharp";
import { makeSchoolWebsiteQrTarget } from "@/lib/school-report-email";
import { turmaDocuments, type TurmaDocumentType } from "@/lib/turma-documents";

type School = { id: string; name: string; logoUrl: string | null; website: string | null };
type Turma = { name: string; educationType: "ENSINO_GERAL" | "ENSINO_TECNICO" | null; isExamClass: boolean; students: Array<{ name: string; active: boolean }> };
export async function loadTurmaDocumentLogo(school: School) {
  try {
    let bytes: Buffer;
    if (school.logoUrl) {
      const url = new URL(school.logoUrl);
      if (url.protocol !== "https:" || !url.hostname.endsWith(".public.blob.vercel-storage.com")) return null;
      const response = await fetch(url, { signal: AbortSignal.timeout(8000), redirect: "error" });
      if (!response.ok) return null;
      bytes = Buffer.from(await response.arrayBuffer());
    } else if (school.id === "legacy-neph-school") {
      bytes = await readFile(path.join(process.cwd(), "public", "school-logo.png"));
    } else return null;
    const png = await sharp(bytes, { limitInputPixels: 25_000_000 }).rotate().resize(256, 256, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
    return `data:image/png;base64,${png.toString("base64")}`;
  } catch {
    return null;
  }
}

export async function generateTurmaDocumentPdf(school: School, turma: Turma, type: TurmaDocumentType, now = new Date()) {
  const [logo, qr] = await Promise.all([
    loadTurmaDocumentLogo(school),
    (() => {
      const target = makeSchoolWebsiteQrTarget(school.website);
      return target ? QRCode.toDataURL(target, { errorCorrectionLevel: "M", margin: 4, width: 256 }).catch(() => null) : null;
    })(),
  ]);
  const landscape = type === "avaliacoes-faltas" || type === "faltas-mensal" || type === "faltas-totais";
  const pdf = new jsPDF({ unit: "mm", format: landscape ? "a3" : "a4", orientation: landscape ? "landscape" : "portrait", compress: true });
  const title = turmaDocuments.find((document) => document.id === type)!.title;
  const ink = [48, 69, 92] as const;
  const blue = [239, 247, 252] as const;
  const border = [159, 185, 206] as const;
  const red = [225, 165, 165] as const;
  const yellow = [233, 209, 147] as const;
  const margin = 12;
  const pageWidth = landscape ? 420 : 210;
  const pageHeight = landscape ? 297 : 297;
  const tableWidth = pageWidth - margin * 2;
  const rowHeight = 5.6;
  const perPage = 33;
  const isSupplementary = !["presenca-provas", "lista-alunos", "folha-presenca"].includes(type);
  const isStandaloneOccurrences = type === "registo-ocorrencias";
  const rosterPages = isStandaloneOccurrences ? 0 : Math.max(1, Math.ceil(turma.students.length / perPage));
  const pages = isStandaloneOccurrences ? 1 : rosterPages + (type === "presenca-provas" ? 1 : 0);
  const startYear = now.getMonth() >= 8 ? now.getFullYear() : now.getFullYear() - 1;
  const match = turma.name.trim().match(/^(\d+)\s*(?:[.ºª°]\s*)*(.*)$/u);
  const className = match ? `${match[1]}.ª` : "________________";
  const turmaName = match?.[2]?.trim().replace(/^turma\s*/i, "") || turma.name;

  function line(text: string, x: number, y: number, width: number) {
    pdf.setTextColor(...ink);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8);
    pdf.text(text, x, y, { maxWidth: width });
  }

  function fitText(text: string, maxWidth: number, size: number, minimum: number) {
    pdf.setFontSize(size);
    while (size > minimum && pdf.getTextWidth(text) > maxWidth) pdf.setFontSize(size -= 0.5);
    let result = text;
    while (result.length > 1 && pdf.getTextWidth(result) > maxWidth) result = `${result.slice(0, -2).trimEnd()}...`;
    return result;
  }

  function fitStudentName(student: Turma["students"][number], maxWidth: number, size: number, minimum: number) {
    const status = student.active ? "" : " (Inactivo)";
    let name = student.name;
    pdf.setFontSize(size);
    while (size > minimum && pdf.getTextWidth(`${name}${status}`) > maxWidth) pdf.setFontSize(size -= 0.5);
    const truncated = () => `${name}${name === student.name ? "" : "…"}${status}`;
    while (name.length > 1 && pdf.getTextWidth(truncated()) > maxWidth) name = name.slice(0, -2).trimEnd();
    return truncated();
  }

  function header(page: number, occurrences = false, details?: string) {
    pdf.setFillColor(...blue);
    pdf.rect(0, 0, pageWidth, pageHeight, "F");
    pdf.setFillColor(...yellow);
    for (let row = 0; row < 5; row += 1) {
      for (let col = 0; col < 12; col += 1) {
        pdf.circle(pageWidth - 35 + col * 2.4, 33 + row * 2.4, 0.14 + ((row * 3 + col * 5) % 4) * 0.07, "F");
      }
    }
    if (logo) pdf.addImage(logo, "PNG", margin, 9, 15, 15, "school-logo", "FAST");
    if (qr) pdf.addImage(qr, "PNG", pageWidth - 28, 7, 16, 16, "school-qr", "FAST");
    pdf.setFont("helvetica", "bold");
    pdf.setTextColor(...ink);
    pdf.text(fitText(school.name, pageWidth - (logo ? 75 : 55), 12, 8), logo ? 30 : margin, 14);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8);
    pdf.text("DOCUMENTOS DA TURMA", logo ? 30 : margin, 20);
    pdf.setFillColor(...red);
    pdf.rect(margin, 26, tableWidth, 0.9, "F");
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(occurrences ? 14 : type === "presenca-provas" ? 12 : 14);
    pdf.text(occurrences ? "REGISTO DE OCORRÊNCIAS" : title.toLocaleUpperCase(), pageWidth / 2, 34, { align: "center", maxWidth: pageWidth - 30 });
    if (!occurrences) {
      line(`Ano lectivo: ${startYear}/${startYear + 1}     Trimestre: __________`, margin, 42, 110);
      line(`Classe: ${className}     Turma: ${turmaName}`, margin, 48, 100);
      line("Curso: ______________________________", 112, 48, 84);
      line("Disciplina: __________________________________", margin, 54, 100);
      line("Professor(a): ________________________________", 112, 54, 85);
      if (type === "presenca-provas") {
        const educationLabel = turma.educationType === "ENSINO_GERAL" ? "Ensino geral" : turma.educationType === "ENSINO_TECNICO" ? "Ensino técnico" : "Tipo de ensino não definido";
        const options = turma.educationType === "ENSINO_GERAL" ? ["Pro.Ava", "Pro.Trim"] : turma.educationType === "ENSINO_TECNICO" ? ["P. Prof", "P.Trim"] : [];
        if (turma.isExamClass) options.push("P.Exame");
        line(`${educationLabel}: ${options.map((option) => `[   ] ${option}`).join("     ")}`, margin, 64, tableWidth);
      } else if (type === "folha-presenca") {
        line("Assinale a presença de cada aluno(a) nas datas indicadas.", margin, 64, tableWidth);
      } else if (details) {
        line(details, margin, 64, tableWidth);
      } else {
        const inactiveCount = turma.students.filter((student) => !student.active).length;
        line(`Alunos: ${turma.students.length} · Inactivos: ${inactiveCount}`, margin, 64, tableWidth);
      }
    }
    pdf.setFillColor(...red);
    pdf.rect(margin, pageHeight - 11, tableWidth, 0.7, "F");
    pdf.setFontSize(7);
    pdf.setTextColor(...ink);
    pdf.text(`${school.name} · Turma ${turma.name}`, margin, pageHeight - 6, { maxWidth: tableWidth - 45 });
    pdf.text(`Página ${page} / ${pages}`, pageWidth - margin, pageHeight - 6, { align: "right" });
  }

  function cell(x: number, y: number, width: number, height: number, fill = false) {
    pdf.setDrawColor(...border);
    pdf.setLineWidth(0.18);
    if (fill) pdf.setFillColor(225, 237, 247);
    else pdf.setFillColor(255, 255, 255);
    pdf.rect(x, y, width, height, "FD");
  }

  function centered(text: string, x: number, y: number, width: number, size = 7) {
    pdf.setTextColor(...ink);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(size);
    pdf.text(text, x + width / 2, y, { align: "center", maxWidth: width - 2 });
  }

  if (isSupplementary && !isStandaloneOccurrences) {
    const templateColumns: Array<{ label: string; width: number }> = [];
    let details = "";

    if (type === "presenca-entrega-provas") {
      details = "Data: ____ / ____ / ______     Reunião: __________________________________";
      templateColumns.push(
        { label: "N.º", width: 9 }, { label: "Nome do(a) aluno(a)", width: 42 },
        { label: "Assinatura do(a) encarregado(a)", width: 31 }, { label: "Data", width: 20 },
        { label: "Levou as provas (Sim / Não)", width: 29 }, { label: "Observações", width: 27 },
      );
    } else if (type === "presenca-informacoes-gerais") {
      details = "Data: ____ / ____ / ______     Reunião: __________________________________";
      templateColumns.push(
        { label: "N.º", width: 9 }, { label: "Nome do(a) aluno(a)", width: 75 },
        { label: "Assinatura do(a) encarregado(a)", width: 69 }, { label: "Observações", width: 25 },
      );
    } else if (type === "presenca-visita-estudo") {
      details = "Data: ____ / ____ / ______     Objecto: Visita de estudo (__________________)";
      templateColumns.push({ label: "N.º", width: 10 }, { label: "Nome", width: 130 }, { label: "Assinatura", width: 46 });
    } else if (type === "objectos-confiscados") {
      details = "1.ª vez: entregar ao EdE na 6.ª-feira ou na 2.ª-feira seguinte · 2.ª vez: no fim do trimestre · 3.ª vez: no fim do ano";
      templateColumns.push({ label: "N.º", width: 9 }, { label: "Nome", width: 39 });
      for (let occurrence = 1; occurrence <= 3; occurrence += 1) {
        templateColumns.push({ label: `Data ${occurrence}`, width: 18 }, { label: `Assinatura EdE ${occurrence}`, width: 40 });
      }
    } else if (type === "avaliacoes-faltas") {
      details = "Aulas: registe a data em cada coluna · RT: tarefas · PA: prova de avaliação · TP: trabalhos práticos · OE: outras avaliações · F: faltas";
      templateColumns.push({ label: "N.º", width: 10 }, { label: "Nome", width: 55 });
      const lessonWidth = (tableWidth - 65) / 45;
      for (let lesson = 1; lesson <= 9; lesson += 1) {
        for (const mark of ["RT", "PA", "TP", "OE", "F"]) templateColumns.push({ label: `${lesson}-${mark}`, width: lessonWidth });
      }
    } else if (type === "faltas-mensal") {
      details = "Mês: ____________________     F: faltas     J: justificadas     N: não justificadas";
      templateColumns.push({ label: "N.º", width: 10 }, { label: "Nome", width: 52 });
      const markWidth = (tableWidth - 62) / 45;
      for (let week = 1; week <= 6; week += 1) {
        for (const mark of ["1", "2", "3", "4", "F", "J", "N"]) templateColumns.push({ label: `${week}-${mark}`, width: markWidth });
      }
      for (const mark of ["F", "J", "N"]) templateColumns.push({ label: `M-${mark}`, width: markWidth });
    } else if (type === "faltas-totais") {
      details = "Disciplina: ____________________     F: faltas     N: não justificadas     J: justificadas";
      templateColumns.push({ label: "N.º", width: 10 }, { label: "Nome", width: 55 });
      const subjectWidth = (tableWidth - 65) / 24;
      for (let subject = 1; subject <= 6; subject += 1) {
        for (const period of ["1.º TRI", "2.º TRI", "3.º TRI", "TOTAL"]) {
          templateColumns.push({ label: `${subject}-${period}`, width: subjectWidth });
        }
      }
    }

    const totalWidth = templateColumns.reduce((total, column) => total + column.width, 0);
    const scale = tableWidth / totalWidth;
    const columns = templateColumns.map((column) => ({ ...column, width: column.width * scale }));
    const rowHeight = landscape ? 5.2 : 5.6;
    const rowsPerPage = 33;
    const templatePages = Math.max(1, Math.ceil(turma.students.length / rowsPerPage));
    const headerY = 72;
    const headerHeight = type === "avaliacoes-faltas" || type === "faltas-mensal" || type === "faltas-totais" ? 13 : 11;

    for (let page = 0; page < templatePages; page += 1) {
      if (page) pdf.addPage();
      header(page + 1, false, details);
      let x = margin;
      for (const column of columns) {
        cell(x, headerY, column.width, headerHeight, true);
        pdf.setFont("helvetica", "bold");
        pdf.setFontSize(column.width < 8 ? 4.5 : column.width < 14 ? 5.5 : 6.5);
        const labelLines = pdf.splitTextToSize(column.label, Math.max(2, column.width - 1));
        pdf.text(labelLines.slice(0, 2), x + column.width / 2, headerY + (labelLines.length > 1 ? 5 : headerHeight / 2 + 1), { align: "center", maxWidth: column.width - 0.5 });
        x += column.width;
      }

      for (let row = 0; row < rowsPerPage; row += 1) {
        const y = headerY + headerHeight + row * rowHeight;
        x = margin;
        for (const column of columns) {
          cell(x, y, column.width, rowHeight);
          x += column.width;
        }
        const student = turma.students[page * rowsPerPage + row];
        if (student) {
          pdf.setFont("helvetica", "normal");
          pdf.setTextColor(...ink);
          pdf.setFontSize(7);
          pdf.text(String(page * rowsPerPage + row + 1), margin + columns[0].width / 2, y + rowHeight * 0.72, { align: "center" });
          const nameColumn = columns[1];
          const name = fitStudentName(student, nameColumn.width - 3, 7, 5);
          pdf.text(name, margin + columns[0].width + 1.5, y + rowHeight * 0.72);
        }
      }
    }
    return pdf.output("arraybuffer");
  }

  for (let page = 0; page < rosterPages; page += 1) {
    if (page) pdf.addPage();
    header(page + 1);
    const top = 72;
    const numberWidth = 10;
    const nameWidth = type === "lista-alunos" ? 176 : 66;
    const otherWidth = tableWidth - numberWidth - nameWidth;
    const dataX = margin + numberWidth + nameWidth;
    const headerHeight = type === "presenca-provas" ? 15 : 10;
    cell(margin, top, numberWidth, headerHeight, true);
    cell(margin + numberWidth, top, nameWidth, headerHeight, true);
    centered("N.º", margin, top + headerHeight / 2 + 1, numberWidth);
    centered("Nome", margin + numberWidth, top + headerHeight / 2 + 1, nameWidth);
    if (type === "presenca-provas") {
      const col = otherWidth / 4;
      for (let call = 0; call < 2; call += 1) {
        const x = dataX + call * col * 2;
        cell(x, top, col * 2, 7, true);
        centered(`${call + 1}.ª chamada · Data: ____ / ____ / ______`, x, top + 4.5, col * 2, 6.5);
        for (let i = 0; i < 2; i += 1) {
          cell(x + i * col, top + 7, col, 8, true);
          centered(i === 0 ? "Presente (Sim / F)" : "Entregou (Sim / F)", x + i * col, top + 12, col, 6.2);
        }
      }
    } else if (type === "folha-presenca") {
      const col = otherWidth / 6;
      for (let i = 0; i < 6; i += 1) {
        cell(dataX + i * col, top, col, headerHeight, true);
        centered("Data: ___ / ___", dataX + i * col, top + 6, col, 6);
      }
    }

    for (let row = 0; row < perPage; row += 1) {
      const y = top + headerHeight + row * rowHeight;
      const student = turma.students[page * perPage + row];
      cell(margin, y, numberWidth, rowHeight);
      cell(margin + numberWidth, y, nameWidth, rowHeight);
      if (type !== "lista-alunos") {
        const cols = type === "presenca-provas" ? 4 : 6;
        for (let i = 0; i < cols; i += 1) cell(dataX + i * otherWidth / cols, y, otherWidth / cols, rowHeight);
      }
      if (student) {
        pdf.setFont("helvetica", "normal");
        pdf.setTextColor(...ink);
        pdf.setFontSize(7.5);
        pdf.text(String(page * perPage + row + 1), margin + numberWidth / 2, y + 3.8, { align: "center" });
        const name = fitStudentName(student, nameWidth - 4, 8, 5.5);
        pdf.text(name, margin + numberWidth + 2, y + 3.8);
      }
    }
  }
  if (type === "presenca-provas" || isStandaloneOccurrences) {
    if (type === "presenca-provas") {
      pdf.addPage();
      header(pages, true);
    } else {
      header(1, true);
    }

    function occurrenceSection(top: number, secondCall: boolean) {
      const height = 116;
      pdf.setFillColor(255, 255, 255);
      pdf.setDrawColor(...border);
      pdf.setLineWidth(0.25);
      pdf.roundedRect(margin, top, tableWidth, height, 2, 2, "FD");
      pdf.setFillColor(225, 237, 247);
      pdf.roundedRect(margin + 1, top + 1, tableWidth - 2, 12, 1.5, 1.5, "F");
      centered(secondCall ? "2.ª Chamada" : "1.ª Chamada", margin, top + 6, tableWidth, 10);
      if (secondCall) {
        pdf.setFont("helvetica", "normal");
        pdf.setFontSize(7);
        pdf.text("Apenas para casos de falta justificada e com autorização da direção", 105, top + 10.5, { align: "center" });
      }

      line("N.º de alunos presentes: __________________", margin + 5, top + 20, 85);
      line("N.º de alunos ausentes: __________________", margin + 100, top + 20, 80);
      line(secondCall ? "Descrição detalhada das ocorrências a registar:" : "Descrição detalhada das ocorrências a registar (ausências, cábulas, uso de telemóveis, etc.):", margin + 5, top + 29, tableWidth - 10);
      pdf.setDrawColor(...border);
      pdf.setLineWidth(0.2);
      for (let i = 0; i < 9; i += 1) pdf.line(margin + 5, top + 35 + i * 6, margin + tableWidth - 5, top + 35 + i * 6);
      line("Vigilância assumida por (assinatura dos professores):", margin + 5, top + 91, tableWidth - 10);
      for (let i = 0; i < 4; i += 1) {
        const start = margin + 5 + i * 45;
        pdf.line(start, top + 109, start + 40, top + 109);
      }
    }

    occurrenceSection(42, false);
    occurrenceSection(164, true);
  }
  return pdf.output("arraybuffer");
}