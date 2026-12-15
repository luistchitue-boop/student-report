export type ComponenteCurricular = "SOCIOCULTURAL" | "CIENTIFICA" | "TECNICA_PRATICA";
export type TipoExame = "NENHUM" | "ESCRITO" | "PRATICO" | "COMBINADO";
export type SituacaoFinal = "TRANSITA" | "ADMITIDO_EXAME" | "RECURSO" | "NAO_TRANSITA" | "REPROVADO_FALTAS" | "CONCLUIDO";
export type FaseAvaliacao = "ANTES_EXAMES" | "APOS_EXAMES_ORDINARIOS" | "APOS_EXAMES_RECURSO";
export type ClassePauta = 10 | 11 | 12 | 13;

export interface MatrizCurricular {
  curso: string;
  classe: ClassePauta;
  disciplinas: Array<{
    disciplina: string;
    componente: ComponenteCurricular;
    isNuclear: boolean;
    temExameFinal: boolean;
    tipoExame: TipoExame;
    pesoExameEscrito: number;
    pesoExamePratico: number;
  }>;
  pesoCurricular: number;
  pesoEstagio: number;
  pesoPAP: number;
  limiteFaltasTotal: number | null;
  exameRecursoDirecto: boolean;
}

export interface AvaliacaoTrimestral {
  ac21?: number | null;
  ac22?: number | null;
  ac23?: number | null;
  npp1?: number | null;
  npp2?: number | null;
  npp3?: number | null;
  mac1: number | null;
  npt1: number | null;
  mac2: number | null;
  npt2: number | null;
  mac3: number | null;
  npt3: number | null;
}

export interface Exame {
  tipo: TipoExame;
  nota?: number | null;
  notaEscrita?: number | null;
  notaPratica?: number | null;
  pesoEscrito?: number;
  pesoPratico?: number;
}

export interface PautaDisciplina extends AvaliacaoTrimestral {
  disciplina: string;
  isNuclear: boolean;
  temExameFinal: boolean;
  tipoExame: TipoExame;
  mt1: number | null;
  mt2: number | null;
  mt3: number | null;
  mfd: number | null;
  admitidoExame: boolean;
  examePendente: boolean;
}

export interface AlunoPauta {
  classe: ClassePauta;
  faltasInjustificadas?: number;
  limiteFaltas?: number | null;
  limiteFaltasCriticas?: number | null;
  nec?: number | null;
  npap?: number | null;
  mediaGlobal10a12?: number | null;
  pesoCurricular?: number;
  pesoEstagio?: number;
  pesoPAP?: number;
  classificacaoFinalCurso?: number | null;
}

export interface NotaDisciplinaSituacao {
  mfd: number | null;
  mt3?: number | null;
  isNuclear?: boolean;
  temExameFinal?: boolean;
  faltasInjustificadas?: number;
  limiteFaltas?: number | null;
}

export interface ResumoFinalAluno {
  alunoId: string;
  situacao: SituacaoFinal;
  disciplinasNegativas: string[];
  disciplinasNuclearesNegativas: string[];
  mediaGlobal10a12: number | null;
  nec: number | null;
  npap: number | null;
  cfc: number | null;
}

export function arredondarIntermedio(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function calcularMAC(avaliacoesContinuas: number[]): number | null {
  if (!avaliacoesContinuas.length || avaliacoesContinuas.some((value) => !Number.isFinite(value) || value < 0 || value > 20)) return null;
  return arredondarIntermedio(avaliacoesContinuas.reduce((sum, value) => sum + value, 0) / avaliacoesContinuas.length);
}

export function calcularMACComAC2(ac1: number | null, ac2: number | null): number | null {
  if (ac1 === null || ac2 === null || !Number.isFinite(ac1) || !Number.isFinite(ac2) || ac1 < 0 || ac1 > 20 || ac2 < 0 || ac2 > 20) return null;
  return arredondarIntermedio((ac1 + ac2) / 2);
}

const weeklyAc1TermPattern = /^Semanal:(\d{4}-\d{2}-\d{2}):(\d{4}-\d{2}-\d{2})$/;

export function getTrimesterMonthlyReportCutoff(academicYear: string, trimester: "I" | "II" | "III"): string {
  const startYear = Number(academicYear.slice(0, 4));
  if (!Number.isInteger(startYear) || startYear < 1900 || startYear > 9998) return "";
  if (trimester === "I") return `${startYear}-11-30`;
  if (trimester === "II") return `${startYear + 1}-03-31`;
  return `${startYear + 1}-06-30`;
}

export function calcularMACMaisRecenteAC1(grades: Array<{ term: string; value: number; assessmentType: string | null }>, academicYear: string, trimester: "I" | "II" | "III"): number | null {
  const cutoff = getTrimesterMonthlyReportCutoff(academicYear, trimester);
  if (!cutoff) return null;
  const weeklyAc1 = grades.filter((grade) => {
    if (grade.assessmentType !== null) return false;
    const term = weeklyAc1TermPattern.exec(grade.term);
    return Boolean(term && term[2] <= cutoff);
  });
  return calcularMAC(weeklyAc1.map((grade) => grade.value));
}

export type PautaGradeSource = { value: number; term: string; assessmentType: string | null; trimester: "I" | "II" | "III" | null; createdAt: Date };

/** Monthly AC1 uses the weekly records fully contained within each calendar month, as in monthly reports. */
export function calcularMediasMensaisAC1(grades: readonly Pick<PautaGradeSource, "term" | "value" | "assessmentType">[], start: Date): [number | null, number | null, number | null] {
  return [0, 1, 2].map((offset) => {
    const monthStart = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + offset, 1)).toISOString().slice(0, 10);
    const nextMonth = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + offset + 1, 1)).toISOString().slice(0, 10);
    const values = grades.filter((grade) => {
      if (grade.assessmentType !== null) return false;
      const period = weeklyAc1TermPattern.exec(grade.term);
      return Boolean(period && period[1] >= monthStart && period[1] < nextMonth && period[2] >= period[1] && period[2] < nextMonth);
    }).map((grade) => grade.value);
    return calcularMAC(values);
  }) as [number | null, number | null, number | null];
}

/** One source of truth for the council, pauta and parent bulletin grade columns. */
export function calcularNotasTrimestrais(
  grades: readonly PautaGradeSource[], academicYear: string, trimester: "I" | "II" | "III",
  educationType: "ENSINO_GERAL" | "ENSINO_TECNICO" | null, saved?: AvaliacaoTrimestral | null,
) {
  const second = (period: "I" | "II" | "III") => grades
    .filter((grade) => grade.trimester === period && grade.assessmentType === "AC2")
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0]?.value ?? null;
  const exam = (period: "I" | "II" | "III") => grades.find((grade) => grade.trimester === period && grade.assessmentType === "NPT")?.value ?? null;
  const ac1 = {
    I: calcularMACMaisRecenteAC1([...grades], academicYear, "I") ?? saved?.mac1 ?? null,
    II: calcularMACMaisRecenteAC1([...grades], academicYear, "II") ?? saved?.mac2 ?? null,
    III: calcularMACMaisRecenteAC1([...grades], academicYear, "III") ?? saved?.mac3 ?? null,
  };
  const ac2 = { I: second("I"), II: second("II"), III: second("III") };
  const npp = (period: "I" | "II" | "III") => calcularMAC(grades.filter((grade) => grade.trimester === period && grade.assessmentType === "NPP").map((grade) => grade.value));
  const nppValues = { I: npp("I"), II: npp("II"), III: npp("III") };
  const mac = (period: "I" | "II" | "III") => educationType === "ENSINO_GERAL" ? calcularMACComAC2(ac1[period], ac2[period]) : ac1[period];
  const avaliacoes: AvaliacaoTrimestral = {
    ac21: ac2.I, ac22: ac2.II, ac23: ac2.III,
    npp1: nppValues.I, npp2: nppValues.II, npp3: nppValues.III,
    mac1: mac("I"), npt1: exam("I") ?? saved?.npt1 ?? null,
    mac2: mac("II"), npt2: exam("II") ?? saved?.npt2 ?? null,
    mac3: mac("III"), npt3: exam("III") ?? saved?.npt3 ?? null,
  };
  return { avaliacoes, npp: nppValues[trimester], ac1: ac1[trimester], ac2: ac2[trimester] };
}

export function calcularMT(mac: number | null, npt: number | null): number | null {
  if (mac === null || npt === null || !Number.isFinite(mac) || !Number.isFinite(npt) || mac < 0 || mac > 20 || npt < 0 || npt > 20) return null;
  return arredondarIntermedio((mac + npt) / 2);
}

export function calcularMTTecnico(mac: number | null | undefined, npp: number | null | undefined, npt: number | null | undefined): number | null {
  if ([mac, npp, npt].some((value) => value == null || !Number.isFinite(value) || value < 0 || value > 20)) return null;
  return arredondarIntermedio((mac! + npp! + npt!) / 3);
}

export function calcularMT3(input: Pick<AvaliacaoTrimestral, "mac1" | "npt1" | "mac2" | "npt2" | "mac3" | "npt3" | "npp1" | "npp2" | "npp3"> & { classe: ClassePauta; temExameFinal: boolean; usarNPT3?: boolean; educationType?: "ENSINO_GERAL" | "ENSINO_TECNICO" | null }): number | null {
  const calcular = (mac: number | null, npp: number | null | undefined, npt: number | null) => input.educationType === "ENSINO_TECNICO" ? calcularMTTecnico(mac, npp, npt) : calcularMT(mac, npt);
  if (input.classe === 12 && input.temExameFinal && !input.usarNPT3) {
    const mt1 = calcular(input.mac1, input.npp1, input.npt1);
    const mt2 = calcular(input.mac2, input.npp2, input.npt2);
    if (mt1 === null || mt2 === null || input.mac3 === null) return null;
    return arredondarIntermedio((mt1 + mt2 + input.mac3) / 3);
  }
  return calcular(input.mac3, input.npp3, input.npt3);
}

export function calcularNotaExame(exame: Exame): number | null {
  let value: number | null;
  if (exame.tipo === "ESCRITO" || exame.tipo === "PRATICO") value = exame.nota ?? null;
  else if (exame.tipo === "COMBINADO") {
    const writtenWeight = exame.pesoEscrito ?? 0.4;
    const practicalWeight = exame.pesoPratico ?? 0.6;
    if (exame.notaEscrita == null || exame.notaPratica == null || writtenWeight < 0 || practicalWeight < 0 || Math.abs(writtenWeight + practicalWeight - 1) > 0.0001) return null;
    value = exame.notaEscrita * writtenWeight + exame.notaPratica * practicalWeight;
  } else return null;
  return value !== null && Number.isFinite(value) && value >= 0 && value <= 20 ? arredondarIntermedio(value) : null;
}

export function calcularMFD(input: {
  classe: ClassePauta;
  mt1: number | null;
  mt2: number | null;
  mt3: number | null;
  temExameFinal: boolean;
  exame?: Exame | null;
  exameRecurso?: Exame | null;
  exameRecursoDirecto?: boolean;
  faltasInjustificadas?: number;
  limiteFaltas?: number | null;
}): { mfd: number | null; admitidoExame: boolean; reprovadoFaltas: boolean; examePendente: boolean } {
  const reprovadoFaltas = input.limiteFaltas != null && (input.faltasInjustificadas ?? 0) > input.limiteFaltas;
  if (reprovadoFaltas) return { mfd: input.mt3 === null ? null : Math.round(input.mt3), admitidoExame: false, reprovadoFaltas: true, examePendente: false };
  if (input.mt3 === null) return { mfd: null, admitidoExame: false, reprovadoFaltas: false, examePendente: false };
  const examRequired = input.classe === 12 && input.temExameFinal;
  if (!examRequired) {
    if (input.mt1 === null || input.mt2 === null) return { mfd: null, admitidoExame: false, reprovadoFaltas: false, examePendente: false };
    return { mfd: Math.round((input.mt1 + input.mt2 + input.mt3) / 3), admitidoExame: false, reprovadoFaltas: false, examePendente: false };
  }
  if (input.mt3 < 7) return { mfd: Math.round(input.mt3), admitidoExame: false, reprovadoFaltas: false, examePendente: false };
  const examScore = input.exame ? calcularNotaExame(input.exame) : null;
  if (examScore === null) return { mfd: null, admitidoExame: true, reprovadoFaltas: false, examePendente: true };
  let mfd = Math.round((0.5 * input.mt3) + (0.5 * examScore));
  if (mfd < 10 && input.exameRecurso) {
    const resourceScore = calcularNotaExame(input.exameRecurso);
    if (resourceScore !== null) mfd = input.exameRecursoDirecto ? Math.round(resourceScore) : Math.round((0.5 * input.mt3) + (0.5 * resourceScore));
  }
  return { mfd, admitidoExame: true, reprovadoFaltas: false, examePendente: false };
}

export function calcularPautaDisciplina(input: {
  disciplina: string;
  matriz: MatrizCurricular["disciplinas"][number];
  avaliacoes: AvaliacaoTrimestral;
  classe: ClassePauta;
  usarNPT3?: boolean;
  educationType?: "ENSINO_GERAL" | "ENSINO_TECNICO" | null;
  exame?: Exame | null;
  exameRecurso?: Exame | null;
  exameRecursoDirecto?: boolean;
  faltasInjustificadas?: number;
  limiteFaltas?: number | null;
}): PautaDisciplina {
  const mt1 = input.educationType === "ENSINO_TECNICO" ? calcularMTTecnico(input.avaliacoes.mac1, input.avaliacoes.npp1, input.avaliacoes.npt1) : calcularMT(input.avaliacoes.mac1, input.avaliacoes.npt1);
  const mt2 = input.educationType === "ENSINO_TECNICO" ? calcularMTTecnico(input.avaliacoes.mac2, input.avaliacoes.npp2, input.avaliacoes.npt2) : calcularMT(input.avaliacoes.mac2, input.avaliacoes.npt2);
  const mt3 = calcularMT3({ ...input.avaliacoes, classe: input.classe, temExameFinal: input.matriz.temExameFinal, usarNPT3: input.usarNPT3, educationType: input.educationType });
  const final = calcularMFD({ classe: input.classe, mt1, mt2, mt3, temExameFinal: input.matriz.temExameFinal, exame: input.exame, exameRecurso: input.exameRecurso, exameRecursoDirecto: input.exameRecursoDirecto, faltasInjustificadas: input.faltasInjustificadas, limiteFaltas: input.limiteFaltas });
  return { disciplina: input.disciplina, isNuclear: input.matriz.isNuclear, temExameFinal: input.matriz.temExameFinal, tipoExame: input.matriz.tipoExame, ...input.avaliacoes, mt1, mt2, mt3, mfd: final.mfd, admitidoExame: final.admitidoExame, examePendente: final.examePendente };
}

export function calcularCFC(input: { mediaGlobal10a12: number; nec: number; npap: number; pesoCurricular?: number; pesoEstagio?: number; pesoPAP?: number }): number | null {
  const { mediaGlobal10a12, nec, npap } = input;
  if ([mediaGlobal10a12, nec, npap].some((value) => !Number.isFinite(value) || value < 0 || value > 20)) return null;
  const curricular = input.pesoCurricular ?? 0.5;
  const internship = input.pesoEstagio ?? 0.2;
  const pap = input.pesoPAP ?? 0.3;
  if ([curricular, internship, pap].some((weight) => !Number.isFinite(weight) || weight < 0) || Math.abs(curricular + internship + pap - 1) > 0.0001) return null;
  return Math.round(mediaGlobal10a12 * curricular + nec * internship + npap * pap);
}

export function avaliarTransicao(aluno: AlunoPauta, notasDisciplinas: NotaDisciplinaSituacao[], fase: FaseAvaliacao = "ANTES_EXAMES"): SituacaoFinal {
  const totalAbsences = aluno.faltasInjustificadas ?? 0;
  if ((aluno.limiteFaltas != null && totalAbsences > aluno.limiteFaltas)
    || notasDisciplinas.some((subject) => subject.isNuclear && subject.limiteFaltas != null && (subject.faltasInjustificadas ?? 0) > subject.limiteFaltas)) return "REPROVADO_FALTAS";
  if (aluno.classe === 13) {
    const cfc = aluno.classificacaoFinalCurso ?? (aluno.nec != null && aluno.npap != null && aluno.mediaGlobal10a12 != null
      ? calcularCFC({ mediaGlobal10a12: aluno.mediaGlobal10a12, nec: aluno.nec, npap: aluno.npap, pesoCurricular: aluno.pesoCurricular, pesoEstagio: aluno.pesoEstagio, pesoPAP: aluno.pesoPAP })
      : null);
    return cfc === null ? "NAO_TRANSITA" : cfc >= 10 ? "CONCLUIDO" : "NAO_TRANSITA";
  }
  if (aluno.classe === 10 || aluno.classe === 11) {
    if (notasDisciplinas.some((subject) => subject.mfd === null)) return "NAO_TRANSITA";
    const negative = notasDisciplinas.filter((subject) => subject.mfd !== null && subject.mfd < 10);
    const nuclearNegative = negative.filter((subject) => subject.isNuclear).length;
    return negative.length <= 2 && nuclearNegative < 2 ? "TRANSITA" : "NAO_TRANSITA";
  }
  if (fase === "ANTES_EXAMES") {
    return notasDisciplinas.some((subject) => subject.temExameFinal && subject.mt3 != null && subject.mt3 >= 7) ? "ADMITIDO_EXAME" : "NAO_TRANSITA";
  }
  if (notasDisciplinas.some((subject) => subject.mfd === null)) return "NAO_TRANSITA";
  const negativeCount = notasDisciplinas.filter((subject) => subject.mfd !== null && subject.mfd < 10).length;
  if (fase === "APOS_EXAMES_RECURSO") return negativeCount === 0 ? "TRANSITA" : "NAO_TRANSITA";
  if (negativeCount === 0) return "TRANSITA";
  return negativeCount <= 2 ? "RECURSO" : "NAO_TRANSITA";
}

export const PautaCalculatorService = {
  calcularMAC,
  calcularMACComAC2,
  calcularMT,
  calcularMTTecnico,
  calcularMT3,
  calcularNotaExame,
  calcularMFD,
  calcularPautaDisciplina,
  calcularCFC,
  avaliarTransicao,
};
