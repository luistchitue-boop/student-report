import sharp from "sharp";

/** Load the same circular student photo for monthly reports and trimester bulletins. */
export async function loadCircularAvatarDataUrl(url?: string | null) {
  if (!url) return null;
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    const source = Buffer.from(await response.arrayBuffer());
    const mask = Buffer.from(`<svg width="128" height="128"><circle cx="64" cy="64" r="64" fill="white"/></svg>`);
    const circularPng = await sharp(source)
      .rotate()
      .resize(128, 128, { fit: "cover", position: "centre" })
      .composite([{ input: mask, blend: "dest-in" }])
      .png({ compressionLevel: 9 })
      .toBuffer();
    return { data: `data:image/png;base64,${circularPng.toString("base64")}`, format: "PNG" as const };
  } catch {
    return null;
  }
}