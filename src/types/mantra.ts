export type DocumentFileFormat = 'PDF' | 'DOCX' | 'XLSX';

export type DocumentCategory =
  | 'Manual Book'
  | 'Operation & Maintenance Manual'
  | 'Datasheet'
  | 'Technical Specification'
  | 'Standard Operating Procedure'
  | 'Maintenance History'
  | 'Inspection Report'
  | 'Failure Report';

export interface DocumentMetadata {
  documentName: string;
  equipmentName: string;
  equipmentId: string;
  documentType: DocumentCategory;
  revision?: string;
  documentDate?: string;
}

export interface DocumentChunk {
  id: string;
  documentId: string;
  documentName: string;
  equipmentName: string;
  equipmentId: string;
  documentType: DocumentCategory;
  revision?: string;
  documentDate?: string;
  pageOrSheet: string;
  section?: string;
  tableRef?: string;
  text: string;
}

export type DocumentProcessingStatus = 'indexed' | 'error';

export interface IndexedDocument {
  id: string;
  fileName: string;
  fileFormat: DocumentFileFormat;
  fileSize: number;
  uploadedAt: string;
  metadata: DocumentMetadata;
  metadataWarnings: string[];
  status: DocumentProcessingStatus;
  errorMessage?: string;
  pageCount: number;
  chunkCount: number;
  chunks: DocumentChunk[];
}

export interface DocumentSummary {
  id: string;
  fileName: string;
  fileFormat: DocumentFileFormat;
  fileSize: number;
  uploadedAt: string;
  metadata: DocumentMetadata;
  metadataWarnings: string[];
  status: DocumentProcessingStatus;
  errorMessage?: string;
  pageCount: number;
  chunkCount: number;
}

export type VerificationStatus =
  | 'Terverifikasi dari referensi.'
  | 'Informasi tidak ditemukan.'
  | 'Terdapat perbedaan referensi.'
  | 'Memerlukan verifikasi teknis.';

export type PipelineStage =
  | 'idle'
  | 'reading'
  | 'searching'
  | 'analyzing'
  | 'complete'
  | 'error';

export interface ReferenceItem {
  documentId: string;
  documentName: string;
  revision?: string;
  page: string;
  section?: string;
  tableNumber?: string;
}

export interface SourceQuote {
  documentName: string;
  revision?: string;
  page: string;
  section?: string;
  tableNumber?: string;
  quote: string;
  verifiedInSource: boolean;
}

export interface DeterministicCalculation {
  label: string;
  originalValue: string;
  convertedValue: string;
  formula: string;
}

export interface ConflictDetail {
  parameter: string;
  entries: Array<{
    documentName: string;
    revision?: string;
    page: string;
    value: string;
  }>;
  warning: string;
}

export interface QueryAnalysisResult {
  id: string;
  timestamp: string;
  question: string;
  equipmentScope: {
    equipmentId: string;
    equipmentName: string;
  };
  answer: string;
  analysisDetail: string;
  references: ReferenceItem[];
  quotes: SourceQuote[];
  status: VerificationStatus;
  conflicts: ConflictDetail[];
  deterministicCalculations: DeterministicCalculation[];
  systemValidationNotes: string[];
  humanAuthorityNotice: string;
}
