export const turmaDocuments = [
  {
    id: "presenca-provas",
    title: "Mapa de controlo de presença - provas escritas",
    description: "Presença e entrega das provas na primeira e segunda chamadas.",
  },
  {
    id: "lista-alunos",
    title: "Lista de alunos",
    description: "Lista nominal dos alunos ativos da turma para consulta ou impressão.",
  },
  {
    id: "folha-presenca",
    title: "Folha de presenças",
    description: "Mapa em branco para registar a presença dos alunos em várias datas.",
  },
] as const;

export type TurmaDocumentType = (typeof turmaDocuments)[number]["id"];

export function isTurmaDocumentType(value: string): value is TurmaDocumentType {
  return turmaDocuments.some((document) => document.id === value);
}