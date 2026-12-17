import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import http from 'http';
import multer from 'multer';
import path from 'path';
import type {
  DocumentCategory,
  DocumentMetadata,
  IndexedDocument,
  PipelineStage,
} from './src/types/mantra.ts';
import {
  detectFileFormat,
  parseDocumentFile,
  validateMetadataCompleteness,
} from './server/documentParser.ts';
import { runTechnicalQuery } from './server/ragEngine.ts';
import {
  addDocument,
  deleteDocument,
  listDocumentSummaries,
} from './server/storage.ts';

const PORT = 3000;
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

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 25 * 1024 * 1024, // 25 MB per file
    files: 10,
  },
});

async function createApp() {
  const app = express();
  const httpServer = http.createServer(app);
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    const hasApiKey = Boolean(
      process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
    );
    const docs = listDocumentSummaries();
    res.json({
      status: 'ready',
      aiConfigured: hasApiKey,
      indexedDocumentCount: docs.filter((d) => d.status === 'indexed').length,
    });
  });

  app.get('/api/documents', (_req, res) => {
    res.json({ documents: listDocumentSummaries() });
  });

  app.post('/api/documents/upload', upload.array('files', 10), async (req, res) => {
    const files = (req.files as Express.Multer.File[]) || [];
    if (files.length === 0) {
      res.status(400).json({
        error: 'Tidak ada file yang diunggah. Pilih minimal satu dokumen PDF, DOCX, atau XLSX.',
      });
      return;
    }

    let metadataList: Partial<DocumentMetadata>[] = [];
    try {
      if (typeof req.body.metadataList === 'string') {
        const parsed = JSON.parse(req.body.metadataList);
        if (Array.isArray(parsed)) {
          metadataList = parsed;
        }
      }
    } catch {
      res.status(400).json({ error: 'Format metadata dokumen tidak valid.' });
      return;
    }

    const results: Array<{
      fileName: string;
      success: boolean;
      document?: IndexedDocument;
      error?: string;
    }> = [];

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const rawMeta = metadataList[i] || {};
      const originalName = Buffer.from(file.originalname, 'latin1').toString('utf8');
      const displayFileName =
        /[^\x20-\x7E]/.test(file.originalname) && !/[^\x20-\x7E]/.test(originalName)
          ? originalName
          : file.originalname;

      const format = detectFileFormat(displayFileName, file.mimetype);
      if (!format) {
        results.push({
          fileName: displayFileName,
          success: false,
          error: `Format file "${displayFileName}" tidak didukung. Unggah file .pdf, .docx, atau .xlsx.`,
        });
        continue;
      }

      const documentName = (rawMeta.documentName || '').trim();
      const equipmentName = (rawMeta.equipmentName || '').trim();
      const equipmentId = (rawMeta.equipmentId || '').trim();
      const docTypeRaw = rawMeta.documentType as DocumentCategory;
      const documentType: DocumentCategory = VALID_CATEGORIES.has(docTypeRaw)
        ? docTypeRaw
        : 'Manual Book';

      if (!documentName || !equipmentName || !equipmentId) {
        results.push({
          fileName: displayFileName,
          success: false,
          error:
            'Metadata wajib (Nama Dokumen, Nama Peralatan, dan Equipment ID/Tag Number) harus diisi dan tidak boleh diasumsikan.',
        });
        continue;
      }

      const metadata: DocumentMetadata = {
        documentName,
        equipmentName,
        equipmentId,
        documentType,
        revision: rawMeta.revision?.trim() || undefined,
        documentDate: rawMeta.documentDate?.trim() || undefined,
      };

      const docId = crypto.randomUUID();
      try {
        const parsed = await parseDocumentFile(
          file.buffer,
          displayFileName,
          file.mimetype,
          docId,
          metadata
        );

        const indexedDoc: IndexedDocument = {
          id: docId,
          fileName: displayFileName,
          fileFormat: parsed.fileFormat,
          fileSize: file.size,
          uploadedAt: new Date().toISOString(),
          metadata,
          metadataWarnings: validateMetadataCompleteness(metadata),
          status: 'indexed',
          pageCount: parsed.pageCount,
          chunkCount: parsed.chunks.length,
          chunks: parsed.chunks,
        };

        addDocument(indexedDoc);
        results.push({
          fileName: displayFileName,
          success: true,
          document: indexedDoc,
        });
      } catch (err) {
        const errorMessage =
          err instanceof Error ? err.message : 'Dokumen gagal dibaca atau diindeks.';
        results.push({
          fileName: displayFileName,
          success: false,
          error: errorMessage,
        });
      }
    }

    const anySuccess = results.some((r) => r.success);
    res.status(anySuccess ? 200 : 400).json({
      results: results.map((r) => ({
        fileName: r.fileName,
        success: r.success,
        error: r.error,
        document: r.document
          ? {
              id: r.document.id,
              fileName: r.document.fileName,
              fileFormat: r.document.fileFormat,
              fileSize: r.document.fileSize,
              uploadedAt: r.document.uploadedAt,
              metadata: r.document.metadata,
              metadataWarnings: r.document.metadataWarnings,
              status: r.document.status,
              pageCount: r.document.pageCount,
              chunkCount: r.document.chunkCount,
            }
          : undefined,
      })),
    });
  });

  app.delete('/api/documents/:id', (req, res) => {
    const id = req.params.id;
    const removed = deleteDocument(id);
    if (!removed) {
      res.status(404).json({ error: 'Dokumen tidak ditemukan.' });
      return;
    }
    res.json({ deleted: true, id });
  });

  app.post('/api/query', async (req, res) => {
    const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
    const equipmentId =
      typeof req.body?.equipmentId === 'string' ? req.body.equipmentId.trim() : '';

    if (!question) {
      res.status(400).json({ error: 'Pertanyaan teknis tidak boleh kosong.' });
      return;
    }
    if (!equipmentId) {
      res.status(400).json({
        error:
          'Pilih Equipment ID / Tag Number terlebih dahulu agar dokumen antar-peralatan tidak tercampur.',
      });
      return;
    }

    try {
      const result = await runTechnicalQuery(question, equipmentId);
      res.json({ result });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Terjadi kesalahan saat menganalisis dokumen.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/query/stream', async (req, res) => {
    const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
    const equipmentId =
      typeof req.body?.equipmentId === 'string' ? req.body.equipmentId.trim() : '';

    if (!question) {
      res.status(400).json({ error: 'Pertanyaan teknis tidak boleh kosong.' });
      return;
    }
    if (!equipmentId) {
      res.status(400).json({
        error:
          'Pilih Equipment ID / Tag Number terlebih dahulu agar dokumen antar-peralatan tidak tercampur.',
      });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');

    const sendEvent = (eventName: string, payload: unknown) => {
      res.write(`event: ${eventName}\n`);
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    try {
      const result = await runTechnicalQuery(
        question,
        equipmentId,
        (stage: PipelineStage, detail?: string) => {
          sendEvent('stage', { stage, detail });
        }
      );
      sendEvent('result', { result });
      res.end();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Terjadi kesalahan saat menganalisis dokumen.';
      sendEvent('error', { error: message });
      res.end();
    }
  });

  // Multer & API error handler
  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          res.status(400).json({ error: 'Ukuran file melebihi batas maksimum 25 MB.' });
          return;
        }
        res.status(400).json({ error: `Kesalahan unggah file: ${err.message}` });
        return;
      }
      next(err);
    }
  );

  // Vite dev middleware vs production dist static serving
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.resolve(distDir, 'index.html'));
      });
    }
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`MANTRA server running on http://0.0.0.0:${PORT}`);
  });
}

createApp().catch((err) => {
  console.error('Failed to start MANTRA server:', err);
  process.exit(1);
});
