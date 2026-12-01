import { jsPDF } from "jspdf";
import { loadCardSchoolBranding } from "@/lib/student-id-cards-pdf";

type School = { id: string; name: string; logoUrl: string | null; address: string | null; website: string | null };
export type AccessPassType = "CONVIDADO" | "ENCARREGADO";

export async function generateAccessPassesPdf(school: School, type: AccessPassType, quantity: number) {
  const { logo, qrCode } = await loadCardSchoolBranding(school);
  const pdf = new jsPDF({ unit: "mm", format: "a4", compress: true });
  const ink = [48, 69, 92] as const;
  const width = 85.6;
  const height = 120;
  const label = type === "CONVIDADO" ? "CONVIDADO(A)" : "ENCARREGADO(A)";

  function fit(text: string, maxWidth: number, maxSize: number, minSize: number) {
    let size = maxSize;
    pdf.setFontSize(size);
    while (size > minSize && pdf.getTextWidth(text) > maxWidth) pdf.setFontSize(--size);
    let result = text;
    while (result.length > 1 && pdf.getTextWidth(result) > maxWidth) result = `${result.slice(0, -2).trimEnd()}...`;
    return result;
  }

  for (let index = 0; index < quantity; index += 1) {
    if (index && index % 4 === 0) pdf.addPage();
    const slot = index % 4;
    const x = 15 + (slot % 2) * 94.4;
    const y = 24 + Math.floor(slot / 2) * 128;
    pdf.setFillColor(247, 251, 254);
    pdf.setDrawColor(159, 185, 206);
    pdf.setLineWidth(0.35);
    pdf.rect(x, y, width, height, "FD");
    pdf.setFillColor(233, 209, 147);
    for (let row = 0; row < 7; row += 1) {
      for (let col = 0; col < 12; col += 1) {
        const weight = Math.max(0, 1 - Math.hypot((col - 5.5) / 6, (row - 3) / 4));
        pdf.circle(x + 4 + col * 2.5, y + 88 + row * 2.5, 0.13 + weight * 0.45, "F");
        pdf.circle(x + width - 4 - col * 2.5, y + 32 - row * 2.5, 0.13 + weight * 0.45, "F");
      }
    }
    pdf.setFillColor(225, 165, 165);
    pdf.rect(x, y + 107, width, 13, "F");
    pdf.setFillColor(255, 255, 255);
    pdf.setDrawColor(159, 185, 206);
    pdf.roundedRect(x + width / 2 - 7, y + 4, 14, 3, 1.5, 1.5, "FD");
    if (logo) pdf.addImage(logo, "PNG", x + 7, y + 12, 14, 14, "school-logo", "FAST");
    pdf.setTextColor(...ink);
    pdf.setFont("helvetica", "bold");
    const schoolX = logo ? x + 25 : x + 7;
    pdf.text(fit(school.name.toLocaleUpperCase(), logo ? width - 32 : width - 14, 10, 6), schoolX, y + 19);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(7);
    pdf.text("CREDENCIAL DE ACESSO", schoolX, y + 24);

    pdf.setFillColor(225, 237, 247);
    pdf.roundedRect(x + 6, y + 44, width - 12, 32, 3, 3, "F");
    pdf.setTextColor(112, 132, 150);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(8);
    pdf.text("ACESSO", x + width / 2, y + 53, { align: "center" });
    pdf.setTextColor(...ink);
    pdf.text(fit(label, width - 18, 19, 12), x + width / 2, y + 65, { align: "center" });

    if (qrCode) {
      pdf.addImage(qrCode, "PNG", x + width - 25, y + 87, 18, 18, "website-qr", "FAST");
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(6);
      pdf.text("Website da escola", x + width - 16, y + 106, { align: "center" });
    }
    pdf.setTextColor(...ink);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(8);
    pdf.text("IDENTIFICAÇÃO", x + 8, y + 115);
    pdf.setFont("helvetica", "normal");
    pdf.text("ESCOLAR", x + width - 8, y + 115, { align: "right" });
  }
  return pdf.output("arraybuffer");
}