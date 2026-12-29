import { jsPDF } from "jspdf";
import type { MeritStudent } from "@/lib/quadro-merito";
import { readFileSync } from "node:fs";
import path from "node:path";

export type MeritCertificate = MeritStudent & { avatar?: { data: string; format: "PNG" | "JPEG" } | null };
export type MeritBoardPdfInput = {
  schoolName: string;
  schoolAddress?: string | null;
  schoolWebsite?: string | null;
  academicYear: string;
  trimester: "I" | "II" | "III";
  logo?: { data: string; format: "PNG" | "JPEG" } | null;
  qrCode?: { data: string; format: "PNG" | "JPEG" } | null;
  certificates: MeritCertificate[];
};

const ink = [44, 71, 107] as const;
const darkBlue = [33, 67, 112] as const;
const yellow = [255, 220, 100] as const;
const orange = [233, 124, 54] as const;
const ivory = [255, 250, 241] as const;
const warmPaper = [250, 237, 220] as const;
const darkInk = [77, 54, 43] as const;
const trimesterLabels = { I: "I", II: "II", III: "III" } as const;
const institutionLabels = {
  ENSINO_GERAL: "Complexo Escolar Privado do Huambo",
  ENSINO_TECNICO: "Instituto Médio Privado Politécnico do Huambo",
} as const;
const directorNames = { ENSINO_GERAL: "Margarido António", ENSINO_TECNICO: "Isaías Chitue" } as const;

function fitText(pdf: jsPDF, value: string, width: number, preferred: number, minimum: number) {
  let size = preferred;
  pdf.setFontSize(size);
  while (size > minimum && pdf.getTextWidth(value) > width) pdf.setFontSize(size -= 0.5);
  if (pdf.getTextWidth(value) <= width) return value;
  let clipped = value;
  while (clipped.length > 1 && pdf.getTextWidth(`${clipped.slice(0, -2)}…`) > width) clipped = clipped.slice(0, -2);
  return `${clipped.slice(0, -2)}…`;
}

function formatMeritTurmaName(value: string) {
  const match = value.trim().match(/^([0-9]{1,2})\s*(?:[.ºª°]\s*)*(.*)$/u);
  if (!match) return value.trim();
  const suffix = match[2].replace(/^\s*[.ºª°]\s*/, "").trim();
  return suffix ? `${match[1]}ª${suffix}` : `${match[1]}ª`;
}

export function generateMeritBoardPdf(input: MeritBoardPdfInput) {
  const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: "landscape", compress: true });
  registerRubik(pdf);
  const width = pdf.internal.pageSize.getWidth();
  const height = pdf.internal.pageSize.getHeight();
  const margin = 8;
  const footerY = height - 24;
  const headerTopMargin = 6.5;
  const footerBottomMargin = 6.5;
  const trimester = trimesterLabels[input.trimester];

  input.certificates.forEach((certificate, certificateIndex) => {
    if (certificateIndex) pdf.addPage("a4", "landscape");
    pdf.setFillColor(...ivory);
    pdf.rect(0, 0, width, height, "F");
    drawScaledDots(pdf, width, height);

    if (input.logo) pdf.addImage(input.logo.data, input.logo.format, margin, headerTopMargin, 20, 20, "school-logo", "FAST");
    if (input.qrCode) pdf.addImage(input.qrCode.data, input.qrCode.format, width - 25, footerY, 18, 18, "school-website-qr", "FAST");

    const nameX = input.logo ? margin + 26 : margin;
    pdf.setTextColor(...ink);
    pdf.setFont("Rubik", "bold");
    pdf.setFontSize(10.5);
    pdf.text(fitText(pdf, input.schoolName.toLocaleUpperCase(), width - nameX - 36, 10.5, 7), nameX, headerTopMargin + 6);
    pdf.setFont("Rubik", "normal");
    pdf.setFontSize(7);
    pdf.setTextColor(93, 109, 133);
    if (input.schoolAddress) pdf.text(fitText(pdf, input.schoolAddress, width - nameX - 35, 7, 5.5), nameX, headerTopMargin + 11);
    const institution = certificate.educationType ? institutionLabels[certificate.educationType] : "";
    if (institution) {
      pdf.setFont("Rubik", "bold");
      pdf.setTextColor(...orange);
      pdf.setFontSize(6.7);
      pdf.text(fitText(pdf, institution, width - nameX - 35, 6.7, 5), nameX, headerTopMargin + 15);
    }
    if (input.schoolWebsite) {
      pdf.setFont("Rubik", "normal");
      pdf.setTextColor(93, 109, 133);
      pdf.setFontSize(6.7);
      pdf.text(fitText(pdf, input.schoolWebsite, width - nameX - 35, 6.7, 5), nameX, headerTopMargin + 19);
    }

    pdf.setFont("Rubik", "bold");
    pdf.setTextColor(...darkBlue);
    pdf.setFontSize(19);
    pdf.text(`QUADRO DE MÉRITO / ${trimester} TRIMESTRE`, width / 2, 43, { align: "center" });
    pdf.setFont("Rubik", "bold");
    pdf.setFontSize(12);
    pdf.setTextColor(...darkBlue);
    pdf.text(`Ano Lectivo ${input.academicYear}`, width / 2, 52, { align: "center" });

    pdf.setFillColor(210, 205, 194);
    pdf.circle(width / 2 + 0.6, 75.7, 19.2, "F");
    pdf.setFillColor(249, 232, 178);
    pdf.circle(width / 2, 75, 18.8, "F");
    if (certificate.avatar) pdf.addImage(certificate.avatar.data, certificate.avatar.format, width / 2 - 17, 58, 34, 34, `student-avatar-${certificateIndex}-${certificate.id}`, "FAST");
    else {
      pdf.setFont("Rubik", "bold");
      pdf.setFontSize(20);
      pdf.setTextColor(...orange);
      pdf.text(certificate.name.trim().charAt(0).toLocaleUpperCase(), width / 2, 82, { align: "center" });
    }
    pdf.setFont("Rubik", "bold");
    pdf.setTextColor(...darkBlue);
    pdf.setFontSize(23);
    const studentName = fitText(pdf, certificate.name.toLocaleUpperCase("pt-AO"), width - 44, 23, 13);
    pdf.text(studentName, width / 2, 105, { align: "center" });
    pdf.setFont("Rubik", "normal");
    pdf.setFontSize(10.5);
    pdf.setTextColor(100, 111, 130);
    pdf.text(`Pelo seu excelente desempenho académico e sentido de responsabilidade demonstrados ao longo do ${trimester} trimestre,`, width / 2, 112, { align: "center", maxWidth: width - 48 });
    pdf.text(`enquanto aluno(a) da turma ${formatMeritTurmaName(certificate.turmaName)}, é-lhe atribuído o presente Certificado de Mérito.`, width / 2, 117, { align: "center", maxWidth: width - 48 });

    const barsX = margin;
    const barsY = 124;
    const barsWidth = width - margin * 2;
    const columns = certificate.subjects.length <= 4 ? 1 : certificate.subjects.length <= 8 ? 2 : 3;
    const columnGap = 7;
    const columnWidth = (barsWidth - columnGap * (columns - 1)) / columns;
    const rows = Math.ceil(certificate.subjects.length / columns);
    const rowHeight = rows <= 3 ? 9 : 6.5;

    pdf.setFont("Rubik", "bold");
    pdf.setFontSize(7.2);
    pdf.setTextColor(...darkBlue);
    pdf.text("DESEMPENHO POR DISCIPLINA", barsX, barsY + 4);

    certificate.subjects.forEach((subject, index) => {
      const column = columns === 1 ? 0 : index % columns;
      const row = columns === 1 ? index : Math.floor(index / columns);
      const x = barsX + column * (columnWidth + columnGap);
      const y = barsY + 10 + row * rowHeight;
      const labelWidth = columns === 1 ? 54 : 39;
      const valueWidth = 22;
      const barStartX = x + labelWidth;
      const barWidth = columnWidth - labelWidth - valueWidth - 3;
      const cardHeight = rowHeight - 0.8;
      const cardY = y - cardHeight / 2;
      const contentBaseline = cardY + cardHeight / 2;

      pdf.setFillColor(row % 2 ? 250 : 237, row % 2 ? 237 : 246, row % 2 ? 220 : 238);
      pdf.roundedRect(x, cardY, columnWidth, cardHeight, 1.4, 1.4, "F");

      pdf.setTextColor(...darkBlue);
      pdf.setFont("Rubik", "bold");
      pdf.setFontSize(columns === 1 ? 8.5 : 7.5);
      const subjectLabel = fitText(pdf, subject.disciplina, labelWidth - 5, columns === 1 ? 8.5 : 7.5, 6.5);
      pdf.text(subjectLabel, x + 2, contentBaseline, { baseline: "middle" });

      pdf.setFillColor(225, 214, 205);
      pdf.roundedRect(barStartX, contentBaseline - 1.8, barWidth, 3.6, 1.2, 1.2, "F");
      const filledWidth = barWidth * Math.max(0, Math.min(20, Number(subject.mt) || 0)) / 20;
      if (filledWidth > 0) {
        pdf.setFillColor(...orange);
        pdf.roundedRect(barStartX, contentBaseline - 1.8, filledWidth, 3.6, 1.2, 1.2, "F");
      }

      const grade = new Intl.NumberFormat("pt-AO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(subject.mt));
      pdf.setTextColor(...darkBlue);
      pdf.setFont("Rubik", "bold");
      pdf.setFontSize(columns === 1 ? 10 : 8.5);
      pdf.text(grade, x + columnWidth - 1, contentBaseline, { align: "right", baseline: "middle" });
    });

    const directorName = certificate.educationType ? directorNames[certificate.educationType] : "________________________";
    const signatureX = barsX;
    const signatureWidth = 58;
    const roleBaseline = height - footerBottomMargin;
    const nameBaseline = roleBaseline - 6;
    const lineY = nameBaseline - 6;
    pdf.setDrawColor(...orange);
    pdf.setLineWidth(0.4);
    pdf.line(signatureX, lineY, signatureX + signatureWidth, lineY);
    pdf.setFont("Rubik", "bold");
    pdf.setFontSize(8.5);
    pdf.setTextColor(...darkBlue);
    pdf.text(directorName, signatureX, nameBaseline, { align: "left" });
    pdf.setFont("Rubik", "normal");
    pdf.setFontSize(5.8);
    pdf.setTextColor(115, 127, 144);
    pdf.text("DIRECTOR(A) DA ESCOLA", signatureX, roleBaseline, { align: "left" });
  });

  return pdf.output("arraybuffer");
}

function registerRubik(pdf: jsPDF) {
  if (typeof pdf.addFileToVFS !== "function" || typeof pdf.addFont !== "function") return;
  try {
    const fontDir = path.join(process.cwd(), "public", "fonts");
    const regular = readFileSync(path.join(fontDir, "Rubik-Regular.ttf")).toString("base64");
    const bold = readFileSync(path.join(fontDir, "Rubik-Bold.ttf")).toString("base64");
    pdf.addFileToVFS("Rubik-Regular.ttf", regular);
    pdf.addFont("Rubik-Regular.ttf", "Rubik", "normal");
    pdf.addFileToVFS("Rubik-Bold.ttf", bold);
    pdf.addFont("Rubik-Bold.ttf", "Rubik", "bold");
  } catch {
    // Fall back to jsPDF's built-in fonts if the assets are unavailable.
  }
}

function drawScaledDots(pdf: jsPDF, width: number, height: number) {
  const spacing = 2.35;
  pdf.setFillColor(250, 236, 218);
  for (let row = 0; row * spacing <= height; row += 1) {
    for (let column = 0; column * spacing <= width; column += 1) {
      const dotX = column * spacing;
      const dotY = row * spacing;
      const diagonal = (dotX / width) * 0.72 + (dotY / height) * 0.28;
      const centreX = 0.72;
      const centreY = 0.72;
      const radial = 1 - Math.min(1, Math.hypot((dotX / width - centreX) / 0.68, (dotY / height - centreY) / 0.78));
      let density = Math.max(0, Math.min(1, diagonal * 0.72 + radial * 0.28));
      density = density * density * (3 - 2 * density);
      if (density < 0.035) continue;
      const radius = 0.10 + density * 0.55;
      pdf.circle(dotX, dotY, radius, "F");
    }
  }
}
