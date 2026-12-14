# Especificação Técnica: Motor de Cálculo e Gestão de Pautas Escolares (Ensino Técnico-Profissional - Angola)

Atua como um Engenheiro de Software Sénior especialista em sistemas de gestão académica. Preciso que implementes o modelo de dados, a lógica de negócio e os serviços de cálculo de notas e pautas para o **Ensino Secundário Técnico-Profissional (ESTP) de Angola**, seguindo rigorosamente o Regulamento da Avaliação das Aprendizagens do Ministério da Educação (MED - Decretos Presidencial n.º 167/23 e Executivo n.º 04/2026).

---

## 1. Regras Gerais de Escala e Arredondamento
- **Escala Numérica:** Todas as avaliações são registadas de `0.00` a `20.00`.
- **Precisão Intermédia:** Manter 2 casas decimais (sem arredondar para inteiro) nos cálculos intermédios (`MAC`, `MT1`, `MT2`, `MT3`, `MEC`).
- **Arredondamento Final:** Aplicar arredondamento para número inteiro apenas na **Média Final da Disciplina (`MFD`)** e na **Classificação Final do Curso (`CFC`)**, usando a regra matemática padrão (`Math.round`: decimal >= 0.5 arredonda para cima; < 0.5 arredonda para baixo).
- **Nota de Aprovação:** `MFD >= 10` (após arredondamento).

---

## 2. Estrutura Curricular Configurável (Sem Hardcoding)
Não faças *hardcode* das disciplinas com exame. Cria uma configuração por `Curso`, `Classe` (10.ª, 11.ª, 12.ª, 13.ª) e `Disciplina` com os seguintes atributos:
- `componente`: `'SOCIOCULTURAL' | 'CIENTIFICA' | 'TECNICA_PRATICA'`
- `is_nuclear`: `boolean` (indica se é disciplina estruturante da especialidade técnica)
- `tem_exame_final`: `boolean` (aplicável principalmente na 12.ª classe)
- `tipo_exame`: `'NENHUM' | 'ESCRITO' | 'PRATICO' | 'COMBINADO'`
- `peso_exame_escrito`: `number` (default `0.40` ou `0.50` quando `COMBINADO`)
- `peso_exame_pratico`: `number` (default `0.60` ou `0.50` quando `COMBINADO`)

---

## 3. Fórmulas de Cálculo por Classe e Trimestre

### A. Média das Avaliações Contínuas (`MAC`)
Aplicável aos trimestres 1, 2 e 3 (`MAC1`, `MAC2`, `MAC3`). Nota: A antiga `NPP` está integrada nas avaliações contínuas.
- `MAC = soma(avaliacoes_continuas) / count(avaliacoes_continuas)`

### B. 1.º e 2.º Trimestres (`MT1` e `MT2`) — Todas as classes (10.ª a 12.ª)
Ambos os trimestres possuem Nota da Prova Trimestral (`NPT1`, `NPT2`):
- `MT1 = (MAC1 + NPT1) / 2`
- `MT2 = (MAC2 + NPT2) / 2`

### C. 3.º Trimestre (`MT3`) — Regra Condicional
1. **Classes de Transição (10.ª e 11.ª Classe) OU Disciplinas sem Exame na 12.ª Classe:**
   - Possuem Prova Trimestral (`NPT3`).
   - `MT3 = (MAC3 + NPT3) / 2`
2. **Classe de Exame (12.ª Classe — Disciplinas com `tem_exame_final = true`):**
   - **Não existe `NPT3`**. O 3.º trimestre serve de fecho de frequência para admissão ao exame.
   - `MT3 = (MT1 + MT2 + MAC3) / 3`

### D. Média Final da Disciplina (`MFD`)
1. **Classes de Transição (10.ª e 11.ª) OU Disciplinas sem Exame na 12.ª:**
   - `MFD = Math.round((MT1 + MT2 + MT3) / 3)`
2. **12.ª Classe (Disciplinas com `tem_exame_final = true`):**
   - **Regra de Admissão a Exame:** O aluno só vai a exame se `MT3 >= 7.0` e não tiver reprovado por faltas. Se `MT3 < 7.0`, o aluno é `REPROVADO` directamente (`MFD = Math.round(MT3)`).
   - **Cálculo da Nota de Exame (`NE`):**
     - Se `tipo_exame == 'ESCRITO'` ou `'PRATICO'`: `NE = nota_exame`
     - Se `tipo_exame == 'COMBINADO'`: `NE = (nota_escrita * peso_exame_escrito) + (nota_pratica * peso_exame_pratico)`
   - **Cálculo da `MFD`:**
     - `MFD = Math.round((0.5 * MT3) + (0.5 * NE))`
   - **Exame de Recurso (Época Especial):** Se após o exame ordinário `MFD < 10` (e o aluno tiver no máximo 2 disciplinas negativas no total), pode fazer Exame de Recurso (`NER`). A nova `MFD` substitui a anterior usando `NER` (ou `(0.5 * MT3) + (0.5 * NER)`, tornar configurável via flag global do ano lectivo).

### E. 13.ª Classe (Estágio Curricular e PAP)
Na 13.ª classe não há trimestres letivos convencionais:
- Registar nota do **Estágio Curricular Supervisionado (`NEC`)** (1.º e 2.º trimestres).
- Registar nota da **Prova de Aptidão Profissional (`NPAP`)** (3.º trimestre).
- **Classificação Final do Curso (`CFC`):**
  - `CFC = Math.round((Media_Global_10_12 * peso_curricular) + (NEC * peso_estagio) + (NPAP * peso_pap))` (pesos padrão configuráveis: `0.50`, `0.20`, `0.30`).

---

## 4. Algoritmo de Situação Final do Aluno (Transição / Retenção)
Implementa uma função `calcularSituacaoFinalAluno(aluno, notasDisciplinas)` que retorne um dos estados: `'TRANSITA'`, `'ADMITIDO_EXAME'`, `'RECURSO'`, `'NAO_TRANSITA'`, `'REPROVADO_FALTAS'`, `'CONCLUIDO'`:

1. **Faltas:** Se `faltas_injustificadas > limite_faltas` em disciplinas críticas ou total -> `'REPROVADO_FALTAS'`.
2. **10.ª e 11.ª Classes:**
   - Contar disciplinas com `MFD < 10` (`negativas`) e quantas delas têm `is_nuclear == true`.
   - Se `negativas == 0` -> `'TRANSITA'`.
   - Se `negativas <= 2` E `negativas_nucleares < 2` -> `'TRANSITA'` (com indicação de disciplinas em atraso/deficiência).
   - Caso contrário (`negativas >= 3` ou `2 negativas nucleares`) -> `'NAO_TRANSITA'`.
3. **12.ª Classe:**
   - Antes dos exames: Verificar elegibilidade por disciplina (`MT3 >= 7.0`).
   - Após exames ordinários: Se `negativas == 0` -> `'TRANSITA'` (apto para a 13.ª classe). Se `negativas <= 2` -> `'RECURSO'`. Se `negativas >= 3` -> `'NAO_TRANSITA'`.
   - Após exames de recurso: Se `negativas == 0` -> `'TRANSITA'`. Se `negativas >= 1` -> `'NAO_TRANSITA'` (para entrar na 13.ª classe não pode ter disciplinas pendentes, salvo excepção configurável).

---

## 5. Tarefas de Implementação
Com base nesta especificação, gera:
1. **Modelos / Interfaces / Schemas** (adaptados à stack do projecto atual) para `MatrizCurricular`, `AvaliacaoTrimestral`, `Exame`, `PautaDisciplina` e `ResumoFinalAluno`.
2. **Serviço de Cálculo (`PautaCalculatorService`)** limpo, puramente funcional, com métodos isolados para cada fórmula (`calcularMAC`, `calcularMT`, `calcularMFD`, `avaliarTransicao`).
3. **Testes Unitários** cobrindo todos os cenários de borda: arredondamentos (ex.: `9.49 -> 9` vs `9.50 -> 10`), aluno da 12.ª classe excluído do exame por `MT3 < 7`, exames combinados com pesos 40/60, transição na 10.ª classe com 2 negativas não nucleares vs 2 negativas nucleares, e cálculo final da 13.ª classe.
