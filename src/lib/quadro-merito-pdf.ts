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

export function generateMeritBoardPdf(input: MeritBoardPdfInput) {
  const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: "landscape", compress: true });
  registerRubik(pdf);
  const width = pdf.internal.pageSize.getWidth();
  const height = pdf.internal.pageSize.getHeight();
  const margin = 8;
  const trimester = trimesterLabels[input.trimester];

  input.certificates.forEach((certificate, certificateIndex) => {
    if (certificateIndex) pdf.addPage("a4", "landscape");
    pdf.setFillColor(...ivory);
    pdf.rect(0, 0, width, height, "F");
    pdf.setFillColor(...yellow);
    for (let row = 0; row < 3; row += 1) {
      for (let column = 0; column < 10; column += 1) {
        pdf.circle(width - 49 + column * 2.2, 5.5 + row * 2.2, 0.22, "F");
      }
    }
    for (let row = 0; row < 9; row += 1) {
      for (let column = 0; column < 3; column += 1) {
        pdf.setFillColor(row % 2 ? 246 : 239, row % 2 ? 166 : 143, row % 2 ? 106 : 82);
        pdf.circle(5 + column * 2.1, 38 + row * 4.2, 0.24, "F");
        pdf.circle(width - 5 - column * 2.1, 38 + row * 4.2, 0.24, "F");
      }
    }
    pdf.setFillColor(...orange);
    pdf.roundedRect(18, 30, width - 36, 1, 0.5, 0.5, "F");
    pdf.setFillColor(...yellow);
    pdf.roundedRect(18, height - 15, width - 36, 0.7, 0.3, 0.3, "F");

    if (input.logo) pdf.addImage(input.logo.data, input.logo.format, 16, 7, 21, 21, "school-logo", "FAST");
    if (input.qrCode) pdf.addImage(input.qrCode.data, input.qrCode.format, width - 25, height - 24, 18, 18, "school-website-qr", "FAST");

    const nameX = input.logo ? 42 : margin + 6;
    pdf.setTextColor(...ink);
    pdf.setFont("Rubik", "bold");
    pdf.setFontSize(10.5);
    pdf.text(fitText(pdf, input.schoolName.toLocaleUpperCase(), width - nameX - 36, 10.5, 7), nameX, 12);
    pdf.setFont("Rubik", "normal");
    pdf.setFontSize(7);
    pdf.setTextColor(93, 109, 133);
    if (input.schoolAddress) pdf.text(fitText(pdf, input.schoolAddress, width - nameX - 35, 7, 5.5), nameX, 17);
    const institution = certificate.educationType ? institutionLabels[certificate.educationType] : "";
    if (institution) {
      pdf.setFont("Rubik", "bold");
      pdf.setTextColor(...orange);
      pdf.setFontSize(6.7);
      pdf.text(fitText(pdf, institution, width - nameX - 35, 6.7, 5), nameX, 21);
    }
    if (input.schoolWebsite) {
      pdf.setFont("Rubik", "normal");
      pdf.setTextColor(93, 109, 133);
      pdf.setFontSize(6.7);
      pdf.text(fitText(pdf, input.schoolWebsite, width - nameX - 35, 6.7, 5), nameX, 25);
    }

    pdf.setFont("Rubik", "bold");
    pdf.setTextColor(...darkBlue);
    pdf.setFontSize(19);
    pdf.text(`QUADRO DE MÉRITO / ${trimester} TRIMESTRE`, width / 2, 43, { align: "center" });
    pdf.setFont("Rubik", "normal");
    pdf.setFontSize(12);
    pdf.setFillColor(...orange);
    pdf.text(`Ano Lectivo ${input.academicYear}`, width / 2, 52, { align: "center" });

    pdf.setFillColor(...yellow);
    pdf.circle(width / 2, 75, 20, "F");
    pdf.setFillColor(...warmPaper);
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
    pdf.setFontSize(8.5);
    pdf.setTextColor(100, 111, 130);
    pdf.text(`Pelo seu excelente desempenho académico e sentido de responsabilidade demonstrados ao longo do ${trimester} trimestre,`, width / 2, 112, { align: "center", maxWidth: width - 48 });
    pdf.text(`enquanto aluno(a) da turma ${certificate.turmaName}, é-lhe atribuído o presente Certificado de Mérito.`, width / 2, 117, { align: "center", maxWidth: width - 48 });

    const tableX = margin;
    const tableY = 124;
    const tableWidth = width - margin * 2;
    const subjectWidth = tableWidth / certificate.subjects.length;
    const subjectColumns = certificate.subjects.map(({ disciplina }) => disciplina);
    pdf.setFont("Rubik", "bold");
    pdf.setFontSize(8.5);
    subjectColumns.forEach((subject, index) => {
      const x = tableX + index * subjectWidth;
      pdf.setFillColor(...darkInk);
      pdf.setDrawColor(...ivory);
      pdf.rect(x, tableY, subjectWidth, 10, "FD");
      pdf.setTextColor(255, 255, 255);
      pdf.text(fitText(pdf, subject.toLocaleUpperCase(), subjectWidth - 2, 8.5, 6), x + subjectWidth / 2, tableY + 6.5, { align: "center", maxWidth: subjectWidth - 2 });
    });
    const studentColumns = certificate.subjects.map(({ mt }) => new Intl.NumberFormat("pt-AO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(mt)));
    studentColumns.forEach((value, index) => {
      const x = tableX + index * subjectWidth;
      pdf.setFillColor(...warmPaper);
      pdf.setDrawColor(...ivory);
      pdf.rect(x, tableY + 10, subjectWidth, 13, "FD");
      pdf.setTextColor(35, 48, 69);
      pdf.setFont("Rubik", "bold");
      pdf.setFontSize(11);
      pdf.text(value, x + subjectWidth / 2, tableY + 18.5, { align: "center", maxWidth: subjectWidth - 2 });
    });

    pdf.setFont("Rubik", "normal");
    pdf.setFontSize(6.5);
    pdf.setTextColor(100, 111, 130);
    pdf.text(`Reconhecimento referente às ${certificate.subjects.length} disciplinas da matriz curricular.`, width / 2, 160, { align: "center" });

    const directorName = certificate.educationType ? directorNames[certificate.educationType] : "________________________";
    pdf.setDrawColor(...orange);
    pdf.setLineWidth(0.4);
    pdf.line(width / 2 - 35, 177, width / 2 + 35, 177);
    pdf.setFont("Rubik", "bold");
    pdf.setFontSize(8.5);
    pdf.setTextColor(...darkBlue);
    pdf.text(directorName, width / 2, 183, { align: "center" });
    pdf.setFont("Rubik", "normal");
    pdf.setFontSize(5.8);
    pdf.setTextColor(115, 127, 144);
    pdf.text("DIRECTOR(A) DA ESCOLA", width / 2, 188, { align: "center" });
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
