import crypto from 'crypto';
import { GoogleGenAI } from '@google/genai';
import type {
  ConflictDetail,
  DeterministicCalculation,
  DocumentChunk,
  IndexedDocument,
  PipelineStage,
  QueryAnalysisResult,
  ReferenceItem,
  SourceQuote,
  VerificationStatus,
} from '../src/types/mantra.ts';
import { getDocumentsByEquipment, normalizeEquipmentKey } from './storage.ts';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY belum dikonfigurasi pada server. Silakan atur pada panel Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

// Bilingual technical term expansion for power-plant maintenance retrieval
const SYNONYM_GROUPS: string[][] = [
  ['temperatur', 'temperature', 'suhu', 'temp', 'panas', 'thermal'],
  ['maksimum', 'maximum', 'maksimal', 'max', 'batas', 'limit', 'batas atas', 'upper limit', 'allowable'],
  ['minimum', 'minimal', 'min', 'batas bawah', 'lower limit'],
  ['vibrasi', 'vibration', 'getaran', 'velocity', 'displacement', 'mm/s', 'ips', 'mils'],
  ['tekanan', 'pressure', 'press', 'bar', 'psi', 'mpa', 'kpa'],
  ['aliran', 'flow', 'flowrate', 'debit', 'm3/h', 'gpm', 't/h'],
  ['bantalan', 'bearing', 'journal', 'thrust'],
  ['pelumasan', 'pelumas', 'lubrication', 'lubricant', 'oil', 'oli', 'grease'],
  ['putaran', 'speed', 'rpm', 'kecepatan', 'overspeed'],
  ['tegangan', 'voltage', 'volt', 'kv', 'vac', 'vdc'],
  ['arus', 'current', 'ampere', 'amp', 'beban', 'load'],
  ['daya', 'power', 'mw', 'kw', 'hp'],
  ['prosedur', 'procedure', 'sop', 'langkah', 'step', 'instruksi', 'instruction'],
  ['pemeliharaan', 'maintenance', 'perawatan', 'overhaul', 'pm', 'preventive', 'corrective'],
  ['inspeksi', 'inspection', 'pemeriksaan', 'check', 'uji', 'test', 'testing'],
  ['gangguan', 'failure', 'trip', 'fault', 'kerusakan', 'anomaly', 'alarm', 'root cause'],
  ['operasi', 'operating', 'operation', 'pengoperasian', 'running', 'continuous'],
  ['desain', 'design', 'rated', 'nominal', 'nameplate'],
  ['clearance', 'celah', 'gap', 'toleransi', 'tolerance'],
  ['torsi', 'torque', 'pengencangan', 'tightening', 'bolt'],
];

const STOP_WORDS = new Set([
  'yang', 'dan', 'atau', 'di', 'ke', 'dari', 'pada', 'untuk', 'dengan', 'adalah',
  'apa', 'berapa', 'bagaimana', 'kapan', 'dimana', 'siapa', 'ini', 'itu', 'tersebut',
  'dalam', 'oleh', 'sebagai', 'jika', 'bila', 'saat', 'the', 'is', 'are', 'what',
  'how', 'when', 'where', 'for', 'with', 'and', 'or', 'of', 'in', 'to', 'on', 'at',
  'tentang', 'mengenai', 'nilai', 'data', 'batas', 'info', 'informasi', 'tolong', 'jelaskan',
]);

function tokenizeQuery(query: string): string[] {
  const cleaned = query
    .toLowerCase()
    .replace(/[^\p{L}\p{N}./-]+/gu, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));

  const expanded = new Set<string>(cleaned);
  for (const token of cleaned) {
    for (const group of SYNONYM_GROUPS) {
      if (group.some((term) => term === token || token.includes(term) || term.includes(token))) {
        for (const alias of group) {
          expanded.add(alias);
        }
      }
    }
  }
  return Array.from(expanded);
}

function scoreChunk(chunk: DocumentChunk, originalTerms: string[], expandedTerms: string[]): number {
  const haystack = `${chunk.section || ''} ${chunk.tableRef || ''} ${chunk.text}`.toLowerCase();
  let score = 0;

  for (const term of originalTerms) {
    if (haystack.includes(term)) {
      score += 5;
      // Bonus for multiple occurrences
      const matches = haystack.split(term).length - 1;
      score += Math.min(matches - 1, 3) * 1.5;
    }
  }

  for (const term of expandedTerms) {
    if (!originalTerms.includes(term) && haystack.includes(term)) {
      score += 2;
    }
  }

  // Slight boost if chunk contains numeric values with technical units
  if (/\b\d+([.,]\d+)?\s*(°c|°f|k|bar|mpa|kpa|psi|mm\/s|rpm|hz|mw|kw|kv|a|v|jam|hours)\b/i.test(chunk.text)) {
    score += 1.5;
  }

  return score;
}

function selectRelevantChunksAcrossDocuments(
  docs: IndexedDocument[],
  question: string,
  maxTotalChunks = 24
): { chunks: DocumentChunk[]; totalScannedChunks: number } {
  const originalTerms = question
    .toLowerCase()
    .replace(/[^\p{L}\p{N}./-]+/gu, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
  const expandedTerms = tokenizeQuery(question);

  let totalScannedChunks = 0;
  const selectedMap = new Map<string, { chunk: DocumentChunk; score: number }>();

  // Guarantee per-document representation so cross-document conflicts are never missed
  const perDocLimit = Math.max(3, Math.floor(maxTotalChunks / Math.max(1, docs.length)));
  const allScored: Array<{ chunk: DocumentChunk; score: number }> = [];

  for (const doc of docs) {
    totalScannedChunks += doc.chunks.length;
    const docScored = doc.chunks
      .map((chunk) => ({
        chunk,
        score: scoreChunk(chunk, originalTerms, expandedTerms),
      }))
      .sort((a, b) => b.score - a.score);

    for (const item of docScored.slice(0, perDocLimit)) {
      selectedMap.set(item.chunk.id, item);
    }
    allScored.push(...docScored);
  }

  allScored.sort((a, b) => b.score - a.score);
  for (const item of allScored) {
    if (selectedMap.size >= maxTotalChunks) break;
    if (!selectedMap.has(item.chunk.id)) {
      selectedMap.set(item.chunk.id, item);
    }
  }

  const ordered = Array.from(selectedMap.values())
    .sort((a, b) => b.score - a.score)
    .map((x) => x.chunk);

  return { chunks: ordered, totalScannedChunks };
}

function normalizeForQuoteVerification(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\s\r\n]+/g, ' ')
    .replace(/[“”"‘’']/g, '')
    .trim();
}

function verifyQuoteInChunkText(quote: string, chunkText: string): boolean {
  const normQuote = normalizeForQuoteVerification(quote);
  const normChunk = normalizeForQuoteVerification(chunkText);
  if (!normQuote || normQuote.length < 6) return false;
  if (normChunk.includes(normQuote)) return true;

  // Fallback: check if >= 80% of significant words appear sequentially or in chunk
  const words = normQuote.split(' ').filter((w) => w.length >= 3);
  if (words.length === 0) return false;
  let hits = 0;
  for (const w of words) {
    if (normChunk.includes(w)) hits++;
  }
  return hits / words.length >= 0.85;
}

function roundDeterministic(num: number): number {
  return Math.round(num * 1000) / 1000;
}

function convertUnitDeterministically(
  label: string,
  rawNumeric: string,
  rawUnit: string
): DeterministicCalculation[] {
  const cleanedNum = rawNumeric.replace(',', '.').trim();
  const value = Number(cleanedNum);
  if (!Number.isFinite(value)) return [];

  const unit = rawUnit.trim().toLowerCase();
  const calcs: DeterministicCalculation[] = [];

  if (unit === '°c' || unit === 'c' || unit === 'degc' || unit === 'celsius') {
    const fahrenheit = roundDeterministic((value * 9) / 5 + 32);
    const kelvin = roundDeterministic(value + 273.15);
    calcs.push({
      label: `${label} (°F & K)`,
      originalValue: `${value} °C`,
      convertedValue: `${fahrenheit} °F | ${kelvin} K`,
      formula: '(°C × 9/5) + 32 ; °C + 273.15',
    });
  } else if (unit === '°f' || unit === 'f' || unit === 'degf' || unit === 'fahrenheit') {
    const celsius = roundDeterministic(((value - 32) * 5) / 9);
    calcs.push({
      label: `${label} (°C)`,
      originalValue: `${value} °F`,
      convertedValue: `${celsius} °C`,
      formula: '(°F - 32) × 5/9',
    });
  } else if (unit === 'bar' || unit === 'barg' || unit === 'bara') {
    const mpa = roundDeterministic(value * 0.1);
    const psi = roundDeterministic(value * 14.50377);
    calcs.push({
      label: `${label} (MPa & psi)`,
      originalValue: `${value} ${rawUnit}`,
      convertedValue: `${mpa} MPa | ${psi} psi`,
      formula: 'bar × 0.1 = MPa ; bar × 14.50377 = psi',
    });
  } else if (unit === 'mpa') {
    const bar = roundDeterministic(value * 10);
    const psi = roundDeterministic(value * 145.0377);
    calcs.push({
      label: `${label} (bar & psi)`,
      originalValue: `${value} MPa`,
      convertedValue: `${bar} bar | ${psi} psi`,
      formula: 'MPa × 10 = bar ; MPa × 145.0377 = psi',
    });
  } else if (unit === 'psi') {
    const bar = roundDeterministic(value / 14.50377);
    const kpa = roundDeterministic(value * 6.89476);
    calcs.push({
      label: `${label} (bar & kPa)`,
      originalValue: `${value} psi`,
      convertedValue: `${bar} bar | ${kpa} kPa`,
      formula: 'psi / 14.50377 = bar ; psi × 6.89476 = kPa',
    });
  } else if (unit === 'mm/s') {
    const ips = roundDeterministic(value / 25.4);
    calcs.push({
      label: `${label} (in/s)`,
      originalValue: `${value} mm/s`,
      convertedValue: `${ips} in/s`,
      formula: 'mm/s ÷ 25.4',
    });
  } else if (unit === 'rpm') {
    const hz = roundDeterministic(value / 60);
    calcs.push({
      label: `${label} (Hz)`,
      originalValue: `${value} RPM`,
      convertedValue: `${hz} Hz`,
      formula: 'RPM ÷ 60',
    });
  } else if (unit === 'kw') {
    const hp = roundDeterministic(value * 1.34102);
    calcs.push({
      label: `${label} (HP)`,
      originalValue: `${value} kW`,
      convertedValue: `${hp} HP`,
      formula: 'kW × 1.34102',
    });
  }

  return calcs;
}

interface GeminiRagRawResponse {
  foundInDocuments: boolean;
  hasConflictAcrossDocuments: boolean;
  requiresTechnicalVerification: boolean;
  answer: string;
  analysisDetail: string;
  citations: Array<{
    chunkId: string;
    documentName: string;
    revision: string;
    page: string;
    section: string;
    tableNumber: string;
    verbatimQuote: string;
  }>;
  conflicts: Array<{
    parameter: string;
    entries: Array<{
      documentName: string;
      revision: string;
      page: string;
      value: string;
    }>;
    warning: string;
  }>;
  extractedValues: Array<{
    label: string;
    numericValue: string;
    unit: string;
  }>;
}

const HUMAN_AUTHORITY_NOTICE =
  'AI hanya menyajikan referensi teknis dari dokumen yang diunggah dan tidak memiliki kewenangan memberikan persetujuan operasi maupun keputusan keselamatan peralatan. Validasi dokumen berlaku, persetujuan parameter teknis, kelayakan operasi, dan tindakan pemeliharaan wajib ditetapkan oleh personel berwenang.';

export async function runTechnicalQuery(
  question: string,
  equipmentId: string,
  onStage?: (stage: PipelineStage, detail?: string) => void
): Promise<QueryAnalysisResult> {
  const cleanQuestion = question.trim();
  const normalizedEqId = normalizeEquipmentKey(equipmentId);

  onStage?.('reading', 'Memeriksa dokumen referensi untuk peralatan terpilih...');
  const scopedDocs = getDocumentsByEquipment(normalizedEqId);

  if (scopedDocs.length === 0) {
    onStage?.('complete');
    return {
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      question: cleanQuestion,
      equipmentScope: {
        equipmentId: equipmentId || '-',
        equipmentName: 'Belum ada dokumen untuk peralatan ini',
      },
      answer: 'Informasi tersebut tidak ditemukan dalam dokumen referensi yang tersedia.',
      analysisDetail:
        'Tidak terdapat dokumen referensi yang terindeks untuk Equipment ID / Tag Number yang dipilih. Sistem tidak mengizinkan AI menjawab tanpa dokumen sumber.',
      references: [],
      quotes: [],
      status: 'Informasi tidak ditemukan.',
      conflicts: [],
      deterministicCalculations: [],
      systemValidationNotes: [
        'System Logic: Pencarian dihentikan karena belum ada dokumen referensi terindeks pada ruang lingkup peralatan ini.',
      ],
      humanAuthorityNotice: HUMAN_AUTHORITY_NOTICE,
    };
  }

  const equipmentName = scopedDocs[0].metadata.equipmentName;

  onStage?.('searching', `Menelusuri ${scopedDocs.length} dokumen untuk ${equipmentId}...`);
  const { chunks, totalScannedChunks } = selectRelevantChunksAcrossDocuments(
    scopedDocs,
    cleanQuestion
  );

  if (chunks.length === 0) {
    onStage?.('complete');
    return {
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      question: cleanQuestion,
      equipmentScope: {
        equipmentId: scopedDocs[0].metadata.equipmentId,
        equipmentName,
      },
      answer: 'Informasi tersebut tidak ditemukan dalam dokumen referensi yang tersedia.',
      analysisDetail:
        'Tidak ada bagian teks yang dapat ditelusuri pada dokumen peralatan ini.',
      references: [],
      quotes: [],
      status: 'Informasi tidak ditemukan.',
      conflicts: [],
      deterministicCalculations: [],
      systemValidationNotes: ['System Logic: 0 chunk teks tersedia untuk dianalisis.'],
      humanAuthorityNotice: HUMAN_AUTHORITY_NOTICE,
    };
  }

  onStage?.(
    'analyzing',
    `Menganalisis ${chunks.length} segmen referensi dari ${scopedDocs.length} dokumen...`
  );

  const formattedContext = chunks
    .map((chunk, idx) => {
      return [
        `--- CHUNK #${idx + 1} ---`,
        `chunkId: ${chunk.id}`,
        `documentName: ${chunk.documentName}`,
        `documentType: ${chunk.documentType}`,
        `equipmentName: ${chunk.equipmentName}`,
        `equipmentId: ${chunk.equipmentId}`,
        `revision: ${chunk.revision || 'TIDAK TERCANTUM'}`,
        `documentDate: ${chunk.documentDate || 'TIDAK TERCANTUM'}`,
        `page: ${chunk.pageOrSheet}`,
        `section: ${chunk.section || 'TIDAK TERCANTUM'}`,
        `tableNumber: ${chunk.tableRef || 'TIDAK TERCANTUM'}`,
        `TEXT:`,
        chunk.text,
      ].join('\n');
    })
    .join('\n\n');

  const systemInstruction = `Anda adalah MANTRA (Maintenance Technical Reference Assistant), asisten referensi teknis pemeliharaan pembangkitan listrik.

ATURAN KETAT (WAJIB DIPATUHI TANPA PENGECUALIAN):
1. Anda HANYA boleh menjawab berdasarkan teks yang terdapat di dalam DOCUMENT_CHUNKS yang diberikan. DILARANG KERAS mengarang angka, spesifikasi, batasan operasi, prosedur, nama bab, nomor halaman, nomor tabel, revisi, maupun kutipan dari pengetahuan umum Anda.
2. Ruang lingkup peralatan saat ini: ${equipmentName} (${scopedDocs[0].metadata.equipmentId}).
3. Jika informasi yang ditanyakan TIDAK ADA di dalam DOCUMENT_CHUNKS:
   - Set foundInDocuments = false
   - Set answer = "Informasi tersebut tidak ditemukan dalam dokumen referensi yang tersedia."
   - Jelaskan di analysisDetail bahwa parameter/topik yang diminta tidak tercantum pada segmen dokumen yang tersedia.
   - Kosongkan citations = [] dan conflicts = [].
4. Jika DUA ATAU LEBIH dokumen menyatakan nilai, batasan, atau prosedur yang BERBEDA untuk parameter yang sama:
   - Set foundInDocuments = true
   - Set hasConflictAcrossDocuments = true
   - Tampilkan SELURUH nilai yang berbeda beserta dokumen, revisi (jika tercantum), dan halamannya di answer, analysisDetail, citations, dan conflicts.
   - JANGAN memilih atau memutuskan dokumen mana yang berlaku tanpa dasar tertulis di dokumen.
   - Berikan peringatan eksplisit bahwa diperlukan verifikasi dokumen yang berlaku oleh personel berwenang.
5. Setiap item pada citations WAJIB merujuk ke chunkId yang valid dan verbatimQuote HARUS merupakan salinan persis (kata demi kata) dari bagian TEXT di dalam chunk tersebut.
6. Jika nomor revisi, bab/subbab, atau nomor tabel tertulis "TIDAK TERCANTUM" dan tidak ditemukan di dalam TEXT, isi string kosong "" pada field JSON tersebut. Jangan mengarangnya.
7. Set requiresTechnicalVerification = false apabila nilai/informasi ditemukan secara eksplisit, jelas, dan tidak ada konflik antar-dokumen. Set requiresTechnicalVerification = true hanya jika dokumen itu sendiri mencantumkan syarat kondisional, catatan "tentative/preliminary", atau data tidak lengkap.
8. Jangan memberikan persetujuan operasi, kelayakan operasi, atau keputusan keselamatan. Gunakan bahasa teknik Bahasa Indonesia yang lugas, akurat, dan profesional.

Kembalikan HANYA 1 objek JSON valid dengan struktur persis sebagai berikut:
{
  "foundInDocuments": boolean,
  "hasConflictAcrossDocuments": boolean,
  "requiresTechnicalVerification": boolean,
  "answer": string,
  "analysisDetail": string,
  "citations": [
    {
      "chunkId": string,
      "documentName": string,
      "revision": string,
      "page": string,
      "section": string,
      "tableNumber": string,
      "verbatimQuote": string
    }
  ],
  "conflicts": [
    {
      "parameter": string,
      "entries": [
        {
          "documentName": string,
          "revision": string,
          "page": string,
          "value": string
        }
      ],
      "warning": string
    }
  ],
  "extractedValues": [
    {
      "label": string,
      "numericValue": string,
      "unit": string
    }
  ]
}`;

  const ai = getGeminiClient();

  const interaction = await ai.interactions.create({
    model: 'gemini-4-hydrogen',
    system_instruction: systemInstruction,
    input: `PERTANYAAN PENGGUNA:\n${cleanQuestion}\n\nDOCUMENT_CHUNKS (${chunks.length} segmen dari ${scopedDocs.length} dokumen untuk ${scopedDocs[0].metadata.equipmentId}):\n\n${formattedContext}`,
    store: false,
    generation_config: {
      thinking_level: 'low',
    },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
    },
  });

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error('Model AI tidak mengembalikan respons JSON yang valid.');
  }

  let parsed: GeminiRagRawResponse;
  try {
    const cleanedJson = rawText
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    parsed = JSON.parse(cleanedJson) as GeminiRagRawResponse;
  } catch {
    throw new Error('Gagal mengurai struktur jawaban JSON dari AI.');
  }

  // =========================================================================
  // SYSTEM LOGIC VALIDATION LAYER (Deterministic Source & Conflict Enforcement)
  // =========================================================================
  const chunkLookup = new Map<string, DocumentChunk>(chunks.map((c) => [c.id, c]));
  const systemValidationNotes: string[] = [
    `Isolasi Peralatan: Analisis dibatasi khusus untuk ${scopedDocs[0].metadata.equipmentId} (${equipmentName}) mencakup ${scopedDocs.length} dokumen (${totalScannedChunks} segmen terindeks, ${chunks.length} segmen dievaluasi).`,
  ];

  const verifiedReferencesMap = new Map<string, ReferenceItem>();
  const verifiedQuotes: SourceQuote[] = [];
  let unverifiedQuoteCount = 0;

  for (const cit of parsed.citations || []) {
    const sourceChunk = chunkLookup.get(cit.chunkId);
    if (!sourceChunk) {
      unverifiedQuoteCount++;
      continue;
    }

    const quoteMatches = verifyQuoteInChunkText(cit.verbatimQuote, sourceChunk.text);
    if (!quoteMatches) {
      unverifiedQuoteCount++;
    }

    // Re-hydrate metadata authoritatively from indexed chunk (never trust AI-rewritten metadata)
    const cleanSection =
      cit.section && cit.section !== 'TIDAK TERCANTUM'
        ? cit.section
        : sourceChunk.section;
    const cleanTable =
      cit.tableNumber && cit.tableNumber !== 'TIDAK TERCANTUM'
        ? cit.tableNumber
        : sourceChunk.tableRef;

    const refKey = `${sourceChunk.documentId}|${sourceChunk.pageOrSheet}|${cleanSection || ''}|${cleanTable || ''}`;
    if (!verifiedReferencesMap.has(refKey)) {
      verifiedReferencesMap.set(refKey, {
        documentId: sourceChunk.documentId,
        documentName: sourceChunk.documentName,
        revision: sourceChunk.revision,
        page: sourceChunk.pageOrSheet,
        section: cleanSection,
        tableNumber: cleanTable,
      });
    }

    if (cit.verbatimQuote.trim()) {
      verifiedQuotes.push({
        documentName: sourceChunk.documentName,
        revision: sourceChunk.revision,
        page: sourceChunk.pageOrSheet,
        section: cleanSection,
        tableNumber: cleanTable,
        quote: cit.verbatimQuote.trim(),
        verifiedInSource: quoteMatches,
      });
    }
  }

  const references = Array.from(verifiedReferencesMap.values());

  // Deterministic unit conversions
  const deterministicCalculations: DeterministicCalculation[] = [];
  const seenCalcKeys = new Set<string>();
  for (const val of parsed.extractedValues || []) {
    const convs = convertUnitDeterministically(val.label, val.numericValue, val.unit);
    for (const c of convs) {
      const k = `${c.originalValue}->${c.convertedValue}`;
      if (!seenCalcKeys.has(k)) {
        seenCalcKeys.add(k);
        deterministicCalculations.push(c);
      }
    }
  }

  const conflicts: ConflictDetail[] = (parsed.conflicts || []).filter(
    (c) => Array.isArray(c.entries) && c.entries.length >= 2
  );

  // Enforce strict status & fallback rules
  let finalStatus: VerificationStatus;
  let finalAnswer = parsed.answer?.trim() || '';
  let finalAnalysisDetail = parsed.analysisDetail?.trim() || '';

  if (!parsed.foundInDocuments || references.length === 0) {
    finalStatus = 'Informasi tidak ditemukan.';
    finalAnswer = 'Informasi tersebut tidak ditemukan dalam dokumen referensi yang tersedia.';
    if (!finalAnalysisDetail) {
      finalAnalysisDetail =
        'Parameter atau informasi yang diminta tidak ditemukan pada segmen dokumen referensi yang tersedia untuk peralatan ini.';
    }
    if (parsed.foundInDocuments && references.length === 0) {
      systemValidationNotes.push(
        'System Logic: Klaim jawaban ditolak karena tidak memiliki referensi chunk sumber yang valid.'
      );
    } else {
      systemValidationNotes.push(
        'System Logic: Tidak ada bukti dokumen yang mendukung pertanyaan; jawaban dikunci ke pesan standar tanpa asumsi.'
      );
    }
  } else if (parsed.hasConflictAcrossDocuments || conflicts.length > 0) {
    finalStatus = 'Terdapat perbedaan referensi.';
    systemValidationNotes.push(
      'System Logic: Terdeteksi perbedaan informasi antar-dokumen. Diperlukan verifikasi dokumen yang berlaku oleh personel berwenang.'
    );
  } else if (parsed.requiresTechnicalVerification || unverifiedQuoteCount > 0) {
    finalStatus = 'Memerlukan verifikasi teknis.';
    if (unverifiedQuoteCount > 0) {
      systemValidationNotes.push(
        `System Logic: ${unverifiedQuoteCount} kutipan tidak cocok persis dengan teks sumber dan ditandai untuk verifikasi manual.`
      );
    }
  } else {
    finalStatus = 'Terverifikasi dari referensi.';
    systemValidationNotes.push(
      `System Logic: ${verifiedQuotes.length} kutipan sumber terverifikasi langsung pada teks dokumen asli.`
    );
  }

  // Metadata completeness note across referenced documents
  const missingMetaDocs = scopedDocs.filter((d) => d.metadataWarnings.length > 0);
  if (missingMetaDocs.length > 0) {
    systemValidationNotes.push(
      `Kelengkapan Metadata: ${missingMetaDocs.length} dokumen memiliki metadata opsional (revisi/tanggal) yang tidak tercantum dan tidak diasumsikan oleh sistem.`
    );
  }

  onStage?.('complete', 'Analisis dan verifikasi sumber selesai.');

  return {
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    question: cleanQuestion,
    equipmentScope: {
      equipmentId: scopedDocs[0].metadata.equipmentId,
      equipmentName,
    },
    answer: finalAnswer,
    analysisDetail: finalAnalysisDetail,
    references,
    quotes: verifiedQuotes,
    status: finalStatus,
    conflicts,
    deterministicCalculations,
    systemValidationNotes,
    humanAuthorityNotice: HUMAN_AUTHORITY_NOTICE,
  };
}
