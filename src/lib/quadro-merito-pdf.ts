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

const navy = [30, 58, 95] as const;
const deepNavy = [21, 45, 78] as const;
const gold = [224, 169, 52] as const;
const brightGold = [248, 205, 92] as const;
const red = [184, 55, 45] as const;
const ivory = [255, 250, 241] as const;
const warmPaper = [247, 238, 218] as const;
const sand = [235, 221, 188] as const;
const slate = [91, 104, 122] as const;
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
  const margin = 10;

  input.certificates.forEach((certificate, certificateIndex) => {
    if (certificateIndex) pdf.addPage("a4", "landscape");

    // Warm certificate paper with restrained geometric ornaments.
    pdf.setFillColor(...ivory);
    pdf.rect(0, 0, width, height, "F");

    pdf.setFillColor(...gold);
    pdf.rect(0, 0, 5.5, height, "F");
    pdf.setFillColor(...red);
    pdf.rect(5.5, 0, 2.2, height, "F");

    pdf.setFillColor(...navy);
    pdf.roundedRect(margin, 7, width - margin * 2, 28, 2.5, 2.5, "F");
    pdf.setFillColor(...brightGold);
    pdf.rect(margin, 34.5, width - margin * 2, 1.2, "F");

    // Decorative stamp-like dots in the style of the supplied visual reference.
    pdf.setFillColor(...brightGold);
    for (let row = 0; row < 3; row += 1) {
      for (let column = 0; column < 7; column += 1) {
        pdf.circle(width - 30 + column * 2.15, 10.5 + row * 2.15, 0.25, "F");
      }
    }

    // Corner motifs.
    pdf.setFillColor(...gold);
    pdf.circle(13, height - 13, 7.5, "F");
    pdf.setFillColor(...red);
    pdf.circle(13, height - 13, 4.5, "F");
    pdf.setFillColor(...brightGold);
    pdf.circle(width - 13, 41, 5.5, "F");
    pdf.setFillColor(...navy);
    pdf.circle(width - 13, 41, 3.2, "F");

    if (input.logo) pdf.addImage(input.logo.data, input.logo.format, margin + 5, 10.5, 20, 20, `school-logo-${certificateIndex}`, "FAST");

    const nameX = input.logo ? margin + 29 : margin + 7;
    pdf.setTextColor(255, 255, 255);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(11);
    pdf.text(fitText(pdf, input.schoolName.toLocaleUpperCase(), width - nameX - 51, 11, 7), nameX, 15);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(7);
    pdf.setTextColor(223, 230, 239);
    if (input.schoolAddress) pdf.text(fitText(pdf, input.schoolAddress, width - nameX - 51, 7, 5.5), nameX, 21);

    const institution = certificate.educationType ? institutionLabels[certificate.educationType] : "";
    if (institution) {
      pdf.setFont("helvetica", "bold");
      pdf.setTextColor(...brightGold);
      pdf.setFontSize(6.8);
      pdf.text(fitText(pdf, institution, width - nameX - 51, 6.8, 5), nameX, 27);
    }

    if (input.qrCode) pdf.addImage(input.qrCode.data, input.qrCode.format, width - 31, 10.5, 17.5, 17.5, `school-website-qr-${certificateIndex}`, "FAST");

    pdf.setTextColor(...navy);
    pdf.setFont("times", "bold");
    pdf.setFontSize(20);
    pdf.text(`QUADRO DE MÉRITO / ${input.trimester} TRIMESTRE`, width / 2, 47, { align: "center" });

    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(8);
    pdf.setTextColor(...red);
    pdf.text(`Ano Lectivo ${input.academicYear}`, width / 2, 54, { align: "center" });

    pdf.setFillColor(...gold);
    pdf.rect(width / 2 - 28, 57.5, 56, 0.7, "F");

    // Left award portrait and crest.
    const portraitX = 28;
    const portraitY = 65;
    pdf.setFillColor(...warmPaper);
    pdf.circle(portraitX + 23, portraitY + 22, 24, "F");
    pdf.setFillColor(...navy);
    pdf.circle(portraitX + 23, portraitY + 22, 21.5, "F");
    pdf.setFillColor(...brightGold);
    pdf.circle(portraitX + 23, portraitY + 22, 19.5, "F");
    pdf.setFillColor(...ivory);
    pdf.circle(portraitX + 23, portraitY + 22, 17.2, "F");

    if (certificate.avatar) {
      pdf.addImage(certificate.avatar.data, certificate.avatar.format, portraitX + 7, portraitY + 6, 32, 32, `student-avatar-${certificateIndex}-${certificate.id}`, "FAST");
    } else {
      pdf.setFont("times", "bold");
      pdf.setFontSize(24);
      pdf.setTextColor(...red);
      pdf.text(certificate.name.trim().charAt(0).toLocaleUpperCase(), portraitX + 23, portraitY + 27, { align: "center" });
    }

    // Laurel-like side marks and small merit badge.
    pdf.setDrawColor(...gold);
    pdf.setLineWidth(0.55);
    for (let side = -1; side <= 1; side += 2) {
      for (let i = 0; i < 5; i += 1) {
        const cy = portraitY + 10 + i * 6;
        const cx = portraitX + 23 + side * (20 + (i % 2) * 2);
        pdf.circle(cx, cy, 1.15, "S");
      }
    }

    pdf.setFillColor(...red);
    pdf.roundedRect(portraitX + 8, portraitY + 48, 30, 8, 4, 4, "F");
    pdf.setTextColor(255, 255, 255);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(6.5);
    pdf.text("ALUNO DE MÉRITO", portraitX + 23, portraitY + 53.2, { align: "center" });

    // Right certificate copy.
    const copyX = 82;
    const copyWidth = width - copyX - margin - 8;
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8);
    pdf.setTextColor(...slate);
    pdf.text("Este certificado é atribuído a", copyX, 68);

    pdf.setFont("times", "bold");
    pdf.setFontSize(23);
    pdf.setTextColor(...deepNavy);
    pdf.text(fitText(pdf, certificate.name, copyWidth - 8, 23, 13), copyX, 80);

    pdf.setDrawColor(...sand);
    pdf.setLineWidth(0.35);
    pdf.line(copyX, 84, copyX + copyWidth - 10, 84);

    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8.5);
    pdf.setTextColor(85, 96, 112);
    pdf.text(`Pelo seu excelente desempenho académico e sentido de responsabilidade demonstrados ao longo do ${input.trimester} trimestre,`, copyX, 93, { align: "left", maxWidth: copyWidth - 10 });
    pdf.text(`enquanto aluno(a) da turma ${certificate.turmaName}, é-lhe atribuído o presente reconhecimento.`, copyX, 99, { align: "left", maxWidth: copyWidth - 10 });

    // Grade panel: compact, editorial, and easy to scan.
    const tableX = copyX;
    const tableY = 108;
    const tableWidth = copyWidth - 10;
    const gradeColumnWidth = 22;
    const columns = certificate.subjects.length > 8 ? 2 : 1;
    const columnWidth = columns === 1 ? tableWidth : (tableWidth - 4) / 2;

    pdf.setFillColor(...navy);
    pdf.roundedRect(tableX, tableY, tableWidth, 10, 1.5, 1.5, "F");
    pdf.setTextColor(255, 255, 255);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(6.8);
    pdf.text("DESEMPENHO ACADÉMICO", tableX + 4, tableY + 6.5);

    const rowHeight = 7.1;
    certificate.subjects.forEach((subject, index) => {
      const column = columns === 1 ? 0 : index % columns;
      const row = columns === 1 ? index : Math.floor(index / columns);
      const x = tableX + column * (columnWidth + 4);
      const y = tableY + 10 + row * rowHeight;
      const subjectWidth = columnWidth - gradeColumnWidth;

      if (row % 2) pdf.setFillColor(...warmPaper);
      else pdf.setFillColor(...ivory);
      pdf.roundedRect(x, y, columnWidth, rowHeight - 0.5, 0.8, 0.8, "F");
      pdf.setTextColor(...deepNavy);
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(6.8);
      pdf.text(fitText(pdf, subject.disciplina, subjectWidth - 7, 6.8, 5), x + 3.5, y + 4.6);

      pdf.setFillColor(...gold);
      pdf.roundedRect(x + columnWidth - gradeColumnWidth + 2, y + 1.1, gradeColumnWidth - 4, rowHeight - 2.7, 1.1, 1.1, "F");
      pdf.setTextColor(...deepNavy);
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(7.2);
      const mt = new Intl.NumberFormat("pt-AO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(subject.mt));
      pdf.text(mt, x + columnWidth - gradeColumnWidth / 2, y + 4.7, { align: "center" });
    });

    // Signature and QR footer.
    const footerY = height - 20;
    pdf.setDrawColor(...navy);
    pdf.setLineWidth(0.45);
    pdf.line(copyX, footerY, copyX + 58, footerY);

    const directorName = certificate.educationType ? directorNames[certificate.educationType] : "________________________";
    pdf.setFont("times", "bold");
    pdf.setFontSize(8.5);
    pdf.setTextColor(...deepNavy);
    pdf.text(directorName, copyX + 29, footerY + 6, { align: "center" });
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(5.8);
    pdf.setTextColor(...slate);
    pdf.text("DIRECTOR(A) DA ESCOLA", copyX + 29, footerY + 10.5, { align: "center" });

    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(6);
    pdf.setTextColor(...slate);
    pdf.text(`Reconhecimento referente às ${certificate.subjects.length} disciplinas da matriz curricular.`, 82, height - 7);

    if (input.schoolWebsite) {
      pdf.setFontSize(5.8);
      pdf.text(fitText(pdf, input.schoolWebsite, 58, 5.8, 4.5), width - margin - 7, height - 7, { align: "right" });
    }
  });

  return pdf.output("arraybuffer");
}
