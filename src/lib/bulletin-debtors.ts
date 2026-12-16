import * as XLSX from "xlsx";
import { inflateRawSync } from "node:zlib";

export const MAX_DEBTOR_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_DEBTOR_ROWS = 5000;
const MAX_UNCOMPRESSED_BYTES = 32 * 1024 * 1024;
const MAX_COLUMNS = 256;
const MAX_SHEETS = 20;

export type DebtorName = { name: string; normalizedName: string };

// Match full names despite common accent, case and whitespace differences.
export function normalizeDebtorName(name: string): string {
  return name.normalize("NFD").replace(/\p{M}/gu, "").trim().replace(/\s+/gu, " ").toLowerCase();
}

export function isBulletinDebtor(name: string, normalizedNames: ReadonlySet<string>, studentId?: string, clearedStudentIds?: ReadonlySet<string>): boolean {
  return normalizedNames.has(normalizeDebtorName(name)) && !(studentId && clearedStudentIds?.has(studentId));
}

function invalid(message: string): never {
  throw new Error(message);
}

function crc32(data: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

// Reject non-XLSX inputs and oversized ZIP directories before SheetJS inflates them.
function validateZip(data: Buffer) {
  if (data.length < 22 || data.readUInt32LE(0) !== 0x04034b50) invalid("Ficheiro XLSX inválido.");
  let end = -1;
  for (let i = data.length - 22; i >= Math.max(0, data.length - 65557); i--) {
    if (data.readUInt32LE(i) === 0x06054b50 && i + 22 + data.readUInt16LE(i + 20) === data.length) { end = i; break; }
  }
  if (end < 0) invalid("Ficheiro XLSX inválido ou incompleto.");
  const entries = data.readUInt16LE(end + 10);
  const size = data.readUInt32LE(end + 12);
  const offset = data.readUInt32LE(end + 16);
  if (data.readUInt16LE(end + 4) !== 0 || data.readUInt16LE(end + 6) !== 0 ||
      entries !== data.readUInt16LE(end + 8) || entries === 0 || entries > 1000 || offset + size !== end) {
    invalid("Estrutura XLSX inválida ou não suportada.");
  }
  let cursor = offset;
  let uncompressed = 0;
  const paths = new Set<string>();
  for (let i = 0; i < entries; i++) {
    if (cursor + 46 > end || data.readUInt32LE(cursor) !== 0x02014b50) invalid("Estrutura XLSX inválida.");
    const flags = data.readUInt16LE(cursor + 8);
    const method = data.readUInt16LE(cursor + 10);
    const expectedCrc = data.readUInt32LE(cursor + 16);
    const compressed = data.readUInt32LE(cursor + 20);
    const expanded = data.readUInt32LE(cursor + 24);
    const nameLength = data.readUInt16LE(cursor + 28);
    const extraLength = data.readUInt16LE(cursor + 30);
    const commentLength = data.readUInt16LE(cursor + 32);
    const local = data.readUInt32LE(cursor + 42);
    const next = cursor + 46 + nameLength + extraLength + commentLength;
    if ((flags & 1) || ![0, 8].includes(method) || compressed === 0xffffffff || expanded === 0xffffffff || next > end ||
        local + 30 > offset || data.readUInt32LE(local) !== 0x04034b50) invalid("Estrutura XLSX inválida ou não suportada.");
    const path = data.toString("utf8", cursor + 46, cursor + 46 + nameLength);
    if (paths.has(path)) invalid("Ficheiro XLSX com entradas duplicadas.");
    paths.add(path);
    uncompressed += expanded;
    if (uncompressed > MAX_UNCOMPRESSED_BYTES) invalid("Ficheiro XLSX descomprimido demasiado grande.");
    const localNameLength = data.readUInt16LE(local + 26);
    const localExtraLength = data.readUInt16LE(local + 28);
    const contentStart = local + 30 + localNameLength + localExtraLength;
    if (contentStart + compressed > offset || data.readUInt16LE(local + 6) !== flags || data.readUInt16LE(local + 8) !== method ||
        data.toString("utf8", local + 30, local + 30 + localNameLength) !== path) invalid("Estrutura XLSX inválida.");
    let content: Buffer;
    try {
      const packed = data.subarray(contentStart, contentStart + compressed);
      content = method === 0 ? packed : inflateRawSync(packed, { maxOutputLength: Math.max(expanded, 1) });
    } catch { return invalid("Ficheiro XLSX corrompido."); }
    if (content.length !== expanded || crc32(content) !== expectedCrc) invalid("Ficheiro XLSX corrompido.");
    cursor = next;
  }
  if (cursor !== end || !paths.has("[Content_Types].xml") || !paths.has("xl/workbook.xml")) invalid("Ficheiro XLSX inválido.");
}

function headerKey(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

const NAME_HEADERS = new Set(["nomedoaluno", "nomedosalunos", "nomealuno", "nomecompletodoaluno", "nomecompleto", "aluno", "nome"]);

export function parseBulletinDebtors(input: Uint8Array): DebtorName[] {
  if (input.byteLength === 0 || input.byteLength > MAX_DEBTOR_FILE_BYTES) invalid("O ficheiro deve ter até 5 MB.");
  const data = Buffer.from(input);
  validateZip(data);
  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(data, { type: "buffer", WTF: true, cellFormula: true });
  } catch {
    return invalid("Não foi possível ler o ficheiro XLSX.");
  }
  if (!workbook.SheetNames.length || workbook.SheetNames.length > MAX_SHEETS) invalid("Número de folhas inválido.");
  const headers: Array<{ sheet: XLSX.WorkSheet; range: XLSX.Range; row: number; column: number }> = [];
  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet || !sheet["!ref"]) continue;
    let range: XLSX.Range;
    try { range = XLSX.utils.decode_range(sheet["!ref"]); } catch { return invalid("Dimensões da folha inválidas."); }
    if (range.e.r - range.s.r + 1 > MAX_DEBTOR_ROWS + 1 || range.e.c - range.s.c + 1 > MAX_COLUMNS) {
      invalid("A folha excede o limite de linhas ou colunas.");
    }
    for (let r = range.s.r; r <= range.e.r; r++) {
      for (let c = range.s.c; c <= range.e.c; c++) {
        const cell = sheet[XLSX.utils.encode_cell({ r, c })];
        if (cell && !cell.f && typeof cell.v === "string" && NAME_HEADERS.has(headerKey(cell.v))) {
          headers.push({ sheet, range, row: r, column: c });
        }
      }
    }
  }
  if (!headers.length) invalid("Coluna 'Nome do Aluno' não encontrada.");
  if (headers.length !== 1) invalid("Foram encontradas várias colunas de nome; mantenha apenas uma.");
  const { sheet, range, row, column } = headers[0];
  const names: DebtorName[] = [];
  const seen = new Set<string>();
  for (let r = row + 1; r <= range.e.r; r++) {
    const cell = sheet[XLSX.utils.encode_cell({ r, c: column })];
    let rowHasData = false;
    for (let c = range.s.c; c <= range.e.c; c++) {
      const current = sheet[XLSX.utils.encode_cell({ r, c })];
      if (current && (current.f || (current.v != null && String(current.v).trim()))) { rowHasData = true; break; }
    }
    if (!rowHasData) continue;
    if (!cell || cell.f || cell.t !== "s" || typeof cell.v !== "string" || !cell.v.trim()) invalid(`Nome em falta ou inválido na linha ${r + 1}.`);
    const name = cell.v.trim().replace(/\s+/gu, " ");
    if (name.length > 255 || /[\u0000-\u001f\u007f]/u.test(name)) invalid(`Nome inválido na linha ${r + 1}.`);
    const normalizedName = normalizeDebtorName(name);
    if (seen.has(normalizedName)) invalid(`Nome duplicado na linha ${r + 1}.`);
    seen.add(normalizedName);
    names.push({ name, normalizedName });
  }
  return names;
}