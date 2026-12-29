import { auth } from "@/auth";
import { ACTIVE_ACADEMIC_YEAR_COOKIE, ACTIVE_SCHOOL_COOKIE, getSchoolMemberships } from "@/lib/school-context";
import { ACADEMIC_YEARS, DEFAULT_ACADEMIC_YEAR, isAcademicYear } from "@/lib/academic-years";
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { PrismaClient } from "@prisma/client";
import { getRootAdmin } from "@/lib/root-admin";

declare global {
  var activeSchoolRoutePrisma: PrismaClient | undefined;
}

const prisma = globalThis.activeSchoolRoutePrisma ?? new PrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalThis.activeSchoolRoutePrisma = prisma;
}

export async function GET() {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });

  const [memberships, root] = await Promise.all([getSchoolMemberships(userId), getRootAdmin()]);
  const cookieStore = await cookies();
  const activeSchoolId = cookieStore.get(ACTIVE_SCHOOL_COOKIE)?.value;
  const selectedAcademicYear = cookieStore.get(ACTIVE_ACADEMIC_YEAR_COOKIE)?.value;
  const activeMembership = activeSchoolId
    ? memberships.find((membership) => membership.schoolId === activeSchoolId) ?? null
    : memberships.length === 1 ? memberships[0] : null;
  const canUsePresentations = activeMembership?.role === "PROFESSOR"
    || (activeMembership?.role === "COORDENADOR" && Boolean(await prisma.presentationAccess.findUnique({
        where: { schoolId_userId: { schoolId: activeMembership.schoolId, userId } },
        select: { schoolId: true },
      })));

  return NextResponse.json({
    memberships,
    activeSchoolId: activeMembership?.schoolId ?? null,
    role: activeMembership?.role ?? null,
    academicYear: (activeMembership?.role === "ADMIN" || activeMembership?.role === "DIRECCAO") && isAcademicYear(selectedAcademicYear) ? selectedAcademicYear : DEFAULT_ACADEMIC_YEAR,
    academicYears: activeMembership?.role === "ADMIN" || activeMembership?.role === "DIRECCAO" ? ACADEMIC_YEARS : [],
    canUsePresentations,
    isRoot: Boolean(root),
  }, { headers: { "Cache-Control": "private, no-store, max-age=0" } });
}

export async function POST(request: Request) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Pedido inválido" }, { status: 400 });
  }

  const schoolId = typeof body === "object" && body !== null && "schoolId" in body
    ? (body as { schoolId?: unknown }).schoolId
    : null;
  if (typeof schoolId !== "string" || !schoolId.trim()) {
    return NextResponse.json({ error: "Escola inválida" }, { status: 400 });
  }

  const membership = await prisma.schoolMembership.findUnique({
    where: { schoolId_userId: { schoolId, userId } },
    select: { schoolId: true, role: true, school: { select: { isActive: true } } },
  });
  if (!membership || !membership.school.isActive) return NextResponse.json({ error: "Sem acesso a esta escola" }, { status: 403 });

  const cookieStore = await cookies();
  cookieStore.set(ACTIVE_SCHOOL_COOKIE, membership.schoolId, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
  cookieStore.delete(ACTIVE_ACADEMIC_YEAR_COOKIE);

  const canUsePresentations = membership.role === "PROFESSOR"
    || (membership.role === "COORDENADOR" && Boolean(await prisma.presentationAccess.findUnique({
        where: { schoolId_userId: { schoolId: membership.schoolId, userId } },
        select: { schoolId: true },
      })));

  return NextResponse.json({ activeSchoolId: membership.schoolId, role: membership.role, academicYear: DEFAULT_ACADEMIC_YEAR, academicYears: membership.role === "ADMIN" || membership.role === "DIRECCAO" ? ACADEMIC_YEARS : [], canUsePresentations });
}
