import { randomUUID } from "node:crypto";
import { del, put } from "@vercel/blob";
import { Prisma, PrismaClient } from "@prisma/client";
import sharp from "sharp";
import { auth } from "@/auth";
import { describeActorName } from "@/lib/activity-log";
import { DEFAULT_ACADEMIC_YEAR } from "@/lib/academic-years";
import { ACADEMIC_YEAR_CLOSED_MESSAGE } from "@/lib/academic-year-closures";
import { getSchoolContext } from "@/lib/school-context";

export const runtime = "nodejs";
const prisma = new PrismaClient();
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_REQUEST_BYTES = MAX_FILE_BYTES + 128 * 1024;
const formats: Record<string, string> = { "image/png": "png", "image/jpeg": "jpeg", "image/webp": "webp" };

function response(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

// Limit the stream itself, not just Content-Length or the parsed file size.
async function readForm(request: Request) {
  const length = request.headers.get("content-length");
  if (length && (!/^\d+$/.test(length) || Number(length) > MAX_REQUEST_BYTES)) throw new Error("Invalid size");
  if (!request.body) throw new Error("Missing body");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_REQUEST_BYTES) {
        await reader.cancel();
        throw new Error("Invalid size");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return new Request(request.url, { method: "POST", headers: { "content-type": request.headers.get("content-type") ?? "" }, body: Buffer.concat(chunks) }).formData();
}

type Scope = { schoolId: string; academicYear: string; userId: string; turmaId: string };

async function validateScope(tx: Prisma.TransactionClient, scope: Scope) {
  // The school lock conflicts with the FK key-share lock used by a concurrent
  // year-closure insert; membership and turma locks protect their scope fields.
  await tx.$queryRaw`SELECT "id" FROM "School" WHERE "id" = ${scope.schoolId} FOR UPDATE`;
  await tx.$queryRaw`SELECT "id" FROM "SchoolMembership" WHERE "schoolId" = ${scope.schoolId} AND "userId" = ${scope.userId} FOR SHARE`;
  await tx.$queryRaw`SELECT "id" FROM "Turma" WHERE "id" = ${scope.turmaId} AND "schoolId" = ${scope.schoolId} AND "academicYear" = ${scope.academicYear} FOR SHARE`;
  const membership = await tx.schoolMembership.findUnique({
    where: { schoolId_userId: { schoolId: scope.schoolId, userId: scope.userId } },
    select: { role: true, school: { select: { isActive: true } } },
  });
  if (!membership || membership.role !== "ADMIN" || !membership.school.isActive) return { error: "Acesso não autorizado.", status: 403 } as const;
  const turma = await tx.turma.findFirst({
    where: { id: scope.turmaId, schoolId: scope.schoolId, academicYear: scope.academicYear },
    select: { id: true },
  });
  if (!turma) return { error: "Turma não encontrada.", status: 404 } as const;
  const closure = await tx.academicYearClosure.findUnique({
    where: { schoolId_academicYear: { schoolId: scope.schoolId, academicYear: scope.academicYear } }, select: { id: true },
  });
  if (closure) return { error: ACADEMIC_YEAR_CLOSED_MESSAGE, status: 423 } as const;
  // Serialize all stamp changes to this matrix, including concurrent removals.
  const rows = await tx.$queryRaw<Array<{ id: string; signatureStampUrl: string | null }>>`
    SELECT m."id", m."signatureStampUrl" FROM "MatrizCurricular" m
    JOIN "Turma" t ON t."id" = m."turmaId"
    WHERE t."id" = ${scope.turmaId} AND t."schoolId" = ${scope.schoolId}
      AND t."academicYear" = ${scope.academicYear} FOR UPDATE OF m
  `;
  if (!rows.length) return { error: "Configure a matriz curricular antes de alterar a assinatura.", status: 409 } as const;
  return { matrix: rows[0] } as const;
}

// A freshly generated URL is only ever written by this request. If the DB cannot
// confirm it is unreferenced, retain it rather than risk deleting a committed blob.
async function cleanupNewBlob(url: string) {
  try {
    const referenced = await prisma.matrizCurricular.findFirst({ where: { signatureStampUrl: url }, select: { id: true } });
    if (!referenced) await del(url, { token: process.env.BLOB_READ_WRITE_TOKEN });
  } catch (error) {
    console.error("Não foi possível limpar a assinatura carregada:", error);
  }
}

async function handle(request: Request, method: "POST" | "DELETE") {
  const session = await auth();
  if (!session?.user?.id) return response({ error: "Não autenticado." }, 401);
  const context = await getSchoolContext(session.user.id);
  if (!context || context.role !== "ADMIN") return response({ error: "Acesso reservado à Administração." }, 403);

  let form: FormData;
  try { form = await readForm(request); }
  catch { return response({ error: "Pedido multipart inválido ou demasiado grande." }, 400); }
  const ids = form.getAll("turmaId");
  const turmaId = ids.length === 1 && typeof ids[0] === "string" ? ids[0].trim() : "";
  if (!turmaId || turmaId.length > 200) return response({ error: "Selecione uma turma válida." }, 400);
  const scope: Scope = { userId: session.user.id, schoolId: context.schoolId, academicYear: context.academicYear ?? DEFAULT_ACADEMIC_YEAR, turmaId };

  let image: Buffer | undefined;
  if (method === "POST") {
    const files = form.getAll("file");
    const file = files[0];
    if (files.length !== 1 || !file || typeof file === "string" || !Object.hasOwn(formats, file.type) || !file.size || file.size > MAX_FILE_BYTES) {
      return response({ error: "Selecione uma imagem PNG, JPEG ou WEBP com até 5 MB." }, 400);
    }
    try {
      const input = Buffer.from(await file.arrayBuffer());
      const pipeline = sharp(input, { limitInputPixels: 25_000_000, failOn: "warning" });
      const metadata = await pipeline.metadata();
      if (metadata.format !== formats[file.type]) throw new Error("Image format mismatch");
      image = await pipeline.rotate().resize(1000, 600, { fit: "inside", withoutEnlargement: true }).ensureAlpha().png().toBuffer();
    } catch {
      return response({ error: "Imagem inválida ou formato incompatível." }, 400);
    }
    if (!process.env.BLOB_READ_WRITE_TOKEN) return response({ error: "O armazenamento de imagens não está configurado." }, 503);
  } else if (form.getAll("file").length) {
    return response({ error: "A remoção não aceita ficheiro." }, 400);
  }

  let newUrl: string | undefined;
  let transactionCallbackCompleted = false;
  try {
    // Preflight prevents uploads for missing matrices and invalid access. The same
    // checks are repeated in the mutation transaction after the external upload.
    const preflight = await prisma.$transaction((tx) => validateScope(tx, scope));
    if ("error" in preflight) return response({ error: preflight.error }, preflight.status);
    if (image) {
      const blob = await put(`schools/${encodeURIComponent(scope.schoolId)}/turmas/${encodeURIComponent(turmaId)}/pautas/stamp-${randomUUID()}.png`, image, {
        access: "public", addRandomSuffix: true, contentType: "image/png", token: process.env.BLOB_READ_WRITE_TOKEN,
      });
      newUrl = blob.url;
    }
    const result = await prisma.$transaction(async (tx) => {
      const access = await validateScope(tx, scope);
      if ("error" in access) {
        transactionCallbackCompleted = true;
        return access;
      }
      const signatureStampUrl = newUrl ?? null;
      if (access.matrix.signatureStampUrl !== signatureStampUrl) {
        await tx.matrizCurricular.update({ where: { id: access.matrix.id }, data: { signatureStampUrl } });
        await tx.activityLog.create({ data: {
          schoolId: scope.schoolId, actorId: scope.userId, actorName: describeActorName(session.user!),
          action: method === "POST" ? "Alterou assinatura da pauta" : "Removeu assinatura da pauta",
          entity: "MatrizCurricular", entityId: access.matrix.id, details: { turmaId, academicYear: scope.academicYear },
        } });
      }
      transactionCallbackCompleted = true;
      return { signatureStampUrl } as const;
    });
    if ("error" in result) {
      if (newUrl) await cleanupNewBlob(newUrl);
      return response({ error: result.error }, result.status);
    }
    // Old URLs are intentionally retained: they may be shared or used by an
    // in-flight renderer, and checking references then deleting is racy.
    return response(result);
  } catch (error) {
    // A callback that completed may have committed even if the acknowledgement
    // was lost. In that case the blob must be retained for later reconciliation.
    if (newUrl && !transactionCallbackCompleted) await cleanupNewBlob(newUrl);
    console.error("Erro ao alterar assinatura da pauta:", error);
    return response({ error: "Não foi possível alterar a assinatura da pauta." }, 500);
  }
}

export function POST(request: Request) { return handle(request, "POST"); }
export function DELETE(request: Request) { return handle(request, "DELETE"); }