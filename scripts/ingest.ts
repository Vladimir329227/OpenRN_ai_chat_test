import fs from "fs";
import path from "path";
import { openai, config } from "../src/config/openai";
import type { DocumentMeta } from "../src/services/citations";

const documentsDir = path.join(process.cwd(), "data", "documents");
const documentsJsonPath = path.join(process.cwd(), "data", "documents.json");

// Resolve the vector stores namespace across openai-node versions.
const vectorStores: any =
  (openai as any).vectorStores ?? (openai as any).beta?.vectorStores;

if (!vectorStores) {
  throw new Error("Vector Stores API not found in the installed openai SDK version.");
}

function loadDocuments(): DocumentMeta[] {
  const raw = fs.readFileSync(documentsJsonPath, "utf-8");
  return JSON.parse(raw) as DocumentMeta[];
}

function saveDocuments(docs: DocumentMeta[]): void {
  fs.writeFileSync(documentsJsonPath, JSON.stringify(docs, null, 2) + "\n", "utf-8");
}

async function uploadDocument(doc: DocumentMeta): Promise<string | null> {
  const filePath = path.join(documentsDir, doc.filename);
  if (!fs.existsSync(filePath)) {
    console.warn(`  - SKIP "${doc.filename}" (file not found in data/documents/)`);
    return null;
  }

  const uploaded = await openai.files.create({
    file: fs.createReadStream(filePath),
    purpose: "assistants",
  });
  console.log(`  - uploaded "${doc.filename}" -> ${uploaded.id}`);
  return uploaded.id;
}

async function main(): Promise<void> {
  console.log("Ingesting UAE legal documents into an OpenAI Vector Store...\n");

  const docs = loadDocuments();
  if (docs.length === 0) {
    console.error("No documents listed in data/documents.json. Add entries first.");
    process.exit(1);
  }

  console.log("1) Uploading documents to the File API:");
  const fileIds: string[] = [];
  for (const doc of docs) {
    if (doc.fileId) {
      console.log(`  - SKIP "${doc.filename}" (already uploaded: ${doc.fileId})`);
      continue;
    }
    const fileId = await uploadDocument(doc);
    if (fileId) {
      doc.fileId = fileId;
      fileIds.push(fileId);
    }
  }

  if (fileIds.length === 0) {
    console.log(
      "\nNothing new to upload: every listed document is either already uploaded " +
        "(has a fileId) or its file is missing from data/documents/."
    );
    return;
  }

  console.log("\n2) Creating / reusing the Vector Store:");
  let vectorStoreId = config.vectorStoreId;
  if (vectorStoreId) {
    console.log(`  - reusing existing Vector Store ${vectorStoreId}`);
  } else {
    const store = await vectorStores.create({ name: "UAE Legal Knowledge Base" });
    vectorStoreId = store.id;
    console.log(`  - created Vector Store ${vectorStoreId}`);
  }

  console.log("\n3) Adding files to the Vector Store and indexing (this may take a moment):");
  const batch = await vectorStores.fileBatches.createAndPoll(vectorStoreId, {
    file_ids: fileIds,
  });
  console.log(`  - batch status: ${batch.status}`);
  console.log(`  - file counts:`, batch.file_counts);

  saveDocuments(docs);
  console.log("\nSaved file IDs back to data/documents.json.");

  console.log("\nDone. Add this line to your .env:");
  console.log(`\n  OPENAI_VECTOR_STORE_ID=${vectorStoreId}\n`);
}

main().catch((err) => {
  console.error("Ingest failed:", err);
  process.exit(1);
});
