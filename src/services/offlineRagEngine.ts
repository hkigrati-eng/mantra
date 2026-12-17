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
} from '../types/mantra';
import { getOfflineDocumentsByEquipment } from './offlineStore';

interface ConceptGroup {
  id: string;
  label: string;
  unitFamily?: string;
  terms: string[];
}

const TECHNICAL_CONCEPTS: ConceptGroup[] = [
  {
    id: 'temperature',
    label: 'Temperatur / Suhu',
    unitFamily: 'temperature',
    terms: ['temperatur', 'temperature', 'suhu', 'temp', 'thermal', 'panas', '°c', '°f', 'degc', 'degf'],
  },
  {
    id: 'vibration',
    label: 'Vibrasi / Getaran',
    unitFamily: 'vibration',
    terms: ['vibrasi', 'vibration', 'getaran', 'amplitude', 'displacement', 'velocity', 'mm/s', 'ips', 'mils', 'um'],
  },
  {
    id: 'pressure',
    label: 'Tekanan / Pressure',
    unitFamily: 'pressure',
    terms: ['tekanan', 'pressure', 'press', 'hisap', 'suction', 'discharge', 'bar', 'barg', 'bara', 'mpa', 'kpa', 'psi'],
  },
  {
    id: 'flow',
    label: 'Aliran / Flow',
    unitFamily: 'flow',
    terms: ['aliran', 'flow', 'flowrate', 'debit', 'kapasitas', 'capacity', 'm3/h', 'gpm', 't/h', 'kg/s'],
  },
  {
    id: 'speed',
    label: 'Kecepatan Putar / Speed',
    unitFamily: 'speed',
    terms: ['putaran', 'speed', 'rpm', 'kecepatan', 'overspeed'],
  },
  {
    id: 'voltage',
    label: 'Tegangan / Voltage',
    unitFamily: 'voltage',
    terms: ['tegangan', 'voltage', 'volt', 'kv', 'vac', 'vdc'],
  },
  {
    id: 'current',
    label: 'Arus / Current',
    unitFamily: 'current',
    terms: ['arus', 'current', 'ampere', 'amp'],
  },
  {
    id: 'power',
    label: 'Daya / Power',
    unitFamily: 'power',
    terms: ['daya', 'power', 'mw', 'kw', 'hp'],
  },
  {
    id: 'bearing',
    label: 'Bantalan / Bearing',
    terms: ['bantalan', 'bearing', 'journal', 'thrust'],
  },
  {
    id: 'lubrication',
    label: 'Pelumasan / Oli',
    terms: ['pelumasan', 'pelumas', 'lubrication', 'lubricant', 'oli', 'oil', 'grease', 'viscosity', 'viskositas'],
  },
  {
    id: 'clearance',
    label: 'Celah / Clearance',
    unitFamily: 'length',
    terms: ['clearance', 'celah', 'gap', 'toleransi', 'tolerance'],
  },
  {
    id: 'torque',
    label: 'Torsi / Pengencangan',
    unitFamily: 'torque',
    terms: ['torsi', 'torque', 'pengencangan', 'tightening', 'bolt', 'baut'],
  },
  {
    id: 'procedure',
    label: 'Prosedur / SOP',
    terms: ['prosedur', 'procedure', 'sop', 'langkah', 'step', 'instruksi', 'instruction', 'urutan', 'startup', 'start-up', 'shutdown'],
  },
  {
    id: 'maintenance',
    label: 'Pemeliharaan / Maintenance',
    terms: ['pemeliharaan', 'maintenance', 'perawatan', 'overhaul', 'preventive', 'corrective', 'interval', 'jadwal'],
  },
  {
    id: 'inspection',
    label: 'Inspeksi / Pengujian',
    terms: ['inspeksi', 'inspection', 'pemeriksaan', 'check', 'uji', 'testing'],
  },
  {
    id: 'failure',
    label: 'Histori Gangguan / Failure',
    terms: ['gangguan', 'failure', 'trip', 'fault', 'kerusakan', 'anomaly', 'alarm', 'root cause', 'penyebab', 'histori', 'riwayat', 'history'],
  },
];

const QUALIFIER_TERMS = new Set([
  'maksimum', 'maximum', 'maksimal', 'max', 'minimum', 'minimal', 'min',
  'batas', 'limit', 'operating', 'operasi', 'pengoperasian', 'design', 'desain',
  'nominal', 'rated', 'continuous', 'allowable', 'izin', 'diizinkan', 'normal',
]);

const GENERIC_WORDS = new Set([
  'yang', 'dan', 'atau', 'di', 'ke', 'dari', 'pada', 'untuk', 'dengan', 'adalah',
  'apa', 'berapa', 'bagaimana', 'kapan', 'dimana', 'siapa', 'ini', 'itu', 'tersebut',
  'dalam', 'oleh', 'sebagai', 'jika', 'bila', 'saat', 'the', 'is', 'are', 'what',
  'how', 'when', 'where', 'for', 'with', 'and', 'or', 'of', 'in', 'to', 'on', 'at',
  'tentang', 'mengenai', 'nilai', 'data', 'info', 'informasi', 'tolong', 'jelaskan',
  'pompa', 'turbin', 'boiler', 'motor', 'generator', 'peralatan', 'unit', 'alat',
  'mesin', 'equipment', 'pump', 'turbine', 'batas', 'maksimum', 'maximum', 'maksimal',
  'minimum', 'minimal', 'operasi', 'operating', 'diizinkan', 'allowable', 'limit',
  'sebutkan', 'berikan', 'cari', 'carikan', 'apakah',
]);

const HUMAN_AUTHORITY_NOTICE =
  'AI/Sistem Lokal hanya menyajikan referensi teknis dari dokumen yang diunggah dan tidak memiliki kewenangan memberikan persetujuan operasi maupun keputusan keselamatan peralatan. Validasi dokumen berlaku, persetujuan parameter teknis, kelayakan operasi, dan tindakan pemeliharaan wajib ditetapkan oleh personel berwenang.';

function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `res-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function waitTick(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}°./-]+/gu, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesTerm(lowerText: string, tokens: string[], term: string): boolean {
  if (term.includes(' ') || term.includes('/') || term.includes('-')) {
    const pattern = new RegExp(
      `(?:^|[^\\p{L}\\p{N}])${escapeRegExp(term)}(?=$|[^\\p{L}\\p{N}])`,
      'iu'
    );
    return pattern.test(lowerText);
  }
  if (term.length <= 4) {
    return tokens.includes(term);
  }
  return tokens.some(
    (tok) =>
      tok === term ||
      (tok.length >= 5 && (tok.startsWith(term) || term.startsWith(tok)))
  );
}

function detectQueryConcepts(question: string): ConceptGroup[] {
  const lower = question.toLowerCase();
  const tokens = tokenize(question);
  const matched: ConceptGroup[] = [];

  for (const group of TECHNICAL_CONCEPTS) {
    const hit = group.terms.some((term) => matchesTerm(lower, tokens, term));
    if (hit) {
      matched.push(group);
    }
  }
  return matched;
}

function extractSentencesOrRows(chunk: DocumentChunk): string[] {
  const lines = chunk.text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const units: string[] = [];

  for (const line of lines) {
    // Keep spreadsheet rows intact; split prose paragraphs into sentences
    if (line.startsWith('Baris ') || line.includes('|') || line.length <= 240) {
      units.push(line);
    } else {
      const parts = line
        .split(/(?<=[.!?])\s+(?=[A-Z0-9])/)
        .map((p) => p.trim())
        .filter(Boolean);
      units.push(...parts);
    }
  }
  return units;
}

interface CandidateEvidence {
  doc: IndexedDocument;
  chunk: DocumentChunk;
  sentence: string;
  score: number;
  matchedConceptIds: string[];
}

function scoreSentence(
  sentence: string,
  chunk: DocumentChunk,
  queryTokens: string[],
  subjectTokens: string[],
  queryConcepts: ConceptGroup[]
): { score: number; matchedConceptIds: string[]; hasRequiredTopicMatch: boolean } {
  const lower = sentence.toLowerCase();
  const sentenceTokens = tokenize(sentence);
  const contextLower = `${chunk.section || ''} ${chunk.tableRef || ''} ${sentence}`.toLowerCase();
  const contextTokens = tokenize(contextLower);
  let score = 0;
  const matchedConceptIds: string[] = [];

  // Check technical concept matches directly inside the sentence (or its immediate table/section row)
  for (const concept of queryConcepts) {
    const inSentence = concept.terms.some((term) =>
      matchesTerm(lower, sentenceTokens, term)
    );
    const inContext = concept.terms.some((term) =>
      matchesTerm(contextLower, contextTokens, term)
    );
    if (inSentence) {
      score += 12;
      matchedConceptIds.push(concept.id);
    } else if (inContext && sentence.includes('|')) {
      score += 7;
      matchedConceptIds.push(concept.id);
    }
  }

  // Check qualifier matches (maximum, operating, etc.)
  for (const tok of queryTokens) {
    if (QUALIFIER_TERMS.has(tok) && matchesTerm(lower, sentenceTokens, tok)) {
      score += 5;
    }
  }

  // Check subject keyword matches (excluding generic stop words)
  let subjectHits = 0;
  for (const tok of subjectTokens) {
    if (lower.includes(tok)) {
      score += 6;
      subjectHits++;
    } else if (contextLower.includes(tok)) {
      score += 2;
    }
  }

  // Bonus if sentence contains concrete technical measurements
  if (/\b\d+([.,]\d+)?\s*(°c|°f|degc|degf|bar|barg|bara|mpa|kpa|psi|mm\/s|in\/s|ips|mils|rpm|hz|mw|kw|hp|kv|vac|vdc|a|v|mm|jam|hours)\b/i.test(sentence)) {
    score += 3;
  }

  // Anti-hallucination gate:
  // If the question specifies technical concepts (e.g., vibration, temperature, pressure),
  // the sentence MUST match at least one primary technical concept from the question.
  let hasRequiredTopicMatch = false;
  if (queryConcepts.length > 0) {
    const primaryConcepts = queryConcepts.filter(
      (c) => !['procedure', 'maintenance', 'inspection', 'failure'].includes(c.id)
    );
    const requiredSet = primaryConcepts.length > 0 ? primaryConcepts : queryConcepts;
    hasRequiredTopicMatch = requiredSet.some((c) => matchedConceptIds.includes(c.id));
  } else {
    hasRequiredTopicMatch = subjectHits > 0;
  }

  return { score, matchedConceptIds, hasRequiredTopicMatch };
}

interface ExtractedMeasurement {
  rawValue: string;
  numeric: number;
  unit: string;
  unitFamily: string;
  normalizedBase: number;
}

function classifyAndNormalizeMeasurement(
  numStr: string,
  unitRaw: string
): ExtractedMeasurement | null {
  const numeric = Number(numStr.replace(',', '.'));
  if (!Number.isFinite(numeric)) return null;
  const u = unitRaw.toLowerCase().trim();

  if (u === '°c' || u === 'degc' || u === 'celsius') {
    return {
      rawValue: `${numeric} ${unitRaw}`,
      numeric,
      unit: unitRaw,
      unitFamily: 'temperature',
      normalizedBase: numeric,
    };
  }
  if (u === '°f' || u === 'degf' || u === 'fahrenheit') {
    return {
      rawValue: `${numeric} ${unitRaw}`,
      numeric,
      unit: unitRaw,
      unitFamily: 'temperature',
      normalizedBase: ((numeric - 32) * 5) / 9,
    };
  }
  if (u === 'bar' || u === 'barg' || u === 'bara') {
    return {
      rawValue: `${numeric} ${unitRaw}`,
      numeric,
      unit: unitRaw,
      unitFamily: 'pressure',
      normalizedBase: numeric,
    };
  }
  if (u === 'mpa') {
    return {
      rawValue: `${numeric} ${unitRaw}`,
      numeric,
      unit: unitRaw,
      unitFamily: 'pressure',
      normalizedBase: numeric * 10,
    };
  }
  if (u === 'kpa') {
    return {
      rawValue: `${numeric} ${unitRaw}`,
      numeric,
      unit: unitRaw,
      unitFamily: 'pressure',
      normalizedBase: numeric * 0.01,
    };
  }
  if (u === 'psi') {
    return {
      rawValue: `${numeric} ${unitRaw}`,
      numeric,
      unit: unitRaw,
      unitFamily: 'pressure',
      normalizedBase: numeric / 14.50377,
    };
  }
  if (u === 'mm/s') {
    return {
      rawValue: `${numeric} ${unitRaw}`,
      numeric,
      unit: unitRaw,
      unitFamily: 'vibration',
      normalizedBase: numeric,
    };
  }
  if (u === 'in/s' || u === 'ips') {
    return {
      rawValue: `${numeric} ${unitRaw}`,
      numeric,
      unit: unitRaw,
      unitFamily: 'vibration',
      normalizedBase: numeric * 25.4,
    };
  }
  if (u === 'rpm') {
    return {
      rawValue: `${numeric} ${unitRaw}`,
      numeric,
      unit: unitRaw,
      unitFamily: 'speed',
      normalizedBase: numeric,
    };
  }
  if (u === 'hz') {
    return {
      rawValue: `${numeric} ${unitRaw}`,
      numeric,
      unit: unitRaw,
      unitFamily: 'speed',
      normalizedBase: numeric * 60,
    };
  }
  if (u === 'kw') {
    return {
      rawValue: `${numeric} ${unitRaw}`,
      numeric,
      unit: unitRaw,
      unitFamily: 'power',
      normalizedBase: numeric,
    };
  }
  if (u === 'mw') {
    return {
      rawValue: `${numeric} ${unitRaw}`,
      numeric,
      unit: unitRaw,
      unitFamily: 'power',
      normalizedBase: numeric * 1000,
    };
  }
  if (u === 'hp') {
    return {
      rawValue: `${numeric} ${unitRaw}`,
      numeric,
      unit: unitRaw,
      unitFamily: 'power',
      normalizedBase: numeric / 1.34102,
    };
  }
  return {
    rawValue: `${numeric} ${unitRaw}`,
    numeric,
    unit: unitRaw,
    unitFamily: u,
    normalizedBase: numeric,
  };
}

function extractMeasurementsFromSentence(sentence: string): ExtractedMeasurement[] {
  const regex =
    /(\d+(?:[.,]\d+)?)\s*(°c|degc|°f|degf|barg|bara|bar|mpa|kpa|psi|mm\/s|in\/s|ips|mils|rpm|hz|mw|kw|hp|kv|vac|vdc|m3\/h|gpm|t\/h|mm|jam|hours)/gi;
  const results: ExtractedMeasurement[] = [];
  let match: RegExpExecArray | null;
  while ((match = regex.exec(sentence)) !== null) {
    const parsed = classifyAndNormalizeMeasurement(match[1], match[2]);
    if (parsed) results.push(parsed);
  }
  return results;
}

function roundDeterministic(num: number): number {
  return Math.round(num * 1000) / 1000;
}

function convertMeasurementDeterministically(
  label: string,
  m: ExtractedMeasurement
): DeterministicCalculation[] {
  const u = m.unit.toLowerCase();
  const calcs: DeterministicCalculation[] = [];

  if (u === '°c' || u === 'degc') {
    const f = roundDeterministic((m.numeric * 9) / 5 + 32);
    const k = roundDeterministic(m.numeric + 273.15);
    calcs.push({
      label: `${label} (°F & K)`,
      originalValue: m.rawValue,
      convertedValue: `${f} °F | ${k} K`,
      formula: '(°C × 9/5) + 32 ; °C + 273.15',
    });
  } else if (u === '°f' || u === 'degf') {
    const c = roundDeterministic(((m.numeric - 32) * 5) / 9);
    calcs.push({
      label: `${label} (°C)`,
      originalValue: m.rawValue,
      convertedValue: `${c} °C`,
      formula: '(°F - 32) × 5/9',
    });
  } else if (u === 'bar' || u === 'barg' || u === 'bara') {
    const mpa = roundDeterministic(m.numeric * 0.1);
    const psi = roundDeterministic(m.numeric * 14.50377);
    calcs.push({
      label: `${label} (MPa & psi)`,
      originalValue: m.rawValue,
      convertedValue: `${mpa} MPa | ${psi} psi`,
      formula: 'bar × 0.1 = MPa ; bar × 14.50377 = psi',
    });
  } else if (u === 'mpa') {
    const bar = roundDeterministic(m.numeric * 10);
    const psi = roundDeterministic(m.numeric * 145.0377);
    calcs.push({
      label: `${label} (bar & psi)`,
      originalValue: m.rawValue,
      convertedValue: `${bar} bar | ${psi} psi`,
      formula: 'MPa × 10 = bar ; MPa × 145.0377 = psi',
    });
  } else if (u === 'mm/s') {
    const ips = roundDeterministic(m.numeric / 25.4);
    calcs.push({
      label: `${label} (in/s)`,
      originalValue: m.rawValue,
      convertedValue: `${ips} in/s`,
      formula: 'mm/s ÷ 25.4',
    });
  } else if (u === 'rpm') {
    const hz = roundDeterministic(m.numeric / 60);
    calcs.push({
      label: `${label} (Hz)`,
      originalValue: m.rawValue,
      convertedValue: `${hz} Hz`,
      formula: 'RPM ÷ 60',
    });
  } else if (u === 'kw') {
    const hp = roundDeterministic(m.numeric * 1.34102);
    calcs.push({
      label: `${label} (HP)`,
      originalValue: m.rawValue,
      convertedValue: `${hp} HP`,
      formula: 'kW × 1.34102',
    });
  }

  return calcs;
}

export async function runOfflineTechnicalQuery(
  question: string,
  equipmentId: string,
  onStage?: (stage: PipelineStage, detail?: string) => void
): Promise<QueryAnalysisResult> {
  onStage?.('reading', 'Membaca dokumen lokal dari IndexedDB peralatan terpilih...');
  await waitTick(90);

  const scopedDocs = await getOfflineDocumentsByEquipment(equipmentId);
  return analyzeOfflineDocuments(question, equipmentId, scopedDocs, onStage);
}

export async function analyzeOfflineDocuments(
  question: string,
  equipmentId: string,
  scopedDocs: IndexedDocument[],
  onStage?: (stage: PipelineStage, detail?: string) => void
): Promise<QueryAnalysisResult> {
  const cleanQuestion = question.trim();

  if (scopedDocs.length === 0) {
    onStage?.('complete', 'Pemeriksaan selesai.');
    return {
      id: generateId(),
      timestamp: new Date().toISOString(),
      question: cleanQuestion,
      equipmentScope: {
        equipmentId: equipmentId || '-',
        equipmentName: 'Belum ada dokumen untuk peralatan ini',
      },
      answer: 'Informasi tersebut tidak ditemukan dalam dokumen referensi yang tersedia.',
      analysisDetail:
        'Tidak terdapat dokumen referensi yang terindeks secara lokal untuk Equipment ID / Tag Number yang dipilih.',
      references: [],
      quotes: [],
      status: 'Informasi tidak ditemukan.',
      conflicts: [],
      deterministicCalculations: [],
      systemValidationNotes: [
        'Mode Offline Lokal: Pencarian dihentikan karena belum ada dokumen terindeks pada peralatan ini.',
      ],
      humanAuthorityNotice: HUMAN_AUTHORITY_NOTICE,
    };
  }

  const equipmentName = scopedDocs[0].metadata.equipmentName;

  onStage?.(
    'searching',
    `Menelusuri ${scopedDocs.length} dokumen lokal secara offline untuk ${scopedDocs[0].metadata.equipmentId}...`
  );
  await waitTick(90);

  const queryTokens = tokenize(cleanQuestion);
  const subjectTokens = queryTokens.filter(
    (t) => t.length >= 3 && !GENERIC_WORDS.has(t) && !QUALIFIER_TERMS.has(t)
  );
  const queryConcepts = detectQueryConcepts(cleanQuestion);

  let totalScannedChunks = 0;
  const bestPerDoc = new Map<string, CandidateEvidence[]>();

  for (const doc of scopedDocs) {
    totalScannedChunks += doc.chunks.length;
    const docCandidates: CandidateEvidence[] = [];

    for (const chunk of doc.chunks) {
      const units = extractSentencesOrRows(chunk);
      for (const sentence of units) {
        const res = scoreSentence(
          sentence,
          chunk,
          queryTokens,
          subjectTokens,
          queryConcepts
        );
        if (res.hasRequiredTopicMatch && res.score >= 6) {
          docCandidates.push({
            doc,
            chunk,
            sentence,
            score: res.score,
            matchedConceptIds: res.matchedConceptIds,
          });
        }
      }
    }

    docCandidates.sort((a, b) => b.score - a.score);
    if (docCandidates.length > 0) {
      bestPerDoc.set(doc.id, docCandidates);
    }
  }

  onStage?.(
    'analyzing',
    `Memverifikasi kutipan sumber dan mendeteksi potensi perbedaan antar-dokumen...`
  );
  await waitTick(90);

  // If NO document had a valid concept/subject match -> strict NOT FOUND (TEST 2)
  if (bestPerDoc.size === 0) {
    onStage?.('complete', 'Analisis offline selesai.');
    return {
      id: generateId(),
      timestamp: new Date().toISOString(),
      question: cleanQuestion,
      equipmentScope: {
        equipmentId: scopedDocs[0].metadata.equipmentId,
        equipmentName,
      },
      answer: 'Informasi tersebut tidak ditemukan dalam dokumen referensi yang tersedia.',
      analysisDetail: `Pemrosesan offline memeriksa ${scopedDocs.length} dokumen (${totalScannedChunks} segmen) untuk ${scopedDocs[0].metadata.equipmentId}, dan tidak menemukan parameter atau keterangan yang sesuai dengan pertanyaan "${cleanQuestion}".`,
      references: [],
      quotes: [],
      status: 'Informasi tidak ditemukan.',
      conflicts: [],
      deterministicCalculations: [],
      systemValidationNotes: [
        `Mode Offline Lokal: Diproses 100% di perangkat tanpa koneksi internet (${scopedDocs.length} dokumen, ${totalScannedChunks} segmen).`,
        'System Logic: Tidak ada bukti teks yang relevan; sistem menolak mengarang nilai maupun kutipan.',
      ],
      humanAuthorityNotice: HUMAN_AUTHORITY_NOTICE,
    };
  }

  // Pick top representative evidence per document (ensuring all matching docs participate)
  const selectedEvidences: CandidateEvidence[] = [];
  const docTopCandidate = new Map<string, CandidateEvidence>();

  for (const [docId, list] of bestPerDoc.entries()) {
    docTopCandidate.set(docId, list[0]);
    for (const item of list.slice(0, 2)) {
      if (!selectedEvidences.some((e) => e.chunk.id === item.chunk.id && e.sentence === item.sentence)) {
        selectedEvidences.push(item);
      }
    }
  }
  selectedEvidences.sort((a, b) => b.score - a.score);

  // Detect cross-document parameter conflicts (TEST 3)
  const targetUnitFamilies = new Set(
    queryConcepts.map((c) => c.unitFamily).filter((u): u is string => Boolean(u))
  );

  interface DocMeasurementRecord {
    doc: IndexedDocument;
    evidence: CandidateEvidence;
    measurement: ExtractedMeasurement;
  }

  const familyBuckets = new Map<string, DocMeasurementRecord[]>();

  for (const [, topEv] of docTopCandidate.entries()) {
    const measurements = extractMeasurementsFromSentence(topEv.sentence);
    for (const m of measurements) {
      if (targetUnitFamilies.size > 0 && !targetUnitFamilies.has(m.unitFamily)) {
        continue;
      }
      const list = familyBuckets.get(m.unitFamily) || [];
      // Keep first (highest-relevance) measurement per document per unitFamily
      if (!list.some((item) => item.doc.id === topEv.doc.id)) {
        list.push({ doc: topEv.doc, evidence: topEv, measurement: m });
        familyBuckets.set(m.unitFamily, list);
      }
    }
  }

  const conflicts: ConflictDetail[] = [];
  for (const [family, records] of familyBuckets.entries()) {
    if (records.length < 2) continue;
    const distinctValues: number[] = [];
    for (const rec of records) {
      if (!distinctValues.some((v) => Math.abs(v - rec.measurement.normalizedBase) < 0.01)) {
        distinctValues.push(rec.measurement.normalizedBase);
      }
    }
    if (distinctValues.length >= 2) {
      const conceptLabel =
        queryConcepts.find((c) => c.unitFamily === family)?.label || family.toUpperCase();
      conflicts.push({
        parameter: conceptLabel,
        entries: records.map((r) => ({
          documentName: r.doc.metadata.documentName,
          revision: r.doc.metadata.revision || '',
          page: r.evidence.chunk.pageOrSheet,
          value: r.measurement.rawValue,
        })),
        warning:
          'Nilai berbeda antar-dokumen referensi. Diperlukan verifikasi dokumen yang berlaku oleh personel berwenang sebelum digunakan sebagai acuan.',
      });
    }
  }

  const referencesMap = new Map<string, ReferenceItem>();
  const quotes: SourceQuote[] = [];
  const deterministicCalculations: DeterministicCalculation[] = [];
  const seenCalcKeys = new Set<string>();

  const primaryEvidences = selectedEvidences.slice(0, 6);
  for (const ev of primaryEvidences) {
    const refKey = `${ev.doc.id}|${ev.chunk.pageOrSheet}|${ev.chunk.section || ''}|${ev.chunk.tableRef || ''}`;
    if (!referencesMap.has(refKey)) {
      referencesMap.set(refKey, {
        documentId: ev.doc.id,
        documentName: ev.doc.metadata.documentName,
        revision: ev.doc.metadata.revision,
        page: ev.chunk.pageOrSheet,
        section: ev.chunk.section,
        tableNumber: ev.chunk.tableRef,
      });
    }

    quotes.push({
      documentName: ev.doc.metadata.documentName,
      revision: ev.doc.metadata.revision,
      page: ev.chunk.pageOrSheet,
      section: ev.chunk.section,
      tableNumber: ev.chunk.tableRef,
      quote: ev.sentence,
      verifiedInSource: ev.chunk.text.includes(ev.sentence),
    });

    const meas = extractMeasurementsFromSentence(ev.sentence);
    for (const m of meas) {
      if (targetUnitFamilies.size > 0 && !targetUnitFamilies.has(m.unitFamily)) {
        continue;
      }
      const label =
        queryConcepts.find((c) => c.unitFamily === m.unitFamily)?.label || 'Parameter';
      for (const calc of convertMeasurementDeterministically(label, m)) {
        const k = `${calc.originalValue}->${calc.convertedValue}`;
        if (!seenCalcKeys.has(k)) {
          seenCalcKeys.add(k);
          deterministicCalculations.push(calc);
        }
      }
    }
  }

  let status: VerificationStatus;
  let answer = '';
  let analysisDetail = '';

  if (conflicts.length > 0) {
    status = 'Terdapat perbedaan referensi.';
    const lines = conflicts.flatMap((c) => [
      `Ditemukan perbedaan nilai untuk ${c.parameter} pada ${equipmentName} (${scopedDocs[0].metadata.equipmentId}):`,
      ...c.entries.map(
        (e) =>
          `- ${e.documentName}${e.revision ? ` (${e.revision})` : ''}, ${e.page}: ${e.value}`
      ),
    ]);
    lines.push(
      'Peringatan: Sistem tidak menentukan dokumen mana yang berlaku tanpa dasar tertulis. Diperlukan verifikasi oleh personel berwenang.'
    );
    answer = lines.join('\n');
    analysisDetail = primaryEvidences
      .map(
        (ev) =>
          `[${ev.doc.metadata.documentName}, ${ev.chunk.pageOrSheet}] ${ev.sentence}`
      )
      .join('\n\n');
  } else {
    status = 'Terverifikasi dari referensi.';
    const topEv = primaryEvidences[0];
    const topMeasurements = extractMeasurementsFromSentence(topEv.sentence).filter(
      (m) => targetUnitFamilies.size === 0 || targetUnitFamilies.has(m.unitFamily)
    );

    if (topMeasurements.length > 0) {
      answer = `Berdasarkan ${topEv.doc.metadata.documentName} (${topEv.chunk.pageOrSheet}), tercatat: ${topEv.sentence}`;
    } else {
      answer = `Berdasarkan ${topEv.doc.metadata.documentName} (${topEv.chunk.pageOrSheet}): ${topEv.sentence}`;
    }

    analysisDetail = primaryEvidences
      .map((ev, i) => {
        const loc = [
          ev.doc.metadata.documentName,
          ev.doc.metadata.revision,
          ev.chunk.pageOrSheet,
          ev.chunk.section,
          ev.chunk.tableRef,
        ]
          .filter(Boolean)
          .join(' · ');
        return `${i + 1}. (${loc})\n${ev.sentence}`;
      })
      .join('\n\n');
  }

  const systemValidationNotes: string[] = [
    `Mode Offline Lokal: Diproses sepenuhnya di browser tanpa koneksi internet (${scopedDocs.length} dokumen, ${totalScannedChunks} segmen untuk ${scopedDocs[0].metadata.equipmentId}).`,
    conflicts.length > 0
      ? 'System Logic: Terdeteksi perbedaan nilai antar-dokumen; wajib diverifikasi oleh personel berwenang.'
      : `System Logic: ${quotes.length} kutipan sumber terverifikasi verbatim dari dokumen asli.`,
  ];

  const missingMetaDocs = scopedDocs.filter((d) => d.metadataWarnings.length > 0);
  if (missingMetaDocs.length > 0) {
    systemValidationNotes.push(
      `Kelengkapan Metadata: ${missingMetaDocs.length} dokumen memiliki metadata opsional (revisi/tanggal) yang tidak tercantum dan tidak diasumsikan.`
    );
  }

  onStage?.('complete', 'Analisis dan verifikasi offline selesai.');

  return {
    id: generateId(),
    timestamp: new Date().toISOString(),
    question: cleanQuestion,
    equipmentScope: {
      equipmentId: scopedDocs[0].metadata.equipmentId,
      equipmentName,
    },
    answer,
    analysisDetail,
    references: Array.from(referencesMap.values()),
    quotes,
    status,
    conflicts,
    deterministicCalculations,
    systemValidationNotes,
    humanAuthorityNotice: HUMAN_AUTHORITY_NOTICE,
  };
}
