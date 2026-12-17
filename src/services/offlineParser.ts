import mammoth from 'mammoth';
import * as XLSX from 'xlsx';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type {
  DocumentChunk,
  DocumentFileFormat,
  DocumentMetadata,
  IndexedDocument,
} from '../types/mantra';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const ALLOWED_EXTENSIONS: Record<string, DocumentFileFormat> = {
  '.pdf': 'PDF',
  '.docx': 'DOCX',
  '.xlsx': 'XLSX',
};

function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `id-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function detectOfflineFileFormat(
  fileName: string,
  mimeType?: string
): DocumentFileFormat | null {
  const lower = fileName.toLowerCase();
  for (const [ext, fmt] of Object.entries(ALLOWED_EXTENSIONS)) {
    if (lower.endsWith(ext)) return fmt;
  }
  if (mimeType === 'application/pdf') return 'PDF';
  if (
    mimeType ===
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return 'DOCX';
  }
  if (
    mimeType === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ) {
    return 'XLSX';
  }
  return null;
}

export function validateMetadataCompleteness(metadata: DocumentMetadata): string[] {
  const warnings: string[] = [];
  if (!metadata.documentName.trim()) {
    warnings.push('Nama dokumen belum tercantum.');
  }
  if (!metadata.equipmentName.trim()) {
    warnings.push('Nama peralatan belum tercantum.');
  }
  if (!metadata.equipmentId.trim()) {
    warnings.push('Equipment ID / Tag Number belum tercantum.');
  }
  if (!metadata.revision?.trim()) {
    warnings.push('Nomor revisi tidak tercantum (tidak diasumsikan oleh sistem).');
  }
  if (!metadata.documentDate?.trim()) {
    warnings.push('Tanggal dokumen tidak tercantum (tidak diasumsikan oleh sistem).');
  }
  return warnings;
}

function detectSectionHeading(text: string, fallback?: string): string | undefined {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  for (const line of lines.slice(0, 12)) {
    if (
      /^(BAB|CHAPTER|SECTION|BAGIAN)\s+[A-Z0-9IVX]+(\.\d+)*\b[:.\-\s]*/i.test(line) &&
      line.length <= 120
    ) {
      return line;
    }
    if (/^\d+(\.\d+){0,3}\s+[A-Z][A-Za-z0-9\s,&()/\-]{2,90}$/.test(line)) {
      return line;
    }
  }
  return fallback;
}

function detectTableReference(text: string): string | undefined {
  const match = text.match(/\b(Tabel|Table)\s+([A-Z0-9]+(?:[.\-][A-Z0-9]+)*)\b/i);
  if (match) {
    return `${match[1]} ${match[2]}`;
  }
  return undefined;
}

function splitLongTextIntoChunks(
  text: string,
  maxChars = 1800,
  overlapChars = 220
): string[] {
  const clean = text.replace(/\u0000/g, '').trim();
  if (!clean) return [];
  if (clean.length <= maxChars) return [clean];

  const chunks: string[] = [];
  let start = 0;
  while (start < clean.length) {
    let end = Math.min(start + maxChars, clean.length);
    if (end < clean.length) {
      const lastNewline = clean.lastIndexOf('\n', end);
      const lastPeriod = clean.lastIndexOf('. ', end);
      const breakPoint = Math.max(lastNewline, lastPeriod);
      if (breakPoint > start + Math.floor(maxChars * 0.55)) {
        end = breakPoint + 1;
      }
    }
    const piece = clean.slice(start, end).trim();
    if (piece) chunks.push(piece);
    if (end >= clean.length) break;
    start = Math.max(end - overlapChars, start + 1);
  }
  return chunks;
}

function createChunk(
  docId: string,
  metadata: DocumentMetadata,
  pageOrSheet: string,
  text: string,
  section?: string,
  tableRef?: string
): DocumentChunk {
  return {
    id: generateId(),
    documentId: docId,
    documentName: metadata.documentName,
    equipmentName: metadata.equipmentName,
    equipmentId: metadata.equipmentId,
    documentType: metadata.documentType,
    revision: metadata.revision || undefined,
    documentDate: metadata.documentDate || undefined,
    pageOrSheet,
    section: section || undefined,
    tableRef: tableRef || undefined,
    text,
  };
}

async function parsePdfOffline(
  arrayBuffer: ArrayBuffer,
  docId: string,
  metadata: DocumentMetadata
): Promise<{ pageCount: number; chunks: DocumentChunk[] }> {
  const uint8 = new Uint8Array(arrayBuffer);
  const loadingTask = pdfjsLib.getDocument({
    data: uint8,
    useSystemFonts: true,
    verbosity: 0,
  });

  const pdfDoc = await loadingTask.promise;
  const pageCount = pdfDoc.numPages;
  const chunks: DocumentChunk[] = [];
  let currentSection: string | undefined;

  for (let pageNum = 1; pageNum <= pageCount; pageNum++) {
    const page = await pdfDoc.getPage(pageNum);
    const textContent = await page.getTextContent();
    const lines: string[] = [];
    let currentLine = '';
    let lastY: number | null = null;

    for (const item of textContent.items) {
      if (!('str' in item)) continue;
      const str = item.str;
      const transform = item.transform;
      const y = Array.isArray(transform) ? transform[5] : null;

      if (lastY !== null && y !== null && Math.abs(y - lastY) > 4) {
        if (currentLine.trim()) lines.push(currentLine.trim());
        currentLine = str;
      } else {
        currentLine += (currentLine && str && !currentLine.endsWith(' ') ? ' ' : '') + str;
      }
      if (y !== null) lastY = y;
    }
    if (currentLine.trim()) lines.push(currentLine.trim());

    const pageText = lines.join('\n').trim();
    if (!pageText) continue;

    currentSection = detectSectionHeading(pageText, currentSection);
    const tableRef = detectTableReference(pageText);
    const parts = splitLongTextIntoChunks(pageText);

    for (const part of parts) {
      const partSection = detectSectionHeading(part, currentSection);
      const partTable = detectTableReference(part) || tableRef;
      chunks.push(
        createChunk(docId, metadata, `Halaman ${pageNum}`, part, partSection, partTable)
      );
    }
  }

  if (chunks.length === 0) {
    throw new Error(
      'File PDF tidak mengandung teks yang dapat diekstrak (kemungkinan PDF hasil pindaian gambar tanpa lapisan teks).'
    );
  }

  return { pageCount, chunks };
}

function stripHtmlTags(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<\/t[dh]>/gi, ' | ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function parseDocxOffline(
  arrayBuffer: ArrayBuffer,
  docId: string,
  metadata: DocumentMetadata
): Promise<{ pageCount: number; chunks: DocumentChunk[] }> {
  const htmlResult = await mammoth.convertToHtml({ arrayBuffer });
  const rawResult = await mammoth.extractRawText({ arrayBuffer });
  const html = htmlResult.value || '';
  const rawText = rawResult.value?.trim() || '';

  if (!rawText && !html.trim()) {
    throw new Error('File DOCX kosong atau tidak memiliki teks yang dapat dibaca.');
  }

  const chunks: DocumentChunk[] = [];
  const blockRegex = /<(h[1-6]|p|table|ul|ol)[^>]*>([\s\S]*?)<\/\1>/gi;
  let currentSection: string | undefined;
  let bufferText = '';
  let sectionIndex = 1;
  let match: RegExpExecArray | null;
  let tableCounter = 0;

  while ((match = blockRegex.exec(html)) !== null) {
    const tag = match[1].toLowerCase();
    const cleanBlock = stripHtmlTags(match[2]);
    if (!cleanBlock) continue;

    if (tag.startsWith('h')) {
      if (bufferText.trim()) {
        for (const piece of splitLongTextIntoChunks(bufferText)) {
          chunks.push(
            createChunk(
              docId,
              metadata,
              `Bagian ${sectionIndex}`,
              piece,
              currentSection,
              detectTableReference(piece)
            )
          );
        }
        sectionIndex++;
        bufferText = '';
      }
      currentSection = cleanBlock;
      bufferText = cleanBlock;
    } else if (tag === 'table') {
      tableCounter++;
      const tableRef = detectTableReference(bufferText) || `Tabel ${tableCounter}`;
      const tableContent = `[${tableRef}]\n${cleanBlock}`;
      if (bufferText.length + tableContent.length > 1800 && bufferText.trim()) {
        for (const piece of splitLongTextIntoChunks(bufferText)) {
          chunks.push(
            createChunk(
              docId,
              metadata,
              `Bagian ${sectionIndex}`,
              piece,
              currentSection,
              detectTableReference(piece)
            )
          );
        }
        sectionIndex++;
        bufferText = tableContent;
      } else {
        bufferText = bufferText ? `${bufferText}\n\n${tableContent}` : tableContent;
      }
    } else {
      bufferText = bufferText ? `${bufferText}\n${cleanBlock}` : cleanBlock;
      if (bufferText.length >= 1600) {
        for (const piece of splitLongTextIntoChunks(bufferText)) {
          chunks.push(
            createChunk(
              docId,
              metadata,
              `Bagian ${sectionIndex}`,
              piece,
              currentSection || detectSectionHeading(piece),
              detectTableReference(piece)
            )
          );
        }
        sectionIndex++;
        bufferText = '';
      }
    }
  }

  if (bufferText.trim()) {
    for (const piece of splitLongTextIntoChunks(bufferText)) {
      chunks.push(
        createChunk(
          docId,
          metadata,
          `Bagian ${sectionIndex}`,
          piece,
          currentSection || detectSectionHeading(piece),
          detectTableReference(piece)
        )
      );
    }
  }

  if (chunks.length === 0 && rawText) {
    const pieces = splitLongTextIntoChunks(rawText);
    pieces.forEach((piece, idx) => {
      chunks.push(
        createChunk(
          docId,
          metadata,
          `Bagian ${idx + 1}`,
          piece,
          detectSectionHeading(piece),
          detectTableReference(piece)
        )
      );
    });
  }

  if (chunks.length === 0) {
    throw new Error('Gagal mengekstrak konten teks dari file DOCX.');
  }

  return { pageCount: Math.max(1, sectionIndex), chunks };
}

async function parseXlsxOffline(
  arrayBuffer: ArrayBuffer,
  docId: string,
  metadata: DocumentMetadata
): Promise<{ pageCount: number; chunks: DocumentChunk[] }> {
  const workbook = XLSX.read(arrayBuffer, { type: 'array' });
  if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
    throw new Error('File XLSX tidak memiliki sheet yang dapat dibaca.');
  }

  const chunks: DocumentChunk[] = [];

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;

    const rows = XLSX.utils.sheet_to_json<(string | number | boolean | null)[]>(sheet, {
      header: 1,
      defval: null,
      raw: false,
    });

    const nonEmptyRows = rows
      .map((row, rowIndex) => ({
        rowNumber: rowIndex + 1,
        cells: row.map((c) => (c === null || c === undefined ? '' : String(c).trim())),
      }))
      .filter((r) => r.cells.some((c) => c.length > 0));

    if (nonEmptyRows.length === 0) continue;

    const headerRow = nonEmptyRows[0];
    const headerLine = headerRow.cells.join(' | ');
    const lines: string[] = [
      `Sheet: ${sheetName}`,
      `Baris ${headerRow.rowNumber} (Header): ${headerLine}`,
    ];

    for (let i = 1; i < nonEmptyRows.length; i++) {
      const r = nonEmptyRows[i];
      const formattedPairs = r.cells
        .map((val, colIdx) => {
          const colHeader = headerRow.cells[colIdx];
          return colHeader && val ? `${colHeader}: ${val}` : val;
        })
        .filter(Boolean)
        .join(' | ');
      lines.push(`Baris ${r.rowNumber}: ${formattedPairs}`);
    }

    const sheetText = lines.join('\n');
    const parts = splitLongTextIntoChunks(sheetText, 1800, 180);
    for (const part of parts) {
      chunks.push(
        createChunk(
          docId,
          metadata,
          `Sheet "${sheetName}"`,
          part,
          `Sheet ${sheetName}`,
          `Tabel Sheet ${sheetName}`
        )
      );
    }
  }

  if (chunks.length === 0) {
    throw new Error('File XLSX tidak mengandung baris data yang dapat dibaca.');
  }

  return { pageCount: workbook.SheetNames.length, chunks };
}

export async function parseFileOffline(
  file: File,
  metadata: DocumentMetadata
): Promise<IndexedDocument> {
  const format = detectOfflineFileFormat(file.name, file.type);
  if (!format) {
    throw new Error(
      `Format file "${file.name}" tidak didukung. Hanya mendukung PDF, DOCX, dan XLSX.`
    );
  }
  if (file.size === 0) {
    throw new Error(`File "${file.name}" kosong (0 byte).`);
  }
  if (file.size > 25 * 1024 * 1024) {
    throw new Error(`Ukuran file "${file.name}" melebihi batas 25 MB.`);
  }

  const docId = generateId();
  const arrayBuffer = await file.arrayBuffer();

  try {
    const parsed =
      format === 'PDF'
        ? await parsePdfOffline(arrayBuffer, docId, metadata)
        : format === 'DOCX'
        ? await parseDocxOffline(arrayBuffer, docId, metadata)
        : await parseXlsxOffline(arrayBuffer, docId, metadata);

    return {
      id: docId,
      fileName: file.name,
      fileFormat: format,
      fileSize: file.size,
      uploadedAt: new Date().toISOString(),
      metadata,
      metadataWarnings: validateMetadataCompleteness(metadata),
      status: 'indexed',
      pageCount: parsed.pageCount,
      chunkCount: parsed.chunks.length,
      chunks: parsed.chunks,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Dokumen gagal dibaca.';
    throw new Error(`Gagal memproses ${format} (${file.name}): ${message}`);
  }
}
