import { jsPDF } from "jspdf";
import type { MeritStudent } from "@/lib/quadro-merito";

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
const blue = [76, 131, 197] as const;
const darkBlue = [33, 67, 112] as const;
const paleBlue = [225, 235, 248] as const;
const yellow = [255, 220, 100] as const;
const orange = [233, 124, 54] as const;
const softGray = [250, 247, 241] as const;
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
  const width = pdf.internal.pageSize.getWidth();
  const height = pdf.internal.pageSize.getHeight();
  const margin = 8;
  const trimester = trimesterLabels[input.trimester];

  input.certificates.forEach((certificate, certificateIndex) => {
    if (certificateIndex) pdf.addPage("a4", "landscape");
    pdf.setFillColor(255, 255, 255);
    pdf.rect(0, 0, width, height, "F");
    pdf.setFillColor(...softGray);
    pdf.roundedRect(7, 7, width - 14, height - 14, 4, 4, "F");
    pdf.setFillColor(255, 255, 255);
    pdf.roundedRect(10, 10, width - 20, height - 20, 3, 3, "F");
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

    if (input.logo) pdf.addImage(input.logo.data, input.logo.format, 16, 7, 21, 21, "school-logo", "FAST");
    if (input.qrCode) pdf.addImage(input.qrCode.data, input.qrCode.format, width - 25, height - 24, 18, 18, "school-website-qr", "FAST");

    const nameX = input.logo ? 42 : margin + 6;
    pdf.setTextColor(...ink);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(10.5);
    pdf.text(fitText(pdf, input.schoolName.toLocaleUpperCase(), width - nameX - 36, 10.5, 7), nameX, 12);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(7);
    pdf.setTextColor(93, 109, 133);
    if (input.schoolAddress) pdf.text(fitText(pdf, input.schoolAddress, width - nameX - 35, 7, 5.5), nameX, 17);
    const institution = certificate.educationType ? institutionLabels[certificate.educationType] : "";
    if (institution) {
      pdf.setFont("helvetica", "bold");
      pdf.setTextColor(...orange);
      pdf.setFontSize(6.7);
      pdf.text(fitText(pdf, institution, width - nameX - 35, 6.7, 5), nameX, 21);
    }
    if (input.schoolWebsite) {
      pdf.setFont("helvetica", "normal");
      pdf.setTextColor(93, 109, 133);
      pdf.setFontSize(6.7);
      pdf.text(fitText(pdf, input.schoolWebsite, width - nameX - 35, 6.7, 5), nameX, 25);
    }

    pdf.setFillColor(...orange);
    pdf.roundedRect(19, 30, width - 38, 1.1, 0.5, 0.5, "F");

    pdf.setFont("times", "bold");
    pdf.setTextColor(...darkBlue);
    pdf.setFontSize(18);
    pdf.text(`QUADRO DE MÉRITO / ${trimester} TRIMESTRE`, width / 2, 43, { align: "center" });
    pdf.setFontSize(12.5);
    pdf.text(`Ano Lectivo ${input.academicYear}`, width / 2, 52, { align: "center" });

    pdf.setFillColor(...yellow);
    pdf.circle(width / 2, 75, 20, "F");
    pdf.setFillColor(...paleBlue);
    pdf.circle(width / 2, 75, 18, "F");
    if (certificate.avatar) pdf.addImage(certificate.avatar.data, certificate.avatar.format, width / 2 - 17, 58, 34, 34, `student-avatar-${certificateIndex}-${certificate.id}`, "FAST");
    else {
      pdf.setFont("times", "bold");
      pdf.setFontSize(20);
      pdf.setTextColor(...blue);
      pdf.text(certificate.name.trim().charAt(0).toLocaleUpperCase(), width / 2, 82, { align: "center" });
    }
    pdf.setFont("times", "bold");
    pdf.setTextColor(...darkBlue);
    pdf.setFontSize(22);
    const studentName = fitText(pdf, certificate.name, width - 44, 22, 12);
    pdf.text(studentName, width / 2, 105, { align: "center" });
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(7.5);
    pdf.setTextColor(100, 111, 130);
    pdf.text(`Pelo seu excelente desempenho académico e sentido de responsabilidade demonstrados ao longo do ${trimester} trimestre,`, width / 2, 112, { align: "center", maxWidth: width - 48 });
    pdf.text(`enquanto aluno(a) da turma ${certificate.turmaName}, é-lhe atribuído o presente Certificado de Mérito.`, width / 2, 117, { align: "center", maxWidth: width - 48 });

    const tableX = margin;
    const tableY = 124;
    const tableWidth = width - margin * 2;
    const ordinalWidth = 17;
    const subjectWidth = (tableWidth - ordinalWidth) / certificate.subjects.length;
    const subjectColumns = ["disciplina", ...certificate.subjects.map(({ disciplina }) => disciplina)];
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(7.5);
    subjectColumns.forEach((subject, index) => {
      const x = index === 0 ? tableX : tableX + ordinalWidth + (index - 1) * subjectWidth;
      const cellWidth = index === 0 ? ordinalWidth : subjectWidth;
      pdf.setFillColor(...darkBlue);
      pdf.setDrawColor(255, 255, 255);
      pdf.rect(x, tableY, cellWidth, 10, "FD");
      pdf.setTextColor(255, 255, 255);
      const label = index === 0 ? "N.º" : subject;
      pdf.text(fitText(pdf, label.toLocaleUpperCase(), cellWidth - 2, 7.5, 5), x + cellWidth / 2, tableY + 6.5, { align: "center", maxWidth: cellWidth - 2 });
    });
    const studentColumns = ["1", ...certificate.subjects.map(({ mt }) => new Intl.NumberFormat("pt-AO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(mt)))];
    studentColumns.forEach((value, index) => {
      const x = index === 0 ? tableX : tableX + ordinalWidth + (index - 1) * subjectWidth;
      const cellWidth = index === 0 ? ordinalWidth : subjectWidth;
      pdf.setFillColor(...paleBlue);
      pdf.setDrawColor(255, 255, 255);
      pdf.rect(x, tableY + 10, cellWidth, 13, "FD");
      pdf.setTextColor(35, 48, 69);
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(8.5);
      pdf.text(value, x + cellWidth / 2, tableY + 18.5, { align: "center", maxWidth: cellWidth - 2 });
    });

    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(6.5);
    pdf.setTextColor(100, 111, 130);
    pdf.text(`Reconhecimento referente às ${certificate.subjects.length} disciplinas da matriz curricular.`, width / 2, 160, { align: "center" });

    const directorName = certificate.educationType ? directorNames[certificate.educationType] : "________________________";
    pdf.setFillColor(...softGray);
    pdf.roundedRect(width / 2 - 42, 168, 84, 25, 2, 2, "F");
    pdf.setDrawColor(...orange);
    pdf.setLineWidth(0.35);
    pdf.line(width / 2 - 31, 179, width / 2 + 31, 179);
    pdf.setFont("times", "bold");
    pdf.setFontSize(8);
    pdf.setTextColor(...darkBlue);
    pdf.text(directorName, width / 2, 184, { align: "center" });
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(5.8);
    pdf.setTextColor(115, 127, 144);
    pdf.text("DIRECTOR(A) DA ESCOLA", width / 2, 189, { align: "center" });

    pdf.setDrawColor(...blue);
    pdf.setLineWidth(0.6);
    pdf.roundedRect(4, 4, width - 8, height - 8, 2.5, 2.5, "S");
  });

  return pdf.output("arraybuffer");
}
