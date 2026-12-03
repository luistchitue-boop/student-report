import { auth } from "@/auth";
import { getSchoolContext, ACTIVE_ACADEMIC_YEAR_COOKIE } from "@/lib/school-context";
import { ACADEMIC_YEARS, isAcademicYear } from "@/lib/academic-years";
import { cookies } from "next/headers";

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return Response.json({ error: "Não autenticado." }, { status: 401 });
  const schoolContext = await getSchoolContext(session.user.id);
  if (!schoolContext || (schoolContext.role !== "ADMIN" && schoolContext.role !== "DIRECCAO")) {
    return Response.json({ error: "Apenas administradores e Direção podem mudar o ano lectivo." }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Pedido inválido." }, { status: 400 });
  }
  const academicYear = typeof body === "object" && body !== null && "academicYear" in body
    ? (body as { academicYear?: unknown }).academicYear
    : null;
  if (!isAcademicYear(academicYear)) return Response.json({ error: "Ano lectivo inválido." }, { status: 400 });

  const cookieStore = await cookies();
  cookieStore.set(ACTIVE_ACADEMIC_YEAR_COOKIE, academicYear, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
  return Response.json({ academicYear, academicYears: ACADEMIC_YEARS }, { headers: { "Cache-Control": "private, no-store, max-age=0" } });
}
