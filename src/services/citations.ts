import fs from "fs";
import path from "path";
import type { FileCitation } from "./consultant";

export interface DocumentMeta {
  filename: string;
  title: string;
  url: string;
  jurisdiction?: string;
  language?: string;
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

/**
 * Maps file_citation annotations returned by file_search to source links
 * defined in data/documents.json, de-duplicating by URL/filename.
 */
export function mapCitationsToSources(citations: FileCitation[]): Source[] {
  const docs = loadDocuments();
  const seen = new Set<string>();
  const sources: Source[] = [];

  for (const citation of citations) {
    const doc =
      (citation.fileId && docs.find((d) => d.fileId === citation.fileId)) ||
      (citation.filename && docs.find((d) => d.filename === citation.filename)) ||
      undefined;

    const key = doc?.url || citation.fileId || citation.filename;
    if (!key || seen.has(key)) continue;
    seen.add(key);

    sources.push({
      title: doc?.title || citation.filename || "Source document",
      url: doc?.url || "",
      jurisdiction: doc?.jurisdiction,
    });
  }

  return sources;
}
