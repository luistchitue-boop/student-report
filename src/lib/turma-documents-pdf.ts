import { readFile } from "node:fs/promises";
import path from "node:path";
import { jsPDF } from "jspdf";
import QRCode from "qrcode";
import sharp from "sharp";
import { makeSchoolWebsiteQrTarget } from "@/lib/school-report-email";
import { turmaDocuments, type TurmaDocumentType } from "@/lib/turma-documents";

type School = { id: string; name: string; logoUrl: string | null; website: string | null };
type Turma = { name: string; educationType: "ENSINO_GERAL" | "ENSINO_TECNICO" | null; isExamClass: boolean; students: Array<{ name: string }> };

async function loadLogo(school: School) {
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
    loadLogo(school),
    (() => {
      const target = makeSchoolWebsiteQrTarget(school.website);
      return target ? QRCode.toDataURL(target, { errorCorrectionLevel: "M", margin: 4, width: 256 }).catch(() => null) : null;
    })(),
  ]);
  const pdf = new jsPDF({ unit: "mm", format: "a4", compress: true });
  const title = turmaDocuments.find((document) => document.id === type)!.title;
  const ink = [48, 69, 92] as const;
  const blue = [239, 247, 252] as const;
  const border = [159, 185, 206] as const;
  const red = [225, 165, 165] as const;
  const yellow = [233, 209, 147] as const;
  const margin = 12;
  const tableWidth = 186;
  const rowHeight = 5.6;
  const perPage = 33;
  const rosterPages = Math.max(1, Math.ceil(turma.students.length / perPage));
  const pages = rosterPages + (type === "presenca-provas" ? 1 : 0);
  const startYear = now.getMonth() >= 8 ? now.getFullYear() : now.getFullYear() - 1;
  const match = turma.name.trim().match(/^(\d+)\s*(\p{L}+)$/u);
  const className = match ? `${match[1]}.ª` : "________________";
  const turmaName = match ? match[2] : turma.name;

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

  function header(page: number, occurrences = false) {
    pdf.setFillColor(...blue);
    pdf.rect(0, 0, 210, 297, "F");
    pdf.setFillColor(...yellow);
    for (let row = 0; row < 5; row += 1) {
      for (let col = 0; col < 12; col += 1) {
        pdf.circle(175 + col * 2.4, 33 + row * 2.4, 0.14 + ((row * 3 + col * 5) % 4) * 0.07, "F");
      }
    }
    if (logo) pdf.addImage(logo, "PNG", margin, 9, 15, 15, "school-logo", "FAST");
    if (qr) pdf.addImage(qr, "PNG", 182, 7, 16, 16, "school-qr", "FAST");
    pdf.setFont("helvetica", "bold");
    pdf.setTextColor(...ink);
    pdf.text(fitText(school.name, logo ? 145 : 160, 12, 8), logo ? 30 : margin, 14);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8);
    pdf.text("DOCUMENTOS DA TURMA", logo ? 30 : margin, 20);
    pdf.setFillColor(...red);
    pdf.rect(margin, 26, tableWidth, 0.9, "F");
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(occurrences ? 14 : type === "presenca-provas" ? 12 : 14);
    pdf.text(occurrences ? "REGISTO DE OCORRÊNCIAS" : title.toLocaleUpperCase(), 105, 34, { align: "center", maxWidth: 180 });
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
      } else {
        line(`Alunos ativos: ${turma.students.length}`, margin, 64, tableWidth);
      }
    }
    pdf.setFillColor(...red);
    pdf.rect(margin, 286, tableWidth, 0.7, "F");
    pdf.setFontSize(7);
    pdf.setTextColor(...ink);
    pdf.text(`${school.name} · Turma ${turma.name}`, margin, 291, { maxWidth: 145 });
    pdf.text(`Página ${page} / ${pages}`, 198, 291, { align: "right" });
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
        let size = 8;
        pdf.setFontSize(size);
        while (size > 5.5 && pdf.getTextWidth(student.name) > nameWidth - 4) pdf.setFontSize(size -= 0.5);
        let name = student.name;
        while (name.length > 1 && pdf.getTextWidth(name) > nameWidth - 4) name = `${name.slice(0, -2).trimEnd()}…`;
        pdf.text(name, margin + numberWidth + 2, y + 3.8);
      }
    }
  }
  if (type === "presenca-provas") {
    pdf.addPage();
    header(pages, true);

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