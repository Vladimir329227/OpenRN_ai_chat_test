import fs from "fs";
import path from "path";
import type { FileCitation } from "./consultant";

export interface DocumentMeta {
  filename: string;
  title: string;
  url: string;
  jurisdiction?: string;
  language?: string;
  topic?: string;
  fileId?: string;
}

export interface Source {
  title: string;
  url: string;
  jurisdiction?: string;
}

const docsPath = path.join(process.cwd(), "data", "documents.json");

let cache: DocumentMeta[] | null = null;

export function loadDocuments(): DocumentMeta[] {
  if (cache) return cache;
  try {
    cache = JSON.parse(fs.readFileSync(docsPath, "utf-8")) as DocumentMeta[];
  } catch {
    cache = [];
  }
  return cache;
}

/** Clears the in-memory cache (used after re-ingesting documents). */
export function invalidateDocumentsCache(): void {
  cache = null;
}

function normalizeFilename(name: string): string {
  return path.basename(name).toLowerCase();
}

function buildDocLookups(docs: DocumentMeta[]) {
  const byFileId = new Map<string, DocumentMeta>();
  const byFilename = new Map<string, DocumentMeta>();

  for (const doc of docs) {
    if (doc.fileId) byFileId.set(doc.fileId, doc);
    if (doc.filename) byFilename.set(normalizeFilename(doc.filename), doc);
  }

  return { byFileId, byFilename };
}

function resolveDocument(
  citation: FileCitation,
  lookups: ReturnType<typeof buildDocLookups>
): DocumentMeta | undefined {
  if (citation.fileId) {
    const byId = lookups.byFileId.get(citation.fileId);
    if (byId) return byId;
  }
  if (citation.filename) {
    const byName = lookups.byFilename.get(normalizeFilename(citation.filename));
    if (byName) return byName;
  }
  return undefined;
}

/** Official https portal OR local Open RN document viewer path. */
function isCitableUrl(url: string | undefined): url is string {
  if (!url) return false;
  if (/^https?:\/\//i.test(url)) return true;
  // Offline Dubai Courts judgments (and similar) served by /api/documents/:filename
  return /^\/api\/documents\/[^/]+$/i.test(url);
}

/**
 * Removes inline file_search citation markers and local .txt filenames that the
 * model sometimes embeds in the answer text.
 */
export function sanitizeAnswerText(answer: string, docs: DocumentMeta[] = loadDocuments()): string {
  let text = answer
    .replace(/【\d+:\d+†[^】]+】/g, "")
    .replace(/\[\d+:\d+†[^\]]+\]/g, "")
    .replace(/\(\s*file-[A-Za-z0-9_-]+\s*\)/g, "");

  for (const doc of docs) {
    if (!doc.filename) continue;
    const escaped = doc.filename.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    text = text.replace(new RegExp(escaped, "gi"), doc.title);
  }

  return text.replace(/\n{3,}/g, "\n\n").trim();
}

/**
 * Maps file_citation annotations returned by file_search to source links
 * defined in data/documents.json (official portals or local /api/documents/...).
 * Local .txt filenames are never exposed to the client.
 */
export function mapCitationsToSources(citations: FileCitation[]): Source[] {
  const docs = loadDocuments();
  const lookups = buildDocLookups(docs);
  const seen = new Set<string>();
  const sources: Source[] = [];

  for (const citation of citations) {
    const doc = resolveDocument(citation, lookups);
    if (!doc || !isCitableUrl(doc.url) || seen.has(doc.url)) continue;

    seen.add(doc.url);
    sources.push({
      title: doc.title,
      url: doc.url,
      jurisdiction: doc.jurisdiction,
    });
  }

  return sources;
}
