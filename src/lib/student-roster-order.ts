import { Prisma } from "@prisma/client";

// Unordered students follow the saved document roster in alphabetical order.
export const studentRosterOrderBy: Prisma.StudentOrderByWithRelationInput[] = [
  { rosterOrder: { sort: "asc", nulls: "last" } },
  { name: "asc" },
  { id: "asc" },
];

export async function saveStudentRosterOrder(transaction: Prisma.TransactionClient, turmaId: string, orderedStudentIds: string[]) {
  // Serialize reorders and student imports for this turma.
  await transaction.$queryRaw`SELECT id FROM "Turma" WHERE id = ${turmaId} FOR UPDATE`;
  const students = await transaction.student.findMany({ where: { turmaId }, orderBy: studentRosterOrderBy, select: { id: true } });
  const validIds = new Set(students.map((student) => student.id));
  const ordered = [...new Set(orderedStudentIds)];
  if (ordered.some((id) => !validIds.has(id))) throw new Error("A lista contém alunos que não pertencem à turma.");
  const selected = new Set(ordered);
  const merged = [...ordered, ...students.map((student) => student.id).filter((id) => !selected.has(id))];
  if (merged.length) {
    const values = Prisma.join(merged.map((id, index) => Prisma.sql`(${id}, ${index})`));
    await transaction.$executeRaw`UPDATE "Student" AS s SET "rosterOrder" = v.position FROM (VALUES ${values}) AS v(id, position) WHERE s.id = v.id AND s."turmaId" = ${turmaId}`;
  }
  return ordered.length;
}