export const turmaDocuments = [
  {
    id: "presenca-provas",
    title: "Mapa de controlo de presença - provas escritas",
    description: "Presença e entrega das provas na primeira e segunda chamadas.",
  },
  {
    id: "lista-alunos",
    title: "Lista de alunos",
    description: "Lista nominal dos alunos da turma, incluindo os inactivos identificados.",
  },
  {
    id: "folha-presenca",
    title: "Folha de presenças",
    description: "Mapa em branco para registar a presença dos alunos em várias datas.",
  },
  {
    id: "presenca-entrega-provas",
    title: "Lista de presença com entrega de provas",
    description: "Presença, assinatura do encarregado e registo da entrega das provas.",
  },
  {
    id: "presenca-informacoes-gerais",
    title: "Lista de presença — informações gerais",
    description: "Lista de presenças com reunião, assinatura do encarregado e observações.",
  },
  {
    id: "presenca-visita-estudo",
    title: "Lista de presença — visitas de estudo",
    description: "Lista de participantes para visitas de estudo e atividades da turma.",
  },
  {
    id: "objectos-confiscados",
    title: "Lista de objectos confiscados",
    description: "Registo de três entregas de objectos ao encarregado de educação.",
  },
  {
    id: "avaliacoes-faltas",
    title: "Mapa de avaliações contínuas e faltas",
    description: "Registo de tarefas, provas, trabalhos, outras avaliações e faltas.",
  },
  {
    id: "faltas-mensal",
    title: "Mapa de faltas mensal",
    description: "Registo de faltas por semana, dia e totais mensais.",
  },
  {
    id: "faltas-totais",
    title: "Mapa de faltas — totais",
    description: "Resumo trimestral de faltas por disciplina.",
  },
  {
    id: "registo-ocorrencias",
    title: "Registo de ocorrências",
    description: "Registo de ocorrências e vigilância na primeira e segunda chamadas.",
  },
] as const;

export type TurmaDocumentType = (typeof turmaDocuments)[number]["id"];

export function isTurmaDocumentType(value: string): value is TurmaDocumentType {
  return turmaDocuments.some((document) => document.id === value);
}