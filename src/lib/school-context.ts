import { PrismaClient } from "@prisma/client";
import { cookies } from "next/headers";
import { auth } from "@/auth";
import { DEFAULT_ACADEMIC_YEAR, isAcademicYear } from "@/lib/academic-years";

declare global {
  var schoolContextPrisma: PrismaClient | undefined;
}

const prisma = globalThis.schoolContextPrisma ?? new PrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalThis.schoolContextPrisma = prisma;
}

export const ACTIVE_SCHOOL_COOKIE = "active-school-id";
export const ACTIVE_ACADEMIC_YEAR_COOKIE = "active-academic-year";

export async function getSchoolContext(userId?: string) {
  const effectiveUserId = userId ?? (await auth())?.user?.id;
  if (!effectiveUserId) return null;

  const cookieStore = await cookies();
  const requestedSchoolId = cookieStore.get(ACTIVE_SCHOOL_COOKIE)?.value;
  const requestedAcademicYear = cookieStore.get(ACTIVE_ACADEMIC_YEAR_COOKIE)?.value;
  const memberships = await prisma.schoolMembership.findMany({
    where: { userId: effectiveUserId, school: { isActive: true } },
    include: {
      school: {
        select: { id: true, name: true, logoUrl: true, address: true, website: true, reportEmailTemplate: true, isActive: true, reportsEnabled: true },
      },
    },
    orderBy: [{ createdAt: "asc" }, { schoolId: "asc" }],
  });

  const membership = requestedSchoolId
    ? memberships.find((item) => item.schoolId === requestedSchoolId)
    : memberships.length === 1
      ? memberships[0]
      : null;

  if (!membership) return null;

  const closedAcademicYears = await prisma.academicYearClosure.findMany({
    where: { schoolId: membership.schoolId },
    select: { academicYear: true },
  });

  return {
    userId: effectiveUserId,
    schoolId: membership.schoolId,
    role: membership.role,
    academicYear: membership.role === "ADMIN" || membership.role === "DIRECCAO"
      ? (isAcademicYear(requestedAcademicYear) ? requestedAcademicYear : DEFAULT_ACADEMIC_YEAR)
      : undefined,
    closedAcademicYears: closedAcademicYears.map(({ academicYear }) => academicYear),
    school: membership.school,
  };
}

export async function getSchoolMemberships(userId: string) {
  return prisma.schoolMembership.findMany({
    where: { userId, school: { isActive: true } },
    select: {
      schoolId: true,
      role: true,
      school: { select: { id: true, name: true } },
    },
    orderBy: [{ createdAt: "asc" }, { schoolId: "asc" }],
  });
}
