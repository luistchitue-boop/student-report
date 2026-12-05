import { createHash } from "node:crypto";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

export const runtime = "nodejs";

declare global { var studentActivationPrisma: PrismaClient | undefined; }
const prisma = globalThis.studentActivationPrisma ?? new PrismaClient();
if (process.env.NODE_ENV !== "production") globalThis.studentActivationPrisma = prisma;

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const token = typeof body.token === "string" ? body.token : "";
    const password = typeof body.password === "string" ? body.password : "";
    if (!token || token.length > 200) return Response.json({ error: "O convite é inválido ou expirou. Peça um novo acesso à escola." }, { status: 400 });
    if (password.length < 8 || Buffer.byteLength(password, "utf8") > 72) return Response.json({ error: "A palavra-passe deve ter pelo menos 8 caracteres e no máximo 72 bytes." }, { status: 400 });

    const tokenHash = createHash("sha256").update(token).digest("hex");
    const identity = await prisma.studentIdentity.findFirst({
      where: { activationTokenHash: tokenHash, activationExpiresAt: { gt: new Date() }, active: true, activatedAt: null },
      select: { id: true, username: true },
    });
    if (!identity) return Response.json({ error: "O convite é inválido ou expirou. Peça um novo acesso à escola." }, { status: 400 });

    const passwordHash = await bcrypt.hash(password, 12);
    const result = await prisma.studentIdentity.updateMany({
      where: { id: identity.id, activationTokenHash: tokenHash, activationExpiresAt: { gt: new Date() }, active: true, activatedAt: null },
      data: { passwordHash, activatedAt: new Date(), activationTokenHash: null, activationExpiresAt: null },
    });
    if (!result.count) return Response.json({ error: "Este convite já foi utilizado ou expirou. Peça um novo acesso à escola." }, { status: 409 });
    return Response.json({ success: true, username: identity.username });
  } catch {
    return Response.json({ error: "Não foi possível ativar a conta. Tente novamente." }, { status: 400 });
  }
}
