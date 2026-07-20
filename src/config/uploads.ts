export type FileKind = "doc" | "image";

export const MAX_FILE_SIZE = 20 * 1024 * 1024; // 20 MB
export const MAX_FILES_PER_MESSAGE = 5;

/**
 * Allowed MIME types. "doc" types are indexed for RAG via file_search.
 * "image" types are not indexed (file_search cannot search images) but can be
 * attached to a question as a vision input and shown in the catalog.
 */
export const ALLOWED_TYPES: Record<string, FileKind> = {
  "application/pdf": "doc",
  "text/plain": "doc",
  "text/markdown": "doc",
  "application/msword": "doc", // .doc
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "doc", // .docx
  "image/png": "image",
  "image/jpeg": "image",
  "image/webp": "image",
  "image/gif": "image",
};

export function kindForMime(mime: string): FileKind | null {
  return ALLOWED_TYPES[mime] ?? null;
}

export function isAllowedMime(mime: string): boolean {
  return mime in ALLOWED_TYPES;
}
