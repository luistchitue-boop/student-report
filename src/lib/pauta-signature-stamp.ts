import sharp from "sharp";

export type PautaSignatureStamp = { data: string; format: "PNG"; width: number; height: number };
export class PautaSignatureStampError extends Error {}

/** Load only the configured school's generated stamp; never silently emit an unsigned bulletin. */
export async function loadPautaSignatureStamp(url: string | null | undefined, schoolId: string, turmaId: string): Promise<PautaSignatureStamp | null> {
  if (!url) return null;
  const errorMessage = "Não foi possível carregar o carimbo e assinatura da pauta. Atualize a imagem antes de emitir o boletim.";
  try {
    const parsed = new URL(url);
    const prefix = `/schools/${encodeURIComponent(schoolId)}/turmas/${encodeURIComponent(turmaId)}/pautas/stamp-`;
    if (parsed.protocol !== "https:" || !parsed.hostname.endsWith(".public.blob.vercel-storage.com") || parsed.port || parsed.username || parsed.password || !parsed.pathname.startsWith(prefix) || parsed.pathname.slice(prefix.length).includes("/")) throw new Error("Invalid image URL");
    const response = await fetch(parsed, { redirect: "error", signal: AbortSignal.timeout(10000) });
    if (!response.ok || !response.body) throw new Error("Image unavailable");
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 8 * 1024 * 1024) { await reader.cancel(); throw new Error("Image too large"); }
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
    const png = Buffer.concat(chunks);
    const metadata = await sharp(png, { limitInputPixels: 25_000_000 }).metadata();
    if (metadata.format !== "png" || !metadata.width || !metadata.height) throw new Error("Invalid PNG");
    return { data: `data:image/png;base64,${png.toString("base64")}`, format: "PNG", width: metadata.width, height: metadata.height };
  } catch {
    throw new PautaSignatureStampError(errorMessage);
  }
}