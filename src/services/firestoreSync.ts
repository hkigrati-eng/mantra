import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { OperationType, db, handleFirestoreError } from '../firebase';
import type {
  DocumentCategory,
  DocumentChunk,
  DocumentFileFormat,
  IndexedDocument,
  QueryAnalysisResult,
  VerificationStatus,
} from '../types/mantra';

const VALID_CATEGORIES = new Set<DocumentCategory>([
  'Manual Book',
  'Operation & Maintenance Manual',
  'Datasheet',
  'Technical Specification',
  'Standard Operating Procedure',
  'Maintenance History',
  'Inspection Report',
  'Failure Report',
]);

const VALID_FORMATS = new Set<DocumentFileFormat>(['PDF', 'DOCX', 'XLSX']);

const VALID_STATUSES = new Set<VerificationStatus>([
  'Terverifikasi dari referensi.',
  'Informasi tidak ditemukan.',
  'Terdapat perbedaan referensi.',
  'Memerlukan verifikasi teknis.',
]);

function sanitizeId(raw: string, fallbackPrefix = 'id'): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  return cleaned.length > 0 ? cleaned : `${fallbackPrefix}-${Date.now()}`;
}

function clip(raw: string | undefined | null, maxLen: number): string {
  if (!raw) return '';
  return raw.trim().slice(0, maxLen);
}

function clipRequired(
  raw: string | undefined | null,
  maxLen: number,
  fallback: string
): string {
  const clipped = clip(raw, maxLen);
  return clipped.length > 0 ? clipped : fallback.slice(0, maxLen);
}

function clampInt(val: number, min: number, max: number): number {
  const rounded = Math.round(Number.isFinite(val) ? val : min);
  return Math.max(min, Math.min(max, rounded));
}

export async function syncDocumentToFirestore(
  uid: string,
  indexedDoc: IndexedDocument
): Promise<void> {
  const safeUid = sanitizeId(uid, 'user');
  const safeDocId = sanitizeId(indexedDoc.id, 'doc');
  const docPath = `users/${safeUid}/documents/${safeDocId}`;

  const safeFormat: DocumentFileFormat = VALID_FORMATS.has(indexedDoc.fileFormat)
    ? indexedDoc.fileFormat
    : 'PDF';
  const safeCategory: DocumentCategory = VALID_CATEGORIES.has(
    indexedDoc.metadata.documentType
  )
    ? indexedDoc.metadata.documentType
    : 'Manual Book';

  const safeRevision = clip(indexedDoc.metadata.revision, 64);
  const safeDocDate = clip(indexedDoc.metadata.documentDate, 40);
  const safeWarnings = (indexedDoc.metadataWarnings || [])
    .map((w) => clip(w, 300))
    .filter((w) => w.length > 0)
    .slice(0, 10);

  const parentPayload: Record<string, unknown> = {
    id: safeDocId,
    ownerId: safeUid,
    fileName: clipRequired(indexedDoc.fileName, 260, 'document.pdf'),
    fileFormat: safeFormat,
    fileSize: clampInt(indexedDoc.fileSize, 1, 26214400),
    uploadedAt: clipRequired(
      indexedDoc.uploadedAt,
      40,
      new Date().toISOString()
    ),
    documentName: clipRequired(indexedDoc.metadata.documentName, 200, 'Dokumen'),
    equipmentName: clipRequired(
      indexedDoc.metadata.equipmentName,
      200,
      'Peralatan'
    ),
    equipmentId: clipRequired(indexedDoc.metadata.equipmentId, 100, 'EQ-001'),
    documentType: safeCategory,
    metadataWarnings: safeWarnings,
    status: indexedDoc.status === 'error' ? 'error' : 'indexed',
    pageCount: clampInt(indexedDoc.pageCount, 0, 50000),
    chunkCount: clampInt(indexedDoc.chunkCount, 0, 50000),
    createdAt: serverTimestamp(),
  };

  if (safeRevision) parentPayload.revision = safeRevision;
  if (safeDocDate) parentPayload.documentDate = safeDocDate;

  const chunks = indexedDoc.chunks || [];
  const MAX_OPS_PER_BATCH = 400;

  try {
    let cursor = 0;
    let isFirstBatch = true;

    while (isFirstBatch || cursor < chunks.length) {
      const batch = writeBatch(db);
      let opsCount = 0;

      if (isFirstBatch) {
        batch.set(doc(db, 'users', safeUid, 'documents', safeDocId), parentPayload);
        opsCount++;
        isFirstBatch = false;
      }

      while (cursor < chunks.length && opsCount < MAX_OPS_PER_BATCH) {
        const chunk = chunks[cursor];
        const safeChunkId = sanitizeId(chunk.id, `chunk-${cursor}`);
        const chunkPayload: Record<string, unknown> = {
          id: safeChunkId,
          ownerId: safeUid,
          documentId: safeDocId,
          documentName: clipRequired(
            chunk.documentName || indexedDoc.metadata.documentName,
            200,
            'Dokumen'
          ),
          equipmentName: clipRequired(
            chunk.equipmentName || indexedDoc.metadata.equipmentName,
            200,
            'Peralatan'
          ),
          equipmentId: clipRequired(
            chunk.equipmentId || indexedDoc.metadata.equipmentId,
            100,
            'EQ-001'
          ),
          documentType: safeCategory,
          pageOrSheet: clipRequired(chunk.pageOrSheet, 120, 'Halaman 1'),
          text: clipRequired(chunk.text, 4000, '-'),
          createdAt: serverTimestamp(),
        };

        const chunkRev = clip(chunk.revision || safeRevision, 64);
        const chunkDate = clip(chunk.documentDate || safeDocDate, 40);
        const chunkSection = clip(chunk.section, 200);
        const chunkTable = clip(chunk.tableRef, 120);

        if (chunkRev) chunkPayload.revision = chunkRev;
        if (chunkDate) chunkPayload.documentDate = chunkDate;
        if (chunkSection) chunkPayload.section = chunkSection;
        if (chunkTable) chunkPayload.tableRef = chunkTable;

        batch.set(
          doc(db, 'users', safeUid, 'documents', safeDocId, 'chunks', safeChunkId),
          chunkPayload
        );
        opsCount++;
        cursor++;
      }

      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

export async function fetchUserDocumentsFromFirestore(
  uid: string
): Promise<IndexedDocument[]> {
  const safeUid = sanitizeId(uid, 'user');
  const docsPath = `users/${safeUid}/documents`;

  let docsSnap;
  try {
    const q = query(
      collection(db, 'users', safeUid, 'documents'),
      where('ownerId', '==', safeUid),
      limit(50)
    );
    docsSnap = await getDocs(q);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, docsPath);
  }

  const results: IndexedDocument[] = [];

  for (const docSnap of docsSnap.docs) {
    const data = docSnap.data();
    const docId = String(data.id || docSnap.id);
    const chunksPath = `users/${safeUid}/documents/${docId}/chunks`;

    let chunksSnap;
    try {
      const cq = query(
        collection(db, 'users', safeUid, 'documents', docId, 'chunks'),
        where('ownerId', '==', safeUid),
        limit(500)
      );
      chunksSnap = await getDocs(cq);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, chunksPath);
    }

    const chunks: DocumentChunk[] = chunksSnap.docs.map((cs) => {
      const c = cs.data();
      return {
        id: String(c.id || cs.id),
        documentId: String(c.documentId || docId),
        documentName: String(c.documentName || data.documentName || ''),
        equipmentName: String(c.equipmentName || data.equipmentName || ''),
        equipmentId: String(c.equipmentId || data.equipmentId || ''),
        documentType: (VALID_CATEGORIES.has(c.documentType)
          ? c.documentType
          : data.documentType || 'Manual Book') as DocumentCategory,
        revision: typeof c.revision === 'string' ? c.revision : undefined,
        documentDate:
          typeof c.documentDate === 'string' ? c.documentDate : undefined,
        pageOrSheet: String(c.pageOrSheet || 'Halaman 1'),
        section: typeof c.section === 'string' ? c.section : undefined,
        tableRef: typeof c.tableRef === 'string' ? c.tableRef : undefined,
        text: String(c.text || ''),
      };
    });

    results.push({
      id: docId,
      fileName: String(data.fileName || ''),
      fileFormat: (VALID_FORMATS.has(data.fileFormat)
        ? data.fileFormat
        : 'PDF') as DocumentFileFormat,
      fileSize: Number(data.fileSize || 0),
      uploadedAt: String(data.uploadedAt || new Date().toISOString()),
      metadata: {
        documentName: String(data.documentName || ''),
        equipmentName: String(data.equipmentName || ''),
        equipmentId: String(data.equipmentId || ''),
        documentType: (VALID_CATEGORIES.has(data.documentType)
          ? data.documentType
          : 'Manual Book') as DocumentCategory,
        revision:
          typeof data.revision === 'string' ? data.revision : undefined,
        documentDate:
          typeof data.documentDate === 'string' ? data.documentDate : undefined,
      },
      metadataWarnings: Array.isArray(data.metadataWarnings)
        ? data.metadataWarnings.map(String)
        : [],
      status: data.status === 'error' ? 'error' : 'indexed',
      pageCount: Number(data.pageCount || 0),
      chunkCount: Number(data.chunkCount || chunks.length),
      chunks,
    });
  }

  results.sort(
    (a, b) =>
      new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime()
  );

  return results;
}

export async function deleteDocumentFromFirestore(
  uid: string,
  documentId: string
): Promise<void> {
  const safeUid = sanitizeId(uid, 'user');
  const safeDocId = sanitizeId(documentId, 'doc');
  const docPath = `users/${safeUid}/documents/${safeDocId}`;
  const chunksPath = `${docPath}/chunks`;

  let chunksSnap;
  try {
    const cq = query(
      collection(db, 'users', safeUid, 'documents', safeDocId, 'chunks'),
      where('ownerId', '==', safeUid),
      limit(500)
    );
    chunksSnap = await getDocs(cq);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, chunksPath);
  }

  try {
    const chunkRefs = chunksSnap.docs.map((d) => d.ref);
    const MAX_OPS_PER_BATCH = 400;
    let cursor = 0;

    while (cursor < chunkRefs.length) {
      const batch = writeBatch(db);
      let ops = 0;
      while (cursor < chunkRefs.length && ops < MAX_OPS_PER_BATCH) {
        batch.delete(chunkRefs[cursor]);
        cursor++;
        ops++;
      }
      if (cursor >= chunkRefs.length && ops < MAX_OPS_PER_BATCH) {
        batch.delete(doc(db, 'users', safeUid, 'documents', safeDocId));
        await batch.commit();
        return;
      }
      await batch.commit();
    }

    const finalBatch = writeBatch(db);
    finalBatch.delete(doc(db, 'users', safeUid, 'documents', safeDocId));
    await finalBatch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}

export async function saveQueryHistoryToFirestore(
  uid: string,
  result: QueryAnalysisResult
): Promise<void> {
  const safeUid = sanitizeId(uid, 'user');
  const safeQueryId = sanitizeId(result.id, 'query');
  const path = `users/${safeUid}/queryHistory/${safeQueryId}`;

  const safeStatus: VerificationStatus = VALID_STATUSES.has(result.status)
    ? result.status
    : 'Memerlukan verifikasi teknis.';

  const payload = {
    id: safeQueryId,
    ownerId: safeUid,
    timestamp: clipRequired(result.timestamp, 40, new Date().toISOString()),
    question: clipRequired(result.question, 1000, '-'),
    equipmentId: clipRequired(result.equipmentScope?.equipmentId, 100, '-'),
    equipmentName: clipRequired(result.equipmentScope?.equipmentName, 200, '-'),
    answer: clipRequired(result.answer, 8000, '-'),
    analysisDetail: clipRequired(result.analysisDetail, 12000, '-'),
    status: safeStatus,
    referencesCount: clampInt(result.references?.length || 0, 0, 1000),
    quotesCount: clampInt(result.quotes?.length || 0, 0, 1000),
    conflictsCount: clampInt(result.conflicts?.length || 0, 0, 1000),
    createdAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'users', safeUid, 'queryHistory', safeQueryId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchQueryHistoryFromFirestore(
  uid: string
): Promise<QueryAnalysisResult[]> {
  const safeUid = sanitizeId(uid, 'user');
  const path = `users/${safeUid}/queryHistory`;

  let snap;
  try {
    const q = query(
      collection(db, 'users', safeUid, 'queryHistory'),
      where('ownerId', '==', safeUid),
      limit(50)
    );
    snap = await getDocs(q);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }

  const items: QueryAnalysisResult[] = snap.docs.map((d) => {
    const data = d.data();
    const status: VerificationStatus = VALID_STATUSES.has(data.status)
      ? data.status
      : 'Memerlukan verifikasi teknis.';

    return {
      id: String(data.id || d.id),
      timestamp: String(data.timestamp || new Date().toISOString()),
      question: String(data.question || ''),
      equipmentScope: {
        equipmentId: String(data.equipmentId || '-'),
        equipmentName: String(data.equipmentName || '-'),
      },
      answer: String(data.answer || ''),
      analysisDetail: String(data.analysisDetail || ''),
      references: [],
      quotes: [],
      status,
      conflicts: [],
      deterministicCalculations: [],
      systemValidationNotes: [
        `Riwayat tersinkronisasi dari cloud (${Number(data.referencesCount || 0)} referensi, ${Number(data.quotesCount || 0)} kutipan, ${Number(data.conflictsCount || 0)} konflik saat analisis). Jalankan ulang pertanyaan pada dokumen lokal untuk melihat kutipan lengkap.`,
      ],
      humanAuthorityNotice:
        'Keputusan kelayakan operasi, persetujuan parameter teknis, perubahan konfigurasi, serta tindakan pemeliharaan tetap menjadi kewenangan penuh personel berwenang.',
    };
  });

  items.sort(
    (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
  );

  return items;
}

export async function clearQueryHistoryInFirestore(
  uid: string
): Promise<void> {
  const safeUid = sanitizeId(uid, 'user');
  const path = `users/${safeUid}/queryHistory`;

  let snap;
  try {
    const q = query(
      collection(db, 'users', safeUid, 'queryHistory'),
      where('ownerId', '==', safeUid),
      limit(50)
    );
    snap = await getDocs(q);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }

  if (snap.empty) return;

  try {
    const batch = writeBatch(db);
    for (const d of snap.docs) {
      batch.delete(d.ref);
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
