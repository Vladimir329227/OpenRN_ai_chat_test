import fs from "fs";
import path from "path";
import { Router } from "express";
import multer from "multer";
import { toFile } from "openai";
import { openai } from "../config/openai";
import { requireAuth } from "../middleware/auth";
import {
  MAX_FILE_SIZE,
  kindForMime,
  isAllowedMime,
  ALLOWED_TYPES,
} from "../config/uploads";
import {
  addFile,
  listFiles,
  findFile,
  removeFile,
  ensureUserVectorStore,
  getUserVectorStoreId,
  type StoredFile,
} from "../store/userFiles";

export const filesRouter = Router();

const vectorStores: any = (openai as any).vectorStores ?? (openai as any).beta?.vectorStores;

// OpenAI does not allow downloading user-uploaded input files back, so we keep
// a local copy of the bytes purely to power the in-app viewer.
const uploadsDir = path.join(process.cwd(), "data", "uploads");
fs.mkdirSync(uploadsDir, { recursive: true });
function localPathFor(fileId: string): string {
  return path.join(uploadsDir, fileId.replace(/[^a-zA-Z0-9_-]/g, "_"));
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE },
  fileFilter: (_req, file, cb) => {
    if (isAllowedMime(file.mimetype)) cb(null, true);
    else cb(new Error("Unsupported file type: " + file.mimetype));
  },
});

async function deleteVectorStoreFile(vectorStoreId: string, fileId: string): Promise<void> {
  const api = vectorStores.files;
  if (typeof api.del === "function") return api.del(vectorStoreId, fileId);
  if (typeof api.delete === "function") return api.delete(fileId, { vector_store_id: vectorStoreId });
}

/** Upload a file: stored in OpenAI; docs are indexed in the user's vector store. */
filesRouter.post("/files", requireAuth, upload.single("file"), async (req, res) => {
  const email = req.user!.email;
  const file = req.file;
  if (!file) return res.status(400).json({ error: "No file provided (field 'file')." });

  const kind = kindForMime(file.mimetype);
  if (!kind) {
    return res.status(415).json({
      error: "Unsupported file type.",
      allowed: Object.keys(ALLOWED_TYPES),
    });
  }

  try {
    // "user_data" is downloadable (needed for the in-app viewer), usable as a
    // model input (vision / input_file), and can be ingested into a vector store.
    const uploaded = await openai.files.create({
      file: await toFile(file.buffer, file.originalname, { type: file.mimetype }),
      purpose: "user_data",
    });

    // Keep a local copy for the viewer.
    try {
      fs.writeFileSync(localPathFor(uploaded.id), file.buffer);
    } catch (e) {
      console.warn("Could not cache file locally for viewing:", e);
    }

    let indexed = false;
    if (kind === "doc") {
      const vectorStoreId = await ensureUserVectorStore(email);
      await vectorStores.fileBatches.createAndPoll(vectorStoreId, { file_ids: [uploaded.id] });
      indexed = true;
    }

    const stored: StoredFile = {
      id: uploaded.id,
      filename: file.originalname,
      mime: file.mimetype,
      size: file.size,
      kind,
      indexed,
      uploadedAt: new Date().toISOString(),
    };
    addFile(email, stored);

    return res.status(201).json({ file: stored });
  } catch (err) {
    console.error("File upload failed:", err);
    return res.status(500).json({ error: "Failed to upload the file." });
  }
});

/** List the current user's files (catalog). */
filesRouter.get("/files", requireAuth, (req, res) => {
  return res.json({ files: listFiles(req.user!.email) });
});

/** Stream a file's content back for viewing (image / pdf / text). */
filesRouter.get("/files/:id/content", requireAuth, async (req, res) => {
  const file = findFile(req.user!.email, req.params.id);
  if (!file) return res.status(404).json({ error: "File not found." });

  const local = localPathFor(file.id);
  if (!fs.existsSync(local)) {
    return res.status(404).json({ error: "File content is not available for viewing." });
  }
  res.setHeader("Content-Type", file.mime);
  res.setHeader("Content-Disposition", `inline; filename="${encodeURIComponent(file.filename)}"`);
  return res.sendFile(local);
});

/** Delete a file from the vector store (if indexed), OpenAI, and metadata. */
filesRouter.delete("/files/:id", requireAuth, async (req, res) => {
  const email = req.user!.email;
  const file = findFile(email, req.params.id);
  if (!file) return res.status(404).json({ error: "File not found." });

  try {
    if (file.indexed) {
      const vectorStoreId = getUserVectorStoreId(email);
      if (vectorStoreId) {
        try {
          await deleteVectorStoreFile(vectorStoreId, file.id);
        } catch (e) {
          console.warn("Vector store file delete skipped:", e);
        }
      }
    }
    try {
      await openai.files.del(file.id);
    } catch (e) {
      console.warn("OpenAI file delete skipped:", e);
    }
    try {
      fs.unlinkSync(localPathFor(file.id));
    } catch {
      // local copy may not exist; ignore
    }
    removeFile(email, file.id);
    return res.json({ ok: true });
  } catch (err) {
    console.error("File delete failed:", err);
    return res.status(500).json({ error: "Failed to delete the file." });
  }
});
