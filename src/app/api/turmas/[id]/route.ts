import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { getSchoolContext } from "@/lib/school-context";

export async function DELETE() {
  const session = await auth();
  const schoolContext = session?.user?.id ? await getSchoolContext(session.user.id) : null;

  if (!session?.user?.id) {
    return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  }

  if (!schoolContext || schoolContext.role !== "ADMIN") {
    return NextResponse.json({ error: "Acesso não autorizado" }, { status: 403 });
  }

  return NextResponse.json({ error: "As turmas não podem ser eliminadas. Preserve o histórico académico e deixe de usar a turma." }, { status: 405 });
}
