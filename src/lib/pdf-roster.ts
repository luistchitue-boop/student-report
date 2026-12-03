type Student = { id: string; name: string };

function normalize(text: string) {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ");
}

export function matchPdfRoster(lines: string[], students: Student[], inactiveStudents: Student[] = []) {
  const hasStatusColumn = lines.some((line) => /(?:^|\s)estado(?:\s|$)/i.test(normalize(line)));
  const keys = [
    ...students.map((student) => ({ ...student, active: true, key: normalize(student.name) })),
    ...inactiveStudents.map((student) => ({ ...student, active: false, key: normalize(student.name) })),
  ];
  const matched: Student[] = [];
  const ignored: Student[] = [];
  const seen = new Set<string>();
  const conflicts: string[] = [];
  const unknown: string[] = [];
  const ignoredLines: string[] = [];
  for (const line of lines) {
    const text = ` ${normalize(line)} `;
    const statusIsEnrolled = /\bmatriculado\b/.test(text) && !/\bnao\s+matriculado\b/.test(text);
    const matches = keys.filter((student) => student.key && text.includes(` ${student.key} `));
    if (matches.length > 1) {
      conflicts.push(line);
      continue;
    }
    if (matches.length === 1) {
      const student = matches[0];
      if (seen.has(student.id)) conflicts.push(line);
      else {
        seen.add(student.id);
        (student.active && !(hasStatusColumn && !statusIsEnrolled) ? matched : ignored).push({ id: student.id, name: student.name });
      }
    } else if (/^\s*\d{1,4}\s*[.)\-]?\s+\p{L}/u.test(line)) {
      const hasStudentMetadata = /\b\d{1,2}\s+\d{1,2}\s+\d{4}\b/.test(text)
        && /\b(masculino|feminino)\b/.test(text);
      if (hasStatusColumn && hasStudentMetadata && !statusIsEnrolled) ignoredLines.push(line);
      else unknown.push(line);
    }
  }
  return { matched, missing: students.filter((student) => !seen.has(student.id)), conflicts, unknown, ignored, ignoredLines };
}

export async function extractPdfLines(buffer: ArrayBuffer) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({ data: new Uint8Array(buffer), useSystemFonts: true, stopAtErrors: true });
  try {
    const pdf = await task.promise;
    if (pdf.numPages > 30) throw new Error("O PDF pode ter no máximo 30 páginas.");
    const lines: string[] = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      const rows: Array<{ y: number; items: Array<{ x: number; text: string }> }> = [];
      for (const item of content.items) {
        if (!("str" in item) || !item.str.trim()) continue;
        const x = item.transform[4];
        const y = item.transform[5];
        let row = rows.find((candidate) => Math.abs(candidate.y - y) < 2);
        if (!row) { row = { y, items: [] }; rows.push(row); }
        row.items.push({ x, text: item.str });
      }
      rows.sort((a, b) => b.y - a.y);
      for (const row of rows) lines.push(row.items.sort((a, b) => a.x - b.x).map((item) => item.text).join(" "));
      page.cleanup();
    }
    return lines;
  } finally {
    await task.destroy();
  }
}