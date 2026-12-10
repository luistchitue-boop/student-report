import * as XLSX from "xlsx";
import { turmaDocuments, type TurmaDocumentType } from "@/lib/turma-documents";

type Student = { name: string; active: boolean };

type SpreadsheetContext = {
  schoolName: string;
  turmaName: string;
  students: Student[];
};

function studentLabel(student: Student) {
  return student.active ? student.name : `${student.name} (Inactivo)`;
}

function addSheet(
  workbook: XLSX.WorkBook,
  sheetName: string,
  title: string,
  context: SpreadsheetContext,
  columns: string[],
  rows: unknown[][],
  now: Date,
) {
  const metadata: unknown[][] = [
    ["Escola", context.schoolName],
    ["Turma", context.turmaName],
    ["Documento", title],
    ["Gerado em", now.toISOString()],
    [],
    columns,
    ...rows,
  ];
  const sheet = XLSX.utils.aoa_to_sheet(metadata);
  const headerRow = 5;
  const finalRow = metadata.length - 1;
  sheet["!cols"] = columns.map((column, index) => ({
    wch: index === 0 ? 8 : index === 1 ? 34 : Math.min(24, Math.max(12, column.length + 2)),
  }));
  if (finalRow >= headerRow) {
    sheet["!autofilter"] = {
      ref: XLSX.utils.encode_range({ s: { r: headerRow, c: 0 }, e: { r: finalRow, c: columns.length - 1 } }),
    };
  }
  XLSX.utils.book_append_sheet(workbook, sheet, sheetName);
}

function rosterRows(students: Student[], extraColumns: number) {
  return students.map((student, index) => [index + 1, studentLabel(student), ...Array.from({ length: extraColumns }, () => "")]);
}

export function generateTurmaDocumentXlsx(
  context: SpreadsheetContext,
  type: TurmaDocumentType,
  now = new Date(),
) {
  const workbook = XLSX.utils.book_new();
  const title = turmaDocuments.find((document) => document.id === type)!.title;
  const roster = context.students;

  switch (type) {
    case "presenca-provas": {
      const columns = ["N.º", "Nome do(a) aluno(a)", "1.ª chamada - Data", "Presente (Sim / F)", "Entregou (Sim / F)", "2.ª chamada - Data", "Presente (Sim / F)", "Entregou (Sim / F)"];
      addSheet(workbook, "Presenças", title, context, columns, rosterRows(roster, columns.length - 2), now);
      addSheet(workbook, "Ocorrências", "Registo de ocorrências", context,
        ["Chamada", "Data", "N.º de alunos presentes", "N.º de alunos ausentes", "Falta justificada", "Descrição detalhada", "Vigilância assumida"],
        [["1.ª Chamada", "", "", "", "", "", ""], ["2.ª Chamada", "", "", "", "", "", ""]], now);
      break;
    }
    case "lista-alunos":
      addSheet(workbook, "Lista de alunos", title, context, ["N.º", "Nome"], rosterRows(roster, 0), now);
      break;
    case "folha-presenca":
      addSheet(workbook, "Folha presença", title, context,
        ["N.º", "Nome", ...Array.from({ length: 6 }, (_, index) => `Data ${index + 1}`)], rosterRows(roster, 6), now);
      break;
    case "presenca-entrega-provas":
      addSheet(workbook, "Entrega provas", title, context,
        ["N.º", "Nome do(a) aluno(a)", "Assinatura do(a) encarregado(a)", "Data", "Levou as provas (Sim / Não)", "Observações"], rosterRows(roster, 4), now);
      break;
    case "presenca-informacoes-gerais":
      addSheet(workbook, "Informações gerais", title, context,
        ["N.º", "Nome do(a) aluno(a)", "Assinatura do(a) encarregado(a)", "Observações"], rosterRows(roster, 2), now);
      break;
    case "presenca-visita-estudo":
      addSheet(workbook, "Visita de estudo", title, context,
        ["N.º", "Nome", "Assinatura"], rosterRows(roster, 1), now);
      break;
    case "objectos-confiscados":
      addSheet(workbook, "Objectos", title, context,
        ["N.º", "Nome", ...Array.from({ length: 3 }, (_, index) => [`Data ${index + 1}`, `Assinatura EdE ${index + 1}`]).flat()],
        rosterRows(roster, 6), now);
      break;
    case "avaliacoes-faltas":
      addSheet(workbook, "Avaliações e faltas", title, context,
        ["N.º", "Nome", ...Array.from({ length: 9 }, (_, index) => ["RT", "PA", "TP", "OE", "F"].map((mark) => `${index + 1}-${mark}`)).flat()],
        rosterRows(roster, 45), now);
      break;
    case "faltas-mensal":
      addSheet(workbook, "Faltas mensal", title, context,
        ["N.º", "Nome", ...Array.from({ length: 6 }, (_, index) => ["1", "2", "3", "4", "F", "J", "N"].map((mark) => `${index + 1}-${mark}`)).flat(), "M-F", "M-J", "M-N"],
        rosterRows(roster, 45), now);
      break;
    case "faltas-totais":
      addSheet(workbook, "Faltas totais", title, context,
        ["N.º", "Nome", ...Array.from({ length: 6 }, (_, index) => ["1.º TRI", "2.º TRI", "3.º TRI", "TOTAL"].map((period) => `${index + 1}-${period}`)).flat()],
        rosterRows(roster, 24), now);
      break;
    case "registo-ocorrencias":
      addSheet(workbook, "Ocorrências", title, context,
        ["Chamada", "Data", "N.º de alunos presentes", "N.º de alunos ausentes", "Falta justificada", "Descrição detalhada", "Vigilância assumida"],
        [["1.ª Chamada", "", "", "", "", "", ""], ["2.ª Chamada", "", "", "", "", "", ""]], now);
      break;
  }

  return XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });
}
