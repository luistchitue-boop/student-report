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
const paleBlue = [211, 221, 238] as const;
const yellow = [255, 247, 190] as const;
const softGray = [246, 248, 252] as const;
const trimesterLabels = { I: "I", II: "II", III: "III" } as const;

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
    pdf.setFillColor(...yellow);
    for (let row = 0; row < 3; row += 1) {
      for (let column = 0; column < 10; column += 1) {
        pdf.circle(width - 49 + column * 2.2, 5.5 + row * 2.2, 0.22, "F");
      }
    }

    if (input.logo) pdf.addImage(input.logo.data, input.logo.format, 16, 5, 23, 23, "school-logo", "FAST");
    if (input.qrCode) pdf.addImage(input.qrCode.data, input.qrCode.format, width - 25, height - 23, 19, 19, "school-website-qr", "FAST");

    const nameX = input.logo ? 42 : margin + 6;
    pdf.setTextColor(...ink);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(11);
    pdf.text(fitText(pdf, input.schoolName.toLocaleUpperCase(), width - nameX - 36, 11, 7), nameX, 12);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(7);
    pdf.setTextColor(93, 109, 133);
    if (input.schoolAddress) pdf.text(fitText(pdf, input.schoolAddress, width - nameX - 35, 7, 5.5), nameX, 17);
    if (input.schoolWebsite) pdf.text(fitText(pdf, input.schoolWebsite, width - nameX - 35, 7, 5.5), nameX, 21.5);

    pdf.setFont("times", "bold");
    pdf.setTextColor(...ink);
    pdf.setFontSize(19);
    pdf.text(`QUADRO DE MÉRITO / ${trimester} TRIMESTRE`, width / 2, 45, { align: "center" });
    pdf.setFontSize(13);
    pdf.text(`Ano Lectivo ${input.academicYear}`, width / 2, 56, { align: "center" });

    if (certificate.avatar) pdf.addImage(certificate.avatar.data, certificate.avatar.format, width / 2 - 18, 60, 36, 36, "student-avatar", "FAST");
    pdf.setFont("times", "bold");
    pdf.setTextColor(...ink);
    pdf.setFontSize(23);
    const studentName = fitText(pdf, certificate.name, width - 44, 23, 13);
    pdf.text(studentName, width / 2, 112, { align: "center" });
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8);
    pdf.setTextColor(100, 111, 130);
    pdf.text(`Pelo seu excelente desempenho académico demonstrado ao longo do ${trimester} trimestre,`, width / 2, 119, { align: "center" });
    pdf.text(`enquanto aluno(a) da turma ${certificate.turmaName}, é-lhe atribuído o presente Certificado de Mérito.`, width / 2, 124, { align: "center" });

    const tableX = margin;
    const tableY = 130;
    const tableWidth = width - margin * 2;
    const ordinalWidth = 17;
    const subjectWidth = (tableWidth - ordinalWidth) / certificate.subjects.length;
    const subjectColumns = ["disciplina", ...certificate.subjects.map(({ disciplina }) => disciplina)];
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(7.5);
    subjectColumns.forEach((subject, index) => {
      const x = index === 0 ? tableX : tableX + ordinalWidth + (index - 1) * subjectWidth;
      const cellWidth = index === 0 ? ordinalWidth : subjectWidth;
      pdf.setFillColor(...blue);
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

    pdf.setFillColor(...softGray);
    pdf.roundedRect(width / 2 - 53, 194, 106, 24, 2, 2, "F");
    pdf.setDrawColor(...blue);
    pdf.setLineWidth(0.35);
    pdf.line(width / 2 - 40, 205, width / 2 + 40, 205);
    pdf.setFont("times", "bold");
    pdf.setFontSize(9);
    pdf.setTextColor(...ink);
    pdf.text("A DIRECÇÃO DA ESCOLA", width / 2, 212, { align: "center" });
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(6);
    pdf.setTextColor(115, 127, 144);
    pdf.text(`Turma ${certificate.turmaName} · ${certificate.subjects.length} disciplinas com MT superior a 14/20`, width / 2, 224, { align: "center" });

    pdf.setDrawColor(...blue);
    pdf.setLineWidth(0.5);
    pdf.roundedRect(4, 4, width - 8, height - 8, 2.5, 2.5, "S");
  });

  return pdf.output("arraybuffer");
}
