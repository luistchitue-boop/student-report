import { createHash } from "node:crypto";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

export const runtime = "nodejs";

declare global { var staffPasswordResetPrisma: PrismaClient | undefined; }
const prisma = globalThis.staffPasswordResetPrisma ?? new PrismaClient();
if (process.env.NODE_ENV !== "production") globalThis.staffPasswordResetPrisma = prisma;

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const token = typeof body.token === "string" ? body.token : "";
    const password = typeof body.password === "string" ? body.password : "";
    if (!token || token.length > 200) return Response.json({ error: "A ligação é inválida ou expirou. Peça uma nova ligação à administração." }, { status: 400 });
    if (password.length < 8 || Buffer.byteLength(password, "utf8") > 72) return Response.json({ error: "A palavra-passe deve ter pelo menos 8 caracteres e no máximo 72 bytes." }, { status: 400 });

    const tokenHash = createHash("sha256").update(token).digest("hex");
    const resetToken = await prisma.staffPasswordResetToken.findFirst({
      where: {
        tokenHash,
        expiresAt: { gt: new Date() },
        usedAt: null,
        school: { isActive: true },
      },
      select: { id: true, userId: true, schoolId: true, user: { select: { email: true, schoolMemberships: { select: { schoolId: true, role: true } } } } },
    });
    if (!resetToken || !resetToken.user.schoolMemberships.some((membership) => membership.schoolId === resetToken.schoolId && membership.role !== "ADMIN")) {
      return Response.json({ error: "A ligação é inválida ou expirou. Peça uma nova ligação à administração." }, { status: 400 });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const now = new Date();
    const consumed = await prisma.$transaction(async (transaction) => {
      const tokenUpdate = await transaction.staffPasswordResetToken.updateMany({
        where: {
          id: resetToken.id,
          tokenHash,
          expiresAt: { gt: now },
          usedAt: null,
          school: { isActive: true },
          user: { schoolMemberships: { some: { schoolId: resetToken.schoolId, role: { not: "ADMIN" } } } },
        },
        data: { usedAt: now },
      });
      if (!tokenUpdate.count) return false;
      await transaction.user.update({ where: { id: resetToken.userId }, data: { password: passwordHash } });
      await transaction.staffPasswordResetToken.updateMany({ where: { userId: resetToken.userId, usedAt: null }, data: { usedAt: now } });
      return true;
    });
    if (!consumed) return Response.json({ error: "Esta ligação já foi utilizada ou expirou. Peça uma nova ligação à administração." }, { status: 409 });
    return Response.json({ success: true, email: resetToken.user.email }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Não foi possível redefinir a palavra-passe. Tente novamente." }, { status: 400 });
  }
}
