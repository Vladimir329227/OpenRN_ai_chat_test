import fs from "fs";
import path from "path";
import { openai } from "../config/openai";
import type { FileKind } from "../config/uploads";

export interface StoredFile {
  id: string; // OpenAI file id
  filename: string;
  mime: string;
  size: number;
  kind: FileKind;
  indexed: boolean; // added to the user's vector store (docs only)
  uploadedAt: string; // ISO timestamp
}

export interface UserRecord {
  email: string;
  vectorStoreId: string;
  files: StoredFile[];
}

interface DB {
  users: Record<string, UserRecord>;
}

const dbPath = path.join(process.cwd(), "data", "user-files.json");

// Resolve the vector stores namespace across openai-node versions.
const vectorStores: any = (openai as any).vectorStores ?? (openai as any).beta?.vectorStores;

let cache: DB | null = null;

function load(): DB {
  if (cache) return cache;
  try {
    cache = JSON.parse(fs.readFileSync(dbPath, "utf-8")) as DB;
    if (!cache.users) cache.users = {};
  } catch {
    cache = { users: {} };
  }
  return cache;
}

function persist(): void {
  const db = load();
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  fs.writeFileSync(dbPath, JSON.stringify(db, null, 2) + "\n", "utf-8");
}

function keyFor(email: string): string {
  return email.trim().toLowerCase();
}

export function getUserRecord(email: string): UserRecord {
  const db = load();
  const key = keyFor(email);
  if (!db.users[key]) {
    db.users[key] = { email: key, vectorStoreId: "", files: [] };
  }
  return db.users[key];
}

export function listFiles(email: string): StoredFile[] {
  return getUserRecord(email).files.slice().sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
}

export function findFile(email: string, fileId: string): StoredFile | undefined {
  return getUserRecord(email).files.find((f) => f.id === fileId);
}

export function addFile(email: string, file: StoredFile): void {
  const rec = getUserRecord(email);
  rec.files.push(file);
  persist();
}

export function removeFile(email: string, fileId: string): void {
  const rec = getUserRecord(email);
  rec.files = rec.files.filter((f) => f.id !== fileId);
  persist();
}

/** Lazily creates the user's vector store on first document upload. */
export async function ensureUserVectorStore(email: string): Promise<string> {
  const rec = getUserRecord(email);
  if (rec.vectorStoreId) return rec.vectorStoreId;

  const store = await vectorStores.create({ name: `User Library: ${rec.email}` });
  rec.vectorStoreId = store.id;
  persist();
  return store.id;
}

export function getUserVectorStoreId(email: string): string {
  return getUserRecord(email).vectorStoreId;
}
